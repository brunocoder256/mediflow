"use client";

import * as React from "react";
import {
  getActiveIdentity,
  getActiveIdentityMode,
  getIdentityScope,
  getSessionGeneration,
  isIdentityCurrent,
  setVerifiedIdentity,
} from "@/lib/offline/identity";
import { readUserContext, writeUserContext } from "@/lib/offline/user-context";
import { useSessionContext, type SessionMe } from "@/hooks/session-context";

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

function normalizeBranch(value: unknown): BranchOption | null {
  if (!value || typeof value !== "object") return null;
  const branch = value as Record<string, unknown>;
  if (typeof branch.id !== "string" || typeof branch.name !== "string") return null;
  return { id: branch.id, name: branch.name, code: typeof branch.code === "string" ? branch.code : "" };
}

export function BranchProvider({ children }: { children: React.ReactNode }) {
  const { me, loading: sessionLoading } = useSessionContext();
  const [branches, setBranches] = React.useState<BranchOption[]>([]);
  const [branchIds, setBranchIds] = React.useState<string[]>([]);
  const [defaultBranchId, setDefaultBranchId] = React.useState<string | null>(null);
  const [currentBranchId, setCurrentBranchId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    const active = true;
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
      const useLocal = getActiveIdentityMode() === "offline" || !navigator.onLine || sessionLoading;
      try {
        let allowed: BranchOption[] = [];
        let ids = [...identity.branch_ids];
        let def: string | null = ids[0] ?? null;

        if (useLocal) {
          const context = readUserContext(identity);
          allowed = (context?.branches ?? []).filter((branch) => ids.includes(branch.id)).map(normalizeBranch).filter((branch): branch is BranchOption => !!branch);
        } else {
          const serverMe = me as SessionMe | null;
          if (!serverMe) throw new Error("Could not load branch access.");
          if (
            serverMe.auth_user_id !== identity.auth_user_id ||
            serverMe.organization_id !== identity.organization_id ||
            !isIdentityCurrent(scope, generation)
          ) return;

          const branchIds = Array.isArray(serverMe.branch_ids)
            ? serverMe.branch_ids.filter((id: unknown): id is string => typeof id === "string")
            : [];
          const serverIdentity = setVerifiedIdentity(
            { ...serverMe, branch_ids: branchIds, permissions: Array.isArray(serverMe.permissions) ? serverMe.permissions : [] },
            identity.auth_user_id,
            generation,
          );
          if (!serverIdentity) return;
          ids = branchIds;
          allowed = Array.isArray(serverMe.branches)
            ? serverMe.branches.map(normalizeBranch).filter((branch): branch is BranchOption => !!branch && ids.includes(branch.id))
            : [];
          def = typeof serverMe.default_branch_id === "string" && ids.includes(serverMe.default_branch_id)
            ? serverMe.default_branch_id
            : ids[0] ?? null;
          const organization = serverMe.organization && typeof serverMe.organization === "object"
            ? serverMe.organization as Record<string, unknown>
            : null;
          const organizationSettings = serverMe.organization_settings && typeof serverMe.organization_settings === "object"
            ? serverMe.organization_settings as Record<string, unknown>
            : undefined;
          writeUserContext({
            full_name: serverIdentity.full_name ?? "",
            email: serverIdentity.email,
            branches: allowed,
            branch: def,
            organization,
            organization_settings: organizationSettings,
          }, serverIdentity, generation);
        }

        if (!isIdentityCurrent(getIdentityScope(getActiveIdentity()), generation)) return;
        const stored = window.localStorage.getItem(key);
        const selected = stored && ids.includes(stored) ? stored : def;
        setBranches(allowed);
        setBranchIds(ids);
        setDefaultBranchId(def);
        setCurrentBranchId(selected);
      } catch {
        if (!isIdentityCurrent(scope, generation)) return;
        if (getActiveIdentityMode() === "offline" || sessionLoading) {
          const context = readUserContext(identity);
          const ids = [...identity.branch_ids];
          const allowed = (context?.branches ?? []).filter((branch) => ids.includes(branch.id)).map(normalizeBranch).filter((branch): branch is BranchOption => !!branch);
          const stored = window.localStorage.getItem(key);
          const fallback = stored && ids.includes(stored) ? stored : ids[0] ?? null;
          setBranches(allowed);
          setBranchIds(ids);
          setDefaultBranchId(ids[0] ?? null);
          setCurrentBranchId(fallback);
        }
      } finally {
        if (isIdentityCurrent(scope, generation)) setLoading(false);
      }
    };

    void load();
  }, [me, sessionLoading]);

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
