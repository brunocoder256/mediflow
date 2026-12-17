import { describe, expect, it } from 'vitest';
import { createVapidHeaders, encryptPushMessage } from '@/lib/web-push';

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('web push', () => {
  it('matches the RFC 8291 encryption example', async () => {
    const asPublic =
      'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
    const asPrivate = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
    const uaPublic =
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
    const authSecret = 'BTBZMqHH6r4Tts7J_aSIgg';
    const rawAsPublic = decodeBase64Url(asPublic);
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      x: encodeBase64Url(rawAsPublic.slice(1, 33)),
      y: encodeBase64Url(rawAsPublic.slice(33, 65)),
      d: asPrivate,
    };
    const senderKeyPair: CryptoKeyPair = {
      privateKey: await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits'],
      ),
      publicKey: await crypto.subtle.importKey(
        'jwk',
        { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y },
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        [],
      ),
    };

    const result = await encryptPushMessage(
      { p256dh: uaPublic, auth: authSecret },
      'When I grow up, I want to be a watermelon',
      { senderKeyPair, salt: decodeBase64Url('DGv6ra1nlYgDCS1FRnbzlw') },
    );

    expect(encodeBase64Url(result.body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
        'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
        'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
    expect(result.headers['Content-Encoding']).toBe('aes128gcm');
  });

  it('creates a verifiable VAPID authorization token', async () => {
    const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
    const publicKeyBytes = new Uint8Array(65);
    publicKeyBytes[0] = 4;
    publicKeyBytes.set(decodeBase64Url(jwk.x!), 1);
    publicKeyBytes.set(decodeBase64Url(jwk.y!), 33);
    const publicKey = encodeBase64Url(publicKeyBytes);
    const headers = await createVapidHeaders(
      'https://push.example.net',
      'mailto:admin@example.com',
      publicKey,
      encodeBase64Url(decodeBase64Url(jwk.d!)),
      1_700_000_000,
    );

    const token = headers.Authorization.replace('WebPush ', '');
    const [encodedHeader, encodedPayload, encodedSignature] = token.split('.');
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      keyPair.publicKey,
      decodeBase64Url(encodedSignature),
      new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`),
    );

    expect(valid).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedHeader)))).toEqual({
      typ: 'JWT',
      alg: 'ES256',
    });
    expect(JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedPayload)))).toEqual({
      aud: 'https://push.example.net',
      exp: 1_700_043_200,
      sub: 'mailto:admin@example.com',
    });
    expect(headers['Crypto-Key']).toBe(`p256ecdsa=${publicKey}`);
  });
});
