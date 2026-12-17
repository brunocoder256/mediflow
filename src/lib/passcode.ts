"use client";

import {
  getIdentityScope,
  normalizeIdentity,
  type SessionIdentity,
} from "@/lib/offline/identity";
import {
  authorizeOfflineSessionSignal,
  expireOfflineSessionSignal,
  getOfflineSessionIdentity,
  isOfflineSessionAuthorized,
} from "@/lib/offline/session-signal";

const PASSCODE_INDEX_KEY = "mediflow_passcode_accounts_v2";
const PASSCODE_PREFIX = "mediflow_passcode_v2:";
const VAULT_PREFIX = "mediflow_passcode_vault_v2:";
const REAUTH_PREFIX = "mediflow_reauth_token_v2:";
const LEGACY_KEYS = ["mediflow_passcode_v1", "mediflow_passcode_vault_v1", "mediflow_reauth_token"];

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const VAULT_IV_LENGTH = 12;

interface PasscodeRecord {
  salt: string;
  hash: string;
  attempts: number;
  locked_until?: number;
  owner: SessionIdentity;
}

interface ReauthRecord {
  email: string;
  refresh_token: string;
  identity_scope: string;
  auth_user_id: string;
}

function accountKey(prefix: string, identity: SessionIdentity): string {
  return `${prefix}${identity.user_id}:${identity.organization_id}`;
}

function readIndex(): string[] {
  try {
    const raw = window.localStorage.getItem(PASSCODE_INDEX_KEY);
    if (!raw) return [];
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function writeIndex(userIds: string[]): void {
  window.localStorage.setItem(PASSCODE_INDEX_KEY, JSON.stringify([...new Set(userIds)]));
}

function readRecord(identity: SessionIdentity): PasscodeRecord | null {
  try {
    const raw = window.localStorage.getItem(accountKey(PASSCODE_PREFIX, identity));
    if (!raw) return null;
    const record = JSON.parse(raw) as PasscodeRecord;
    const owner = normalizeIdentity(record.owner);
    if (!owner || getIdentityScope(owner) !== getIdentityScope(identity)) return null;
    return { ...record, owner };
  } catch {
    return null;
  }
}

function writeRecord(identity: SessionIdentity, record: PasscodeRecord): void {
  window.localStorage.setItem(accountKey(PASSCODE_PREFIX, identity), JSON.stringify(record));
}

function bufToB64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBuf(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function pbkdf2(password: string, saltB64: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: b64ToBuf(saltB64), iterations: 100_000 },
    keyMaterial,
    256,
  );
  return bufToB64(bits);
}

function randomB64(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return bufToB64(buf.buffer);
}

function passcodeMaterial(code: string, identity: SessionIdentity): string {
  return `${code}\u0000${getIdentityScope(identity)}`;
}

function equalHash(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

export function hasPasscode(identity?: SessionIdentity | null): boolean {
  if (typeof window === "undefined") return false;
  if (identity) return readRecord(identity) !== null;
  return readIndex().some((accountId) => {
    try {
      return window.localStorage.getItem(`${PASSCODE_PREFIX}${accountId}`) !== null;
    } catch {
      return false;
    }
  });
}

export function canSignInOffline(): boolean {
  return hasPasscode();
}

export async function setPasscode(
  email: string,
  password: string | null | undefined,
  code: string,
  identityValue: SessionIdentity | null | undefined,
): Promise<{ ok: boolean; error?: string }> {
  const identity = normalizeIdentity(identityValue);
  if (!identity) return { ok: false, error: "A verified account identity is required to configure offline access." };
  if (!/^\d{4}$/.test(code)) return { ok: false, error: "Passcode must be exactly 4 digits." };
  if (typeof window === "undefined") return { ok: false, error: "Browser storage is unavailable." };

  const salt = randomB64(16);
  const hash = await pbkdf2(passcodeMaterial(code, identity), salt);
  writeRecord(identity, { salt, hash, attempts: 0, owner: identity });
  writeIndex([...readIndex(), `${identity.user_id}:${identity.organization_id}`]);

  const vaultKey = accountKey(VAULT_PREFIX, identity);
  window.localStorage.removeItem(vaultKey);
  if (email && password) await encryptVault(identity, email, password, code);
  return { ok: true };
}

export async function verifyPasscode(
  code: string,
  expectedAuthUserId?: string,
  expectedEmail?: string,
): Promise<{
  ok: boolean;
  error?: string;
  email?: string;
  password?: string;
  identity?: SessionIdentity;
}> {
  if (typeof window === "undefined") return { ok: false, error: "Browser storage is unavailable." };
  if (!expectedAuthUserId && !expectedEmail?.trim()) {
    return { ok: false, error: "Enter the email address linked to this offline account." };
  }

  const matches: PasscodeRecord[] = [];
  const candidateKeys = Object.keys(window.localStorage).filter((key) => key.startsWith(PASSCODE_PREFIX));
  for (const key of candidateKeys) {
    let record: PasscodeRecord | null = null;
    try {
      const parsed = JSON.parse(window.localStorage.getItem(key) ?? "null") as PasscodeRecord | null;
      const owner = normalizeIdentity(parsed?.owner);
      if (
        !parsed ||
        !owner ||
        (expectedAuthUserId && owner.auth_user_id !== expectedAuthUserId) ||
        (expectedEmail && owner.email?.trim().toLowerCase() !== expectedEmail.trim().toLowerCase())
      ) continue;
      record = { ...parsed, owner };
    } catch {
      continue;
    }
    if (!record) continue;

    if (record.locked_until && Date.now() < record.locked_until) continue;
    const hash = await pbkdf2(passcodeMaterial(code, record.owner), record.salt);
    if (equalHash(hash, record.hash)) matches.push(record);
  }

  if (matches.length > 1) {
    return { ok: false, error: "This passcode matches more than one account. Configure a unique passcode for each account." };
  }
  const matched = matches[0];
  if (!matched) {
    await recordFailedAttempt(code, expectedAuthUserId, expectedEmail);
    if (candidateKeys.length === 0) {
      return { ok: false, error: "Offline access is not configured for a verified account on this device." };
    }
    return { ok: false, error: "Incorrect passcode." };
  }

  writeRecord(matched.owner, { ...matched, attempts: 0, locked_until: undefined });
  const vault = await decryptVault(matched.owner, code);
  if (vault?.identity && getIdentityScope(vault.identity) !== getIdentityScope(matched.owner)) {
    return { ok: false, error: "The saved offline credentials belong to a different account." };
  }
  return {
    ok: true,
    email: vault?.email,
    password: vault?.password,
    identity: matched.owner,
  };
}

async function recordFailedAttempt(code: string, expectedAuthUserId?: string, expectedEmail?: string): Promise<void> {
  const candidateKeys = Object.keys(window.localStorage).filter((key) => key.startsWith(PASSCODE_PREFIX));
  for (const key of candidateKeys) {
    try {
      const record = JSON.parse(window.localStorage.getItem(key) ?? "null") as PasscodeRecord | null;
      const owner = normalizeIdentity(record?.owner);
      if (
        !record ||
        !owner ||
        (expectedAuthUserId && owner.auth_user_id !== expectedAuthUserId) ||
        (expectedEmail && owner.email?.trim().toLowerCase() !== expectedEmail.trim().toLowerCase())
      ) continue;
      const hash = await pbkdf2(passcodeMaterial(code, owner), record.salt);
      if (equalHash(hash, record.hash)) continue;
      const attempts = (record.attempts ?? 0) + 1;
      writeRecord(owner, {
        ...record,
        owner,
        attempts: attempts >= MAX_ATTEMPTS ? 0 : attempts,
        locked_until: attempts >= MAX_ATTEMPTS ? Date.now() + LOCKOUT_MS : undefined,
      });
    } catch {
      // Ignore corrupt records; they cannot authorize offline access.
    }
  }
}

export function clearPasscode(identity?: SessionIdentity | null): void {
  if (typeof window === "undefined") return;
  try {
    if (identity) {
      const grant = getOfflineSessionIdentity();
      if (grant && getIdentityScope(grant) === getIdentityScope(identity)) expireOfflineSessionSignal();
      window.localStorage.removeItem(accountKey(PASSCODE_PREFIX, identity));
      window.localStorage.removeItem(accountKey(VAULT_PREFIX, identity));
      window.localStorage.removeItem(accountKey(REAUTH_PREFIX, identity));
      writeIndex(readIndex().filter((accountId) => accountId !== `${identity.user_id}:${identity.organization_id}`));
    } else {
      for (const key of Object.keys(window.localStorage)) {
        if ([PASSCODE_PREFIX, VAULT_PREFIX, REAUTH_PREFIX].some((prefix) => key.startsWith(prefix))) {
          window.localStorage.removeItem(key);
        }
      }
      window.localStorage.removeItem(PASSCODE_INDEX_KEY);
      for (const key of LEGACY_KEYS) window.localStorage.removeItem(key);
      expireOfflineSessionSignal();
    }
  } catch {
    // Keep other account records and offline transactions untouched.
  }
}

export function storeReauthToken(
  refresh_token: string,
  email: string,
  identityValue: SessionIdentity | null | undefined,
): void {
  const identity = normalizeIdentity(identityValue);
  if (!identity || typeof window === "undefined") return;
  try {
    const record: ReauthRecord = {
      email: email.trim().toLowerCase(),
      refresh_token,
      identity_scope: getIdentityScope(identity) ?? "",
      auth_user_id: identity.auth_user_id,
    };
    window.localStorage.setItem(accountKey(REAUTH_PREFIX, identity), JSON.stringify(record));
  } catch {
    // Reauthentication is an optional offline convenience.
  }
}

export function readReauthToken(identityValue: SessionIdentity | null | undefined): ReauthRecord | null {
  const identity = normalizeIdentity(identityValue);
  if (!identity || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(accountKey(REAUTH_PREFIX, identity));
    if (!raw) return null;
    const record = JSON.parse(raw) as ReauthRecord;
    if (
      !record.email ||
      !record.refresh_token ||
      record.auth_user_id !== identity.auth_user_id ||
      record.identity_scope !== getIdentityScope(identity)
    ) return null;
    return record;
  } catch {
    return null;
  }
}

export function clearReauthToken(identity?: SessionIdentity | null): void {
  if (typeof window === "undefined") return;
  try {
    if (identity) window.localStorage.removeItem(accountKey(REAUTH_PREFIX, identity));
    window.localStorage.removeItem(LEGACY_KEYS[2]);
  } catch {
    // No browser data is removed if storage access fails.
  }
}

async function deriveVaultKey(code: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(`mediflow-vault:${code}`), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode("mediflow-vault-salt"), iterations: 150_000 },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptVault(
  identity: SessionIdentity,
  email: string,
  password: string,
  code: string,
): Promise<boolean> {
  try {
    const key = await deriveVaultKey(code);
    const iv = crypto.getRandomValues(new Uint8Array(VAULT_IV_LENGTH));
    const plain = new TextEncoder().encode(JSON.stringify({ email, password, identity }));
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
    const combined = new Uint8Array(iv.length + cipher.byteLength);
    combined.set(iv, 0);
    combined.set(new Uint8Array(cipher), iv.length);
    window.localStorage.setItem(accountKey(VAULT_PREFIX, identity), bufToB64(combined.buffer));
    return true;
  } catch {
    return false;
  }
}

async function decryptVault(
  identity: SessionIdentity,
  code: string,
): Promise<{ email: string; password: string; identity: SessionIdentity } | null> {
  try {
    const raw = window.localStorage.getItem(accountKey(VAULT_PREFIX, identity));
    if (!raw) return null;
    const combined = new Uint8Array(b64ToBuf(raw));
    const iv = combined.slice(0, VAULT_IV_LENGTH);
    const cipher = combined.slice(VAULT_IV_LENGTH);
    const key = await deriveVaultKey(code);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as {
      email?: unknown;
      password?: unknown;
      identity?: unknown;
    };
    const vaultIdentity = normalizeIdentity(parsed.identity);
    if (
      typeof parsed.email !== "string" ||
      typeof parsed.password !== "string" ||
      !vaultIdentity ||
      getIdentityScope(vaultIdentity) !== getIdentityScope(identity)
    ) return null;
    return { email: parsed.email, password: parsed.password, identity: vaultIdentity };
  } catch {
    return null;
  }
}

export function authorizeOfflineSession(identity: SessionIdentity): boolean {
  return authorizeOfflineSessionSignal(identity);
}

export { isOfflineSessionAuthorized };
