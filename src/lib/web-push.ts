const textEncoder = new TextEncoder();

export type PushSubscriptionKeys = {
  p256dh: string;
  auth: string;
};

export type PushEncryptionOptions = {
  senderKeyPair?: CryptoKeyPair;
  salt?: Uint8Array<ArrayBuffer>;
};

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

async function hkdf(
  ikm: BufferSource,
  salt: BufferSource,
  info: Uint8Array<ArrayBuffer>,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

export async function encryptPushMessage(
  subscription: PushSubscriptionKeys,
  payload: string,
  options: PushEncryptionOptions = {},
): Promise<{ body: Uint8Array<ArrayBuffer>; headers: Record<string, string> }> {
  const uaPublic = decodeBase64Url(subscription.p256dh);
  const authSecret = decodeBase64Url(subscription.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length !== 16) {
    throw new Error('Invalid push subscription keys');
  }

  const senderKeyPair =
    options.senderKeyPair ??
    (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']));
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', senderKeyPair.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sharedSecret = await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, senderKeyPair.privateKey, 256);

  const keyInfo = concatBytes(textEncoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(sharedSecret, authSecret, keyInfo, 32);
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const contentKey = await hkdf(ikm, salt, textEncoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(ikm, salt, textEncoder.encode('Content-Encoding: nonce\0'), 12);

  const plaintext = concatBytes(textEncoder.encode(payload), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', contentKey, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintext));

  const header = new Uint8Array(86);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  header.set(asPublic, 21);

  return {
    body: concatBytes(header, ciphertext),
    headers: {
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '2419200',
      Urgency: 'normal',
    },
  };
}

export async function createVapidHeaders(
  audience: string,
  subject: string,
  publicKey: string,
  privateKey: string,
  now = Math.floor(Date.now() / 1000),
): Promise<Record<string, string>> {
  const asPublic = decodeBase64Url(publicKey);
  const d = decodeBase64Url(privateKey);
  if (asPublic.length !== 65 || asPublic[0] !== 4 || d.length !== 32) {
    throw new Error('Invalid VAPID key pair');
  }

  const header = encodeBase64Url(textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = encodeBase64Url(
    textEncoder.encode(JSON.stringify({ aud: audience, exp: now + 43200, sub: subject })),
  );
  const signingInput = `${header}.${payload}`;
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: encodeBase64Url(asPublic.slice(1, 33)),
      y: encodeBase64Url(asPublic.slice(33, 65)),
      d: encodeBase64Url(d),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, textEncoder.encode(signingInput)),
  );

  return {
    Authorization: `WebPush ${signingInput}.${encodeBase64Url(signature)}`,
    'Crypto-Key': `p256ecdsa=${publicKey}`,
  };
}
