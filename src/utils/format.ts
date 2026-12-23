import type { QueuedFile } from '../types.ts';

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0 || !Number.isFinite(bytes)) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 2))} ${sizes[i]}`;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  if (seconds > 86400) return '>24h';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function generatePIN(): string {
  const arr = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
    return (10000 + (arr[0] % 90000)).toString();
  }
  return Math.floor(10000 + Math.random() * 90000).toString();
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function generateDefaultNickname(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let kind = 'Device';
  if (/iPhone/i.test(ua)) kind = 'iPhone';
  else if (/iPad/i.test(ua)) kind = 'iPad';
  else if (/Android/i.test(ua)) kind = 'Android';
  else if (/Mac/i.test(ua)) kind = 'Mac';
  else if (/Windows/i.test(ua)) kind = 'PC';
  else if (/Linux/i.test(ua)) kind = 'Linux';
  const suffix = Math.floor(100 + Math.random() * 900);
  return `AirShare-${kind}-${suffix}`;
}

export function buildFileId(file: Pick<File, 'name' | 'size' | 'lastModified'>, relativePath?: string): string {
  const rel = relativePath || file.name;
  return `${rel}::${file.size}::${file.lastModified || 0}`;
}

export function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function sanitizeRelativePath(raw: string, fallbackName: string): string {
  const cleaned = (raw || fallbackName || 'file')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
  return cleaned || fallbackName || 'file';
}

export function getFileCategory(mime: string, name: string): 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'archive' | 'other' {
  const lowerMime = (mime || '').toLowerCase();
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (lowerMime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif'].includes(ext)) {
    return 'image';
  }
  if (lowerMime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi'].includes(ext)) {
    return 'video';
  }
  if (lowerMime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'].includes(ext)) {
    return 'audio';
  }
  if (lowerMime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (
    lowerMime.startsWith('text/') ||
    lowerMime.includes('json') ||
    lowerMime.includes('javascript') ||
    lowerMime.includes('typescript') ||
    lowerMime.includes('xml') ||
    lowerMime.includes('csv') ||
    lowerMime.includes('markdown') ||
    lowerMime.includes('yaml') ||
    ['txt', 'md', 'json', 'csv', 'xml', 'yaml', 'yml', 'js', 'ts', 'tsx', 'jsx', 'css', 'html', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'sh', 'log', 'ini', 'env', 'sql'].includes(ext)
  ) {
    return 'text';
  }
  if (['zip', 'tar', 'gz', 'bz2', '7z', 'rar', 'xz'].includes(ext)) {
    return 'archive';
  }
  return 'other';
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function splitTextWithUrls(text: string): Array<{ type: 'text' | 'url'; value: string }> {
  const urlRegex = /(https?:\/\/[^\s<>"']+)/gi;
  const parts: Array<{ type: 'text' | 'url'; value: string }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    let url = match[0];
    let trailing = '';
    while (/[.,!?;:)\]]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    if (isValidHttpUrl(url)) {
      parts.push({ type: 'url', value: url });
    } else {
      parts.push({ type: 'text', value: url });
    }
    if (trailing) {
      parts.push({ type: 'text', value: trailing });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return parts;
}

/**
 * Sliding-window rolling speed tracker (ignores paused durations cleanly).
 */
export class RollingSpeedTracker {
  private samples: Array<{ t: number; bytes: number }> = [];
  private windowMs: number;
  private lastSpeed = 0;

  constructor(windowMs = 2000) {
    this.windowMs = windowMs;
  }

  record(bytesDelta: number, now = performance.now()): number {
    this.samples.push({ t: now, bytes: bytesDelta });
    const cutoff = now - this.windowMs;
    while (this.samples.length > 1 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
    const oldest = this.samples[0].t;
    const elapsedSec = (now - oldest) / 1000;
    const sumBytes = this.samples.reduce((acc, s) => acc + s.bytes, 0);
    if (elapsedSec > 0.05) {
      this.lastSpeed = sumBytes / elapsedSec;
    }
    return this.lastSpeed;
  }

  reset(): void {
    this.samples = [];
    this.lastSpeed = 0;
  }

  get current(): number {
    return this.lastSpeed;
  }
}

export function filesToQueuedFiles(files: File[]): QueuedFile[] {
  return files.map((file) => {
    const webkitPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
    const rel = sanitizeRelativePath(webkitPath || file.name, file.name);
    return {
      id: buildFileId(file, rel),
      file,
      relativePath: rel,
      name: file.name,
      size: file.size,
      type: file.type || guessMimeType(file.name),
      lastModified: file.lastModified || Date.now(),
    };
  });
}

export function guessMimeType(filename: string): string {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    pdf: 'application/pdf',
    txt: 'text/plain',
    md: 'text/markdown',
    json: 'application/json',
    csv: 'text/csv',
    html: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    ts: 'text/plain',
    tsx: 'text/plain',
    xml: 'application/xml',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    zip: 'application/zip',
  };
  return map[ext] || 'application/octet-stream';
}

/**
 * Recursively extracts files (preserving folder relative paths) from a DragEvent DataTransfer.
 */
export async function extractDroppedFiles(dataTransfer: DataTransfer): Promise<QueuedFile[]> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter((entry): entry is FileSystemEntry => entry !== null);

  if (entries.length === 0) {
    return filesToQueuedFiles(Array.from(dataTransfer.files || []));
  }

  const collected: QueuedFile[] = [];

  async function walk(entry: FileSystemEntry, prefix: string): Promise<void> {
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry;
      await new Promise<void>((resolve) => {
        fileEntry.file(
          (file) => {
            const rel = sanitizeRelativePath(prefix ? `${prefix}/${file.name}` : file.name, file.name);
            collected.push({
              id: buildFileId(file, rel),
              file,
              relativePath: rel,
              name: file.name,
              size: file.size,
              type: file.type || guessMimeType(file.name),
              lastModified: file.lastModified || Date.now(),
            });
            resolve();
          },
          () => resolve()
        );
      });
    } else if (entry.isDirectory) {
      const dirEntry = entry as FileSystemDirectoryEntry;
      const reader = dirEntry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      // readEntries returns batches (often max 100 at a time)
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((resolve) => {
          reader.readEntries(
            (results) => resolve(results),
            () => resolve([])
          );
        });
        if (!batch.length) break;
        for (const child of batch) {
          await walk(child, nextPrefix);
        }
      }
    }
  }

  for (const entry of entries) {
    await walk(entry, '');
  }

  return collected;
}

export function readSliceAsArrayBuffer(blobSlice: Blob): Promise<ArrayBuffer> {
  if (typeof blobSlice.arrayBuffer === 'function') {
    return blobSlice.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('Failed to read slice'));
    reader.readAsArrayBuffer(blobSlice);
  });
}
