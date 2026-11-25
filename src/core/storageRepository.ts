import {
  ResumeDocument,
  computeDeterministicHash,
  createStableId,
  getResumeContentFingerprint,
  migrateResumeDocument,
} from './resumeSchema';

export const ACTIVE_RESUME_KEY = 'rmp_active_resume_v1';
export const ACTIVE_RESUME_LAST_GOOD_KEY = 'rmp_active_resume_last_good_v1';
export const CORRUPT_BACKUP_PREFIX = 'rmp_corrupt_backup_';
export const CORRUPT_BACKUPS_INDEX_KEY = 'rmp_corrupt_backups_index_v1';
export const MAX_CORRUPT_BACKUPS = 3;

export const DOC_INDEX_KEY = 'rmp_doc_index_v1';
export const DOC_ITEM_PREFIX = 'rmp_doc_item_';
export const SNAPSHOTS_KEY = 'rmp_snapshots_v1';

export const AVATAR_DB_NAME = 'jianjiang_assets_v1';
export const AVATAR_STORE_NAME = 'avatars';
const AVATAR_DB_VERSION = 1;

export const STORAGE_ENVELOPE_VERSION = 1;
const CORRUPT_PREVIEW_MAX_LEN = 160;

export interface StorageEnvelope<T> {
  schemaVersion: number;
  updatedAt: string;
  checksum: string;
  data: T;
}

export interface CorruptBackupMeta {
  key: string;
  sourceKey: string;
  savedAt: string;
  reason: string;
  preview: string;
  byteLength: number;
}

export interface CorruptBackupRecord {
  key: string;
  savedAt: string;
  preview: string;
  rawText: string;
}

export type StorageWriteErrorCode =
  | 'QUOTA_EXCEEDED'
  | 'STORAGE_UNAVAILABLE'
  | 'VALIDATION_FAILED'
  | 'WRITE_FAILED';

export type StorageWriteWarningCode = 'LAST_GOOD_SKIPPED';

export type StorageWriteResult =
  | { ok: true; warning?: StorageWriteWarningCode }
  | { ok: false; error: StorageWriteErrorCode; message?: string };

export interface LoadActiveResumeOptions {
  /** When false, performs pure read/validation without writing cold backups or healing storage during render. */
  heal?: boolean;
}

export interface LoadActiveResumeResult {
  doc: ResumeDocument;
  recoveredFromCorruption: boolean;
  recoveredFromLastGood: boolean;
  upgradedFromLegacy: boolean;
  corruptBackup?: CorruptBackupRecord;
}

interface PendingActiveRecoveryPlan {
  corrupt?: {
    sourceKey: string;
    rawText: string;
    reason: string;
  };
  shouldHealPrimary: boolean;
  committed: boolean;
  committedBackup?: CorruptBackupRecord;
}

interface PendingSnapshotsRecoveryPlan {
  corrupt?: {
    sourceKey: string;
    rawText: string;
    reason: string;
  };
  committed: boolean;
  committedBackup?: CorruptBackupRecord;
}

export interface CommitRecoveryResult {
  committed: boolean;
  corruptBackup?: CorruptBackupRecord;
  writeResult?: StorageWriteResult;
}

const pendingActiveRecoveryPlans = new WeakMap<LoadActiveResumeResult, PendingActiveRecoveryPlan>();
const pendingSnapshotsRecoveryPlans = new WeakMap<
  LoadSnapshotsResult,
  PendingSnapshotsRecoveryPlan
>();

export type ResumeDocRole = 'master' | 'tailored';

export interface ResumeDocMeta {
  id: string;
  title: string;
  role: ResumeDocRole;
  parentId?: string;
  targetJobTitle?: string;
  sourceQueueItemId?: string;
  createdAt: string;
  updatedAt: string;
}

export type ResumeDocMetaPatch = Partial<
  Pick<
    ResumeDocMeta,
    'title' | 'role' | 'parentId' | 'targetJobTitle' | 'sourceQueueItemId' | 'createdAt' | 'updatedAt'
  >
>;

export interface CreateManagedResumeSafeOptions {
  metaPatch?: ResumeDocMetaPatch;
  activate?: ActiveResumeSaveOptions;
  sourceContext?: {
    parentId?: string;
    sourceQueueItemId?: string;
    targetJd?: string;
    targetRole?: string;
  };
}

export type CreateManagedResumeSafeResult =
  | {
      ok: true;
      created: true;
      id: string;
      doc: ResumeDocument;
      reassignedId: boolean;
    }
  | {
      ok: true;
      created: false;
      id: string;
      existingDoc: ResumeDocument;
      existingMeta?: ResumeDocMeta;
      reassignedId: false;
    }
  | {
      ok: false;
      created: false;
      error: StorageWriteErrorCode;
      message?: string;
    };

export interface StoredResumeSnapshot {
  id: string;
  label: string;
  savedAt: string;
  fingerprint: string;
  overallScore: number;
  isBaseline?: boolean;
  document: ResumeDocument;
}

export interface LoadSnapshotsResult {
  snapshots: StoredResumeSnapshot[];
  recoveredFromCorruption: boolean;
  droppedCorruptItems: number;
  corruptBackup?: CorruptBackupRecord;
}

let corruptBackupSeq = 0;

function getLocalStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  if (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
    return true;
  }
  if (e.code === 22 || e.code === 1014) {
    return true;
  }
  return typeof e.message === 'string' && /quota/i.test(e.message);
}

export function computeEnvelopeChecksum(data: unknown): string {
  const serialized = JSON.stringify(data) ?? 'null';
  return computeDeterministicHash(serialized).toString(16).padStart(8, '0');
}

export function createStorageEnvelope<T>(
  data: T,
  schemaVersion = STORAGE_ENVELOPE_VERSION
): StorageEnvelope<T> {
  return {
    schemaVersion,
    updatedAt: new Date().toISOString(),
    checksum: computeEnvelopeChecksum(data),
    data,
  };
}

export function isStorageEnvelope(raw: unknown): raw is StorageEnvelope<unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.schemaVersion === 'number' &&
    typeof obj.updatedAt === 'string' &&
    typeof obj.checksum === 'string' &&
    'data' in obj
  );
}

function unwrapEnvelopeOrLegacy<T>(
  rawText: string
): { ok: true; data: T; fromEnvelope: boolean } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      reason: `JSON_PARSE_ERROR: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (isStorageEnvelope(parsed)) {
    const actualChecksum = computeEnvelopeChecksum(parsed.data);
    if (actualChecksum !== parsed.checksum) {
      return {
        ok: false,
        reason: `CHECKSUM_MISMATCH: expected=${parsed.checksum}, actual=${actualChecksum}`,
      };
    }
    return { ok: true, data: parsed.data as T, fromEnvelope: true };
  }

  return { ok: true, data: parsed as T, fromEnvelope: false };
}

function readCorruptBackupIndexRaw(storage: Storage): CorruptBackupMeta[] {
  try {
    const raw = storage.getItem(CORRUPT_BACKUPS_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CorruptBackupMeta =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as CorruptBackupMeta).key === 'string' &&
        typeof (item as CorruptBackupMeta).savedAt === 'string'
    );
  } catch {
    return [];
  }
}

function writeCorruptBackupIndexRaw(storage: Storage, entries: CorruptBackupMeta[]): void {
  try {
    storage.setItem(CORRUPT_BACKUPS_INDEX_KEY, JSON.stringify(entries));
  } catch {
    // Ignore secondary index write failures so primary recovery never crashes
  }
}

function safeSetItem(key: string, value: string): StorageWriteResult {
  const storage = getLocalStorage();
  if (!storage) {
    return { ok: false, error: 'STORAGE_UNAVAILABLE', message: 'localStorage is unavailable' };
  }

  try {
    storage.setItem(key, value);
    return { ok: true };
  } catch (err) {
    if (!isQuotaExceededError(err)) {
      return {
        ok: false,
        error: 'WRITE_FAILED',
        message: err instanceof Error ? err.message : String(err),
      };
    }

    // Evict cold backups oldest-first in a bounded loop until the write succeeds or backups are exhausted.
    const index = readCorruptBackupIndexRaw(storage);
    while (index.length > 0) {
      const oldest = index.shift();
      if (oldest) {
        try {
          storage.removeItem(oldest.key);
        } catch {
          // ignore
        }
      }
      if (index.length === 0) {
        try {
          storage.removeItem(CORRUPT_BACKUPS_INDEX_KEY);
        } catch {
          // ignore
        }
      } else {
        writeCorruptBackupIndexRaw(storage, index);
      }

      try {
        storage.setItem(key, value);
        return { ok: true };
      } catch (retryErr) {
        if (!isQuotaExceededError(retryErr)) {
          return {
            ok: false,
            error: 'WRITE_FAILED',
            message: retryErr instanceof Error ? retryErr.message : String(retryErr),
          };
        }
      }
    }

    return {
      ok: false,
      error: 'QUOTA_EXCEEDED',
      message: 'Local storage quota exceeded',
    };
  }
}

function safeGetItem(key: string): string | null {
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeRemoveItem(key: string): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

function restoreStorageItem(key: string, previous: string | null): void {
  if (previous === null) safeRemoveItem(key);
  else safeSetItem(key, previous);
}

function buildPreview(rawText: string): string {
  const compact = rawText.replace(/\s+/g, ' ').trim();
  if (compact.length <= CORRUPT_PREVIEW_MAX_LEN) return compact;
  return `${compact.slice(0, CORRUPT_PREVIEW_MAX_LEN)}…`;
}

/**
 * Archives corrupted raw text verbatim into a ring buffer capped at MAX_CORRUPT_BACKUPS (3).
 */
export function archiveCorruptPayload(
  sourceKey: string,
  rawText: string,
  reason: string
): CorruptBackupRecord {
  corruptBackupSeq += 1;
  const savedAt = new Date().toISOString();
  const key = `${CORRUPT_BACKUP_PREFIX}${Date.now()}_${corruptBackupSeq}`;
  const preview = buildPreview(rawText);
  const record: CorruptBackupRecord = { key, savedAt, preview, rawText };

  const storage = getLocalStorage();
  if (!storage) return record;

  const index = readCorruptBackupIndexRaw(storage);

  // Trim ring buffer ahead of writing so we never exceed MAX_CORRUPT_BACKUPS keys
  while (index.length >= MAX_CORRUPT_BACKUPS) {
    const oldest = index.shift();
    if (oldest) {
      safeRemoveItem(oldest.key);
    }
  }

  let stored = false;
  try {
    storage.setItem(key, rawText);
    stored = true;
  } catch (err) {
    if (isQuotaExceededError(err)) {
      while (index.length > 0 && !stored) {
        const oldest = index.shift();
        if (oldest) safeRemoveItem(oldest.key);
        try {
          storage.setItem(key, rawText);
          stored = true;
        } catch {
          // continue evicting older backups
        }
      }
    }
  }

  if (stored) {
    index.push({
      key,
      sourceKey,
      savedAt,
      reason,
      preview,
      byteLength: rawText.length,
    });
    writeCorruptBackupIndexRaw(storage, index);
  }

  return record;
}

export function listCorruptBackups(): CorruptBackupMeta[] {
  const storage = getLocalStorage();
  if (!storage) return [];
  return readCorruptBackupIndexRaw(storage);
}

export function readCorruptBackupRaw(key: string): string | null {
  if (!key.startsWith(CORRUPT_BACKUP_PREFIX)) return null;
  return safeGetItem(key);
}

export function clearCorruptBackups(): void {
  const storage = getLocalStorage();
  if (!storage) return;
  const index = readCorruptBackupIndexRaw(storage);
  for (const item of index) {
    safeRemoveItem(item.key);
  }
  safeRemoveItem(CORRUPT_BACKUPS_INDEX_KEY);
}

function parseResumeFromRawText(
  rawText: string
): { ok: true; doc: ResumeDocument; fromEnvelope: boolean } | { ok: false; reason: string } {
  const unwrapped = unwrapEnvelopeOrLegacy<unknown>(rawText);
  if (!unwrapped.ok) return unwrapped;

  if (!unwrapped.data || typeof unwrapped.data !== 'object' || Array.isArray(unwrapped.data)) {
    return { ok: false, reason: 'INVALID_RESUME_ROOT' };
  }

  try {
    const migrated = migrateResumeDocument(unwrapped.data);
    return { ok: true, doc: migrated, fromEnvelope: unwrapped.fromEnvelope };
  } catch (err) {
    return {
      ok: false,
      reason: `SCHEMA_MIGRATION_ERROR: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function syncIndexedDocumentQuietly(
  doc: ResumeDocument,
  serializedEnvelope: string,
  updatedAt: string
): void {
  const rawIndex = safeGetItem(DOC_INDEX_KEY);
  if (rawIndex === null) return;

  const unwrapped = unwrapEnvelopeOrLegacy<unknown>(rawIndex);
  if (!unwrapped.ok || !Array.isArray(unwrapped.data)) return;

  const list: ResumeDocMeta[] = [];
  const seen = new Set<string>();
  for (const item of unwrapped.data) {
    const meta = sanitizeDocMeta(item);
    if (meta && !seen.has(meta.id)) {
      seen.add(meta.id);
      list.push(meta);
    }
  }

  const existingIdx = list.findIndex((item) => item.id === doc.id);
  if (existingIdx < 0) return;

  const itemRes = safeSetItem(getDocItemKey(doc.id), serializedEnvelope);
  if (!itemRes.ok) return;

  const existing = list[existingIdx];
  const nextTargetJobTitle = doc.targetRole?.trim() || undefined;
  const nextMeta: ResumeDocMeta = {
    ...existing,
    title: doc.title?.trim() || existing.title || '未命名简历',
    updatedAt,
  };
  if (nextTargetJobTitle) {
    nextMeta.targetJobTitle = nextTargetJobTitle;
  } else {
    delete nextMeta.targetJobTitle;
  }
  list[existingIdx] = nextMeta;
  writeDocIndex(list);
}

export type ActiveResumeSaveOptions = { lastGood?: 'required' | 'preserve' };

/** Rolling autosave is best effort; destructive switches can require both slots. */
export function saveActiveResume(
  doc: ResumeDocument,
  { lastGood }: ActiveResumeSaveOptions = {}
): StorageWriteResult {
  let validated: ResumeDocument;
  try {
    validated = migrateResumeDocument(doc);
  } catch (err) {
    return {
      ok: false,
      error: 'VALIDATION_FAILED',
      message: err instanceof Error ? err.message : String(err),
    };
  }

  const envelope = createStorageEnvelope(validated);
  const serialized = JSON.stringify(envelope);
  const previousPrimary = lastGood === 'required' ? safeGetItem(ACTIVE_RESUME_KEY) : null;
  const backup = lastGood === undefined ? readRecoverableResumeSlot(ACTIVE_RESUME_LAST_GOOD_KEY) : null;
  // An unindexed backup can be the only copy of a different draft, even if active is valid.
  const preserveBackup = lastGood === 'preserve' || Boolean(
    backup && backup.id !== validated.id && !listResumeDocuments().some((meta) => meta.id === backup.id)
  );

  const primaryRes = safeSetItem(ACTIVE_RESUME_KEY, serialized);
  if (!primaryRes.ok) {
    return primaryRes;
  }

  const backupRes = preserveBackup ? undefined : safeSetItem(ACTIVE_RESUME_LAST_GOOD_KEY, serialized);
  if (backupRes?.ok === false && lastGood === 'required') {
    restoreStorageItem(ACTIVE_RESUME_KEY, previousPrimary);
    return backupRes;
  }

  syncIndexedDocumentQuietly(validated, serialized, envelope.updatedAt);
  return backupRes?.ok === false ? { ok: true, warning: 'LAST_GOOD_SKIPPED' } : { ok: true };
}

function findExistingCorruptBackupMatch(
  sourceKey: string,
  rawText: string
): CorruptBackupRecord | null {
  const backups = listCorruptBackups();
  for (let i = backups.length - 1; i >= 0; i -= 1) {
    const meta = backups[i];
    if (meta.sourceKey !== sourceKey) continue;
    const storedRaw = readCorruptBackupRaw(meta.key);
    if (storedRaw === rawText) {
      return {
        key: meta.key,
        savedAt: meta.savedAt,
        preview: meta.preview,
        rawText: storedRaw,
      };
    }
  }
  return null;
}

/**
 * Idempotently persists deferred corrupt cold-backup and primary-slot healing from a read-only `loadActiveResume(..., { heal: false })`.
 */
export function commitActiveResumeRecovery(
  result: LoadActiveResumeResult,
  { healPrimary = true }: { healPrimary?: boolean } = {}
): CommitRecoveryResult {
  const plan = pendingActiveRecoveryPlans.get(result);
  if (!plan) {
    return { committed: false, corruptBackup: result.corruptBackup };
  }
  if (plan.committed) {
    return { committed: false, corruptBackup: plan.committedBackup ?? result.corruptBackup };
  }
  plan.committed = true;

  let persistedBackup = result.corruptBackup;
  if (plan.corrupt) {
    const existingMatch = findExistingCorruptBackupMatch(
      plan.corrupt.sourceKey,
      plan.corrupt.rawText
    );

    if (existingMatch) {
      persistedBackup = existingMatch;
    } else {
      persistedBackup = archiveCorruptPayload(
        plan.corrupt.sourceKey,
        plan.corrupt.rawText,
        plan.corrupt.reason
      );
    }
    plan.committedBackup = persistedBackup;
    result.corruptBackup = persistedBackup;
  }

  let writeResult: StorageWriteResult | undefined;
  if (healPrimary && plan.shouldHealPrimary) {
    // Only heal when the slot has not already been replaced by a newer save.
    const currentPrimary = safeGetItem(ACTIVE_RESUME_KEY);
    const shouldWrite = !plan.corrupt || currentPrimary === plan.corrupt.rawText;
    if (shouldWrite) {
      writeResult = saveActiveResume(result.doc);
    }
  }

  return {
    committed: Boolean(plan.corrupt || writeResult),
    corruptBackup: persistedBackup,
    writeResult,
  };
}

/**
 * Loads the active resume with backward-compatible legacy JSON upgrade,
 * automatic corrupt payload cold-backup, and `last_good` rollback.
 * Pass `{ heal: false }` during React render to defer storage mutations to `commitActiveResumeRecovery`.
 */
export function loadActiveResume(
  fallbackDoc: ResumeDocument,
  options?: LoadActiveResumeOptions
): LoadActiveResumeResult {
  const shouldHeal = options?.heal ?? true;
  const safeFallback = migrateResumeDocument(fallbackDoc);
  const primaryRaw = safeGetItem(ACTIVE_RESUME_KEY);

  if (primaryRaw === null) {
    const lastGoodRaw = safeGetItem(ACTIVE_RESUME_LAST_GOOD_KEY);
    if (lastGoodRaw !== null) {
      const lastGoodParsed = parseResumeFromRawText(lastGoodRaw);
      if (lastGoodParsed.ok) {
        const result: LoadActiveResumeResult = {
          doc: lastGoodParsed.doc,
          recoveredFromCorruption: false,
          recoveredFromLastGood: true,
          upgradedFromLegacy: !lastGoodParsed.fromEnvelope,
        };
        pendingActiveRecoveryPlans.set(result, {
          shouldHealPrimary: true,
          committed: false,
        });
        if (shouldHeal) {
          commitActiveResumeRecovery(result);
        }
        return result;
      }
    }
    return {
      doc: safeFallback,
      recoveredFromCorruption: false,
      recoveredFromLastGood: false,
      upgradedFromLegacy: false,
    };
  }

  const primaryParsed = parseResumeFromRawText(primaryRaw);
  if (primaryParsed.ok) {
    const upgradedFromLegacy = !primaryParsed.fromEnvelope;
    const hasLastGood = safeGetItem(ACTIVE_RESUME_LAST_GOOD_KEY) !== null;
    const result: LoadActiveResumeResult = {
      doc: primaryParsed.doc,
      recoveredFromCorruption: false,
      recoveredFromLastGood: false,
      upgradedFromLegacy,
    };
    if (upgradedFromLegacy || !hasLastGood) {
      pendingActiveRecoveryPlans.set(result, {
        shouldHealPrimary: true,
        committed: false,
      });
      if (shouldHeal) {
        commitActiveResumeRecovery(result);
      }
    }
    return result;
  }

  // Primary slot is corrupted: determine fallback target first, then archive/heal immediately or defer to commitActiveResumeRecovery.
  const previewBackup: CorruptBackupRecord = {
    key: '',
    savedAt: new Date().toISOString(),
    preview: buildPreview(primaryRaw),
    rawText: primaryRaw,
  };

  const lastGoodRaw = safeGetItem(ACTIVE_RESUME_LAST_GOOD_KEY);
  let recoveredFromLastGood = false;
  let resolvedDoc = safeFallback;
  if (lastGoodRaw !== null) {
    const lastGoodParsed = parseResumeFromRawText(lastGoodRaw);
    if (lastGoodParsed.ok) {
      recoveredFromLastGood = true;
      resolvedDoc = lastGoodParsed.doc;
    }
  }

  const result: LoadActiveResumeResult = {
    doc: resolvedDoc,
    recoveredFromCorruption: true,
    recoveredFromLastGood,
    upgradedFromLegacy: false,
    corruptBackup: previewBackup,
  };

  pendingActiveRecoveryPlans.set(result, {
    corrupt: {
      sourceKey: ACTIVE_RESUME_KEY,
      rawText: primaryRaw,
      reason: primaryParsed.reason,
    },
    shouldHealPrimary: recoveredFromLastGood,
    committed: false,
  });

  if (shouldHeal) {
    commitActiveResumeRecovery(result);
  }

  return result;
}

function getDocItemKey(id: string): string {
  return `${DOC_ITEM_PREFIX}${id}`;
}

function sanitizeDocMeta(raw: unknown): ResumeDocMeta | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  const now = new Date().toISOString();
  const role: ResumeDocRole = obj.role === 'master' ? 'master' : 'tailored';
  const meta: ResumeDocMeta = {
    id: obj.id.trim(),
    title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : '未命名简历',
    role,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : now,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : now,
  };
  if (typeof obj.parentId === 'string' && obj.parentId.trim()) {
    meta.parentId = obj.parentId.trim();
  }
  if (typeof obj.targetJobTitle === 'string' && obj.targetJobTitle.trim()) {
    meta.targetJobTitle = obj.targetJobTitle.trim();
  }
  if (typeof obj.sourceQueueItemId === 'string' && obj.sourceQueueItemId.trim()) {
    meta.sourceQueueItemId = obj.sourceQueueItemId.trim();
  }
  return meta;
}

function writeDocIndex(entries: ResumeDocMeta[]): StorageWriteResult {
  const envelope = createStorageEnvelope(entries);
  return safeSetItem(DOC_INDEX_KEY, JSON.stringify(envelope));
}

export function listResumeDocuments(): ResumeDocMeta[] {
  const raw = safeGetItem(DOC_INDEX_KEY);
  if (raw === null) return [];

  const unwrapped = unwrapEnvelopeOrLegacy<unknown>(raw);
  if (!unwrapped.ok || !Array.isArray(unwrapped.data)) {
    archiveCorruptPayload(
      DOC_INDEX_KEY,
      raw,
      unwrapped.ok ? 'DOC_INDEX_NOT_ARRAY' : unwrapped.reason
    );
    return [];
  }

  const valid: ResumeDocMeta[] = [];
  const seen = new Set<string>();
  for (const item of unwrapped.data) {
    const meta = sanitizeDocMeta(item);
    if (meta && !seen.has(meta.id)) {
      seen.add(meta.id);
      valid.push(meta);
    }
  }
  return valid;
}

export function loadResumeDocumentById(id: string): ResumeDocument | null {
  const trimmedId = id.trim();
  if (!trimmedId) return null;
  const key = getDocItemKey(trimmedId);
  const raw = safeGetItem(key);
  if (raw === null) return null;

  const parsed = parseResumeFromRawText(raw);
  if (!parsed.ok) {
    archiveCorruptPayload(key, raw, parsed.reason);
    return null;
  }
  return parsed.doc;
}

export function saveResumeDocumentById(
  id: string,
  doc: ResumeDocument,
  metaPatch?: ResumeDocMetaPatch,
  activate?: ActiveResumeSaveOptions
): StorageWriteResult {
  const trimmedId = id.trim();
  if (!trimmedId) {
    return { ok: false, error: 'VALIDATION_FAILED', message: 'Document id is required' };
  }

  let validated: ResumeDocument;
  try {
    validated = migrateResumeDocument({ ...doc, id: trimmedId });
  } catch (err) {
    return {
      ok: false,
      error: 'VALIDATION_FAILED',
      message: err instanceof Error ? err.message : String(err),
    };
  }

  const itemEnvelope = createStorageEnvelope(validated);
  const itemKey = getDocItemKey(trimmedId);
  const previousItem = safeGetItem(itemKey);
  const previousIndex = activate ? safeGetItem(DOC_INDEX_KEY) : null;
  const itemRes = safeSetItem(itemKey, JSON.stringify(itemEnvelope));
  if (!itemRes.ok) {
    return itemRes;
  }

  const now = new Date().toISOString();
  const list = listResumeDocuments();
  const existingIdx = list.findIndex((item) => item.id === trimmedId);
  const existing = existingIdx >= 0 ? list[existingIdx] : undefined;

  const nextRole: ResumeDocRole =
    metaPatch?.role ?? existing?.role ?? (list.length === 0 ? 'master' : 'tailored');
  const nextTitle =
    (metaPatch?.title !== undefined ? metaPatch.title.trim() : '') ||
    validated.title ||
    existing?.title ||
    '未命名简历';
  const nextParentId =
    metaPatch && 'parentId' in metaPatch ? metaPatch.parentId?.trim() || undefined : existing?.parentId;
  const nextTargetJobTitle =
    metaPatch && 'targetJobTitle' in metaPatch
      ? metaPatch.targetJobTitle?.trim() || undefined
      : existing?.targetJobTitle || validated.targetRole || undefined;
  const nextSourceQueueItemId =
    metaPatch && 'sourceQueueItemId' in metaPatch
      ? metaPatch.sourceQueueItemId?.trim() || undefined
      : existing?.sourceQueueItemId;

  const nextMeta: ResumeDocMeta = {
    id: trimmedId,
    title: nextTitle,
    role: nextRole,
    createdAt: metaPatch?.createdAt || existing?.createdAt || now,
    updatedAt: metaPatch?.updatedAt || now,
    ...(nextParentId ? { parentId: nextParentId } : {}),
    ...(nextTargetJobTitle ? { targetJobTitle: nextTargetJobTitle } : {}),
    ...(nextSourceQueueItemId ? { sourceQueueItemId: nextSourceQueueItemId } : {}),
  };

  if (existingIdx >= 0) {
    list[existingIdx] = nextMeta;
  } else {
    list.push(nextMeta);
  }

  const indexRes = writeDocIndex(list);
  if (!indexRes.ok) {
    restoreStorageItem(itemKey, previousItem);
    return indexRes;
  }

  if (activate) {
    const activeRes = saveActiveResume(validated, activate);
    if (!activeRes.ok) {
      restoreStorageItem(itemKey, previousItem);
      restoreStorageItem(DOC_INDEX_KEY, previousIndex);
      return activeRes;
    }
  }
  return { ok: true };
}

function normalizeSourceText(text: string | undefined): string {
  return (text || '').trim().replace(/\s+/g, ' ');
}

function isSameManagedDerivationSource(
  existingDoc: ResumeDocument,
  existingMeta: ResumeDocMeta | undefined,
  incomingDoc: ResumeDocument,
  options?: CreateManagedResumeSafeOptions
): boolean {
  const expectedParentId =
    options?.sourceContext?.parentId?.trim() || options?.metaPatch?.parentId?.trim() || '';
  const expectedQueueItemId =
    options?.sourceContext?.sourceQueueItemId?.trim() ||
    options?.metaPatch?.sourceQueueItemId?.trim() ||
    '';
  const expectedJd = normalizeSourceText(options?.sourceContext?.targetJd ?? incomingDoc.targetJd);
  const expectedRole = normalizeSourceText(options?.sourceContext?.targetRole ?? incomingDoc.targetRole);
  const incomingRole = options?.metaPatch?.role ?? (expectedParentId ? 'tailored' : undefined);

  // Never treat an existing master document as a derived tailored copy.
  if (existingMeta?.role === 'master' && incomingRole === 'tailored') {
    return false;
  }

  // Explicit parentId or queueItemId disagreement means an ID collision from a different source.
  if (expectedParentId && existingMeta?.parentId && existingMeta.parentId !== expectedParentId) {
    return false;
  }
  if (
    expectedQueueItemId &&
    existingMeta?.sourceQueueItemId &&
    existingMeta.sourceQueueItemId !== expectedQueueItemId
  ) {
    return false;
  }

  // Exact queue item binding match (even if the user later edited body, title, or JD).
  if (
    expectedQueueItemId &&
    existingMeta?.sourceQueueItemId &&
    existingMeta.sourceQueueItemId === expectedQueueItemId
  ) {
    return true;
  }

  const existingJd = normalizeSourceText(existingDoc.targetJd);
  const existingRole = normalizeSourceText(existingDoc.targetRole || existingMeta?.targetJobTitle);

  // Same master parent + consistent JD / role binding (or deterministic master-hash ID prefix without conflicting JD).
  if (expectedParentId && existingMeta?.parentId === expectedParentId) {
    if (expectedJd && existingJd && expectedJd === existingJd) return true;
    if (!expectedJd && !existingJd && (!expectedRole || !existingRole || expectedRole === existingRole)) {
      return true;
    }
    const masterPrefix = `tailored-${computeDeterministicHash(expectedParentId).toString(16)}-`;
    if (
      existingDoc.id.startsWith(masterPrefix) &&
      (!expectedRole || !existingRole || expectedRole === existingRole)
    ) {
      return true;
    }
    return false;
  }

  // Unindexed or parentless legacy copy with identical JD binding.
  if (!expectedParentId && !existingMeta?.parentId && expectedJd && existingJd === expectedJd) {
    return true;
  }

  return false;
}

function allocateUniqueManagedDocId(baseId: string, existingIds: Set<string>): string {
  const cleanBase = baseId.trim() || 'tailored';
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const suffix = createStableId('copy').replace(/^copy-/, '');
    const candidate = `${cleanBase}-${suffix}`;
    if (!existingIds.has(candidate) && safeGetItem(getDocItemKey(candidate)) === null) {
      return candidate;
    }
  }
  return createStableId('tailored');
}

/**
 * Non-destructive create-only managed document write:
 * - If `doc.id` already exists with the same derivation source (same master/JD/queue binding),
 *   returns `{ ok: true, created: false, id, existingDoc }` without overwriting user edits or avatar.
 * - If `doc.id` collides with a clearly different source, allocates a fresh unique ID and writes to it.
 */
export function saveManagedResumeIfAbsent(
  doc: ResumeDocument,
  options?: CreateManagedResumeSafeOptions
): CreateManagedResumeSafeResult {
  let validated: ResumeDocument;
  try {
    validated = migrateResumeDocument(doc);
  } catch (err) {
    return {
      ok: false,
      created: false,
      error: 'VALIDATION_FAILED',
      message: err instanceof Error ? err.message : String(err),
    };
  }

  const requestedId = validated.id.trim() || createStableId('tailored');
  const list = listResumeDocuments();
  const existingMeta = list.find((item) => item.id === requestedId);
  const existingDoc = loadResumeDocumentById(requestedId);

  const mergedMetaPatch: ResumeDocMetaPatch = {
    ...options?.metaPatch,
    ...(options?.sourceContext?.parentId && !options?.metaPatch?.parentId
      ? { parentId: options.sourceContext.parentId }
      : {}),
    ...(options?.sourceContext?.sourceQueueItemId && !options?.metaPatch?.sourceQueueItemId
      ? { sourceQueueItemId: options.sourceContext.sourceQueueItemId }
      : {}),
    ...(options?.sourceContext?.targetRole && !options?.metaPatch?.targetJobTitle
      ? { targetJobTitle: options.sourceContext.targetRole }
      : {}),
  };

  if (existingDoc) {
    if (isSameManagedDerivationSource(existingDoc, existingMeta, validated, options)) {
      if (!existingMeta) {
        // Restore missing index pointer without touching the existing document payload or avatar.
        const now = new Date().toISOString();
        const repairedMeta: ResumeDocMeta = {
          id: existingDoc.id,
          title: existingDoc.title || '未命名简历',
          role: mergedMetaPatch.role ?? (list.length === 0 ? 'master' : 'tailored'),
          createdAt: existingDoc.updatedAt || now,
          updatedAt: existingDoc.updatedAt || now,
          ...(mergedMetaPatch.parentId ? { parentId: mergedMetaPatch.parentId } : {}),
          ...(existingDoc.targetRole?.trim() ? { targetJobTitle: existingDoc.targetRole.trim() } : {}),
          ...(mergedMetaPatch.sourceQueueItemId
            ? { sourceQueueItemId: mergedMetaPatch.sourceQueueItemId }
            : {}),
        };
        writeDocIndex([...list, repairedMeta]);
      }
      return {
        ok: true,
        created: false,
        id: existingDoc.id,
        existingDoc,
        existingMeta,
        reassignedId: false,
      };
    }

    const existingIds = new Set(list.map((item) => item.id));
    existingIds.add(requestedId);
    const uniqueId = allocateUniqueManagedDocId(requestedId, existingIds);
    const reassignedDoc: ResumeDocument = { ...validated, id: uniqueId };
    const saveRes = saveResumeDocumentById(uniqueId, reassignedDoc, mergedMetaPatch, options?.activate);
    if (!saveRes.ok) {
      return {
        ok: false,
        created: false,
        error: saveRes.error,
        message: saveRes.message,
      };
    }
    return {
      ok: true,
      created: true,
      id: uniqueId,
      doc: reassignedDoc,
      reassignedId: true,
    };
  }

  const targetDoc: ResumeDocument = validated.id === requestedId ? validated : { ...validated, id: requestedId };
  const saveRes = saveResumeDocumentById(requestedId, targetDoc, mergedMetaPatch, options?.activate);
  if (!saveRes.ok) {
    return {
      ok: false,
      created: false,
      error: saveRes.error,
      message: saveRes.message,
    };
  }
  return {
    ok: true,
    created: true,
    id: requestedId,
    doc: targetDoc,
    reassignedId: false,
  };
}

export const createManagedResumeSafe = saveManagedResumeIfAbsent;

export function deleteResumeDocumentById(id: string): boolean {
  const trimmedId = id.trim();
  if (!trimmedId) return false;
  const list = listResumeDocuments();
  const filtered = list.filter((item) => item.id !== trimmedId);
  const existedInIndex = filtered.length !== list.length;
  const itemKey = getDocItemKey(trimmedId);
  const existedInStorage = safeGetItem(itemKey) !== null;

  if (existedInIndex) {
    const cleanedList: ResumeDocMeta[] = filtered.map((item) => {
      if (item.parentId !== trimmedId) return item;
      const { parentId: _removed, ...rest } = item;
      return rest;
    });
    if (cleanedList.length > 0 && !cleanedList.some((item) => item.role === 'master')) {
      const { parentId: _removed, ...firstRest } = cleanedList[0];
      cleanedList[0] = {
        ...firstRest,
        role: 'master',
      };
    }
    if (!writeDocIndex(cleanedList).ok) return false;
  }
  if (existedInStorage) {
    safeRemoveItem(itemKey);
    if (safeGetItem(itemKey) !== null) {
      if (existedInIndex) writeDocIndex(list);
      return false;
    }
  }
  return existedInIndex || existedInStorage;
}

function readRecoverableResumeSlot(key: string): ResumeDocument | null {
  const raw = safeGetItem(key);
  const parsed = raw === null ? null : parseResumeFromRawText(raw);
  return parsed?.ok ? parsed.doc : null;
}

interface RecoverableResumeSlot {
  doc: ResumeDocument;
  source: 'active' | 'last_good';
}

export function readRecoverableActiveResume(): RecoverableResumeSlot | null {
  const primary = readRecoverableResumeSlot(ACTIVE_RESUME_KEY);
  if (primary) return { doc: primary, source: 'active' };
  const backup = readRecoverableResumeSlot(ACTIVE_RESUME_LAST_GOOD_KEY);
  return backup ? { doc: backup, source: 'last_good' } : null;
}

/** Inspect both slots: a valid primary does not rule out a different recoverable backup. */
export function readRecoverableResumeSlots(): RecoverableResumeSlot[] {
  const first = readRecoverableActiveResume();
  if (!first) return [];
  const backup = first.source === 'active' ? readRecoverableResumeSlot(ACTIVE_RESUME_LAST_GOOD_KEY) : null;
  return backup ? [first, { doc: backup, source: 'last_good' }] : [first];
}

/**
 * Registers the current active resume as the default master document on first initialization
 * while keeping `rmp_active_resume_v1` and `rmp_doc_item_<id>` synchronized.
 * When `options.maxDocuments` is provided and the index is already at capacity, an unregistered
 * active document is NOT appended past the quota cap.
 */
export function ensureDefaultMasterIndex(
  activeDoc: ResumeDocument,
  options?: { maxDocuments?: number }
): ResumeDocMeta[] {
  const validated = migrateResumeDocument(activeDoc);
  const currentList = listResumeDocuments();
  const existing = currentList.find((item) => item.id === validated.id);
  const hasAnyMaster = currentList.some((item) => item.role === 'master');
  const maxDocuments = options?.maxDocuments;

  if (!existing) {
    if (typeof maxDocuments === 'number' && currentList.length >= maxDocuments) {
      return currentList;
    }
    const role: ResumeDocRole = hasAnyMaster ? 'tailored' : 'master';
    saveResumeDocumentById(validated.id, validated, {
      title: validated.title,
      role,
      targetJobTitle: validated.targetRole || undefined,
    });
  } else if (safeGetItem(getDocItemKey(validated.id)) === null) {
    saveResumeDocumentById(validated.id, validated, {
      role: existing.role,
    });
  }

  // Keep legacy single-doc active slot synchronized with the active document
  const backup = readRecoverableResumeSlot(ACTIVE_RESUME_LAST_GOOD_KEY);
  saveActiveResume(validated, { lastGood: backup && backup.id !== validated.id ? 'preserve' : undefined });
  return listResumeDocuments();
}

export function commitSnapshotsRecovery(result: LoadSnapshotsResult): CommitRecoveryResult {
  const plan = pendingSnapshotsRecoveryPlans.get(result);
  if (!plan || !plan.corrupt) {
    return { committed: false, corruptBackup: result.corruptBackup };
  }
  if (plan.committed) {
    return { committed: false, corruptBackup: plan.committedBackup ?? result.corruptBackup };
  }
  plan.committed = true;

  const existingMatch = findExistingCorruptBackupMatch(plan.corrupt.sourceKey, plan.corrupt.rawText);
  const persistedBackup =
    existingMatch ??
    archiveCorruptPayload(plan.corrupt.sourceKey, plan.corrupt.rawText, plan.corrupt.reason);

  plan.committedBackup = persistedBackup;
  result.corruptBackup = persistedBackup;
  return {
    committed: !existingMatch,
    corruptBackup: persistedBackup,
  };
}

export function loadSnapshotsSafe(options?: LoadActiveResumeOptions): LoadSnapshotsResult {
  const shouldHeal = options?.heal ?? true;
  const raw = safeGetItem(SNAPSHOTS_KEY);
  if (raw === null) {
    return {
      snapshots: [],
      recoveredFromCorruption: false,
      droppedCorruptItems: 0,
    };
  }

  const unwrapped = unwrapEnvelopeOrLegacy<unknown>(raw);
  if (!unwrapped.ok || !Array.isArray(unwrapped.data)) {
    const reason = unwrapped.ok ? 'SNAPSHOTS_NOT_ARRAY' : unwrapped.reason;
    const result: LoadSnapshotsResult = {
      snapshots: [],
      recoveredFromCorruption: true,
      droppedCorruptItems: 0,
      corruptBackup: {
        key: '',
        savedAt: new Date().toISOString(),
        preview: buildPreview(raw),
        rawText: raw,
      },
    };
    pendingSnapshotsRecoveryPlans.set(result, {
      corrupt: { sourceKey: SNAPSHOTS_KEY, rawText: raw, reason },
      committed: false,
    });
    if (shouldHeal) {
      commitSnapshotsRecovery(result);
    }
    return result;
  }

  const valid: StoredResumeSnapshot[] = [];
  let droppedCorruptItems = 0;

  for (const item of unwrapped.data) {
    try {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        droppedCorruptItems += 1;
        continue;
      }
      const record = item as Record<string, unknown>;
      const migratedDoc = migrateResumeDocument(record.document);
      valid.push({
        id: typeof record.id === 'string' && record.id.trim() ? record.id : createStableId('snap'),
        label: typeof record.label === 'string' && record.label.trim() ? record.label : '历史快照',
        savedAt:
          typeof record.savedAt === 'string' && record.savedAt
            ? record.savedAt
            : new Date().toISOString(),
        fingerprint:
          typeof record.fingerprint === 'string' && record.fingerprint
            ? record.fingerprint
            : getResumeContentFingerprint(migratedDoc),
        overallScore:
          typeof record.overallScore === 'number' && Number.isFinite(record.overallScore)
            ? record.overallScore
            : 0,
        isBaseline: Boolean(record.isBaseline),
        document: migratedDoc,
      });
    } catch {
      droppedCorruptItems += 1;
    }
  }

  if (droppedCorruptItems > 0) {
    const result: LoadSnapshotsResult = {
      snapshots: valid,
      recoveredFromCorruption: true,
      droppedCorruptItems,
      corruptBackup: {
        key: '',
        savedAt: new Date().toISOString(),
        preview: buildPreview(raw),
        rawText: raw,
      },
    };
    pendingSnapshotsRecoveryPlans.set(result, {
      corrupt: {
        sourceKey: SNAPSHOTS_KEY,
        rawText: raw,
        reason: `SNAPSHOT_ITEMS_DROPPED:${droppedCorruptItems}`,
      },
      committed: false,
    });
    if (shouldHeal) {
      commitSnapshotsRecovery(result);
    }
    return result;
  }

  return {
    snapshots: valid,
    recoveredFromCorruption: false,
    droppedCorruptItems: 0,
  };
}

export function saveSnapshotsSafe(snapshots: StoredResumeSnapshot[]): StorageWriteResult {
  const envelope = createStorageEnvelope(snapshots);
  return safeSetItem(SNAPSHOTS_KEY, JSON.stringify(envelope));
}

function getIndexedDbFactory(): IDBFactory | null {
  try {
    if (typeof globalThis === 'undefined' || !('indexedDB' in globalThis)) {
      return null;
    }
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

function openAvatarDatabase(): Promise<IDBDatabase | null> {
  const factory = getIndexedDbFactory();
  if (!factory) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const request = factory.open(AVATAR_DB_NAME, AVATAR_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(AVATAR_STORE_NAME)) {
          db.createObjectStore(AVATAR_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveAvatarBlob(docId: string, blob: Blob | string): Promise<boolean> {
  const key = docId.trim();
  if (!key) return false;
  const db = await openAvatarDatabase();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AVATAR_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AVATAR_STORE_NAME);
      store.put(blob, key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadAvatarBlob(docId: string): Promise<Blob | string | null> {
  const key = docId.trim();
  if (!key) return null;
  const db = await openAvatarDatabase();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AVATAR_STORE_NAME, 'readonly');
      const store = tx.objectStore(AVATAR_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof Blob || typeof val === 'string' ? val : null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        db.close();
        resolve(null);
      };
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteAvatarBlob(docId: string): Promise<boolean> {
  const key = docId.trim();
  if (!key) return false;
  const db = await openAvatarDatabase();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(AVATAR_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AVATAR_STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}
