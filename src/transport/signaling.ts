import Peer, { type DataConnection } from 'peerjs';
import type { ActiveTransport, IceServerConfig, LocalServerInfo, TransportMode } from '../types.ts';
import { decodeSdpPayload, encodeSdpPayload, waitForIceGathering } from '../utils/sdp.ts';

export interface PeerChannel {
  peerId: string;
  transport: ActiveTransport;
  readonly open: boolean;
  send(data: unknown): void;
  close(): void;
  getDataChannel(): RTCDataChannel | undefined;
  onOpen: (() => void) | null;
  onData: ((data: unknown) => void) | null;
  onClose: (() => void) | null;
  onError: ((err: Error) => void) | null;
}

class PeerJsChannel implements PeerChannel {
  peerId: string;
  transport: ActiveTransport = 'peerjs';
  onOpen: (() => void) | null = null;
  onData: ((data: unknown) => void) | null = null;
  onClose: (() => void) | null = null;
  onError: ((err: Error) => void) | null = null;
  private conn: DataConnection;

  constructor(conn: DataConnection) {
    this.conn = conn;
    this.peerId = conn.peer;

    conn.on('open', () => {
      if (conn.dataChannel) {
        try {
          conn.dataChannel.binaryType = 'arraybuffer';
        } catch {
          // Ignore
        }
      }
      this.onOpen?.();
    });
    conn.on('data', (d) => {
      if (typeof d === 'string') {
        try {
          this.onData?.(JSON.parse(d));
          return;
        } catch {
          // Fall through as plain string
        }
      }
      this.onData?.(d);
    });
    conn.on('close', () => this.onClose?.());
    conn.on('error', (err) => this.onError?.(err instanceof Error ? err : new Error(String(err))));
  }

  get open(): boolean {
    return this.conn.open;
  }

  send(data: unknown): void {
    if (!this.conn.open) return;
    if (this.conn.serialization === 'raw' || this.conn.serialization === 'none') {
      if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
        this.conn.send(data);
      } else {
        this.conn.send(JSON.stringify(data));
      }
      return;
    }
    this.conn.send(data);
  }

  close(): void {
    try {
      this.conn.close();
    } catch {
      // Ignore close errors
    }
  }

  getDataChannel(): RTCDataChannel | undefined {
    return this.conn.dataChannel;
  }
}

class RawRtcChannel implements PeerChannel {
  peerId: string;
  transport: ActiveTransport;
  onOpen: (() => void) | null = null;
  onData: ((data: unknown) => void) | null = null;
  onClose: (() => void) | null = null;
  onError: ((err: Error) => void) | null = null;
  private pc: RTCPeerConnection;
  private dc: RTCDataChannel | undefined;

  constructor(peerId: string, transport: ActiveTransport, pc: RTCPeerConnection, dc?: RTCDataChannel) {
    this.peerId = peerId;
    this.transport = transport;
    this.pc = pc;
    if (dc) {
      this.attachDataChannel(dc);
    }

    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.onClose?.();
      }
    });
  }

  attachDataChannel(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.addEventListener('open', () => this.onOpen?.());
    dc.addEventListener('close', () => this.onClose?.());
    dc.addEventListener('error', () => this.onError?.(new Error('WebRTC data channel error')));
    dc.addEventListener('message', (event) => {
      if (typeof event.data === 'string') {
        try {
          this.onData?.(JSON.parse(event.data));
        } catch {
          this.onData?.(event.data);
        }
      } else {
        this.onData?.(event.data);
      }
    });
  }

  get open(): boolean {
    return !!this.dc && this.dc.readyState === 'open';
  }

  send(data: unknown): void {
    if (!this.dc || this.dc.readyState !== 'open') return;
    if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
      this.dc.send(data as ArrayBuffer);
    } else {
      this.dc.send(JSON.stringify(data));
    }
  }

  close(): void {
    try {
      this.dc?.close();
    } catch {
      // Ignore
    }
    try {
      this.pc.close();
    } catch {
      // Ignore
    }
  }

  getDataChannel(): RTCDataChannel | undefined {
    return this.dc;
  }
}

export async function probeLocalServer(): Promise<LocalServerInfo> {
  const fallback: LocalServerInfo = {
    available: false,
    port: 3000,
    addresses: [],
    wsPath: '/ws',
    recommendedUrl: '',
  };
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1200);
    const res = await fetch('/api/server-info', { signal: controller.signal, cache: 'no-store' });
    window.clearTimeout(timer);
    if (!res.ok) return fallback;
    const data = (await res.json()) as Partial<LocalServerInfo>;
    if (data.available) {
      return {
        available: true,
        port: Number(data.port) || 3000,
        addresses: Array.isArray(data.addresses) ? data.addresses : [],
        wsPath: data.wsPath || '/ws',
        recommendedUrl: data.recommendedUrl || window.location.origin,
      };
    }
  } catch {
    // Running as static PWA or dev server without server.mjs
  }
  return fallback;
}

export function deriveWsUrl(customUrl?: string): string {
  if (customUrl && customUrl.trim()) {
    const clean = customUrl.trim();
    if (clean.startsWith('ws://') || clean.startsWith('wss://')) return clean;
    if (clean.startsWith('http://')) return `${clean.replace('http://', 'ws://').replace(/\/+$/, '')}/ws`;
    if (clean.startsWith('https://')) return `${clean.replace('https://', 'wss://').replace(/\/+$/, '')}/ws`;
    return `ws://${clean.replace(/\/+$/, '')}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function resolveTransport(
  mode: TransportMode,
  localServerAvailable: boolean,
  customLocalWsUrl: string
): ActiveTransport {
  if (mode === 'offline-sdp') return 'offline-sdp';
  if (mode === 'local-ws') return 'local-ws';
  if (mode === 'peerjs') return 'peerjs';
  // auto: prefer local hotspot signaling if hosted from server.mjs or configured
  if (localServerAvailable || customLocalWsUrl.trim()) return 'local-ws';
  return 'peerjs';
}

export function formatIceServers(iceServers: IceServerConfig[]): RTCIceServer[] {
  const cleaned = iceServers
    .filter((s) => s && (typeof s.urls === 'string' ? s.urls.trim() : s.urls.length > 0))
    .map((s) => {
      const entry: RTCIceServer = { urls: s.urls };
      if (s.username?.trim()) entry.username = s.username.trim();
      if (s.credential?.trim()) entry.credential = s.credential.trim();
      return entry;
    });
  return cleaned.length > 0 ? cleaned : [{ urls: 'stun:stun.l.google.com:19302' }];
}

export interface HostHandle {
  transport: ActiveTransport;
  pin: string;
  destroy(): void;
}

export function startPeerJsHost(params: {
  pin: string;
  iceServers: IceServerConfig[];
  onReady: (pin: string) => void;
  onPinTaken: () => void;
  onConnection: (channel: PeerChannel) => void;
  onStatus?: (text: string) => void;
  onError: (err: string) => void;
}): HostHandle {
  const peerId = `airshare-p2p-${params.pin}`;
  const peer = new Peer(peerId, {
    debug: 1,
    config: {
      iceServers: formatIceServers(params.iceServers),
      iceCandidatePoolSize: 8,
    },
  });

  peer.on('open', () => {
    params.onReady(params.pin);
  });

  peer.on('disconnected', () => {
    params.onStatus?.('Reconnecting...');
    window.setTimeout(() => {
      if (!peer.destroyed && peer.disconnected) {
        try {
          peer.reconnect();
        } catch {
          // Ignore
        }
      }
    }, 1000);
  });

  peer.on('connection', (conn) => {
    const channel = new PeerJsChannel(conn);
    params.onConnection(channel);
  });

  peer.on('error', (err) => {
    const type = (err as { type?: string }).type;
    if (type === 'unavailable-id') {
      peer.destroy();
      params.onPinTaken();
      return;
    }
    params.onError(err.message || 'Signaling error');
  });

  return {
    transport: 'peerjs',
    pin: params.pin,
    destroy: () => {
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
    },
  };
}

export function connectPeerJsClient(params: {
  pin: string;
  iceServers: IceServerConfig[];
  onChannel: (channel: PeerChannel) => void;
  onError: (err: string) => void;
}): { destroy: () => void } {
  const peer = new Peer({
    debug: 1,
    config: {
      iceServers: formatIceServers(params.iceServers),
      iceCandidatePoolSize: 8,
    },
  });

  let destroyed = false;

  peer.on('open', () => {
    if (destroyed) return;
    const conn = peer.connect(`airshare-p2p-${params.pin}`, { reliable: true, serialization: 'raw' });
    const channel = new PeerJsChannel(conn);
    params.onChannel(channel);
  });

  peer.on('error', (err) => {
    const type = (err as { type?: string }).type;
    if (type === 'peer-unavailable') {
      params.onError('PIN not found or sender device is offline.');
    } else {
      params.onError(err.message || 'Peer connection failed.');
    }
  });

  return {
    destroy: () => {
      destroyed = true;
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
    },
  };
}

export function startLocalWsHost(params: {
  pin: string;
  wsUrl: string;
  iceServers: IceServerConfig[];
  onReady: (pin: string) => void;
  onPinTaken: () => void;
  onConnection: (channel: PeerChannel) => void;
  onError: (err: string) => void;
}): HostHandle {
  const ws = new WebSocket(params.wsUrl);
  const peers = new Map<string, { pc: RTCPeerConnection; channel: RawRtcChannel }>();
  let destroyed = false;

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'register', pin: params.pin }));
  });

  ws.addEventListener('message', async (ev) => {
    if (destroyed) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === 'pin-taken') {
      ws.close();
      params.onPinTaken();
      return;
    }

    if (msg.type === 'registered') {
      params.onReady(params.pin);
      return;
    }

    if (msg.type === 'peer-joined' && typeof msg.peerId === 'string') {
      const peerId = msg.peerId;
      const pc = new RTCPeerConnection({ iceServers: formatIceServers(params.iceServers) });
      const channel = new RawRtcChannel(peerId, 'local-ws', pc);
      peers.set(peerId, { pc, channel });

      pc.addEventListener('icecandidate', (e) => {
        if (e.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'signal',
              targetId: peerId,
              payload: { candidate: e.candidate },
            })
          );
        }
      });

      pc.addEventListener('datachannel', (e) => {
        channel.attachDataChannel(e.channel);
        params.onConnection(channel);
      });
      return;
    }

    if (msg.type === 'signal' && typeof msg.fromId === 'string' && msg.payload) {
      const fromId = msg.fromId;
      const payload = msg.payload as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
      const entry = peers.get(fromId);
      if (!entry) return;
      try {
        if (payload.sdp) {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          if (payload.sdp.type === 'offer') {
            const answer = await entry.pc.createAnswer();
            await entry.pc.setLocalDescription(answer);
            ws.send(
              JSON.stringify({
                type: 'signal',
                targetId: fromId,
                payload: { sdp: entry.pc.localDescription },
              })
            );
          }
        } else if (payload.candidate) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        }
      } catch (e) {
        console.warn('Local WS host signal error:', e);
      }
    }
  });

  ws.addEventListener('error', () => {
    if (!destroyed) {
      params.onError(`Cannot connect to local signaling server at ${params.wsUrl}.`);
    }
  });

  return {
    transport: 'local-ws',
    pin: params.pin,
    destroy: () => {
      destroyed = true;
      peers.forEach(({ channel }) => channel.close());
      peers.clear();
      try {
        ws.close();
      } catch {
        // Ignore
      }
    },
  };
}

export function connectLocalWsClient(params: {
  pin: string;
  wsUrl: string;
  iceServers: IceServerConfig[];
  onChannel: (channel: PeerChannel) => void;
  onError: (err: string) => void;
}): { destroy: () => void } {
  const ws = new WebSocket(params.wsUrl);
  let destroyed = false;
  let pc: RTCPeerConnection | null = null;
  let hostId = '';

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ type: 'join', pin: params.pin }));
  });

  ws.addEventListener('message', async (ev) => {
    if (destroyed) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === 'peer-unavailable') {
      params.onError('PIN not found on local hotspot server.');
      ws.close();
      return;
    }

    if (msg.type === 'joined' && typeof msg.hostId === 'string') {
      hostId = msg.hostId;
      pc = new RTCPeerConnection({ iceServers: formatIceServers(params.iceServers) });
      const dc = pc.createDataChannel('airshare', { ordered: true });
      const channel = new RawRtcChannel(hostId, 'local-ws', pc, dc);
      params.onChannel(channel);

      pc.addEventListener('icecandidate', (e) => {
        if (e.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'signal',
              targetId: hostId,
              payload: { candidate: e.candidate },
            })
          );
        }
      });

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      ws.send(
        JSON.stringify({
          type: 'signal',
          targetId: hostId,
          payload: { sdp: pc.localDescription },
        })
      );
      return;
    }

    if (msg.type === 'signal' && msg.payload && pc) {
      const payload = msg.payload as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
      try {
        if (payload.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        } else if (payload.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        }
      } catch (e) {
        console.warn('Local WS client signal error:', e);
      }
    }
  });

  ws.addEventListener('error', () => {
    if (!destroyed) {
      params.onError(`Cannot connect to local signaling server at ${params.wsUrl}.`);
    }
  });

  return {
    destroy: () => {
      destroyed = true;
      try {
        ws.close();
      } catch {
        // Ignore
      }
      try {
        pc?.close();
      } catch {
        // Ignore
      }
    },
  };
}

/**
 * Serverless Offline SDP pairing (0 servers, 0 internet):
 * Initiator (sender) creates an Offer payload -> Responder (receiver) scans/pastes Offer
 * and creates an Answer payload -> Initiator scans/pastes Answer -> direct P2P connected!
 */
export async function createOfflineOffer(iceServers: IceServerConfig[] = []): Promise<{
  payload: string;
  pc: RTCPeerConnection;
  channel: PeerChannel;
  applyAnswer: (answerPayload: string) => Promise<void>;
}> {
  // Use empty iceServers for pure LAN/hotspot gathering so it never hangs waiting on unreachable STUN
  const effectiveIce = typeof navigator !== 'undefined' && !navigator.onLine ? [] : formatIceServers(iceServers);
  const pc = new RTCPeerConnection({ iceServers: effectiveIce });
  const dc = pc.createDataChannel('airshare-offline', { ordered: true });
  const peerId = `offline-${Date.now().toString(36)}`;
  const channel = new RawRtcChannel(peerId, 'offline-sdp', pc, dc);

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc, 2500);

  if (!pc.localDescription) {
    throw new Error('Could not generate local SDP offer.');
  }
  const payload = await encodeSdpPayload(pc.localDescription);

  return {
    payload,
    pc,
    channel,
    applyAnswer: async (answerPayload: string) => {
      const desc = await decodeSdpPayload(answerPayload);
      if (desc.type !== 'answer') {
        throw new Error('Expected an answer code, but received an offer.');
      }
      await pc.setRemoteDescription(new RTCSessionDescription(desc));
    },
  };
}

export async function acceptOfflineOffer(
  offerPayload: string,
  iceServers: IceServerConfig[] = []
): Promise<{
  payload: string;
  pc: RTCPeerConnection;
  channel: PeerChannel;
}> {
  const desc = await decodeSdpPayload(offerPayload);
  if (desc.type !== 'offer') {
    throw new Error('Expected an offer code, but received an answer.');
  }
  const effectiveIce = typeof navigator !== 'undefined' && !navigator.onLine ? [] : formatIceServers(iceServers);
  const pc = new RTCPeerConnection({ iceServers: effectiveIce });
  const peerId = `offline-host-${Date.now().toString(36)}`;
  const channel = new RawRtcChannel(peerId, 'offline-sdp', pc);

  pc.addEventListener('datachannel', (ev) => {
    channel.attachDataChannel(ev.channel);
  });

  await pc.setRemoteDescription(new RTCSessionDescription(desc));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await waitForIceGathering(pc, 2500);

  if (!pc.localDescription) {
    throw new Error('Could not generate local SDP answer.');
  }
  const payload = await encodeSdpPayload(pc.localDescription);
  return { payload, pc, channel };
}

export interface PresenceHandle {
  update: (nickname: string, roomPin: string | null) => void;
  destroy: () => void;
}

export function startPresenceChannel(params: {
  wsUrl: string;
  nickname: string;
  deviceKind: string;
  roomPin: string | null;
  onNearbyPeers: (peers: Array<{ clientId: string; nickname: string; deviceKind: string; roomPin: string | null }>) => void;
}): PresenceHandle {
  let destroyed = false;
  let ws: WebSocket | null = null;
  let currentNickname = params.nickname;
  let currentPin = params.roomPin;
  const clientKey = (() => {
    try {
      const existing = sessionStorage.getItem('airshare_client_key');
      if (existing) return existing;
      const fresh =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem('airshare_client_key', fresh);
      return fresh;
    } catch {
      return `tab-${Date.now().toString(36)}`;
    }
  })();

  const sendPresence = () => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'presence',
          clientKey,
          nickname: currentNickname,
          deviceKind: params.deviceKind,
          roomPin: currentPin,
        })
      );
    }
  };

  try {
    ws = new WebSocket(params.wsUrl);
    ws.addEventListener('open', () => {
      if (!destroyed) sendPresence();
    });
    ws.addEventListener('message', (ev) => {
      if (destroyed) return;
      try {
        const msg = JSON.parse(String(ev.data)) as { type?: string; peers?: Array<{ clientId: string; nickname: string; deviceKind: string; roomPin: string | null }> };
        if (msg.type === 'nearby-peers' && Array.isArray(msg.peers)) {
          params.onNearbyPeers(msg.peers);
        }
      } catch {
        // Ignore malformed
      }
    });
    ws.addEventListener('error', () => {
      // Quietly ignore presence socket failure behind strict proxies
    });
  } catch {
    // Ignore unsupported WS construction
  }

  return {
    update: (nickname: string, roomPin: string | null) => {
      currentNickname = nickname;
      currentPin = roomPin;
      sendPresence();
    },
    destroy: () => {
      destroyed = true;
      try {
        ws?.close();
      } catch {
        // Ignore
      }
    },
  };
}

