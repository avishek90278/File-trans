import type { AppSettings, HistoryEntry, IceServerConfig, TransferAnalytics } from '../types.ts';
import { generateDefaultNickname } from './format.ts';

const SETTINGS_KEY = 'airshare_settings_v2';
const LEGACY_SETTINGS_KEY = 'airshare_settings';
const HISTORY_KEY = 'airshare_history';
const ANALYTICS_KEY = 'airshare_analytics';

export const DEFAULT_ICE_SERVERS: IceServerConfig[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function getDefaultSettings(): AppSettings {
  const prefersLight =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: light)').matches;

  return {
    sound: true,
    vibrate: true,
    autodownload: true,
    e2ee: true,
    e2eePassphrase: '',
    compression: true,
    streamToDisk: false,
    roomMode: true,
    keepRoomOpen: true,
    nickname: generateDefaultNickname(),
    theme: prefersLight ? 'light' : 'dark',
    transportMode: 'auto',
    localSignalingUrl: '',
    iceServers: [...DEFAULT_ICE_SERVERS],
  };
}

export function loadSettings(): AppSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        ...defaults,
        ...parsed,
        iceServers: Array.isArray(parsed.iceServers) && parsed.iceServers.length > 0
          ? parsed.iceServers
          : defaults.iceServers,
      };
    }

    // Migrate legacy v1 settings if present
    const legacyRaw = localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Record<string, unknown>;
      const migrated: AppSettings = {
        ...defaults,
        sound: typeof legacy.sound === 'boolean' ? legacy.sound : defaults.sound,
        vibrate: typeof legacy.vibrate === 'boolean' ? legacy.vibrate : defaults.vibrate,
        autodownload: typeof legacy.autodownload === 'boolean' ? legacy.autodownload : defaults.autodownload,
        e2ee: typeof legacy.e2ee === 'boolean' ? legacy.e2ee : defaults.e2ee,
        compression: typeof legacy.compression === 'boolean' ? legacy.compression : defaults.compression,
      };
      if (typeof legacy.stunServer === 'string' && legacy.stunServer.trim()) {
        migrated.iceServers = [
          { urls: legacy.stunServer.trim() },
          ...DEFAULT_ICE_SERVERS.filter((s) => s.urls !== legacy.stunServer),
        ];
      }
      return migrated;
    }
  } catch {
    // Ignore storage read errors
  }
  return defaults;
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function loadAnalytics(): TransferAnalytics {
  try {
    const raw = localStorage.getItem(ANALYTICS_KEY);
    if (!raw) return { totalBytes: 0, totalSavedBytes: 0, peakSpeed: 0, filesCount: 0 };
    const parsed = JSON.parse(raw) as Partial<TransferAnalytics>;
    return {
      totalBytes: Number(parsed.totalBytes) || 0,
      totalSavedBytes: Number(parsed.totalSavedBytes) || 0,
      peakSpeed: Number(parsed.peakSpeed) || 0,
      filesCount: Number(parsed.filesCount) || 0,
    };
  } catch {
    return { totalBytes: 0, totalSavedBytes: 0, peakSpeed: 0, filesCount: 0 };
  }
}

export function appendHistoryAndAnalytics(entry: HistoryEntry): {
  history: HistoryEntry[];
  analytics: TransferAnalytics;
} {
  const existing = loadHistory();
  const history = [entry, ...existing].slice(0, 60);
  const current = loadAnalytics();
  const analytics: TransferAnalytics = {
    totalBytes: current.totalBytes + (entry.size || 0),
    totalSavedBytes: current.totalSavedBytes + (entry.compressedSavedBytes || 0),
    peakSpeed: Math.max(current.peakSpeed, entry.speed || 0),
    filesCount: current.filesCount + 1,
  };
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    localStorage.setItem(ANALYTICS_KEY, JSON.stringify(analytics));
  } catch {
    // Ignore storage errors
  }
  return { history, analytics };
}

export function clearHistoryAndAnalytics(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
    localStorage.removeItem(ANALYTICS_KEY);
  } catch {
    // Ignore
  }
}

// IndexedDB Inbox for PWA Web Share Target payloads
const SHARE_DB_NAME = 'airshare-share-target';
const SHARE_STORE_NAME = 'inbox';

export interface SharedPayload {
  title?: string;
  text?: string;
  url?: string;
  files?: File[];
  timestamp: number;
}

function openShareDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function consumeSharedPayload(): Promise<SharedPayload | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openShareDB();
    return await new Promise<SharedPayload | null>((resolve) => {
      const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(SHARE_STORE_NAME);
      const getReq = store.get('latest');
      getReq.onsuccess = () => {
        const value = (getReq.result as SharedPayload | undefined) || null;
        if (value) {
          store.delete('latest');
        }
        resolve(value);
      };
      getReq.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
