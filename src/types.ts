export type TabId = 'send' | 'receive' | 'chat' | 'hotspot' | 'history' | 'settings';

export type TransportMode = 'auto' | 'peerjs' | 'local-ws' | 'offline-sdp';

export type ActiveTransport = 'peerjs' | 'local-ws' | 'offline-sdp';

export type ThemeMode = 'dark' | 'light';

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface AppSettings {
  sound: boolean;
  vibrate: boolean;
  autodownload: boolean;
  e2ee: boolean;
  e2eePassphrase: string;
  compression: boolean;
  streamToDisk: boolean;
  roomMode: boolean;
  keepRoomOpen: boolean;
  nickname: string;
  theme: ThemeMode;
  transportMode: TransportMode;
  localSignalingUrl: string;
  iceServers: IceServerConfig[];
}

export interface QueuedFile {
  id: string;
  file: File;
  relativePath: string;
  name: string;
  size: number;
  type: string;
  lastModified: number;
}

export interface ReceivedFileRecord {
  id: string;
  name: string;
  relativePath: string;
  size: number;
  type: string;
  blob?: Blob;
  savedToDisk: boolean;
  compressedSavedBytes: number;
  sha256: string;
  verified: boolean | null; // null if not yet verified / unavailable
  receivedAt: number;
  senderName: string;
}

export interface HistoryEntry {
  id: string;
  direction: 'sent' | 'received';
  filename: string;
  relativePath?: string;
  size: number;
  status: 'Completed' | 'Verified' | 'Failed' | 'Cancelled';
  speed: number;
  compressedSavedBytes?: number;
  verified?: boolean | null;
  peerName?: string;
  timestamp: string;
  createdAt: number;
}

export interface TransferAnalytics {
  totalBytes: number;
  totalSavedBytes: number;
  peakSpeed: number;
  filesCount: number;
}

export interface ChatMessage {
  id: string;
  direction: 'sent' | 'received' | 'system';
  senderName: string;
  text?: string;
  imageDataUrl?: string;
  imageName?: string;
  imageMime?: string;
  encrypted?: boolean;
  timestamp: string;
  createdAt: number;
}

export interface PeerProgress {
  fileIndex: number;
  totalFiles: number;
  fileName: string;
  fileBytes: number;
  fileSize: number;
  totalBytes: number;
  totalSize: number;
  speed: number;
  eta: number;
  savedBytes: number;
  status: string;
}

export interface ConnectedPeerInfo {
  peerId: string;
  nickname: string;
  role: 'sender' | 'receiver';
  transport: ActiveTransport;
  connectedAt: number;
  e2eeActive: boolean;
  safetyCode: string;
  state: 'awaiting-approval' | 'idle' | 'transferring' | 'paused' | 'completed' | 'declined' | 'disconnected';
  progress?: PeerProgress;
}

export interface PendingTransferRequest {
  peerId: string;
  nickname: string;
  fileCount: number;
  totalSize: number;
  previewName: string;
  e2eeRequested: boolean;
  safetyCode: string;
  resumeHint?: { fileId: string; receivedBytes: number };
}

export interface PreviewTarget {
  items: PreviewItem[];
  index: number;
}

export interface PreviewItem {
  name: string;
  size: number;
  type: string;
  fileOrBlob: File | Blob;
  relativePath?: string;
  sha256?: string;
  verified?: boolean | null;
}

export interface LocalServerInfo {
  available: boolean;
  port: number;
  addresses: string[];
  wsPath: string;
  recommendedUrl: string;
}

export interface NearbyPeerInfo {
  clientId: string;
  nickname: string;
  deviceKind: string;
  roomPin: string | null;
}

export interface TransferResumeEntry {
  fileId: string;
  fileName: string;
  size: number;
  receivedBytes: number;
  chunks: ArrayBuffer[];
  savedBytes: number;
  updatedAt: number;
}

export interface OfflineSdpState {
  role: 'sender' | 'receiver';
  step: 'idle' | 'gathering' | 'offer-ready' | 'await-answer' | 'await-offer' | 'answer-ready' | 'connected' | 'error';
  localPayload: string;
  remotePayload: string;
  error?: string;
}

export type ControlMessage =
  | {
      type: 'HELLO';
      nickname: string;
      publicKeyJwk?: JsonWebKey;
      e2eeEnabled: boolean;
      compressionEnabled: boolean;
      passphraseSalt?: string;
      protocolVersion: number;
    }
  | {
      type: 'REQUEST_TRANSFER';
      nickname: string;
      e2eeEnabled: boolean;
      compressionEnabled: boolean;
      resumeMap?: Record<string, number>; // fileId -> receivedBytes
    }
  | {
      type: 'ACCEPT_TRANSFER';
      nickname: string;
      totalFiles: number;
      totalSize: number;
      e2eeEnabled: boolean;
      compressionEnabled: boolean;
    }
  | {
      type: 'DECLINE_TRANSFER';
      reason?: string;
    }
  | {
      type: 'METADATA';
      fileId: string;
      fileIndex: number;
      totalFiles: number;
      name: string;
      relativePath: string;
      size: number;
      mime: string;
      lastModified: number;
      resumeOffset: number;
      totalBatchSize: number;
      hashMode: 'sha256' | 'tree-sha256';
      expectedChunkSize: number;
    }
  | {
      type: 'RESUME_ACK';
      fileId: string;
      startOffset: number;
    }
  | {
      type: 'FILE_END';
      fileId: string;
      fileIndex: number;
      sha256: string;
      hashMode: 'sha256' | 'tree-sha256';
      compressedSavedBytes: number;
      originalSize: number;
    }
  | {
      type: 'BATCH_END';
      totalFiles: number;
      totalSize: number;
      totalSavedBytes: number;
    }
  | {
      type: 'PAUSE';
    }
  | {
      type: 'RESUME';
    }
  | {
      type: 'CANCEL';
    }
  | {
      type: 'TEXT_SHARE';
      id: string;
      senderName: string;
      text?: string;
      imageName?: string;
      imageMime?: string;
      encryptedPayload?: {
        iv: string;
        data: string;
      };
      imageDataUrl?: string;
      createdAt: number;
    };
