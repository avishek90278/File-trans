import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveTransport,
  AppSettings,
  ChatMessage,
  ConnectedPeerInfo,
  ControlMessage,
  HistoryEntry,
  LocalServerInfo,
  NearbyPeerInfo,
  OfflineSdpState,
  PeerProgress,
  PendingTransferRequest,
  QueuedFile,
  ReceivedFileRecord,
  TransferAnalytics,
  TransferResumeEntry,
} from '../types.ts';
import {
  appendHistoryAndAnalytics,
  clearHistoryAndAnalytics,
  consumeSharedPayload,
  loadAnalytics,
  loadHistory,
  loadSettings,
  saveSettings,
} from '../utils/storage.ts';
import {
  RollingSpeedTracker,
  filesToQueuedFiles,
  generateId,
  generatePIN,
  nowTimeLabel,
  readSliceAsArrayBuffer,
  sanitizeRelativePath,
} from '../utils/format.ts';
import {
  STANDARD_SHA256_LIMIT,
  IntegrityHasher,
  decryptBytes,
  decryptString,
  deriveE2EESession,
  encryptBytes,
  encryptString,
  generateE2EEKeyPair,
  isWebCryptoAvailable,
  type E2EEKeyPair,
} from '../utils/crypto.ts';
import { compressChunk, decompressChunk, shouldAttemptCompression } from '../utils/compression.ts';
import { playAudioTone, triggerHaptic, wakeLockManager } from '../utils/feedback.ts';
import { createZipFromReceivedFiles, triggerDownload } from '../utils/zip.ts';
import {
  buildChunkAad,
  decodeChunkFrame,
  encodeChunkFrame,
  isChunkFrame,
  waitForDataChannelDrain,
} from '../transport/protocol.ts';
import {
  acceptOfflineOffer,
  connectLocalWsClient,
  connectPeerJsClient,
  createOfflineOffer,
  deriveWsUrl,
  probeLocalServer,
  resolveTransport,
  startLocalWsHost,
  startPeerJsHost,
  startPresenceChannel,
  type HostHandle,
  type PeerChannel,
  type PresenceHandle,
} from '../transport/signaling.ts';

const CHUNK_SIZE = 64 * 1024; // 64 KB — universally safe across Chromium/Firefox/Safari SCTP
const HIGH_WATER_MARK = 4 * 1024 * 1024; // 4 MB
const LOW_WATER_MARK = 1 * 1024 * 1024; // 1 MB
const MAX_INLINE_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB inline chat image cap

interface ReceiverFileState {
  fileId: string;
  fileIndex: number;
  totalFiles: number;
  name: string;
  relativePath: string;
  size: number;
  mime: string;
  hashMode: 'sha256' | 'tree-sha256';
  totalBatchSize: number;
  receivedBytes: number;
  savedBytes: number;
  chunks: ArrayBuffer[];
  diskWriter: FileSystemWritableFileStream | null;
  hasher: IntegrityHasher;
}

interface PeerSession {
  peerId: string;
  channel: PeerChannel;
  role: 'sender' | 'receiver';
  nickname: string;
  transport: ActiveTransport;
  connectedAt: number;
  state: ConnectedPeerInfo['state'];
  helloReceived: boolean;
  remoteE2eeEnabled: boolean;
  remoteCompressionEnabled: boolean;
  remotePublicKeyJwk?: JsonWebKey;
  e2eeActive: boolean;
  e2eeKey?: CryptoKey;
  safetyCode: string;
  compressionActive: boolean;
  paused: boolean;
  cancelled: boolean;
  resumeMap: Record<string, number>;
  rxQueue: Promise<void>;
  speedTracker: RollingSpeedTracker;
  progress?: PeerProgress;
  // Receiver fields
  currentRxFile?: ReceiverFileState;
  rxBatchReceivedBytes: number;
  rxBatchSavedBytes: number;
  rxBatchStartTime: number;
  rxBatchFilesCount: number;
}

function toPeerInfo(s: PeerSession): ConnectedPeerInfo {
  return {
    peerId: s.peerId,
    nickname: s.nickname,
    role: s.role,
    transport: s.transport,
    connectedAt: s.connectedAt,
    e2eeActive: s.e2eeActive,
    safetyCode: s.safetyCode,
    state: s.state,
    progress: s.progress,
  };
}

export interface UseAirShareResult {
  settings: AppSettings;
  updateSettings: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => void;
  resetIceServers: () => void;
  localServerInfo: LocalServerInfo;
  activeTransport: ActiveTransport;
  isOnline: boolean;
  toastMessage: string | null;
  showToast: (msg: string) => void;

  // Sender room & queue
  queue: QueuedFile[];
  addFiles: (files: File[]) => void;
  addQueuedFiles: (items: QueuedFile[]) => void;
  removeFile: (index: number) => void;
  clearQueue: () => void;
  senderPin: string | null;
  roomStatus: 'idle' | 'starting' | 'ready' | 'error';
  roomError: string | null;
  startHostRoom: () => void;
  stopHostRoom: () => void;

  // Connected peers & transfer controls
  peers: ConnectedPeerInfo[];
  nearbyPeers: NearbyPeerInfo[];
  speedHistory: number[];
  activeSpeed: number;
  pendingRequests: PendingTransferRequest[];
  acceptRequest: (peerId: string) => void;
  declineRequest: (peerId: string) => void;
  togglePausePeer: (peerId: string) => void;
  cancelPeer: (peerId: string) => void;
  disconnectPeer: (peerId: string) => void;

  // Receiver
  connectByPin: (pin: string, resume?: boolean) => void;
  receivedFiles: ReceivedFileRecord[];
  downloadReceivedFile: (record: ReceivedFileRecord) => void;
  downloadAllAsZip: () => Promise<void>;
  clearReceivedFiles: () => void;
  saveDirectoryName: string | null;
  pickSaveDirectory: () => Promise<void>;
  clearSaveDirectory: () => void;
  supportsDirectoryPicker: boolean;
  resumableFiles: TransferResumeEntry[];
  lastSenderPin: string | null;

  // Chat / Clipboard
  messages: ChatMessage[];
  sendChatText: (text: string) => Promise<boolean>;
  sendChatImage: (file: File) => Promise<boolean>;
  clearMessages: () => void;

  // History & analytics
  history: HistoryEntry[];
  analytics: TransferAnalytics;
  clearHistory: () => void;

  // Offline SDP manual pairing
  offlineSdp: OfflineSdpState;
  startOfflineSender: () => Promise<void>;
  acceptOfflineOfferText: (offerText: string) => Promise<void>;
  applyOfflineAnswerText: (answerText: string) => Promise<void>;
  resetOfflineSdp: () => void;

  // Shared target callback hook
  consumePendingShare: () => Promise<{ kind: 'files' | 'text' | 'none'; text?: string }>;
}

export function useAirShare(): UseAirShareResult {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [analytics, setAnalytics] = useState<TransferAnalytics>(() => loadAnalytics());
  const [localServerInfo, setLocalServerInfo] = useState<LocalServerInfo>({
    available: false,
    port: 3000,
    addresses: [],
    wsPath: '/ws',
    recommendedUrl: '',
  });
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [senderPin, setSenderPin] = useState<string | null>(null);
  const [roomStatus, setRoomStatus] = useState<'idle' | 'starting' | 'ready' | 'error'>('idle');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [peers, setPeers] = useState<ConnectedPeerInfo[]>([]);
  const [nearbyPeers, setNearbyPeers] = useState<NearbyPeerInfo[]>([]);
  const [speedHistory, setSpeedHistory] = useState<number[]>(() => Array(32).fill(0));
  const [activeSpeed, setActiveSpeed] = useState<number>(0);
  const [pendingRequests, setPendingRequests] = useState<PendingTransferRequest[]>([]);
  const [receivedFiles, setReceivedFiles] = useState<ReceivedFileRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [saveDirectoryName, setSaveDirectoryName] = useState<string | null>(null);
  const [resumableFiles, setResumableFiles] = useState<TransferResumeEntry[]>([]);
  const [lastSenderPin, setLastSenderPin] = useState<string | null>(null);

  const [offlineSdp, setOfflineSdp] = useState<OfflineSdpState>({
    role: 'sender',
    step: 'idle',
    localPayload: '',
    remotePayload: '',
  });

  const presenceRef = useRef<PresenceHandle | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const localServerRef = useRef(localServerInfo);
  localServerRef.current = localServerInfo;

  const hostHandleRef = useRef<HostHandle | null>(null);
  const clientHandleRef = useRef<{ destroy: () => void } | null>(null);
  const keyPairPromiseRef = useRef<Promise<E2EEKeyPair | null> | null>(null);
  const sessionsRef = useRef<Map<string, PeerSession>>(new Map());
  const resumeMapRef = useRef<Map<string, TransferResumeEntry>>(new Map());
  const saveDirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const offlineApplyAnswerRef = useRef<((answer: string) => Promise<void>) | null>(null);
  const offlinePcRef = useRef<RTCPeerConnection | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const activeTransport = resolveTransport(
    settings.transportMode,
    localServerInfo.available,
    settings.localSignalingUrl
  );

  const supportsDirectoryPicker =
    typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3000);
  }, []);

  const syncPeersState = useCallback(() => {
    const list = Array.from(sessionsRef.current.values()).map(toPeerInfo);
    setPeers(list);
    const anyActiveTransfer = list.some((p) => p.state === 'transferring');
    if (anyActiveTransfer) {
      void wakeLockManager.retain();
    } else {
      wakeLockManager.release();
    }
  }, []);

  const syncResumeState = useCallback(() => {
    setResumableFiles(Array.from(resumeMapRef.current.values()));
  }, []);

  const getKeyPair = useCallback((): Promise<E2EEKeyPair | null> => {
    if (!isWebCryptoAvailable()) return Promise.resolve(null);
    if (!keyPairPromiseRef.current) {
      keyPairPromiseRef.current = generateE2EEKeyPair().catch(() => null);
    }
    return keyPairPromiseRef.current;
  }, []);

  const logHistory = useCallback((entry: Omit<HistoryEntry, 'id' | 'timestamp' | 'createdAt'>) => {
    const full: HistoryEntry = {
      ...entry,
      id: generateId('hist'),
      timestamp: nowTimeLabel(),
      createdAt: Date.now(),
    };
    const next = appendHistoryAndAnalytics(full);
    setHistory(next.history);
    setAnalytics(next.analytics);
  }, []);

  const updateSettings = useCallback(<K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      saveSettings(next);
      return next;
    });
  }, []);

  const resetIceServers = useCallback(() => {
    updateSettings('iceServers', [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ]);
    showToast('ICE servers reset to default STUN list');
  }, [updateSettings, showToast]);

  // Apply theme to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', settings.theme === 'light' ? '#eef2f7' : '#05080f');
    }
  }, [settings.theme]);

  // Live LAN Mesh Radar presence when local server signaling is available
  useEffect(() => {
    if (!localServerInfo.available && !settings.localSignalingUrl.trim()) {
      setNearbyPeers([]);
      return;
    }
    if (settings.transportMode === 'peerjs' || settings.transportMode === 'offline-sdp') {
      return;
    }
    const wsUrl = deriveWsUrl(settings.localSignalingUrl);
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const deviceKind = /iPad|Tablet/i.test(ua)
      ? 'tablet'
      : /iPhone|Android|Mobile/i.test(ua)
        ? 'phone'
        : 'desktop';

    const handle = startPresenceChannel({
      wsUrl,
      nickname: settings.nickname,
      deviceKind,
      roomPin: senderPin,
      onNearbyPeers: (list) => setNearbyPeers(list),
    });
    presenceRef.current = handle;
    return () => {
      handle.destroy();
      presenceRef.current = null;
    };
  }, [localServerInfo.available, settings.localSignalingUrl, settings.transportMode]);

  useEffect(() => {
    presenceRef.current?.update(settings.nickname, senderPin);
  }, [settings.nickname, senderPin]);

  // Smooth 400ms live throughput waveform sampler
  useEffect(() => {
    const timer = window.setInterval(() => {
      let sum = 0;
      sessionsRef.current.forEach((s) => {
        if (s.state === 'transferring' && s.progress?.speed) {
          sum += s.progress.speed;
        }
      });
      setActiveSpeed(sum);
      setSpeedHistory((prev) => {
        const last = prev[prev.length - 1] || 0;
        if (sum === 0 && last === 0 && prev.every((v) => v === 0)) return prev;
        return [...prev.slice(1), sum];
      });
    }, 400);
    return () => window.clearInterval(timer);
  }, []);

  // Probe local hotspot signaling server & network listeners
  useEffect(() => {
    probeLocalServer().then((info) => {
      setLocalServerInfo(info);
    });
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const ensureE2EESession = useCallback(async (session: PeerSession) => {
    const s = settingsRef.current;
    if (!s.e2ee || !session.remoteE2eeEnabled || !session.remotePublicKeyJwk || !isWebCryptoAvailable()) {
      session.e2eeActive = false;
      session.e2eeKey = undefined;
      session.safetyCode = 'DTLS';
      syncPeersState();
      return;
    }
    try {
      const kp = await getKeyPair();
      if (!kp) {
        session.e2eeActive = false;
        return;
      }
      const derived = await deriveE2EESession(kp.privateKey, session.remotePublicKeyJwk, s.e2eePassphrase);
      session.e2eeActive = true;
      session.e2eeKey = derived.key;
      session.safetyCode = derived.safetyCode;
      syncPeersState();
    } catch (err) {
      console.warn('E2EE key derivation warning:', err);
      session.e2eeActive = false;
      session.safetyCode = 'DTLS';
      syncPeersState();
    }
  }, [getKeyPair, syncPeersState]);

  const sendHello = useCallback(async (session: PeerSession) => {
    const s = settingsRef.current;
    let publicKeyJwk: JsonWebKey | undefined;
    if (s.e2ee && isWebCryptoAvailable()) {
      const kp = await getKeyPair();
      publicKeyJwk = kp?.publicKeyJwk;
    }
    const msg: ControlMessage = {
      type: 'HELLO',
      nickname: s.nickname.trim() || 'AirShare Device',
      publicKeyJwk,
      e2eeEnabled: s.e2ee && isWebCryptoAvailable(),
      compressionEnabled: s.compression,
      protocolVersion: 2,
    };
    session.channel.send(msg);
  }, [getKeyPair]);

  const openDiskWriter = useCallback(async (relativePath: string, name: string): Promise<FileSystemWritableFileStream | null> => {
    if (!saveDirHandleRef.current) return null;
    try {
      const segments = sanitizeRelativePath(relativePath, name).split('/');
      let dir = saveDirHandleRef.current;
      for (let i = 0; i < segments.length - 1; i++) {
        dir = await dir.getDirectoryHandle(segments[i], { create: true });
      }
      const fileName = segments[segments.length - 1] || name;
      const fileHandle = await dir.getFileHandle(fileName, { create: true });
      return await fileHandle.createWritable();
    } catch (err) {
      console.warn('Disk stream open fallback to memory:', err);
      return null;
    }
  }, []);

  const startSendingToPeer = useCallback(async (session: PeerSession) => {
    const files = [...queueRef.current];
    if (files.length === 0) {
      showToast('No files in queue to send.');
      return;
    }
    session.cancelled = false;
    session.paused = false;
    session.state = 'transferring';
    session.speedTracker.reset();
    syncPeersState();

    const s = settingsRef.current;
    playAudioTone('start', s.sound);

    const totalBatchSize = files.reduce((acc, f) => acc + f.size, 0);
    let totalSentBytes = 0;
    let totalSavedBytes = 0;
    let lastUiUpdate = 0;
    const batchStartTime = Date.now();

    for (let i = 0; i < files.length; i++) {
      if (session.cancelled || !session.channel.open) break;

      const qf = files[i];
      const requestedResume = session.resumeMap[qf.id] || 0;
      const startOffset =
        requestedResume > 0 && requestedResume < qf.size ? requestedResume : 0;

      const hashMode: 'sha256' | 'tree-sha256' =
        qf.size <= STANDARD_SHA256_LIMIT ? 'sha256' : 'tree-sha256';
      const hasher = new IntegrityHasher(hashMode);

      const meta: ControlMessage = {
        type: 'METADATA',
        fileId: qf.id,
        fileIndex: i,
        totalFiles: files.length,
        name: qf.name,
        relativePath: qf.relativePath,
        size: qf.size,
        mime: qf.type,
        lastModified: qf.lastModified,
        resumeOffset: startOffset,
        totalBatchSize,
        hashMode,
        expectedChunkSize: CHUNK_SIZE,
      };
      session.channel.send(meta);

      // If resuming, hash the already-received prefix so final SHA-256 still matches cleanly
      if (startOffset > 0) {
        let hashOffset = 0;
        while (hashOffset < startOffset && !session.cancelled) {
          const end = Math.min(startOffset, hashOffset + CHUNK_SIZE);
          const buf = await readSliceAsArrayBuffer(qf.file.slice(hashOffset, end));
          await hasher.update(new Uint8Array(buf));
          hashOffset = end;
        }
        totalSentBytes += startOffset;
      }

      const fileStartTime = Date.now();
      let fileOffset = startOffset;
      let fileSentBytes = startOffset;
      let fileSavedBytes = 0;
      const useCompression =
        session.compressionActive && shouldAttemptCompression(qf.name, qf.type, qf.size);

      while (fileOffset < qf.size) {
        if (session.cancelled || !session.channel.open) break;

        if (session.paused) {
          session.state = 'paused';
          syncPeersState();
          while (session.paused && !session.cancelled && session.channel.open) {
            await new Promise((r) => window.setTimeout(r, 120));
          }
          if (session.cancelled || !session.channel.open) break;
          session.state = 'transferring';
          session.speedTracker.reset();
          syncPeersState();
        }

        await waitForDataChannelDrain(
          session.channel.getDataChannel(),
          HIGH_WATER_MARK,
          LOW_WATER_MARK,
          () => session.cancelled || !session.channel.open
        );
        if (session.cancelled || !session.channel.open) break;

        const sliceEnd = Math.min(qf.size, fileOffset + CHUNK_SIZE);
        const rawBuf = await readSliceAsArrayBuffer(qf.file.slice(fileOffset, sliceEnd));
        const rawBytes = new Uint8Array(rawBuf);

        await hasher.update(rawBytes);

        let payload = rawBytes;
        let isCompressed = false;
        if (useCompression) {
          const compressed = await compressChunk(rawBytes);
          payload = compressed.data;
          isCompressed = compressed.compressed;
          fileSavedBytes += compressed.savedBytes;
          totalSavedBytes += compressed.savedBytes;
        }

        let isEncrypted = false;
        const flags = (isCompressed ? 0x01 : 0) | (session.e2eeActive && session.e2eeKey ? 0x02 : 0);
        if (session.e2eeActive && session.e2eeKey) {
          const aad = buildChunkAad(i, fileOffset, flags);
          payload = await encryptBytes(session.e2eeKey, payload, aad);
          isEncrypted = true;
        }

        const frame = encodeChunkFrame({
          fileIndex: i,
          offset: fileOffset,
          originalLength: rawBytes.byteLength,
          compressed: isCompressed,
          encrypted: isEncrypted,
          payload,
        });

        session.channel.send(frame);

        fileOffset = sliceEnd;
        fileSentBytes += rawBytes.byteLength;
        totalSentBytes += rawBytes.byteLength;
        const liveSpeed = session.speedTracker.record(rawBytes.byteLength);

        const now = Date.now();
        if (now - lastUiUpdate > 85 || fileOffset >= qf.size) {
          lastUiUpdate = now;
          const remaining = Math.max(0, totalBatchSize - totalSentBytes);
          const eta = liveSpeed > 0 ? remaining / liveSpeed : Infinity;
          session.progress = {
            fileIndex: i,
            totalFiles: files.length,
            fileName: qf.relativePath,
            fileBytes: fileSentBytes,
            fileSize: qf.size,
            totalBytes: totalSentBytes,
            totalSize: totalBatchSize,
            speed: liveSpeed,
            eta,
            savedBytes: totalSavedBytes,
            status: `Sending ${i + 1} of ${files.length}`,
          };
          syncPeersState();
        }
      }

      if (!session.cancelled && session.channel.open) {
        const sha256 = await hasher.digestHex();
        const fileEndMsg: ControlMessage = {
          type: 'FILE_END',
          fileId: qf.id,
          fileIndex: i,
          sha256,
          hashMode,
          compressedSavedBytes: fileSavedBytes,
          originalSize: qf.size,
        };
        session.channel.send(fileEndMsg);

        const fileElapsedSec = Math.max(0.05, (Date.now() - fileStartTime) / 1000);
        const avgSpeed = (qf.size - startOffset) / fileElapsedSec;
        logHistory({
          direction: 'sent',
          filename: qf.name,
          relativePath: qf.relativePath,
          size: qf.size,
          status: 'Completed',
          speed: avgSpeed,
          compressedSavedBytes: fileSavedBytes,
          peerName: session.nickname,
        });
      }
    }

    if (!session.cancelled && session.channel.open) {
      const elapsedSec = Math.max(0.05, (Date.now() - batchStartTime) / 1000);
      const batchEndMsg: ControlMessage = {
        type: 'BATCH_END',
        totalFiles: files.length,
        totalSize: totalBatchSize,
        totalSavedBytes,
      };
      session.channel.send(batchEndMsg);
      session.state = 'completed';
      session.progress = {
        fileIndex: Math.max(0, files.length - 1),
        totalFiles: files.length,
        fileName: `${files.length} file(s)`,
        fileBytes: totalBatchSize,
        fileSize: totalBatchSize,
        totalBytes: totalBatchSize,
        totalSize: totalBatchSize,
        speed: totalSentBytes / elapsedSec,
        eta: 0,
        savedBytes: totalSavedBytes,
        status: 'Completed',
      };
      syncPeersState();
      playAudioTone('success', settingsRef.current.sound);
      triggerHaptic(settingsRef.current.vibrate, [120, 60, 120]);
      showToast(`Sent ${files.length} file(s) to ${session.nickname}`);
    } else {
      session.state = session.cancelled ? 'idle' : 'disconnected';
      syncPeersState();
    }
  }, [logHistory, showToast, syncPeersState]);

  const handleControlMessage = useCallback(async (session: PeerSession, msg: ControlMessage) => {
    const s = settingsRef.current;

    switch (msg.type) {
      case 'HELLO': {
        session.nickname = msg.nickname || session.nickname;
        session.helloReceived = true;
        session.remoteE2eeEnabled = !!msg.e2eeEnabled;
        session.remoteCompressionEnabled = !!msg.compressionEnabled;
        session.remotePublicKeyJwk = msg.publicKeyJwk;
        session.compressionActive = s.compression && !!msg.compressionEnabled;
        await ensureE2EESession(session);
        syncPeersState();

        // Receiver waits briefly for HELLO exchange before sending REQUEST_TRANSFER
        if (session.role === 'receiver' && session.state === 'idle') {
          const resumeMap: Record<string, number> = {};
          resumeMapRef.current.forEach((entry, fileId) => {
            if (entry.receivedBytes > 0 && entry.receivedBytes < entry.size) {
              resumeMap[fileId] = entry.receivedBytes;
            }
          });
          session.channel.send({
            type: 'REQUEST_TRANSFER',
            nickname: s.nickname,
            e2eeEnabled: s.e2ee,
            compressionEnabled: s.compression,
            resumeMap,
          } satisfies ControlMessage);
          session.state = 'awaiting-approval';
          syncPeersState();
        }
        break;
      }

      case 'REQUEST_TRANSFER': {
        if (session.role !== 'sender') return;
        session.nickname = msg.nickname || session.nickname;
        session.resumeMap = msg.resumeMap || {};
        session.compressionActive = s.compression && !!msg.compressionEnabled;

        if (queueRef.current.length === 0) {
          // Chat-only pairing! Auto-accept cleanly with 0 files message
          session.state = 'idle';
          syncPeersState();
          showToast(`${session.nickname} connected for chat/clipboard!`);
          playAudioTone('alert', s.sound);
          return;
        }

        const totalSize = queueRef.current.reduce((acc, f) => acc + f.size, 0);
        let resumeHint: PendingTransferRequest['resumeHint'];
        const firstMatch = queueRef.current.find((f) => (session.resumeMap[f.id] || 0) > 0);
        if (firstMatch) {
          resumeHint = { fileId: firstMatch.id, receivedBytes: session.resumeMap[firstMatch.id] };
        }

        session.state = 'awaiting-approval';
        syncPeersState();

        setPendingRequests((prev) => {
          if (prev.some((r) => r.peerId === session.peerId)) return prev;
          return [
            ...prev,
            {
              peerId: session.peerId,
              nickname: session.nickname,
              fileCount: queueRef.current.length,
              totalSize,
              previewName: queueRef.current[0]?.name || 'File',
              e2eeRequested: !!msg.e2eeEnabled,
              safetyCode: session.safetyCode,
              resumeHint,
            },
          ];
        });
        playAudioTone('alert', s.sound);
        triggerHaptic(s.vibrate, [100, 50, 100]);
        break;
      }

      case 'ACCEPT_TRANSFER': {
        session.nickname = msg.nickname || session.nickname;
        session.compressionActive = s.compression && !!msg.compressionEnabled;
        session.state = 'transferring';
        session.rxBatchReceivedBytes = 0;
        session.rxBatchSavedBytes = 0;
        session.rxBatchStartTime = Date.now();
        session.rxBatchFilesCount = msg.totalFiles;
        session.speedTracker.reset();
        syncPeersState();
        playAudioTone('start', s.sound);
        break;
      }

      case 'DECLINE_TRANSFER': {
        session.state = 'declined';
        syncPeersState();
        showToast(msg.reason || 'Transfer declined by sender.');
        playAudioTone('error', s.sound);
        session.channel.close();
        break;
      }

      case 'PAUSE': {
        session.paused = true;
        session.state = 'paused';
        syncPeersState();
        break;
      }

      case 'RESUME': {
        session.paused = false;
        session.state = 'transferring';
        session.speedTracker.reset();
        syncPeersState();
        break;
      }

      case 'CANCEL': {
        session.cancelled = true;
        if (session.currentRxFile?.diskWriter) {
          await session.currentRxFile.diskWriter.abort().catch(() => {});
          session.currentRxFile.diskWriter = null;
        }
        session.state = 'idle';
        syncPeersState();
        showToast(`Transfer cancelled by ${session.nickname}`);
        break;
      }

      case 'METADATA': {
        const resumeEntry = resumeMapRef.current.get(msg.fileId);
        const canResume =
          !saveDirHandleRef.current &&
          msg.resumeOffset > 0 &&
          resumeEntry &&
          resumeEntry.receivedBytes === msg.resumeOffset;

        const hasher = new IntegrityHasher(msg.hashMode || 'sha256');
        let chunks: ArrayBuffer[] = [];
        let receivedBytes = 0;
        let savedBytes = 0;
        let diskWriter: FileSystemWritableFileStream | null = null;

        if (canResume && resumeEntry) {
          chunks = [...resumeEntry.chunks];
          receivedBytes = resumeEntry.receivedBytes;
          savedBytes = resumeEntry.savedBytes;
          for (const c of chunks) {
            await hasher.update(new Uint8Array(c));
          }
          showToast(`Resuming ${msg.name} from ${Math.round((receivedBytes / msg.size) * 100)}%`);
        } else if (saveDirHandleRef.current || s.streamToDisk) {
          if (saveDirHandleRef.current) {
            diskWriter = await openDiskWriter(msg.relativePath, msg.name);
          }
        }

        session.currentRxFile = {
          fileId: msg.fileId,
          fileIndex: msg.fileIndex,
          totalFiles: msg.totalFiles,
          name: msg.name,
          relativePath: sanitizeRelativePath(msg.relativePath, msg.name),
          size: msg.size,
          mime: msg.mime || 'application/octet-stream',
          hashMode: msg.hashMode || 'sha256',
          totalBatchSize: msg.totalBatchSize || msg.size,
          receivedBytes,
          savedBytes,
          chunks,
          diskWriter,
          hasher,
        };

        session.state = 'transferring';
        session.progress = {
          fileIndex: msg.fileIndex,
          totalFiles: msg.totalFiles,
          fileName: msg.relativePath || msg.name,
          fileBytes: receivedBytes,
          fileSize: msg.size,
          totalBytes: session.rxBatchReceivedBytes + receivedBytes,
          totalSize: msg.totalBatchSize || msg.size,
          speed: session.speedTracker.current,
          eta: Infinity,
          savedBytes: session.rxBatchSavedBytes,
          status: `Receiving ${msg.fileIndex + 1} of ${msg.totalFiles}`,
        };
        syncPeersState();
        break;
      }

      case 'FILE_END': {
        const rx = session.currentRxFile;
        if (!rx) return;

        let blob: Blob | undefined;
        let savedToDisk = false;

        if (rx.diskWriter) {
          await rx.diskWriter.close();
          rx.diskWriter = null;
          savedToDisk = true;
        } else {
          blob = new Blob(rx.chunks, { type: rx.mime });
        }

        const localHash = await rx.hasher.digestHex();
        const verified =
          msg.sha256 && localHash ? msg.sha256.toLowerCase() === localHash.toLowerCase() : null;

        // Clear completed resume cache entry
        if (resumeMapRef.current.has(rx.fileId)) {
          resumeMapRef.current.delete(rx.fileId);
          syncResumeState();
        }

        const record: ReceivedFileRecord = {
          id: generateId('rx'),
          name: rx.name,
          relativePath: rx.relativePath,
          size: rx.size,
          type: rx.mime,
          blob,
          savedToDisk,
          compressedSavedBytes: msg.compressedSavedBytes || rx.savedBytes,
          sha256: localHash || msg.sha256 || '',
          verified,
          receivedAt: Date.now(),
          senderName: session.nickname,
        };

        setReceivedFiles((prev) => [record, ...prev]);

        if (!savedToDisk && blob && s.autodownload) {
          triggerDownload(blob, rx.name);
        }

        const elapsedSec = Math.max(0.05, (Date.now() - session.rxBatchStartTime) / 1000);
        const avgSpeed = (session.rxBatchReceivedBytes || rx.size) / elapsedSec;

        logHistory({
          direction: 'received',
          filename: rx.name,
          relativePath: rx.relativePath,
          size: rx.size,
          status: verified === false ? 'Failed' : verified ? 'Verified' : 'Completed',
          speed: avgSpeed,
          compressedSavedBytes: record.compressedSavedBytes,
          verified,
          peerName: session.nickname,
        });

        if (verified === false) {
          showToast(`Integrity check mismatch for ${rx.name}!`);
        }

        session.rxBatchSavedBytes += record.compressedSavedBytes;
        session.currentRxFile = undefined;
        break;
      }

      case 'BATCH_END': {
        session.state = 'completed';
        const elapsedSec = Math.max(0.05, (Date.now() - session.rxBatchStartTime) / 1000);
        const avgSpeed = session.rxBatchReceivedBytes / elapsedSec;
        session.progress = {
          fileIndex: Math.max(0, msg.totalFiles - 1),
          totalFiles: msg.totalFiles,
          fileName: `${msg.totalFiles} file(s)`,
          fileBytes: msg.totalSize,
          fileSize: msg.totalSize,
          totalBytes: session.rxBatchReceivedBytes,
          totalSize: msg.totalSize,
          speed: avgSpeed,
          eta: 0,
          savedBytes: msg.totalSavedBytes || session.rxBatchSavedBytes,
          status: 'Completed',
        };
        syncPeersState();
        playAudioTone('success', s.sound);
        triggerHaptic(s.vibrate, [120, 60, 120]);
        showToast(`Received ${msg.totalFiles} file(s) from ${session.nickname}`);
        break;
      }

      case 'TEXT_SHARE': {
        let text = msg.text;
        let imageDataUrl = msg.imageDataUrl;
        let wasEncrypted = false;

        if (msg.encryptedPayload && session.e2eeKey) {
          try {
            const decryptedJson = await decryptString(session.e2eeKey, msg.encryptedPayload);
            const inner = JSON.parse(decryptedJson) as { text?: string; imageDataUrl?: string };
            text = inner.text;
            imageDataUrl = inner.imageDataUrl;
            wasEncrypted = true;
          } catch {
            text = '[Unable to decrypt message — check E2EE passphrase]';
          }
        }

        const chatMsg: ChatMessage = {
          id: msg.id || generateId('msg'),
          direction: 'received',
          senderName: msg.senderName || session.nickname,
          text,
          imageDataUrl,
          imageName: msg.imageName,
          imageMime: msg.imageMime,
          encrypted: wasEncrypted,
          timestamp: nowTimeLabel(),
          createdAt: msg.createdAt || Date.now(),
        };
        setMessages((prev) => [...prev, chatMsg]);
        playAudioTone('alert', s.sound);
        triggerHaptic(s.vibrate, [80, 40, 80]);
        showToast(`Message from ${chatMsg.senderName}`);
        break;
      }
    }
  }, [ensureE2EESession, logHistory, openDiskWriter, showToast, syncPeersState, syncResumeState]);

  const handleBinaryChunk = useCallback(async (session: PeerSession, rawData: ArrayBuffer | Uint8Array | Blob) => {
    const rx = session.currentRxFile;
    if (!rx) return;

    const bytes = rawData instanceof Blob ? new Uint8Array(await rawData.arrayBuffer()) : rawData;
    let plainBytes: Uint8Array;
    let compressedSavedDelta = 0;

    if (isChunkFrame(bytes)) {
      const frame = decodeChunkFrame(bytes);
      let data = frame.payload;
      if (frame.encrypted) {
        if (!session.e2eeKey) {
          throw new Error('Received encrypted chunk without active E2EE key.');
        }
        const aad = buildChunkAad(frame.fileIndex, frame.offset, frame.flags);
        data = await decryptBytes(session.e2eeKey, data, aad);
      }
      if (frame.compressed) {
        const compressedLen = data.byteLength;
        const decompressed = await decompressChunk(data);
        compressedSavedDelta = Math.max(0, decompressed.byteLength - compressedLen);
        data = decompressed;
      }
      plainBytes = data;
    } else {
      plainBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    }

    await rx.hasher.update(plainBytes);

    if (rx.diskWriter) {
      await rx.diskWriter.write(plainBytes as BufferSource);
    } else {
      const copy = plainBytes.slice().buffer;
      rx.chunks.push(copy);
      rx.receivedBytes += plainBytes.byteLength;
      rx.savedBytes += compressedSavedDelta;
      // Keep resumable copy in memory for quick resume on transient drops (cap at 512MB)
      if (rx.receivedBytes < 512 * 1024 * 1024) {
        resumeMapRef.current.set(rx.fileId, {
          fileId: rx.fileId,
          fileName: rx.name,
          size: rx.size,
          receivedBytes: rx.receivedBytes,
          chunks: rx.chunks,
          savedBytes: rx.savedBytes,
          updatedAt: Date.now(),
        });
      }
    }

    if (rx.diskWriter) {
      rx.receivedBytes += plainBytes.byteLength;
      rx.savedBytes += compressedSavedDelta;
    }

    session.rxBatchReceivedBytes += plainBytes.byteLength;
    const liveSpeed = session.speedTracker.record(plainBytes.byteLength);

    const remaining = Math.max(0, rx.totalBatchSize - session.rxBatchReceivedBytes);
    const eta = liveSpeed > 0 ? remaining / liveSpeed : Infinity;

    session.progress = {
      fileIndex: rx.fileIndex,
      totalFiles: rx.totalFiles,
      fileName: rx.relativePath,
      fileBytes: rx.receivedBytes,
      fileSize: rx.size,
      totalBytes: session.rxBatchReceivedBytes,
      totalSize: rx.totalBatchSize,
      speed: liveSpeed,
      eta,
      savedBytes: session.rxBatchSavedBytes + rx.savedBytes,
      status: `Receiving ${rx.fileIndex + 1} of ${rx.totalFiles}`,
    };
    syncPeersState();
  }, [syncPeersState]);

  const attachChannelSession = useCallback(
    (channel: PeerChannel, role: 'sender' | 'receiver') => {
      // Respect single-receiver mode when roomMode is OFF
      if (role === 'sender' && !settingsRef.current.roomMode) {
        const hasExisting = Array.from(sessionsRef.current.values()).some(
          (s) => s.role === 'sender' && s.channel.open
        );
        if (hasExisting) {
          channel.onOpen = () => {
            channel.send({
              type: 'DECLINE_TRANSFER',
              reason: 'Sender is busy in single-device mode.',
            } satisfies ControlMessage);
            window.setTimeout(() => channel.close(), 200);
          };
          return;
        }
      }

      const session: PeerSession = {
        peerId: channel.peerId,
        channel,
        role,
        nickname: role === 'sender' ? 'Receiving Device' : 'Sending Device',
        transport: channel.transport,
        connectedAt: Date.now(),
        state: 'idle',
        helloReceived: false,
        remoteE2eeEnabled: false,
        remoteCompressionEnabled: false,
        e2eeActive: false,
        safetyCode: 'DTLS',
        compressionActive: false,
        paused: false,
        cancelled: false,
        resumeMap: {},
        rxQueue: Promise.resolve(),
        speedTracker: new RollingSpeedTracker(2000),
        rxBatchReceivedBytes: 0,
        rxBatchSavedBytes: 0,
        rxBatchStartTime: Date.now(),
        rxBatchFilesCount: 0,
      };

      sessionsRef.current.set(channel.peerId, session);
      syncPeersState();

      channel.onOpen = () => {
        void sendHello(session);
      };

      channel.onData = (data: unknown) => {
        session.rxQueue = session.rxQueue
          .then(async () => {
            if (isChunkFrame(data) || data instanceof ArrayBuffer || data instanceof Uint8Array || data instanceof Blob) {
              await handleBinaryChunk(session, data as ArrayBuffer | Uint8Array | Blob);
            } else if (data && typeof data === 'object' && 'type' in data) {
              await handleControlMessage(session, data as ControlMessage);
            }
          })
          .catch((err) => {
            console.warn('Incoming frame processing error:', err);
            showToast(err instanceof Error ? err.message : 'Transfer frame error');
          });
      };

      channel.onClose = () => {
        session.cancelled = true;
        if (session.currentRxFile?.diskWriter) {
          session.currentRxFile.diskWriter.abort().catch(() => {});
          session.currentRxFile.diskWriter = null;
        }
        if (session.currentRxFile && session.currentRxFile.receivedBytes > 0 && session.currentRxFile.receivedBytes < session.currentRxFile.size) {
          syncResumeState();
          showToast(`Disconnected mid-transfer (${Math.round((session.currentRxFile.receivedBytes / session.currentRxFile.size) * 100)}% saved for resume).`);
        }
        setPendingRequests((prev) => prev.filter((r) => r.peerId !== session.peerId));
        sessionsRef.current.delete(session.peerId);
        syncPeersState();
      };

      channel.onError = (err) => {
        showToast(err.message || 'Peer connection error');
      };

      // If channel is already open (e.g., offline SDP data channel)
      if (channel.open) {
        void sendHello(session);
      }
    },
    [handleBinaryChunk, handleControlMessage, sendHello, showToast, syncPeersState, syncResumeState]
  );

  const stopHostRoom = useCallback(() => {
    if (hostHandleRef.current) {
      hostHandleRef.current.destroy();
      hostHandleRef.current = null;
    }
    setSenderPin(null);
    setRoomStatus('idle');
    setRoomError(null);
  }, []);

  const startHostRoom = useCallback(() => {
    const mode = resolveTransport(
      settingsRef.current.transportMode,
      localServerRef.current.available,
      settingsRef.current.localSignalingUrl
    );
    if (mode === 'offline-sdp') {
      showToast('Use "Offline QR Pairing" on the Send or Hotspot tab in Manual SDP mode.');
      return;
    }

    stopHostRoom();
    setRoomStatus('starting');
    setRoomError(null);
    const pin = generatePIN();

    const onReady = (readyPin: string) => {
      setSenderPin(readyPin);
      setRoomStatus('ready');
      setRoomError(null);
    };
    const onPinTaken = () => {
      window.setTimeout(() => startHostRoom(), 50);
    };
    const onError = (err: string) => {
      setRoomStatus('error');
      setRoomError(err);
      showToast(err);
    };

    if (mode === 'local-ws') {
      const wsUrl = deriveWsUrl(settingsRef.current.localSignalingUrl);
      hostHandleRef.current = startLocalWsHost({
        pin,
        wsUrl,
        iceServers: settingsRef.current.iceServers,
        onReady,
        onPinTaken,
        onConnection: (ch) => attachChannelSession(ch, 'sender'),
        onError,
      });
    } else {
      hostHandleRef.current = startPeerJsHost({
        pin,
        iceServers: settingsRef.current.iceServers,
        onReady,
        onPinTaken,
        onConnection: (ch) => attachChannelSession(ch, 'sender'),
        onStatus: () => setRoomStatus('starting'),
        onError,
      });
    }
  }, [attachChannelSession, showToast, stopHostRoom]);

  const addQueuedFiles = useCallback(
    (items: QueuedFile[]) => {
      if (items.length === 0) return;
      setQueue((prev) => {
        const seen = new Set(prev.map((q) => q.id));
        const uniqueNew = items.filter((i) => !seen.has(i.id));
        return [...prev, ...uniqueNew];
      });
      if (!hostHandleRef.current && activeTransport !== 'offline-sdp') {
        startHostRoom();
      }
      showToast(`Added ${items.length} file${items.length === 1 ? '' : 's'} to queue`);
    },
    [activeTransport, showToast, startHostRoom]
  );

  const addFiles = useCallback(
    (files: File[]) => {
      addQueuedFiles(filesToQueuedFiles(files));
    },
    [addQueuedFiles]
  );

  const removeFile = useCallback((index: number) => {
    setQueue((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const clearQueue = useCallback(() => {
    setQueue([]);
    if (!settingsRef.current.keepRoomOpen) {
      stopHostRoom();
    }
  }, [stopHostRoom]);

  const acceptRequest = useCallback(
    (peerId: string) => {
      const session = sessionsRef.current.get(peerId);
      setPendingRequests((prev) => prev.filter((r) => r.peerId !== peerId));
      if (!session || !session.channel.open) {
        showToast('Peer disconnected before transfer started.');
        return;
      }
      const totalSize = queueRef.current.reduce((acc, f) => acc + f.size, 0);
      session.channel.send({
        type: 'ACCEPT_TRANSFER',
        nickname: settingsRef.current.nickname,
        totalFiles: queueRef.current.length,
        totalSize,
        e2eeEnabled: session.e2eeActive,
        compressionEnabled: session.compressionActive,
      } satisfies ControlMessage);
      void startSendingToPeer(session);
    },
    [showToast, startSendingToPeer]
  );

  const declineRequest = useCallback(
    (peerId: string) => {
      const session = sessionsRef.current.get(peerId);
      setPendingRequests((prev) => prev.filter((r) => r.peerId !== peerId));
      if (session && session.channel.open) {
        session.channel.send({ type: 'DECLINE_TRANSFER' } satisfies ControlMessage);
        window.setTimeout(() => session.channel.close(), 150);
      }
    },
    []
  );

  const togglePausePeer = useCallback(
    (peerId: string) => {
      const session = sessionsRef.current.get(peerId);
      if (!session) return;
      session.paused = !session.paused;
      session.state = session.paused ? 'paused' : 'transferring';
      session.channel.send({ type: session.paused ? 'PAUSE' : 'RESUME' } satisfies ControlMessage);
      syncPeersState();
    },
    [syncPeersState]
  );

  const cancelPeer = useCallback(
    (peerId: string) => {
      const session = sessionsRef.current.get(peerId);
      if (!session) return;
      session.cancelled = true;
      session.paused = false;
      session.channel.send({ type: 'CANCEL' } satisfies ControlMessage);
      session.state = 'idle';
      syncPeersState();
      showToast('Transfer cancelled.');
    },
    [showToast, syncPeersState]
  );

  const disconnectPeer = useCallback(
    (peerId: string) => {
      const session = sessionsRef.current.get(peerId);
      if (!session) return;
      session.cancelled = true;
      session.paused = false;
      session.channel.close();
      sessionsRef.current.delete(peerId);
      setPendingRequests((prev) => prev.filter((r) => r.peerId !== peerId));
      syncPeersState();
    },
    [syncPeersState]
  );

  const connectByPin = useCallback(
    (pin: string, resume = false) => {
      const cleanPin = pin.replace(/\D/g, '').slice(0, 5);
      if (cleanPin.length !== 5) {
        showToast('Please enter a valid 5-digit PIN.');
        return;
      }
      if (clientHandleRef.current) {
        clientHandleRef.current.destroy();
        clientHandleRef.current = null;
      }
      setLastSenderPin(cleanPin);

      const mode = resolveTransport(
        settingsRef.current.transportMode,
        localServerRef.current.available,
        settingsRef.current.localSignalingUrl
      );

      if (!resume) {
        resumeMapRef.current.clear();
        syncResumeState();
      }

      if (mode === 'offline-sdp') {
        showToast('Offline Manual SDP mode uses QR/code pairing instead of PINs.');
        return;
      }

      showToast(`Connecting to ${cleanPin}...`);
      const onChannel = (ch: PeerChannel) => {
        attachChannelSession(ch, 'receiver');
      };
      const onError = (err: string) => {
        showToast(err);
        playAudioTone('error', settingsRef.current.sound);
      };

      if (mode === 'local-ws') {
        const wsUrl = deriveWsUrl(settingsRef.current.localSignalingUrl);
        clientHandleRef.current = connectLocalWsClient({
          pin: cleanPin,
          wsUrl,
          iceServers: settingsRef.current.iceServers,
          onChannel,
          onError,
        });
      } else {
        clientHandleRef.current = connectPeerJsClient({
          pin: cleanPin,
          iceServers: settingsRef.current.iceServers,
          onChannel,
          onError,
        });
      }
    },
    [attachChannelSession, showToast, syncResumeState]
  );

  const downloadReceivedFile = useCallback((record: ReceivedFileRecord) => {
    if (!record.blob) {
      showToast('File was streamed directly to your selected folder.');
      return;
    }
    triggerDownload(record.blob, record.name);
    showToast(`Downloading ${record.name}`);
  }, [showToast]);

  const downloadAllAsZip = useCallback(async () => {
    const downloadable = receivedFiles.filter((r) => !!r.blob);
    if (downloadable.length === 0) {
      showToast('No in-memory files available to zip.');
      return;
    }
    showToast(`Creating ZIP of ${downloadable.length} file(s)...`);
    try {
      const zipBlob = await createZipFromReceivedFiles(downloadable);
      triggerDownload(zipBlob, `AirShare-Batch-${Date.now()}.zip`);
      showToast('ZIP download started!');
    } catch (err) {
      console.warn('ZIP error:', err);
      showToast('Failed to create ZIP archive.');
    }
  }, [receivedFiles, showToast]);

  const clearReceivedFiles = useCallback(() => {
    setReceivedFiles([]);
  }, []);

  const pickSaveDirectory = useCallback(async () => {
    if (!supportsDirectoryPicker || typeof window.showDirectoryPicker !== 'function') {
      showToast('Direct folder streaming is supported in Chrome/Edge desktop.');
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      saveDirHandleRef.current = handle;
      setSaveDirectoryName(handle.name);
      updateSettings('streamToDisk', true);
      showToast(`Streaming incoming files to "${handle.name}"`);
    } catch {
      // User cancelled picker
    }
  }, [supportsDirectoryPicker, updateSettings, showToast]);

  const clearSaveDirectory = useCallback(() => {
    saveDirHandleRef.current = null;
    setSaveDirectoryName(null);
    updateSettings('streamToDisk', false);
    showToast('Switched back to browser download mode.');
  }, [updateSettings, showToast]);

  const sendChatText = useCallback(
    async (rawText: string): Promise<boolean> => {
      const text = rawText.trim();
      if (!text) return false;
      const openSessions = Array.from(sessionsRef.current.values()).filter((s) => s.channel.open);
      if (openSessions.length === 0) {
        showToast('Connect to a peer first via PIN, QR, or Offline pairing.');
        return false;
      }

      const id = generateId('msg');
      const createdAt = Date.now();
      let anyEncrypted = false;

      for (const session of openSessions) {
        const msg: ControlMessage = {
          type: 'TEXT_SHARE',
          id,
          senderName: settingsRef.current.nickname,
          createdAt,
        };
        if (session.e2eeActive && session.e2eeKey) {
          msg.encryptedPayload = await encryptString(session.e2eeKey, JSON.stringify({ text }));
          anyEncrypted = true;
        } else {
          msg.text = text;
        }
        session.channel.send(msg);
      }

      setMessages((prev) => [
        ...prev,
        {
          id,
          direction: 'sent',
          senderName: settingsRef.current.nickname,
          text,
          encrypted: anyEncrypted,
          timestamp: nowTimeLabel(),
          createdAt,
        },
      ]);
      return true;
    },
    [showToast]
  );

  const sendChatImage = useCallback(
    async (file: File): Promise<boolean> => {
      if (!file.type.startsWith('image/')) {
        showToast('Only images can be pasted into chat.');
        return false;
      }
      if (file.size > MAX_INLINE_IMAGE_BYTES) {
        // Too big for inline chat — queue as normal file transfer!
        addFiles([file]);
        showToast('Image > 2 MB — added to File Queue instead for full-speed transfer!');
        return false;
      }
      const openSessions = Array.from(sessionsRef.current.values()).filter((s) => s.channel.open);
      if (openSessions.length === 0) {
        showToast('Connect to a peer first to share screenshots.');
        return false;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });

      const id = generateId('img');
      const createdAt = Date.now();
      const imageName = file.name || `screenshot-${Date.now()}.png`;
      let anyEncrypted = false;

      for (const session of openSessions) {
        const msg: ControlMessage = {
          type: 'TEXT_SHARE',
          id,
          senderName: settingsRef.current.nickname,
          imageName,
          imageMime: file.type,
          createdAt,
        };
        if (session.e2eeActive && session.e2eeKey) {
          msg.encryptedPayload = await encryptString(
            session.e2eeKey,
            JSON.stringify({ imageDataUrl: dataUrl })
          );
          anyEncrypted = true;
        } else {
          msg.imageDataUrl = dataUrl;
        }
        session.channel.send(msg);
      }

      setMessages((prev) => [
        ...prev,
        {
          id,
          direction: 'sent',
          senderName: settingsRef.current.nickname,
          imageDataUrl: dataUrl,
          imageName,
          imageMime: file.type,
          encrypted: anyEncrypted,
          timestamp: nowTimeLabel(),
          createdAt,
        },
      ]);
      return true;
    },
    [addFiles, showToast]
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  const clearHistory = useCallback(() => {
    clearHistoryAndAnalytics();
    setHistory([]);
    setAnalytics({ totalBytes: 0, totalSavedBytes: 0, peakSpeed: 0, filesCount: 0 });
    showToast('Transfer history & analytics cleared.');
  }, [showToast]);

  // Serverless Offline SDP Pairing
  const resetOfflineSdp = useCallback(() => {
    offlineApplyAnswerRef.current = null;
    if (offlinePcRef.current) {
      // Only close if not connected yet
      if (offlinePcRef.current.connectionState !== 'connected') {
        try {
          offlinePcRef.current.close();
        } catch {
          // Ignore
        }
      }
      offlinePcRef.current = null;
    }
    setOfflineSdp({
      role: 'sender',
      step: 'idle',
      localPayload: '',
      remotePayload: '',
    });
  }, []);

  const startOfflineSender = useCallback(async () => {
    setOfflineSdp({ role: 'sender', step: 'gathering', localPayload: '', remotePayload: '' });
    try {
      const result = await createOfflineOffer(settingsRef.current.iceServers);
      offlinePcRef.current = result.pc;
      offlineApplyAnswerRef.current = result.applyAnswer;
      result.channel.onOpen = () => {
        attachChannelSession(result.channel, 'sender');
        setOfflineSdp((prev) => ({ ...prev, step: 'connected' }));
        showToast('Offline direct P2P link established!');
      };
      setOfflineSdp({
        role: 'sender',
        step: 'offer-ready',
        localPayload: result.payload,
        remotePayload: '',
      });
    } catch (err) {
      setOfflineSdp({
        role: 'sender',
        step: 'error',
        localPayload: '',
        remotePayload: '',
        error: err instanceof Error ? err.message : 'Failed to create offline offer',
      });
    }
  }, [attachChannelSession, showToast]);

  const acceptOfflineOfferText = useCallback(async (offerText: string) => {
    setOfflineSdp({ role: 'receiver', step: 'gathering', localPayload: '', remotePayload: offerText });
    try {
      const result = await acceptOfflineOffer(offerText, settingsRef.current.iceServers);
      offlinePcRef.current = result.pc;
      result.channel.onOpen = () => {
        attachChannelSession(result.channel, 'receiver');
        setOfflineSdp((prev) => ({ ...prev, step: 'connected' }));
        showToast('Offline direct P2P link established!');
      };
      setOfflineSdp({
        role: 'receiver',
        step: 'answer-ready',
        localPayload: result.payload,
        remotePayload: offerText,
      });
    } catch (err) {
      setOfflineSdp({
        role: 'receiver',
        step: 'error',
        localPayload: '',
        remotePayload: offerText,
        error: err instanceof Error ? err.message : 'Invalid offer code',
      });
    }
  }, [attachChannelSession, showToast]);

  const applyOfflineAnswerText = useCallback(async (answerText: string) => {
    if (!offlineApplyAnswerRef.current) {
      showToast('Create an Offer first before applying an Answer.');
      return;
    }
    try {
      await offlineApplyAnswerRef.current(answerText);
      setOfflineSdp((prev) => ({ ...prev, step: 'connected', remotePayload: answerText }));
      showToast('Offline P2P handshake applied — connecting...');
    } catch (err) {
      setOfflineSdp((prev) => ({
        ...prev,
        step: 'error',
        error: err instanceof Error ? err.message : 'Invalid answer code',
      }));
    }
  }, [showToast]);

  const consumePendingShare = useCallback(async (): Promise<{ kind: 'files' | 'text' | 'none'; text?: string }> => {
    const payload = await consumeSharedPayload();
    if (!payload) return { kind: 'none' };
    if (payload.files && payload.files.length > 0) {
      addFiles(payload.files);
      return { kind: 'files' };
    }
    const combinedText = [payload.title, payload.text, payload.url].filter(Boolean).join('\n');
    if (combinedText) {
      return { kind: 'text', text: combinedText };
    }
    return { kind: 'none' };
  }, [addFiles]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      hostHandleRef.current?.destroy();
      clientHandleRef.current?.destroy();
      sessionsRef.current.forEach((s) => s.channel.close());
      wakeLockManager.release();
    };
  }, []);

  return {
    settings,
    updateSettings,
    resetIceServers,
    localServerInfo,
    activeTransport,
    isOnline,
    toastMessage,
    showToast,
    queue,
    addFiles,
    addQueuedFiles,
    removeFile,
    clearQueue,
    senderPin,
    roomStatus,
    roomError,
    startHostRoom,
    stopHostRoom,
    peers,
    nearbyPeers,
    speedHistory,
    activeSpeed,
    pendingRequests,
    acceptRequest,
    declineRequest,
    togglePausePeer,
    cancelPeer,
    disconnectPeer,
    connectByPin,
    receivedFiles,
    downloadReceivedFile,
    downloadAllAsZip,
    clearReceivedFiles,
    saveDirectoryName,
    pickSaveDirectory,
    clearSaveDirectory,
    supportsDirectoryPicker,
    resumableFiles,
    lastSenderPin,
    messages,
    sendChatText,
    sendChatImage,
    clearMessages,
    history,
    analytics,
    clearHistory,
    offlineSdp,
    startOfflineSender,
    acceptOfflineOfferText,
    applyOfflineAnswerText,
    resetOfflineSdp,
    consumePendingShare,
  };
}
