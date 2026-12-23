const COMPRESSIBLE_EXTENSIONS = new Set([
  'txt', 'md', 'json', 'csv', 'xml', 'yaml', 'yml', 'toml', 'ini', 'conf', 'log',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'less', 'html', 'htm',
  'svg', 'sql', 'py', 'go', 'rs', 'java', 'kt', 'c', 'cpp', 'h', 'hpp', 'sh',
  'bat', 'ps1', 'rb', 'php', 'rtf', 'tex', 'geojson', 'env', 'bmp', 'wav'
]);

const INCOMPRESSIBLE_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif',
  'mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v', 'mp3', 'aac', 'm4a', 'ogg', 'flac',
  'zip', 'gz', 'bz2', 'xz', '7z', 'rar', 'tar', 'br', 'zst', 'pdf', 'apk', 'ipa', 'woff', 'woff2'
]);

export function supportsCompressionStreams(): boolean {
  return typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined';
}

export function shouldAttemptCompression(fileName: string, mimeType: string, size: number): boolean {
  if (!supportsCompressionStreams() || size < 1024) return false;
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (INCOMPRESSIBLE_EXTENSIONS.has(ext)) return false;
  if (COMPRESSIBLE_EXTENSIONS.has(ext)) return true;

  const mime = (mimeType || '').toLowerCase();
  return (
    mime.startsWith('text/') ||
    mime.includes('json') ||
    mime.includes('xml') ||
    mime.includes('javascript') ||
    mime.includes('typescript') ||
    mime.includes('svg') ||
    mime.includes('csv') ||
    mime.includes('yaml') ||
    mime === 'application/x-sh'
  );
}

async function pipeStream(input: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(input as BufferSource).then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  await writePromise;

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function compressChunk(
  input: Uint8Array,
  format: CompressionFormat = 'gzip'
): Promise<{ data: Uint8Array; compressed: boolean; savedBytes: number }> {
  if (!supportsCompressionStreams() || input.byteLength < 512) {
    return { data: input, compressed: false, savedBytes: 0 };
  }
  try {
    const compressed = await pipeStream(input, new CompressionStream(format));
    if (compressed.byteLength + 32 < input.byteLength) {
      return {
        data: compressed,
        compressed: true,
        savedBytes: input.byteLength - compressed.byteLength,
      };
    }
  } catch {
    // Fallback to raw bytes if stream compression fails
  }
  return { data: input, compressed: false, savedBytes: 0 };
}

export async function decompressChunk(
  input: Uint8Array,
  format: CompressionFormat = 'gzip'
): Promise<Uint8Array> {
  return pipeStream(input, new DecompressionStream(format));
}
