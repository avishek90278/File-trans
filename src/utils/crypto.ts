const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function arrayBufferToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isWebCryptoAvailable(): boolean {
  return typeof crypto !== 'undefined' && !!crypto.subtle;
}

export interface E2EEKeyPair {
  publicKeyJwk: JsonWebKey;
  privateKey: CryptoKey;
}

export interface E2EESession {
  key: CryptoKey;
  safetyCode: string;
}

export async function generateE2EEKeyPair(): Promise<E2EEKeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { publicKeyJwk, privateKey: pair.privateKey };
}

/**
 * Derives an AES-256-GCM session key and human-verifiable safety code
 * from ECDH P-256 shared secret + optional shared passphrase via HKDF-SHA-256.
 */
export async function deriveE2EESession(
  privateKey: CryptoKey,
  remotePublicKeyJwk: JsonWebKey,
  passphrase = ''
): Promise<E2EESession> {
  const remotePublicKey = await crypto.subtle.importKey(
    'jwk',
    remotePublicKeyJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: remotePublicKey },
    privateKey,
    256
  );

  let ikm = new Uint8Array(sharedBits);
  if (passphrase.trim()) {
    const passHash = await crypto.subtle.digest(
      'SHA-256',
      textEncoder.encode(`airshare-pass::${passphrase.trim()}`)
    );
    const combined = new Uint8Array(ikm.length + passHash.byteLength);
    combined.set(ikm, 0);
    combined.set(new Uint8Array(passHash), ikm.length);
    ikm = combined;
  }

  const hkdfKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveKey', 'deriveBits']);
  const salt = textEncoder.encode('airshare-e2ee-v2-salt');
  const info = textEncoder.encode('airshare-aes-256-gcm-session');

  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  const fpBits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: textEncoder.encode('airshare-safety-code') },
    hkdfKey,
    64
  );
  const fpHex = bytesToHex(fpBits).toUpperCase();
  const safetyCode = `${fpHex.slice(0, 4)}-${fpHex.slice(4, 8)}-${fpHex.slice(8, 12)}`;

  return { key, safetyCode };
}

/**
 * Encrypts binary bytes with AES-256-GCM. Output format: [12-byte IV][ciphertext+tag]
 */
export async function encryptBytes(key: CryptoKey, plaintext: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const params: AesGcmParams = aad
    ? { name: 'AES-GCM', iv, additionalData: aad as BufferSource }
    : { name: 'AES-GCM', iv };
  const cipher = await crypto.subtle.encrypt(params, key, plaintext as BufferSource);
  const out = new Uint8Array(12 + cipher.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(cipher), 12);
  return out;
}

/**
 * Decrypts binary bytes produced by encryptBytes().
 */
export async function decryptBytes(key: CryptoKey, payload: Uint8Array, aad?: Uint8Array): Promise<Uint8Array> {
  if (payload.byteLength < 28) {
    throw new Error('Encrypted payload is truncated');
  }
  const iv = payload.subarray(0, 12);
  const cipher = payload.subarray(12);
  const params: AesGcmParams = aad
    ? { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource }
    : { name: 'AES-GCM', iv: iv as BufferSource };
  const plain = await crypto.subtle.decrypt(params, key, cipher as BufferSource);
  return new Uint8Array(plain);
}

export async function encryptString(key: CryptoKey, text: string): Promise<{ iv: string; data: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(text)
  );
  return {
    iv: arrayBufferToBase64(iv),
    data: arrayBufferToBase64(cipher),
  };
}

export async function decryptString(key: CryptoKey, payload: { iv: string; data: string }): Promise<string> {
  const iv = base64ToUint8Array(payload.iv);
  const cipher = base64ToUint8Array(payload.data);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    cipher as BufferSource
  );
  return textDecoder.decode(plain);
}

export const STANDARD_SHA256_LIMIT = 64 * 1024 * 1024; // 64 MB

export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return bytesToHex(digest);
}

/**
 * Streaming integrity hasher:
 * - For files <= 64 MB when all chunks fit cleanly in RAM, computes standard SHA-256
 *   OR computes a hardware-accelerated chunk-tree SHA-256 (SHA-256 of concatenated chunk digests).
 *   Both sender & receiver use the exact same hashMode & chunk offsets so verification is exact
 *   even for multi-GB files streamed directly to disk!
 */
export class IntegrityHasher {
  private mode: 'sha256' | 'tree-sha256';
  private fullChunks: Uint8Array[] = [];
  private treeDigests: Uint8Array[] = [];

  constructor(mode: 'sha256' | 'tree-sha256') {
    this.mode = mode;
  }

  get hashMode(): 'sha256' | 'tree-sha256' {
    return this.mode;
  }

  async update(chunk: Uint8Array): Promise<void> {
    if (!isWebCryptoAvailable()) return;
    if (this.mode === 'sha256') {
      // Clone only small/bounded slice references
      this.fullChunks.push(chunk.slice());
    } else {
      const digest = await crypto.subtle.digest('SHA-256', chunk as BufferSource);
      this.treeDigests.push(new Uint8Array(digest));
    }
  }

  async digestHex(): Promise<string> {
    if (!isWebCryptoAvailable()) return '';
    if (this.mode === 'sha256') {
      const total = this.fullChunks.reduce((acc, c) => acc + c.byteLength, 0);
      const merged = new Uint8Array(total);
      let pos = 0;
      for (const c of this.fullChunks) {
        merged.set(c, pos);
        pos += c.byteLength;
      }
      this.fullChunks = [];
      return sha256Hex(merged);
    }
    const merged = new Uint8Array(this.treeDigests.length * 32);
    this.treeDigests.forEach((d, idx) => merged.set(d, idx * 32));
    this.treeDigests = [];
    return sha256Hex(merged);
  }
}
