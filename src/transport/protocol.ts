/**
 * Binary chunk frame format (version 2):
 * Byte 0: Magic / Version = 0xA5
 * Byte 1: Flags bitmask:
 *   0x01 = compressed (gzip)
 *   0x02 = encrypted (AES-256-GCM: 12-byte IV + ciphertext + 16-byte tag)
 * Bytes 2..5 (uint32 BE): fileIndex
 * Bytes 6..13 (float64 BE): original byte offset inside file (safe up to 9 PB!)
 * Bytes 14..17 (uint32 BE): original uncompressed plaintext length
 * Bytes 18..end: payload bytes (raw, compressed, encrypted, or compressed-then-encrypted)
 */
export const CHUNK_MAGIC = 0xa5;
export const CHUNK_HEADER_SIZE = 18;
export const FLAG_COMPRESSED = 0x01;
export const FLAG_ENCRYPTED = 0x02;

export interface DecodedChunkFrame {
  flags: number;
  compressed: boolean;
  encrypted: boolean;
  fileIndex: number;
  offset: number;
  originalLength: number;
  payload: Uint8Array;
}

export function encodeChunkFrame(params: {
  fileIndex: number;
  offset: number;
  originalLength: number;
  compressed: boolean;
  encrypted: boolean;
  payload: Uint8Array;
}): ArrayBuffer {
  const { fileIndex, offset, originalLength, compressed, encrypted, payload } = params;
  const buf = new ArrayBuffer(CHUNK_HEADER_SIZE + payload.byteLength);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  let flags = 0;
  if (compressed) flags |= FLAG_COMPRESSED;
  if (encrypted) flags |= FLAG_ENCRYPTED;

  view.setUint8(0, CHUNK_MAGIC);
  view.setUint8(1, flags);
  view.setUint32(2, fileIndex, false);
  view.setFloat64(6, offset, false);
  view.setUint32(14, originalLength, false);
  out.set(payload, CHUNK_HEADER_SIZE);
  return buf;
}

export function isChunkFrame(data: unknown): boolean {
  if (data instanceof ArrayBuffer) {
    return data.byteLength >= CHUNK_HEADER_SIZE && new Uint8Array(data, 0, 1)[0] === CHUNK_MAGIC;
  }
  if (data instanceof Uint8Array) {
    return data.byteLength >= CHUNK_HEADER_SIZE && data[0] === CHUNK_MAGIC;
  }
  if (ArrayBuffer.isView(data)) {
    const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return view.byteLength >= CHUNK_HEADER_SIZE && view[0] === CHUNK_MAGIC;
  }
  return false;
}

export function decodeChunkFrame(data: ArrayBuffer | Uint8Array | ArrayBufferView): DecodedChunkFrame {
  const bytes =
    data instanceof Uint8Array
      ? data
      : data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

  if (bytes.byteLength < CHUNK_HEADER_SIZE || bytes[0] !== CHUNK_MAGIC) {
    throw new Error('Invalid chunk frame header');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const flags = view.getUint8(1);
  return {
    flags,
    compressed: (flags & FLAG_COMPRESSED) !== 0,
    encrypted: (flags & FLAG_ENCRYPTED) !== 0,
    fileIndex: view.getUint32(2, false),
    offset: view.getFloat64(6, false),
    originalLength: view.getUint32(14, false),
    payload: bytes.subarray(CHUNK_HEADER_SIZE),
  };
}

/**
 * Computes exact AAD bytes for AES-GCM chunk authentication (binds chunk to fileIndex & offset).
 */
export function buildChunkAad(fileIndex: number, offset: number, flags: number): Uint8Array {
  const buf = new ArrayBuffer(13);
  const view = new DataView(buf);
  view.setUint8(0, flags);
  view.setUint32(1, fileIndex, false);
  view.setFloat64(5, offset, false);
  return new Uint8Array(buf);
}

/**
 * Waits for WebRTC dataChannel bufferedAmount to drop below lowThreshold using
 * the native bufferedamountlow event (with abort/close safety timeout fallback).
 */
export function waitForDataChannelDrain(
  channel: RTCDataChannel | undefined,
  highWaterMark: number,
  lowWaterMark: number,
  isCancelled: () => boolean
): Promise<void> {
  if (!channel || channel.readyState !== 'open' || channel.bufferedAmount <= highWaterMark) {
    return Promise.resolve();
  }
  try {
    channel.bufferedAmountLowThreshold = lowWaterMark;
  } catch {
    // Some browsers throw if threshold unsupported
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      channel.removeEventListener('bufferedamountlow', onLow);
      channel.removeEventListener('close', finish);
      channel.removeEventListener('error', finish);
      window.clearInterval(guard);
      resolve();
    };
    const onLow = () => {
      if (channel.bufferedAmount <= lowWaterMark || isCancelled()) {
        finish();
      }
    };
    channel.addEventListener('bufferedamountlow', onLow);
    channel.addEventListener('close', finish);
    channel.addEventListener('error', finish);
    // Lightweight guard only for cancel/state changes (not aggressive 10ms polling)
    const guard = window.setInterval(() => {
      if (isCancelled() || channel.readyState !== 'open' || channel.bufferedAmount <= lowWaterMark) {
        finish();
      }
    }, 150);
  });
}
