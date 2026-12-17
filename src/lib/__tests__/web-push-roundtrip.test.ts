import { describe, expect, it } from "vitest";
import { encryptPushMessage } from "@/lib/web-push";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = parts.reduce((total, part) => total + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function hkdf(
  ikm: BufferSource,
  salt: BufferSource,
  info: Uint8Array<ArrayBuffer>,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

/**
 * Decrypt as a browser would (RFC 8291 / RFC 8188), independently of the
 * encryption helper, to catch header, HKDF or padding mistakes.
 */
async function decryptAsBrowser(
  body: Uint8Array<ArrayBuffer>,
  uaKeyPair: CryptoKeyPair,
  authSecret: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const salt = body.slice(0, 16);
  const idLength = body[20];
  const asPublic = body.slice(21, 21 + idLength);
  const ciphertext = body.slice(21 + idLength);

  const uaPublic = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeyPair.publicKey));
  const asKey = await crypto.subtle.importKey(
    "raw",
    asPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedSecret = await crypto.subtle.deriveBits(
    { name: "ECDH", public: asKey },
    uaKeyPair.privateKey,
    256,
  );

  const keyInfo = concat(encoder.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(sharedSecret, authSecret, keyInfo, 32);
  const contentKey = await hkdf(ikm, salt, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(ikm, salt, encoder.encode("Content-Encoding: nonce\0"), 12);

  const aesKey = await crypto.subtle.importKey("raw", contentKey, { name: "AES-GCM" }, false, ["decrypt"]);
  const plaintext = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aesKey, ciphertext),
  );

  let end = plaintext.length;
  while (end > 0 && plaintext[end - 1] === 0) end -= 1;
  expect(plaintext[end - 1]).toBe(2);
  return decoder.decode(plaintext.slice(0, end - 1));
}

describe("web push encryption", () => {
  it("produces a payload a browser can decrypt", async () => {
    const uaKeyPair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ])) as CryptoKeyPair;
    const uaPublic = new Uint8Array(await crypto.subtle.exportKey("raw", uaKeyPair.publicKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));
    const payload = JSON.stringify({ title: "New sale 123", body: "Paracetamol • UGX 5,000" });

    const encrypted = await encryptPushMessage(
      { p256dh: toBase64Url(uaPublic), auth: toBase64Url(authSecret) },
      payload,
    );

    const decrypted = await decryptAsBrowser(
      encrypted.body,
      uaKeyPair,
      authSecret,
    );
    expect(decrypted).toBe(payload);
  });

  it("rejects malformed subscription keys", async () => {
    await expect(
      encryptPushMessage({ p256dh: toBase64Url(new Uint8Array(10)), auth: toBase64Url(new Uint8Array(16)) }, "x"),
    ).rejects.toThrow();
  });
});
