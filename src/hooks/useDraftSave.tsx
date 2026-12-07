import { useState, useEffect, useCallback, useRef } from 'react';
import { reportIfFails } from "@/lib/reportIfFails";
import { supabase } from '@/integrations/supabase/client';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/hooks/use-toast';
import {
  countPurchaseDraftQty,
  PURCHASE_DRAFT_DISCARDED_EVENT,
  PURCHASE_DRAFT_SAVED_EVENT,
  type PurchaseDraftEventDetail,
} from '@/lib/purchaseEntryPersistence';
import { registerUnsavedWorkSource } from '@/lib/unsavedWorkGuard';
import { ENTRY_WINDOW_PARAM, takeEntryWindowClosing } from '@/lib/entryWindows';

export type DraftType = 'purchase' | 'quotation' | 'sale_order' | 'sale_invoice' | 'purchase_order' | 'salesman_sale_order' | 'purchase_return';

const PURCHASE_DRAFT_BROWSER_ONLY_KEY = '_purchaseDraftInBrowser';
/** Supabase JSONB upserts can fail for multi-MB Excel imports — store a stub in DB, full bill in browser. */
const MAX_PURCHASE_DB_DRAFT_BYTES = 1_500_000;

function prepareDraftPayload(data: any, draftType: DraftType): any {
  if (!data) return data;
  const serialized = JSON.stringify(data);
  if (draftType !== 'purchase' || serialized.length <= MAX_PURCHASE_DB_DRAFT_BYTES) {
    return data;
  }

  const lines = Array.isArray(data.lineItems) ? data.lineItems : [];
  return {
    [PURCHASE_DRAFT_BROWSER_ONLY_KEY]: true,
    lineItems: [],
    lineCount: lines.length,
    totalQty: countPurchaseDraftQty(lines),
    billData: data.billData,
    softwareBillNo: data.softwareBillNo,
    billDate: data.billDate,
    roundOff: data.roundOff,
    otherCharges: data.otherCharges,
    discountAmount: data.discountAmount,
    entryMode: data.entryMode,
    isDcPurchase: data.isDcPurchase,
    isEditMode: data.isEditMode,
    editingBillId: data.editingBillId,
    originalLineItems: [],
    savedAt: Date.now(),
  };
}

/**
 * Draft types that keep a browser copy and live-sync the dashboard card. Opt-in: other entry
 * pages reload their form whenever draftData changes, so they must not get extra updates.
 */
const LIVE_DRAFT_TYPES = new Set<DraftType>(['sale_invoice']);

/**
 * Draft types that also keep a copy on this device (localStorage). Field Sales salesmen work
 * on patchy mobile data: a draft held only in the database is lost when the upsert fails or
 * the app is closed offline. This set does not turn on the live dashboard sync above.
 */
export const LOCAL_BACKUP_DRAFT_TYPES = new Set<DraftType>(['sale_invoice', 'salesman_sale_order']);

/**
 * Which copy to reopen: the device copy wins only when it is newer than the database row,
 * i.e. the last database save never landed. Saves write the device copy first, so a draft
 * that did reach the database is never older than its device copy.
 */
export function pickNewerDraftCopy(
  dbUpdatedAt: string | null | undefined,
  local: { savedAt: number; data: unknown } | null,
): 'db' | 'local' {
  if (!local) return 'db';
  const dbMs = dbUpdatedAt ? Date.parse(dbUpdatedAt) : NaN;
  if (!Number.isFinite(dbMs)) return 'local';
  return local.savedAt > dbMs ? 'local' : 'db';
}

/** Every hook instance (entry page + dashboard card) hears saves/deletes of the same draft. */
const DRAFT_CHANGED_EVENT = 'ezzy:draft-changed';

type DraftChangedDetail = {
  orgId: string;
  userId: string;
  draftType: DraftType;
  data: any | null;
  savedAt: number | null;
};

function dispatchDraftChanged(detail: DraftChangedDetail) {
  if (!LIVE_DRAFT_TYPES.has(detail.draftType)) return;
  try {
    window.dispatchEvent(new CustomEvent<DraftChangedDetail>(DRAFT_CHANGED_EVENT, { detail }));
  } catch {
    /* non-browser */
  }
}

/**
 * Browser copy of the draft, written synchronously. The database upsert in beforeunload or
 * a stalled network often never lands, so a reload would otherwise lose the bill.
 * Only LIVE_DRAFT_TYPES; purchase keeps its own browser copy (purchaseEntryPersistence).
 */
function localBackupKey(orgId: string, userId: string, draftType: DraftType) {
  return `ezzy-draft-backup:${orgId}:${userId}:${draftType}`;
}

function writeLocalBackup(orgId: string, userId: string, draftType: DraftType, data: any) {
  if (!LOCAL_BACKUP_DRAFT_TYPES.has(draftType)) return;
  try {
    localStorage.setItem(
      localBackupKey(orgId, userId, draftType),
      JSON.stringify({ savedAt: Date.now(), data }),
    );
  } catch {
    /* storage full or blocked */
  }
}

function readLocalBackup(
  orgId: string,
  userId: string,
  draftType: DraftType,
): { savedAt: number; data: any } | null {
  if (!LOCAL_BACKUP_DRAFT_TYPES.has(draftType)) return null;
  try {
    const raw = localStorage.getItem(localBackupKey(orgId, userId, draftType));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.data == null) return null;
    return { savedAt: Number(parsed.savedAt) || 0, data: parsed.data };
  } catch {
    return null;
  }
}

function clearLocalBackup(orgId: string, userId: string, draftType: DraftType) {
  if (!LOCAL_BACKUP_DRAFT_TYPES.has(draftType)) return;
  try {
    localStorage.removeItem(localBackupKey(orgId, userId, draftType));
  } catch {
    /* blocked */
  }
}

/**
 * Leaving an entry page (switching window, menu, Alt+W) unmounts it. Its unsaved bill is kept
 * here, in this browser tab, at that moment — no network — and put back when the page opens
 * again, so the user returns to the same bill instead of a blank one. The database draft (and
 * the dashboard's "Resume Draft") is unchanged; this copy is removed once the bill is saved,
 * discarded, or taken back.
 */
const RESUME_MAX_CHARS = 2_000_000;

/** Window 1 keeps the plain key; extra windows of the page (Sale Bill 2, 3) add ":wN". */
export function draftResumeKey(orgId: string, userId: string, draftType: DraftType, windowInstance = 1) {
  const base = `ezzy-draft-resume:${orgId}:${userId}:${draftType}`;
  return windowInstance > 1 ? `${base}:${ENTRY_WINDOW_PARAM}${windowInstance}` : base;
}

function writeResumeCopy(orgId: string, userId: string, draftType: DraftType, data: any, windowInstance = 1) {
  try {
    const raw = JSON.stringify(data);
    if (raw.length > RESUME_MAX_CHARS) return; // very large bills rely on the database draft
    sessionStorage.setItem(draftResumeKey(orgId, userId, draftType, windowInstance), raw);
  } catch {
    /* storage full or blocked */
  }
}

function clearResumeCopy(orgId: string, userId: string, draftType: DraftType, windowInstance = 1) {
  try {
    sessionStorage.removeItem(draftResumeKey(orgId, userId, draftType, windowInstance));
  } catch {
    /* blocked */
  }
}

/** Opened for something specific (resume a draft, edit, duplicate, from a quotation…)? */
export function isExplicitEntryOpen(state: unknown, search: string): boolean {
  if (state && typeof state === "object" && Object.keys(state as object).length > 0) return true;
  try {
    const sp = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    return ["id", "saleId", "billId", "edit", "editId", "orderId", "quotationId", "returnId"].some((k) => sp.has(k));
  } catch {
    return false;
  }
}

interface UseDraftSaveOptions {
  autoSaveInterval?: number; // in milliseconds, default 30000 (30 seconds)
  onDraftLoaded?: (data: any) => void;
  /**
   * Which window of the page this is (src/lib/entryWindows.ts). Window 1 (default) keeps the
   * database draft as always. Extra windows (2, 3) keep their bill only in this browser tab
   * (resume copy, also written on reload) and never read, write or delete the database
   * draft, which belongs to window 1.
   */
  windowInstance?: number;
  /** Window id ("sales-invoice~2"), to skip keeping the bill when the window is closed. */
  windowId?: string;
}

export const useDraftSave = (draftType: DraftType, options: UseDraftSaveOptions = {}) => {
  const { autoSaveInterval = 30000, onDraftLoaded, windowInstance = 1, windowId } = options; // 30 seconds default — reduces network overhead for large bills
  const isExtraWindow = windowInstance > 1;
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  const [hasDraft, setHasDraft] = useState(false);
  const [draftData, setDraftData] = useState<any>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentDataRef = useRef<any>(null);
  /**
   * The bill object that was last saved as a draft. Pages hand over a new object only when the
   * bill changes (updateCurrentData), so "same object" means "nothing changed": the 30-second
   * auto-save then has nothing to do. It used to rewrite the whole bill every time (browser
   * backup, database row and three re-renders of the entry page), which paused typing on a
   * large bill (speed review item S4).
   */
  const lastSavedDataRef = useRef<unknown>(null);
  const draftClearedRef = useRef(false); // Track when draft was intentionally cleared
  // Draft writes run one at a time, so an autosave still in flight can't re-create a draft
  // that a later delete (bill saved) already removed.
  const opChainRef = useRef<Promise<unknown>>(Promise.resolve());
  // The unmount cleanup needs the shop and user after the contexts may have changed.
  const orgIdRef = useRef<string | undefined>(currentOrganization?.id);
  const userIdRef = useRef<string | undefined>(user?.id);
  orgIdRef.current = currentOrganization?.id;
  userIdRef.current = user?.id;
  const enqueue = useCallback(<T,>(op: () => Promise<T>): Promise<T> => {
    const run = opChainRef.current.then(op, op);
    opChainRef.current = run.catch(() => undefined);
    return run;
  }, []);

  // Check if draft exists on mount
  const checkDraft = useCallback(async () => {
    if (!currentOrganization?.id || !user?.id) return;
    if (isExtraWindow) return; // the database draft belongs to window 1

    try {
      const { data, error } = await supabase
        .from('drafts')
        .select('*')
        .eq('organization_id', currentOrganization.id)
        .eq('draft_type', draftType)
        .eq('created_by', user.id)
        .maybeSingle();

      if (error) throw error;

      const backup = readLocalBackup(currentOrganization.id, user.id, draftType);
      if (data && pickNewerDraftCopy(data.updated_at, backup) === 'db') {
        setHasDraft(true);
        setDraftData(data.draft_data);
        if (LIVE_DRAFT_TYPES.has(draftType) && data.updated_at) setLastSaved(new Date(data.updated_at));
        return;
      }

      // Database copy never landed (page closed / network dropped): put the browser copy back.
      if (backup) {
        setHasDraft(true);
        setDraftData(backup.data);
        const orgId = currentOrganization.id;
        const userId = user.id;
        void enqueue(async () => {
          const { error: upsertError } = await supabase.from('drafts').upsert({
            organization_id: orgId,
            draft_type: draftType,
            created_by: userId,
            draft_data: backup.data,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'organization_id,draft_type,created_by' });
          if (upsertError) console.error('Error restoring draft backup:', upsertError);
        });
      } else {
        setHasDraft(false);
        setDraftData(null);
      }
    } catch (error) {
      console.error('Error checking draft:', error);
      // Offline: the database cannot be read, but the device copy still can.
      const backup = readLocalBackup(currentOrganization.id, user.id, draftType);
      if (backup) {
        setHasDraft(true);
        setDraftData(backup.data);
      }
    }
  }, [currentOrganization?.id, user?.id, draftType, enqueue, isExtraWindow]);

  useEffect(() => {
    checkDraft();
  }, [checkDraft]);

  // Pages stay mounted as tabs, so a mount-time check goes stale: re-check when the window
  // comes back, and mirror saves/deletes made by the other instance (entry page ↔ dashboard).
  useEffect(() => {
    if (!LIVE_DRAFT_TYPES.has(draftType) || isExtraWindow) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkDraft();
    };
    const onDraftChanged = (event: Event) => {
      const detail = (event as CustomEvent<DraftChangedDetail>).detail;
      if (
        !detail ||
        detail.draftType !== draftType ||
        detail.orgId !== currentOrganization?.id ||
        detail.userId !== user?.id
      ) return;
      setHasDraft(detail.data != null);
      setDraftData(detail.data);
      setLastSaved(detail.savedAt ? new Date(detail.savedAt) : null);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(DRAFT_CHANGED_EVENT, onDraftChanged);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(DRAFT_CHANGED_EVENT, onDraftChanged);
    };
  }, [checkDraft, currentOrganization?.id, user?.id, draftType, isExtraWindow]);

  // Purchase Entry may save/delete draft in another tab — keep dashboard banner in sync.
  useEffect(() => {
    if (draftType !== 'purchase') return;

    const onPurchaseDraftCleared = (event: Event) => {
      const detail = (event as CustomEvent<PurchaseDraftEventDetail>).detail;
      if (!detail || detail.orgId !== currentOrganization?.id || detail.userId !== user?.id) return;
      setHasDraft(false);
      setDraftData(null);
      setLastSaved(null);
      currentDataRef.current = null;
      draftClearedRef.current = true;
      lastSavedDataRef.current = null;
    };

    window.addEventListener(PURCHASE_DRAFT_SAVED_EVENT, onPurchaseDraftCleared);
    window.addEventListener(PURCHASE_DRAFT_DISCARDED_EVENT, onPurchaseDraftCleared);
    return () => {
      window.removeEventListener(PURCHASE_DRAFT_SAVED_EVENT, onPurchaseDraftCleared);
      window.removeEventListener(PURCHASE_DRAFT_DISCARDED_EVENT, onPurchaseDraftCleared);
    };
  }, [currentOrganization?.id, user?.id, draftType]);

  // Save draft
  const saveDraft = useCallback(async (data: any, showToast = false) => {
    if (!currentOrganization?.id || !user?.id) return false;
    
    // Don't save empty data
    if (!data || (Array.isArray(data.lineItems) && data.lineItems.length === 0)) {
      return false;
    }

    const orgId = currentOrganization.id;
    const userId = user.id;
    if (isExtraWindow) {
      // Extra window: keep the bill in this browser tab only (window 1 owns the database draft).
      writeResumeCopy(orgId, userId, draftType, data, windowInstance);
      lastSavedDataRef.current = data;
      return true;
    }
    writeLocalBackup(orgId, userId, draftType, data);

    setIsSaving(true);
    try {
      const draftPayload = prepareDraftPayload(data, draftType);
      const { error } = await enqueue(async () => supabase
        .from('drafts')
        .upsert({
          organization_id: orgId,
          draft_type: draftType,
          created_by: userId,
          draft_data: draftPayload,
          updated_at: new Date().toISOString(),
        }, {
          onConflict: 'organization_id,draft_type,created_by'
        }));

      if (error) throw error;

      lastSavedDataRef.current = data;
      const savedAt = Date.now();
      setHasDraft(true);
      setDraftData(draftPayload);
      setLastSaved(new Date(savedAt));
      dispatchDraftChanged({ orgId, userId, draftType, data: draftPayload, savedAt });
      
      if (showToast) {
        toast({
          title: "Draft Saved",
          description: "Your work has been saved. You can resume later.",
        });
      }
      
      return true;
    } catch (error) {
      console.error('Error saving draft:', error);
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [currentOrganization?.id, user?.id, draftType, enqueue, isExtraWindow, windowInstance]);

  // Load draft
  const loadDraft = useCallback(() => {
    if (draftData && onDraftLoaded) {
      onDraftLoaded(draftData);
    }
    return draftData;
  }, [draftData, onDraftLoaded]);

  // Delete draft
  const deleteDraft = useCallback(async (): Promise<boolean> => {
    if (!currentOrganization?.id || !user?.id) return false;
    const orgId = currentOrganization.id;
    const userId = user.id;

    // Mark cleared before the network call: if it is done after, a bill the user starts
    // meanwhile gets its pending data wiped and never autosaves.
    currentDataRef.current = null;
    draftClearedRef.current = true;
    lastSavedDataRef.current = null;
    if (isExtraWindow) {
      // Saved / new bill in an extra window: forget only this window's kept bill.
      clearResumeCopy(orgId, userId, draftType, windowInstance);
      return true;
    }
    clearLocalBackup(orgId, userId, draftType);
    clearResumeCopy(orgId, userId, draftType);

    try {
      const { error } = await enqueue(async () => supabase
        .from('drafts')
        .delete()
        .eq('organization_id', orgId)
        .eq('draft_type', draftType)
        .eq('created_by', userId));

      if (error) throw error;

      setHasDraft(false);
      setDraftData(null);
      setLastSaved(null);
      dispatchDraftChanged({ orgId, userId, draftType, data: null, savedAt: null });
      return true;
    } catch (error) {
      console.error('Error deleting draft:', error);
      return false;
    }
  }, [currentOrganization?.id, user?.id, draftType, enqueue, isExtraWindow, windowInstance]);

  // Update current data reference for auto-save
  const updateCurrentData = useCallback((data: any) => {
    currentDataRef.current = data;
    // Reset cleared flag when user starts adding new data (allows auto-save for new entries)
    if (data && draftClearedRef.current) {
      draftClearedRef.current = false;
    }
  }, []);

  // Start auto-save timer
  const startAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current) {
      clearInterval(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = setInterval(() => {
      // Unchanged since the last successful save: nothing to write. A failed save did not
      // record the bill, so it is tried again here.
      if (currentDataRef.current && currentDataRef.current !== lastSavedDataRef.current) {
        reportIfFails(saveDraft(currentDataRef.current, false), "save the draft", { silent: true });
      }
    }, autoSaveInterval);
  }, [autoSaveInterval, saveDraft]);

  // Stop auto-save timer
  const stopAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current) {
      clearInterval(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }, []);

  // Cleanup on unmount - SAVE draft before stopping auto-save (only if not intentionally cleared)
  useEffect(() => {
    return () => {
      // Its window was closed (×, Ctrl+W, Alt+W → Delete): an extra window's bill goes with it.
      const closed = windowId ? takeEntryWindowClosing(windowId) : false;
      if (closed && isExtraWindow) {
        if (orgIdRef.current && userIdRef.current) {
          clearResumeCopy(orgIdRef.current, userIdRef.current, draftType, windowInstance);
        }
        stopAutoSave();
        return;
      }
      // Don't save if draft was intentionally cleared (e.g., after successful save)
      if (currentDataRef.current && !draftClearedRef.current) {
        // Leaving with an unsaved bill: keep it for this tab so reopening the page shows it.
        if (orgIdRef.current && userIdRef.current) {
          writeResumeCopy(orgIdRef.current, userIdRef.current, draftType, currentDataRef.current, windowInstance);
        }
        if (!isExtraWindow) reportIfFails(saveDraft(currentDataRef.current, false), "save the draft", { silent: true });
      }
      stopAutoSave();
    };
  }, [stopAutoSave, saveDraft, draftType, windowId, isExtraWindow, windowInstance]);

  /**
   * The bill this page had when the user left it (same browser tab), null when none, or
   * undefined while the shop / user are still loading. Reading it removes it (put back once).
   */
  const takeResumeCopy = useCallback((): any | null | undefined => {
    const orgId = currentOrganization?.id;
    const userId = user?.id;
    if (!orgId || !userId) return undefined; // not signed in to a shop yet: ask again later
    try {
      const key = draftResumeKey(orgId, userId, draftType, windowInstance);
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;
      sessionStorage.removeItem(key);
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }, [currentOrganization?.id, user?.id, draftType, windowInstance]);

  // Entry screens with pending draft data block automatic reloads (deploy skew recovery,
  // silent update). Dashboards using this hook never set current data, so they never block.
  useEffect(
    () =>
      registerUnsavedWorkSource(`draft:${draftType}${isExtraWindow ? `:${ENTRY_WINDOW_PARAM}${windowInstance}` : ""}`, () =>
        Boolean(currentDataRef.current) && !draftClearedRef.current,
      ),
    [draftType, isExtraWindow, windowInstance],
  );

  // Handle beforeunload to save draft (only if not intentionally cleared)
  useEffect(() => {
    const handleBeforeUnload = () => {
      // Don't save if draft was intentionally cleared
      if (currentDataRef.current && !draftClearedRef.current) {
        // saveDraft writes the browser copy synchronously; its network upsert may not land.
        void saveDraft(currentDataRef.current, false);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [saveDraft]);

  return {
    hasDraft,
    draftData,
    isSaving,
    lastSaved,
    saveDraft,
    loadDraft,
    deleteDraft,
    updateCurrentData,
    startAutoSave,
    stopAutoSave,
    checkDraft,
    takeResumeCopy,
  };
};

/**
 * Entry page: when it opens for a new bill, put back the bill it had when the user left it
 * (window switch, menu, Alt+W). Opened for something specific (resume a draft, edit,
 * duplicate…) the kept copy is dropped instead. Runs once.
 */
export function useResumeEntryOnReturn(
  takeResumeCopy: () => any | null | undefined,
  apply: (data: any) => void,
  explicitOpen: boolean,
) {
  const doneRef = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    if (doneRef.current) return;
    const copy = takeResumeCopy();
    if (copy === undefined) return;
    doneRef.current = true;
    if (copy && !explicitOpen) applyRef.current(copy);
  }, [takeResumeCopy, explicitOpen]);
}

