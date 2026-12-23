import { zip } from 'fflate';
import type { ReceivedFileRecord } from '../types.ts';
import { sanitizeRelativePath } from './format.ts';

/**
 * Packages multiple received files into a single ZIP Blob preserving folder structure.
 */
export async function createZipFromReceivedFiles(files: ReceivedFileRecord[]): Promise<Blob> {
  const entries: Record<string, Uint8Array> = {};
  const usedPaths = new Set<string>();

  for (const record of files) {
    if (!record.blob) continue;
    let relPath = sanitizeRelativePath(record.relativePath || record.name, record.name);

    // Avoid collisions if duplicate filenames were sent
    if (usedPaths.has(relPath)) {
      const dotIdx = relPath.lastIndexOf('.');
      const base = dotIdx > 0 ? relPath.slice(0, dotIdx) : relPath;
      const ext = dotIdx > 0 ? relPath.slice(dotIdx) : '';
      let counter = 2;
      while (usedPaths.has(`${base} (${counter})${ext}`)) counter++;
      relPath = `${base} (${counter})${ext}`;
    }
    usedPaths.add(relPath);

    const buf = await record.blob.arrayBuffer();
    entries[relPath] = new Uint8Array(buf);
  }

  return new Promise((resolve, reject) => {
    // level: 0 (store) keeps ZIP assembly blazing fast and avoids double-compressing media
    zip(entries, { level: 0 }, (err, data) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(new Blob([data as BlobPart], { type: 'application/zip' }));
    });
  });
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
