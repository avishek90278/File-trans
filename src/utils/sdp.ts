import { supportsCompressionStreams } from './compression.ts';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const mod = padded.length % 4;
  const full = mod === 0 ? padded : padded + '='.repeat(4 - mod);
  const binary = atob(full);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/**
 * Compacts a WebRTC DataChannel SDP description so it fits cleanly inside a single QR code.
 */
export async function encodeSdpPayload(desc: RTCSessionDescriptionInit): Promise<string> {
  const compact = JSON.stringify({
    t: desc.type === 'offer' ? 'o' : 'a',
    s: desc.sdp || '',
  });
  const raw = enc.encode(compact);

  if (supportsCompressionStreams()) {
    try {
      const stream = new CompressionStream('deflate-raw');
      const writer = stream.writable.getWriter();
      const wp = writer.write(raw).then(() => writer.close());
      const reader = stream.readable.getReader();
      const parts: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          parts.push(value);
          total += value.byteLength;
        }
      }
      await wp;
      const merged = new Uint8Array(total);
      let pos = 0;
      for (const p of parts) {
        merged.set(p, pos);
        pos += p.byteLength;
      }
      return `asdp1z:${toBase64Url(merged)}`;
    } catch {
      // Fallback uncompressed
    }
  }
  return `asdp1:${toBase64Url(raw)}`;
}

export async function decodeSdpPayload(payload: string): Promise<RTCSessionDescriptionInit> {
  const trimmed = payload.trim();
  let jsonStr = '';

  if (trimmed.startsWith('asdp1z:')) {
    const bytes = fromBase64Url(trimmed.slice(7));
    if (!supportsCompressionStreams()) {
      throw new Error('This browser does not support compressed offline QR payloads.');
    }
    const stream = new DecompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    const wp = writer.write(bytes as BufferSource).then(() => writer.close());
    const reader = stream.readable.getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        parts.push(value);
        total += value.byteLength;
      }
    }
    await wp;
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const p of parts) {
      merged.set(p, pos);
      pos += p.byteLength;
    }
    jsonStr = dec.decode(merged);
  } else if (trimmed.startsWith('asdp1:')) {
    jsonStr = dec.decode(fromBase64Url(trimmed.slice(6)));
  } else {
    throw new Error('Unrecognized offline pairing code.');
  }

  const parsed = JSON.parse(jsonStr) as { t: string; s: string };
  if ((parsed.t !== 'o' && parsed.t !== 'a') || !parsed.s) {
    throw new Error('Invalid offline pairing payload.');
  }
  return {
    type: parsed.t === 'o' ? 'offer' : 'answer',
    sdp: parsed.s,
  };
}

export function isOfflineSdpPayload(text: string): boolean {
  const t = text.trim();
  return t.startsWith('asdp1z:') || t.startsWith('asdp1:');
}

export function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 3500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, timeoutMs);

    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}
