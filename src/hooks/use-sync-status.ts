"use client";

// =============================================================================
// src/hooks/use-sync-status.ts — Reactive sync status
// =============================================================================

// zustand-based sync status store
import { create } from "zustand";
import { flushOutbox, getPendingCount } from "@/lib/offline/sync-engine";

type SyncState = {
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  syncError: string | null;
  setOnline: (v: boolean) => void;
  setPendingCount: (n: number) => void;
  setSyncing: (v: boolean) => void;
  setSyncError: (message: string | null) => void;
};

export const useSyncStore = create<SyncState>((set) => ({
  isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
  pendingCount: 0,
  isSyncing: false,
  syncError: null,
  setOnline: (v) => set({ isOnline: v }),
  setPendingCount: (n) => set({ pendingCount: n }),
  setSyncing: (v) => set({ isSyncing: v }),
  setSyncError: (message) => set({ syncError: message }),
}));

export function useSyncStatus() {
  const isOnline = useSyncStore((s) => s.isOnline);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const isSyncing = useSyncStore((s) => s.isSyncing);
  const syncError = useSyncStore((s) => s.syncError);

  return { isOnline, pendingCount, isSyncing, syncError };
}

let flushing = false;

/** Send the outbox. A thrown flush is stored on the badge; a return clears it. */
export async function flushAndReport(): Promise<void> {
  if (flushing) return;
  flushing = true;
  const { setSyncing, setSyncError, setPendingCount } = useSyncStore.getState();
  setSyncing(true);
  try {
    await flushOutbox();
    setSyncError(null);
  } catch (err) {
    const message = err instanceof Error ? err.message : "No se pudo sincronizar";
    console.error("No se pudo sincronizar", err);
    setSyncError(message);
  } finally {
    flushing = false;
    setSyncing(false);
    try {
      setPendingCount(await getPendingCount());
    } catch {
      // IndexedDB not available — ignore
    }
  }
}
