"use client";

import * as React from "react";
import {
  fetchForSession,
  getActiveIdentity,
  getActiveIdentityMode,
  getIdentityScope,
  getSessionGeneration,
  isIdentityCurrent,
  setVerifiedIdentity,
  subscribeToIdentityChanges,
} from "@/lib/offline/identity";
import { readUserContext, writeUserContext } from "@/lib/offline/user-context";

export type BranchOption = { id: string; name: string; code: string };

type BranchContextValue = {
  branches: BranchOption[];
  branchIds: string[];
  currentBranchId: string | null;
  defaultBranchId: string | null;
  loading: boolean;
  setCurrentBranch: (id: string) => void;
};

const BranchContext = React.createContext<BranchContextValue | null>(null);
const STORAGE_PREFIX = "mediflow.active_branch:";

function branchStorageKey(identity: NonNullable<ReturnType<typeof getActiveIdentity>>): string {
  return `${STORAGE_PREFIX}${identity.user_id}:${identity.organization_id}`;
}

export function BranchProvider({ children }: { children: React.ReactNode }) {
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [branchIds, setBranchIds] = React.useState<string[]>([]);
  const [defaultBranchId, setDefaultBranchId] = React.useState<string | null>(null);
  const [currentBranchId, setCurrentBranchId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let active = true;
    const load = async () => {
      const identity = getActiveIdentity();
      const scope = getIdentityScope(identity);
      if (!identity || !scope) {
        setBranches([]);
        setBranchIds([]);
        setDefaultBranchId(null);
        setCurrentBranchId(null);
        setLoading(true);
        return;
      }

      const generation = getSessionGeneration();
      const key = branchStorageKey(identity);
      const useLocal = getActiveIdentityMode() === "offline" || !navigator.onLine;
      try {
        let allowed: BranchOption[] = [];
        let ids = [...identity.branch_ids];
        let def: string | null = ids[0] ?? null;

        if (useLocal) {
          const context = readUserContext(identity);
          allowed = (context?.branches ?? []).filter((branch) => ids.includes(branch.id));
        } else {
          const response = await fetchForSession("/api/me", { cache: "no-store" }, generation);
          if (!response.ok) throw new Error(`Could not load branch access (${response.status}).`);
          const me = await response.json();
          if (
            me?.auth_user_id !== identity.auth_user_id ||
            me?.organization_id !== identity.organization_id ||
            !isIdentityCurrent(scope, generation)
          ) return;

          const serverIds = Array.isArray(me.branch_ids)
            ? me.branch_ids.filter((id: unknown): id is string => typeof id === "string")
            : [];
          const serverIdentity = setVerifiedIdentity(me, identity.auth_user_id, generation);
          if (!serverIdentity) return;
          ids = serverIds;
          allowed = Array.isArray(me.branches)
            ? me.branches.filter((branch: BranchOption) => ids.includes(branch.id))
            : [];
          def = typeof me.default_branch_id === "string" && ids.includes(me.default_branch_id)
            ? me.default_branch_id
            : ids[0] ?? null;
          writeUserContext({
            full_name: serverIdentity.full_name ?? "",
            email: serverIdentity.email,
            branches: allowed,
            branch: def,
            organization: me.organization ?? null,
            organization_settings: me.organization_settings ?? undefined,
          }, serverIdentity, generation);
        }

        if (!active || !isIdentityCurrent(getIdentityScope(getActiveIdentity()), generation)) return;
        const stored = window.localStorage.getItem(key);
        const selected = stored && ids.includes(stored) ? stored : def;
        setBranches(allowed);
        setBranchIds(ids);
        setDefaultBranchId(def);
        setCurrentBranchId(selected);
      } catch {
        if (!active || !isIdentityCurrent(scope, generation)) return;
        if (getActiveIdentityMode() === "offline") {
          const context = readUserContext(identity);
          const ids = [...identity.branch_ids];
          const allowed = (context?.branches ?? []).filter((branch) => ids.includes(branch.id));
          const stored = window.localStorage.getItem(key);
          const fallback = stored && ids.includes(stored) ? stored : ids[0] ?? null;
          setBranches(allowed);
          setBranchIds(ids);
          setDefaultBranchId(ids[0] ?? null);
          setCurrentBranchId(fallback);
        }
      } finally {
        if (active && isIdentityCurrent(scope, generation)) setLoading(false);
      }
    };

    void load();
    const unsubscribe = subscribeToIdentityChanges(() => {
      setLoading(true);
      void load();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const setCurrentBranch = React.useCallback((id: string) => {
    const identity = getActiveIdentity();
    if (!identity || !identity.branch_ids.includes(id)) return;
    setCurrentBranchId(id);
    window.localStorage.setItem(branchStorageKey(identity), id);
  }, []);

  return (
    <BranchContext.Provider
      value={{ branches, branchIds, currentBranchId, defaultBranchId, loading, setCurrentBranch }}
    >
      {children}
    </BranchContext.Provider>
  );
}

export function useBranch() {
  const ctx = React.useContext(BranchContext);
  if (!ctx) throw new Error("useBranch must be used within a BranchProvider");
  return ctx;
}
