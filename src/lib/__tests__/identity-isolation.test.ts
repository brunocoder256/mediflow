import { afterEach, describe, expect, it, vi } from "vitest";
import {
  beginIdentityTransition,
  fetchForSession,
  getActiveIdentity,
  getIdentityScope,
  normalizeIdentity,
  setOfflineIdentity,
  setVerifiedIdentity,
  StaleSessionError,
  subscribeToCrossTabTransitions,
} from "@/lib/offline/identity";
import { setPasscode, verifyPasscode } from "@/lib/passcode";
import type { SessionIdentity } from "@/lib/offline/identity";

const accountA: SessionIdentity = {
  auth_user_id: "auth-a",
  user_id: "user-a",
  organization_id: "org-a",
  branch_ids: ["branch-a"],
  permissions: ["sales.read"],
  email: "a@example.test",
};

const accountB: SessionIdentity = {
  auth_user_id: "auth-b",
  user_id: "user-b",
  organization_id: "org-b",
  branch_ids: ["branch-b"],
  permissions: ["sales.read"],
  email: "b@example.test",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("session identity isolation", () => {
  it("only establishes an identity matching the authenticated Supabase user", () => {
    const generation = beginIdentityTransition();

    expect(setVerifiedIdentity(accountA, accountB.auth_user_id, generation)).toBeNull();
    expect(setVerifiedIdentity(accountA, accountA.auth_user_id, generation)).toEqual(normalizeIdentity(accountA));
    expect(getIdentityScope()).toBe(getIdentityScope(accountA));
    expect(getIdentityScope({ ...accountA, branch_ids: ["branch-b"] })).not.toBe(getIdentityScope(accountA));
  });

  it("clears the previous identity before establishing the next account", () => {
    const generationA = beginIdentityTransition();
    setVerifiedIdentity(accountA, accountA.auth_user_id, generationA);

    const generationB = beginIdentityTransition();
    expect(getActiveIdentity()).toBeNull();
    expect(setVerifiedIdentity(accountB, accountB.auth_user_id, generationB)).toEqual(normalizeIdentity(accountB));
  });

  it("rejects a response that completes after an account transition", async () => {
    let resolveFetch!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    })));

    const generationA = beginIdentityTransition();
    setVerifiedIdentity(accountA, accountA.auth_user_id, generationA);
    const request = fetchForSession("/api/customers", {}, generationA);

    const generationB = beginIdentityTransition();
    setVerifiedIdentity(accountB, accountB.auth_user_id, generationB);
    resolveFetch(new Response("{}", { status: 200 }));

    await expect(request).rejects.toBeInstanceOf(StaleSessionError);
  });

  it("does not allow offline identity to make authenticated API requests", async () => {
    const generation = beginIdentityTransition();
    setOfflineIdentity(accountA, generation);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchForSession("/api/customers", {}, generation)).rejects.toThrow(
      "A live, server-verified session is required",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("invalidates another tab when it receives the session-transition storage event", () => {
    const tab = new EventTarget() as EventTarget & { localStorage: Storage };
    const storage = {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    } as unknown as Storage;
    Object.defineProperty(tab, "localStorage", { value: storage });
    vi.stubGlobal("window", tab);
    vi.stubGlobal("BroadcastChannel", undefined);
    const listener = vi.fn();
    const unsubscribe = subscribeToCrossTabTransitions(listener);

    const event = Object.assign(new Event("storage"), { key: "mediflow_session_transition" });
    tab.dispatchEvent(event);

    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
  });

  it("does not authorize Account A's passcode for Account B", async () => {
    const values = new Map<string, string>();
    const storage = {} as Storage & Record<string, unknown>;
    Object.assign(storage, {
      get length() {
        return values.size;
      },
      clear() {
        values.clear();
      },
      getItem(key: string) {
        return values.get(key) ?? null;
      },
      key(index: number) {
        return Array.from(values.keys())[index] ?? null;
      },
      removeItem(key: string) {
        values.delete(key);
        delete storage[key];
      },
      setItem(key: string, value: string) {
        values.set(key, String(value));
        Object.defineProperty(storage, key, {
          configurable: true,
          enumerable: true,
          value: String(value),
          writable: true,
        });
      },
    });
    vi.stubGlobal("window", { localStorage: storage });

    expect(await setPasscode(accountA.email ?? "", undefined, "1234", accountA)).toEqual({ ok: true });

    const wrongAccount = await verifyPasscode("1234", accountB.auth_user_id);
    expect(wrongAccount.ok).toBe(false);
    expect(wrongAccount.identity).toBeUndefined();

    const correctAccount = await verifyPasscode("1234", accountA.auth_user_id);
    expect(correctAccount.ok).toBe(true);
    expect(correctAccount.identity).toEqual(normalizeIdentity(accountA));
  });
});
