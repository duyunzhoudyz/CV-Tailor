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
export const RESUME_MIGRATION_BACKUP_PREFIX = 'rmp_schema_v2_original_';
const DOC_INDEX_GENERATION = 'resume-schema-v2';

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
  | 'CONFLICT'
  | 'STORAGE_UNAVAILABLE'
  | 'VALIDATION_FAILED'
  | 'INDEX_CORRUPT_BLOCKED'
  | 'WRITE_FAILED';

export type StorageWriteWarningCode =
  | 'LAST_GOOD_SKIPPED'
  | 'INDEX_SYNC_FAILED'
  | 'INDEX_CORRUPT_RECOVERED'
  | 'SNAPSHOT_MIGRATION_BACKUP_SKIPPED';

export type StorageWriteResult =
  | { ok: true; warning?: StorageWriteWarningCode; warnings?: StorageWriteWarningCode[]; message?: string }
  | { ok: false; error: Exclude<StorageWriteErrorCode, 'CONFLICT'>; message?: string }
  | { ok: false; error: 'CONFLICT'; reason: 'conflict'; latestDoc: ResumeDocument | null; message?: string };

type StorageWriteSuccess = Extract<StorageWriteResult, { ok: true }>;
type StorageFailure = Extract<StorageWriteResult, { ok: false }>;

function mergeWriteWarnings(first: StorageWriteSuccess, second: StorageWriteSuccess): StorageWriteSuccess {
  if (!first.warning) return second;
  if (!second.warning) return first;
  return {
    ok: true,
    warning: second.warning,
    warnings: [first.warning, second.warning],
    message: [first.message, second.message].filter(Boolean).join('；'),
  };
}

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
  expectedPrimaryRaw: string | null;
  expectedLastGoodRaw: string | null;
  indexedSource?: { key: string; raw: string };
  shouldHealPrimary: boolean;
  shouldSeedLastGood: boolean;
  committed: boolean;
  committedBackup?: CorruptBackupRecord;
}

interface PendingSnapshotsRecoveryPlan {
  expectedRaw: string;
  reason: string;
  committed: boolean;
}

export interface CommitRecoveryResult {
  ok?: boolean;
  reason?: 'stale_snapshot';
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
      warning?: StorageWriteWarningCode;
      warnings?: StorageWriteWarningCode[];
      message?: string;
    }
  | {
      ok: true;
      created: false;
      id: string;
      existingDoc: ResumeDocument;
      existingMeta?: ResumeDocMeta;
      reassignedId: false;
      warning?: StorageWriteWarningCode;
      warnings?: StorageWriteWarningCode[];
      message?: string;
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

export function createSnapshot(
  doc: ResumeDocument,
  details: Pick<StoredResumeSnapshot, 'label' | 'overallScore' | 'isBaseline'>,
): StoredResumeSnapshot {
  const document = migrateResumeDocument(doc);
  return {
    ...details,
    id: createStableId('snap'),
    savedAt: new Date().toISOString(),
    fingerprint: getResumeContentFingerprint(document),
    document,
  };
}

export interface LoadSnapshotsResult {
  snapshots: StoredResumeSnapshot[];
  recoveredFromCorruption: boolean;
  droppedCorruptItems: number;
  corruptBackup?: CorruptBackupRecord;
}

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

function unwrapEnvelopeOrLegacy<T>(rawText: string):
  | { ok: true; data: T; envelope?: StorageEnvelope<T> & { meta?: unknown; metaChecksum?: unknown } }
  | { ok: false; reason: string } {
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
    return { ok: true, data: parsed.data as T, envelope: parsed as StorageEnvelope<T> };
  }

  return { ok: true, data: parsed as T };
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
        (item as CorruptBackupMeta).key.startsWith(CORRUPT_BACKUP_PREFIX) &&
        typeof (item as CorruptBackupMeta).savedAt === 'string'
    );
  } catch {
    return [];
  }
}

function writeCorruptBackupIndexRaw(storage: Storage, entries: CorruptBackupMeta[]): boolean {
  try {
    storage.setItem(CORRUPT_BACKUPS_INDEX_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

function writeStorageItem(storage: Storage, key: string, value: string): StorageWriteResult {
  try {
    storage.setItem(key, value);
    return { ok: true };
  } catch (err) {
    return isQuotaExceededError(err)
      ? { ok: false, error: 'QUOTA_EXCEEDED', message: 'Local storage quota exceeded' }
      : { ok: false, error: 'WRITE_FAILED', message: err instanceof Error ? err.message : String(err) };
  }
}

function safeSetItem(key: string, value: string, protectedBackupKey?: string): StorageWriteResult {
  const storage = getLocalStorage();
  if (!storage) {
    return { ok: false, error: 'STORAGE_UNAVAILABLE', message: 'localStorage is unavailable' };
  }

  let result = writeStorageItem(storage, key, value);
  if (result.ok || result.error !== 'QUOTA_EXCEEDED') return result;

  // Evict oldest-first, but never evict the original we are about to replace.
  const index = readCorruptBackupIndexRaw(storage);
  for (let i = 0; i < index.length;) {
    if (index[i].key === protectedBackupKey) {
      i += 1;
      continue;
    }
    safeRemoveItem(index[i].key);
    index.splice(i, 1);
    if (index.length === 0) safeRemoveItem(CORRUPT_BACKUPS_INDEX_KEY);
    else writeCorruptBackupIndexRaw(storage, index);

    result = writeStorageItem(storage, key, value);
    if (result.ok || result.error !== 'QUOTA_EXCEEDED') return result;
  }
  return result;
}

function readStorageItem(key: string): { ok: true; raw: string | null } | StorageFailure {
  const storage = getLocalStorage();
  if (storage) {
    try {
      return { ok: true, raw: storage.getItem(key) };
    } catch (err) {
      return { ok: false, error: 'STORAGE_UNAVAILABLE', message: err instanceof Error ? err.message : String(err) };
    }
  }
  return { ok: false, error: 'STORAGE_UNAVAILABLE', message: 'localStorage is unavailable' };
}

function safeGetItem(key: string): string | null {
  const result = readStorageItem(key);
  return result.ok ? result.raw : null;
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

function restoreStorageItem(key: string, previous: string | null, written: string): void {
  if (safeGetItem(key) !== written) return;
  if (previous === null) safeRemoveItem(key);
  else {
    const storage = getLocalStorage();
    if (storage) writeStorageItem(storage, key, previous);
  }
}

function isResumeRootKey(key: string): boolean {
  return key === ACTIVE_RESUME_KEY || key === ACTIVE_RESUME_LAST_GOOD_KEY || key === DOC_INDEX_KEY ||
    key === SNAPSHOTS_KEY || (key.startsWith(DOC_ITEM_PREFIX) && key.length > DOC_ITEM_PREFIX.length);
}

function hasLegacyResumeData(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const doc = value as Record<string, unknown>;
  return doc.schemaVersion === '1.0' || (doc.schemaVersion !== '2.0' &&
    (!Array.isArray(doc.extensionBlocks) || !Array.isArray(doc.evidenceRecords)));
}

function isLegacyResumeSlot(key: string, raw: string): boolean {
  const decoded = unwrapEnvelopeOrLegacy<unknown>(raw);
  if (!decoded.ok) return false; // The existing corrupt-payload recovery owns these bytes.
  if (key === DOC_INDEX_KEY) {
    const envelope = decoded.envelope as { generation?: string } | undefined;
    return Array.isArray(decoded.data) && envelope?.generation !== DOC_INDEX_GENERATION;
  }
  if (!decoded.envelope) return true;
  if (key === SNAPSHOTS_KEY) {
    return Array.isArray(decoded.data) && decoded.data.some((item: { document?: unknown } | null) =>
      hasLegacyResumeData(item?.document));
  }
  return hasLegacyResumeData(decoded.data);
}

/** First legacy bytes per slot are kept outside the quota-evictable corruption ring. */
function prepareResumeSlotReplacement(key: string, raw: string | null, protectedBackupKey?: string): (StorageWriteSuccess & { legacy: boolean }) | StorageFailure {
  if (raw === null || !isLegacyResumeSlot(key, raw)) return { ok: true, legacy: false };
  const storage = getLocalStorage();
  if (!storage) return { ok: false, error: 'STORAGE_UNAVAILABLE' };
  const backupKey = `${RESUME_MIGRATION_BACKUP_PREFIX}${key}`;
  let skippedSnapshotBackup = false;
  try {
    if (storage.getItem(backupKey) === null) {
      const backup = safeSetItem(backupKey, raw, protectedBackupKey);
      if (!backup.ok) {
        if (key !== SNAPSHOTS_KEY || backup.error !== 'QUOTA_EXCEEDED') return backup;
        skippedSnapshotBackup = true;
      }
    }
    if (storage.getItem(key) !== raw) return { ok: false, error: 'WRITE_FAILED', message: '升级备份期间原始数据已变化' };
  } catch (err) {
    return { ok: false, error: 'STORAGE_UNAVAILABLE', message: err instanceof Error ? err.message : String(err) };
  }
  return skippedSnapshotBackup
    ? { ok: true, legacy: true, warning: 'SNAPSHOT_MIGRATION_BACKUP_SKIPPED', message: '存储空间不足，已跳过旧快照的额外原始备份。' }
    : { ok: true, legacy: true };
}

export function readResumeMigrationBackupRaw(sourceKey: string): string | null {
  if (!isResumeRootKey(sourceKey)) return null;
  const backup = safeGetItem(`${RESUME_MIGRATION_BACKUP_PREFIX}${sourceKey}`);
  if (backup !== null) return backup;
  const live = safeGetItem(sourceKey);
  return live !== null && isLegacyResumeSlot(sourceKey, live) ? live : null;
}

/** Private backup: raw strings preserve the exact original key values, not a public résumé. */
export function exportResumeMigrationBackup(): string {
  const storage = getLocalStorage();
  if (!storage) throw new Error('localStorage is unavailable');
  const roots = new Map<string, string>();
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === null) continue;
    const source = key.startsWith(RESUME_MIGRATION_BACKUP_PREFIX) ? key.slice(RESUME_MIGRATION_BACKUP_PREFIX.length) : key;
    if (roots.has(source)) continue;
    const raw = readResumeMigrationBackupRaw(source);
    if (raw !== null) roots.set(source, raw);
  }
  return JSON.stringify(Object.fromEntries(roots), null, 2);
}

/** Deletes the redundant migration copies while leaving live résumés and snapshots intact. */
export function clearResumeMigrationBackups(): void {
  const storage = getLocalStorage();
  if (!storage) return;
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key?.startsWith(RESUME_MIGRATION_BACKUP_PREFIX)) safeRemoveItem(key);
  }
}

/** Restore a selected original only after the caller checks the live value it will replace. */
export function restoreResumeMigrationBackup(sourceKey: string, expectedRaw: string | null): StorageWriteResult {
  const original = readResumeMigrationBackupRaw(sourceKey);
  if (original === null) return { ok: false, error: 'VALIDATION_FAILED', message: '找不到指定的升级原始备份' };
  const storage = getLocalStorage();
  const current = readStorageItem(sourceKey);
  if (!current.ok) return current;
  if (!storage || current.raw !== expectedRaw) return { ok: false, error: 'WRITE_FAILED', message: '当前存储已变化，未恢复原始备份' };
  return writeStorageItem(storage, sourceKey, original);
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
  const savedAt = new Date().toISOString();
  const key = `${CORRUPT_BACKUP_PREFIX}${globalThis.crypto?.randomUUID?.() ?? createStableId('backup')}`;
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
    if (!writeCorruptBackupIndexRaw(storage, index)) safeRemoveItem(key);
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
):
  | { ok: true; doc: ResumeDocument; envelope?: StorageEnvelope<unknown> & { meta?: unknown; metaChecksum?: unknown } }
  | { ok: false; reason: string } {
  const unwrapped = unwrapEnvelopeOrLegacy<unknown>(rawText);
  if (!unwrapped.ok) return unwrapped;

  if (!unwrapped.data || typeof unwrapped.data !== 'object' || Array.isArray(unwrapped.data)) {
    return { ok: false, reason: 'INVALID_RESUME_ROOT' };
  }

  try {
    const migrated = migrateResumeDocument(unwrapped.data);
    return { ok: true, doc: migrated, envelope: unwrapped.envelope };
  } catch (err) {
    return {
      ok: false,
      reason: `SCHEMA_MIGRATION_ERROR: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function syncIndexedDocument(
  doc: ResumeDocument,
  envelope: StorageEnvelope<ResumeDocument>
): StorageWriteResult {
  const index = prepareDocIndexForWrite();
  if (!index.ok) return index;
  const entryIndex = index.entries.findIndex((item) => item.id === doc.id);
  if (entryIndex < 0) return index.result;

  const existing = index.entries[entryIndex];
  const nextMeta: ResumeDocMeta = { ...existing, title: doc.title, updatedAt: envelope.updatedAt };
  if (doc.targetRole) nextMeta.targetJobTitle = doc.targetRole;
  else delete nextMeta.targetJobTitle;

  const key = getDocItemKey(doc.id);
  const previous = readStorageItem(key);
  if (!previous.ok) return previous;
  const original = prepareResumeSlotReplacement(key, previous.raw, index.backupKey);
  if (!original.ok) return original;
  const itemRaw = serializeDocItem(envelope, nextMeta);
  const itemRes = safeSetItem(key, itemRaw, index.backupKey);
  if (!itemRes.ok) return { ...itemRes, message: `正文写入失败：${itemRes.message ?? itemRes.error}` };

  // The old index still points to this ID on failure; keep the new body reachable.
  index.entries[entryIndex] = nextMeta;
  const indexRes = writeDocIndex(index, index.entries);
  if (!indexRes.ok && original.legacy) restoreStorageItem(key, previous.raw, itemRaw);
  return indexRes.ok ? index.result : { ...indexRes, message: `索引写入失败：${indexRes.message ?? indexRes.error}` };
}

export type ActiveResumeSaveOptions = { lastGood?: 'required' | 'preserve' };
export type ResumeRevisionSaveOptions = {
  /** Use the revision of the document read before editing. Null expects an empty slot. */
  expectedRevision?: string | null;
};

export function getResumeRevision(doc: ResumeDocument): string {
  return `${doc.updatedAt}:${computeEnvelopeChecksum(doc)}`;
}

function checkResumeRevision(raw: string | null, expected: string | null): StorageFailure | undefined {
  const parsed = raw === null ? null : parseResumeFromRawText(raw);
  if (parsed?.ok === false) return { ok: false, error: 'VALIDATION_FAILED', message: parsed.reason };
  const latestDoc = parsed?.doc ?? null;
  if ((latestDoc ? getResumeRevision(latestDoc) : null) !== expected) {
    return { ok: false, error: 'CONFLICT', reason: 'conflict', latestDoc, message: '简历已在其他标签页更新，当前编辑未覆盖已保存的版本。' };
  }
}

/** Rolling autosave is best effort; destructive switches can require both slots. */
export function saveActiveResume(
  doc: ResumeDocument,
  { lastGood, expectedRevision }: ActiveResumeSaveOptions & ResumeRevisionSaveOptions = {}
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

  if (expectedRevision !== undefined) {
    const active = readStorageItem(ACTIVE_RESUME_KEY);
    if (!active.ok) return active;
    const conflict = checkResumeRevision(active.raw, expectedRevision);
    if (conflict) return conflict;
    // Active saves also mirror to the document library when this ID is indexed.
    const indexed = readStorageItem(getDocItemKey(validated.id));
    if (!indexed.ok) return indexed;
    if (indexed.raw !== null) {
      const indexedConflict = checkResumeRevision(indexed.raw, expectedRevision);
      if (indexedConflict) return indexedConflict;
    }
  }

  const envelope = createStorageEnvelope(validated);
  const activeRes = writeActiveResumeSlots(validated, JSON.stringify(envelope), { lastGood });
  if (!activeRes.ok) return activeRes;

  const syncRes = syncIndexedDocument(validated, envelope);
  return mergeWriteWarnings(activeRes, syncRes.ok ? syncRes : {
    ok: true,
    warning: 'INDEX_SYNC_FAILED',
    message: `活动简历已保存，但文档库同步失败：${syncRes.message ?? syncRes.error}`,
  });
}

function writeActiveResumeSlots(
  doc: ResumeDocument,
  serialized: string,
  { lastGood }: ActiveResumeSaveOptions,
  protectedBackupKey?: string
): StorageWriteResult {
  const previousPrimary = readStorageItem(ACTIVE_RESUME_KEY);
  if (!previousPrimary.ok) return previousPrimary;
  const backup = lastGood !== 'preserve' ? readStorageItem(ACTIVE_RESUME_LAST_GOOD_KEY) : undefined;
  if (lastGood === 'required' && backup?.ok === false) return backup;
  const backupDoc = backup?.ok && backup.raw !== null ? parseResumeFromRawText(backup.raw) : undefined;
  // Switching must not discard the only copy left by a partial autosave.
  if (lastGood === 'required') {
    const prior = previousPrimary?.raw != null ? parseResumeFromRawText(previousPrimary.raw) : undefined;
    if ((prior?.ok && prior.doc.id !== doc.id && !hasManagedCopy(prior.doc)) ||
        (backupDoc?.ok && backupDoc.doc.id !== doc.id && (!prior?.ok || backupDoc.doc.id !== prior.doc.id) &&
          !hasManagedCopy(backupDoc.doc))) {
      return { ok: false, error: 'WRITE_FAILED', message: '活动槽中仍有未同步到文档库的原稿，未覆盖原始数据' };
    }
  }
  let preserveBackup = lastGood === 'preserve';
  if (lastGood === undefined && backupDoc?.ok && backupDoc.doc.id !== doc.id) {
    preserveBackup = !hasManagedCopy(backupDoc.doc);
  }

  const original = prepareResumeSlotReplacement(ACTIVE_RESUME_KEY, previousPrimary.raw, protectedBackupKey);
  if (!original.ok) return original;
  const originalBackup = preserveBackup || !backup?.ok ? undefined
    : prepareResumeSlotReplacement(ACTIVE_RESUME_LAST_GOOD_KEY, backup.raw, protectedBackupKey);
  if (originalBackup?.ok === false) return originalBackup;
  if (original.legacy || originalBackup?.legacy) {
    const current = readStorageItem(ACTIVE_RESUME_KEY);
    if (!current.ok) return current;
    if (current.raw !== previousPrimary.raw) return { ok: false, error: 'WRITE_FAILED', message: '活动槽已变化，未覆盖原始数据' };
    if (!preserveBackup && backup?.ok && safeGetItem(ACTIVE_RESUME_LAST_GOOD_KEY) !== backup.raw) {
      return { ok: false, error: 'WRITE_FAILED', message: '最后良好副本已变化，未覆盖原始数据' };
    }
  }

  const primaryRes = safeSetItem(ACTIVE_RESUME_KEY, serialized, protectedBackupKey);
  if (!primaryRes.ok) return primaryRes;

  const backupRes = preserveBackup ? undefined : backup?.ok === false
    ? backup
    : safeSetItem(ACTIVE_RESUME_LAST_GOOD_KEY, serialized, protectedBackupKey);
  if (backupRes?.ok === false && (lastGood === 'required' || original.legacy || originalBackup?.legacy)) {
    restoreStorageItem(ACTIVE_RESUME_KEY, previousPrimary.raw, serialized);
    return backupRes;
  }

  return backupRes?.ok === false ? { ok: true, warning: 'LAST_GOOD_SKIPPED' } : { ok: true };
}

function hasManagedCopy(doc: ResumeDocument): boolean {
  const storedRaw = safeGetItem(getDocItemKey(doc.id));
  const stored = storedRaw === null ? undefined : parseResumeFromRawText(storedRaw);
  return stored?.ok === true && JSON.stringify(stored.doc) === JSON.stringify(doc) &&
    listResumeDocuments().some(({ id }) => id === doc.id);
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

function ensureCorruptPayloadArchived(sourceKey: string, rawText: string, reason: string): CorruptBackupRecord | null {
  const existing = findExistingCorruptBackupMatch(sourceKey, rawText);
  if (existing) return existing;
  archiveCorruptPayload(sourceKey, rawText, reason);
  return findExistingCorruptBackupMatch(sourceKey, rawText);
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

  const storage = getLocalStorage();
  if (!storage) return activeRecoveryReadFailed();
  const checkSnapshot = (expectedPrimaryRaw = plan.expectedPrimaryRaw): CommitRecoveryResult | undefined => {
    try {
      const primary = storage.getItem(ACTIVE_RESUME_KEY);
      const lastGood = storage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY);
      if (primary !== expectedPrimaryRaw || lastGood !== plan.expectedLastGoodRaw ||
          (plan.indexedSource && storage.getItem(plan.indexedSource.key) !== plan.indexedSource.raw)) {
        return { ok: true, committed: false, reason: 'stale_snapshot' };
      }
    } catch {
      return activeRecoveryReadFailed();
    }
  };
  const beforeArchive = checkSnapshot();
  if (beforeArchive) return beforeArchive;

  let persistedBackup = result.corruptBackup;
  if (plan.corrupt) {
    const archived = ensureCorruptPayloadArchived(plan.corrupt.sourceKey, plan.corrupt.rawText, plan.corrupt.reason);
    if (!archived) {
      return { ok: false, committed: false, corruptBackup: persistedBackup, writeResult: { ok: false, error: 'WRITE_FAILED', message: '无法备份损坏的活动简历，未覆盖原始数据' } };
    }
    plan.committedBackup = persistedBackup = result.corruptBackup = archived;
  }

  if (!healPrimary || (!plan.shouldHealPrimary && !plan.shouldSeedLastGood)) {
    return { ok: true, committed: Boolean(plan.corrupt), corruptBackup: persistedBackup };
  }

  const serialized = JSON.stringify(createStorageEnvelope(result.doc));
  const original = plan.shouldHealPrimary && !plan.corrupt
    ? prepareResumeSlotReplacement(ACTIVE_RESUME_KEY, plan.expectedPrimaryRaw)
    : undefined;
  if (original?.ok === false) return { ok: false, committed: false, writeResult: original };
  const beforeWrite = checkSnapshot();
  if (beforeWrite) return beforeWrite;

  // Recovery never autosaves: it must not roll last_good or the managed document backward.
  if (plan.shouldHealPrimary) {
    const writeResult = writeStorageItem(storage, ACTIVE_RESUME_KEY, serialized);
    if (!writeResult.ok) return { ok: false, committed: Boolean(plan.corrupt), corruptBackup: persistedBackup, writeResult };
  }
  let writeResult: StorageWriteResult = { ok: true };
  if (plan.shouldSeedLastGood) {
    const check = checkSnapshot(plan.shouldHealPrimary ? serialized : plan.expectedPrimaryRaw);
    if (check && !plan.shouldHealPrimary) return check;
    if (!check) writeResult = writeStorageItem(storage, ACTIVE_RESUME_LAST_GOOD_KEY, serialized);
    if (original?.ok && original.legacy && !writeResult.ok) {
      restoreStorageItem(ACTIVE_RESUME_KEY, plan.expectedPrimaryRaw, serialized);
      return { ok: false, committed: false, writeResult };
    }
    if (check || (!writeResult.ok && plan.shouldHealPrimary)) {
      writeResult = { ok: true, warning: 'LAST_GOOD_SKIPPED' };
    }
  }
  return { ok: writeResult.ok, committed: writeResult.ok || plan.shouldHealPrimary, corruptBackup: persistedBackup, writeResult };
}

function activeRecoveryReadFailed(): CommitRecoveryResult {
  return {
    ok: false,
    committed: false,
    writeResult: { ok: false, error: 'STORAGE_UNAVAILABLE', message: '无法读取活动简历槽位，已停止恢复' },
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
  const primary = readStorageItem(ACTIVE_RESUME_KEY);
  const lastGood = readStorageItem(ACTIVE_RESUME_LAST_GOOD_KEY);
  const primaryParsed = primary.ok && primary.raw !== null ? parseResumeFromRawText(primary.raw) : undefined;
  const backupParsed = !primaryParsed?.ok && lastGood.ok && lastGood.raw !== null
    ? parseResumeFromRawText(lastGood.raw)
    : undefined;
  const corrupt = primaryParsed?.ok === false && primary.ok && primary.raw !== null
    ? { sourceKey: ACTIVE_RESUME_KEY, rawText: primary.raw, reason: primaryParsed.reason }
    : undefined;

  // Index-only registration leaves the active slots untouched. Recover that initial selection on read.
  let registeredDoc: ResumeDocument | undefined;
  let indexedSource: PendingActiveRecoveryPlan['indexedSource'];
  if (primary.ok && primary.raw === null && lastGood.ok && lastGood.raw === null &&
      !listCorruptBackups().some(({ sourceKey, reason }) => sourceKey === ACTIVE_RESUME_KEY && reason === 'ERROR_BOUNDARY_RESET')) {
    const entries = listResumeDocuments();
    const initial = entries.find(({ role }) => role === 'master') ?? entries[0];
    if (initial) {
      const key = getDocItemKey(initial.id);
      const raw = safeGetItem(key);
      const parsed = raw === null ? undefined : parseResumeFromRawText(raw);
      if (raw !== null && parsed?.ok && parsed.doc.id === initial.id) {
        registeredDoc = parsed.doc;
        indexedSource = { key, raw };
      }
    }
  }

  const result: LoadActiveResumeResult = {
    doc: primaryParsed?.ok ? primaryParsed.doc
      : backupParsed?.ok ? backupParsed.doc : registeredDoc ?? migrateResumeDocument(fallbackDoc),
    recoveredFromCorruption: Boolean(corrupt),
    recoveredFromLastGood: backupParsed?.ok === true,
    upgradedFromLegacy: primaryParsed?.ok ? !primaryParsed.envelope
      : primary.ok && primary.raw === null && backupParsed?.ok === true && !backupParsed.envelope,
  };
  if (corrupt) {
    result.corruptBackup = {
      key: '',
      savedAt: new Date().toISOString(),
      preview: buildPreview(corrupt.rawText),
      rawText: corrupt.rawText,
    };
  }
  if (!primary.ok || !lastGood.ok) return result;

  const shouldHealPrimary = primaryParsed?.ok ? !primaryParsed.envelope : Boolean(backupParsed?.ok || indexedSource);
  const shouldSeedLastGood = lastGood.raw === null && Boolean(primaryParsed?.ok || indexedSource);
  if (corrupt || shouldHealPrimary || shouldSeedLastGood) {
    pendingActiveRecoveryPlans.set(result, {
      corrupt,
      expectedPrimaryRaw: primary.raw,
      expectedLastGoodRaw: lastGood.raw,
      indexedSource,
      shouldHealPrimary,
      shouldSeedLastGood,
      committed: false,
    });
    if (options?.heal !== false) commitActiveResumeRecovery(result);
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

function readDocItemMeta(envelope: { meta?: unknown; metaChecksum?: unknown } | undefined, id: string): ResumeDocMeta | null {
  if (!envelope?.metaChecksum || envelope.metaChecksum !== computeEnvelopeChecksum(envelope.meta)) return null;
  const meta = sanitizeDocMeta(envelope.meta);
  return meta?.id === id ? meta : null;
}

function serializeDocItem(envelope: StorageEnvelope<unknown>, meta: ResumeDocMeta): string {
  // Keep metadata next to its document, independently checked and backwards readable.
  return JSON.stringify({ ...envelope, meta, metaChecksum: computeEnvelopeChecksum(meta) });
}

function writeDocIndex({ raw: expected, backupKey }: WritableDocIndex, entries: ResumeDocMeta[]):
  { ok: true; raw: string } | StorageFailure {
  const current = readStorageItem(DOC_INDEX_KEY);
  if (!current.ok) return current;
  if (current.raw !== expected) return indexCorruptBlocked('文档索引已变化，未覆盖原始数据');
  const original = prepareResumeSlotReplacement(DOC_INDEX_KEY, expected, backupKey);
  if (!original.ok) return original;
  const raw = JSON.stringify({ ...createStorageEnvelope(entries), generation: DOC_INDEX_GENERATION });
  const write = safeSetItem(DOC_INDEX_KEY, raw, backupKey);
  return write.ok ? { ok: true, raw } : write;
}

type ResumeDocumentIndexInspection =
  | { status: 'valid'; entries: ResumeDocMeta[]; raw: string }
  | { status: 'missing'; raw: null }
  | { status: 'corrupt'; raw: string; reason: string }
  | { status: 'io_error'; reason: string };

function parseDocIndex(raw: string): { entries: ResumeDocMeta[]; checksummed: boolean; reason?: string } {
  const unwrapped = unwrapEnvelopeOrLegacy<unknown>(raw);
  if (!unwrapped.ok) return { entries: [], checksummed: false, reason: unwrapped.reason };
  if (!Array.isArray(unwrapped.data) || (unwrapped.envelope && unwrapped.envelope.schemaVersion !== STORAGE_ENVELOPE_VERSION)) {
    return { entries: [], checksummed: false, reason: 'INVALID_DOC_INDEX_ENVELOPE' };
  }
  const entries: ResumeDocMeta[] = [];
  const seen = new Set<string>();
  let reason: string | undefined;
  for (const item of unwrapped.data) {
    const meta = sanitizeDocMeta(item);
    if (!meta || seen.has(meta.id)) {
      reason = 'INVALID_DOC_INDEX_ENTRY';
      continue;
    }
    seen.add(meta.id);
    entries.push(meta);
  }
  return { entries, checksummed: Boolean(unwrapped.envelope), reason };
}

/** Inspect the index slot itself, without rebuilding or writing any storage. */
export function inspectResumeDocumentIndex(): ResumeDocumentIndexInspection {
  const result = readStorageItem(DOC_INDEX_KEY);
  if (!result.ok) return { status: 'io_error', reason: result.message ?? result.error };
  if (result.raw === null) return { status: 'missing', raw: null };
  const parsed = parseDocIndex(result.raw);
  return parsed.reason
    ? { status: 'corrupt', raw: result.raw, reason: parsed.reason }
    : { status: 'valid', raw: result.raw, entries: parsed.entries };
}

function scanResumeDocuments(storage: Storage): ResumeDocMeta[] {
  const backupHints = new Map<string, ResumeDocMeta>();
  const backups = readCorruptBackupIndexRaw(storage);
  for (const backup of backups) {
    if (backup.sourceKey !== DOC_INDEX_KEY || !backup.key.startsWith(CORRUPT_BACKUP_PREFIX)) continue;
    const raw = storage.getItem(backup.key);
    if (raw === null) continue;
    const { entries, checksummed } = parseDocIndex(raw);
    // Corruption recovery hints remain independently checksummed.
    if (checksummed) for (const meta of entries) backupHints.set(meta.id, meta);
  }
  const originalIndex = storage.getItem(`${RESUME_MIGRATION_BACKUP_PREFIX}${DOC_INDEX_KEY}`);
  if (originalIndex !== null) {
    const { entries, reason } = parseDocIndex(originalIndex);
    if (!reason) for (const meta of entries) if (!backupHints.has(meta.id)) backupHints.set(meta.id, meta);
  }

  const entries: ResumeDocMeta[] = [];
  let firstUnknown: ResumeDocMeta | undefined;
  const count = storage.length;
  for (let i = 0; i < count; i += 1) {
    const key = storage.key(i);
    if (key === null) throw new Error('文档槽扫描期间存储已变化');
    if (!key.startsWith(DOC_ITEM_PREFIX)) continue;
    const raw = storage.getItem(key);
    if (raw === null) throw new Error('文档槽扫描期间存储已变化');
    const parsed = parseResumeFromRawText(raw);
    if (!parsed.ok || (parsed.envelope && parsed.envelope.schemaVersion !== STORAGE_ENVELOPE_VERSION) ||
        key !== getDocItemKey(parsed.doc.id) || parsed.doc.id.trim() !== parsed.doc.id) continue;

    const { doc, envelope } = parsed;
    const meta = readDocItemMeta(envelope, doc.id) ?? backupHints.get(doc.id);
    if (meta) {
      entries.push(meta);
    } else {
      const unknown: ResumeDocMeta = {
        id: doc.id,
        title: doc.title,
        role: 'tailored',
        createdAt: doc.updatedAt || envelope?.updatedAt || new Date().toISOString(),
        updatedAt: envelope?.updatedAt || doc.updatedAt,
        ...(doc.targetRole ? { targetJobTitle: doc.targetRole } : {}),
      };
      if (!firstUnknown || unknown.createdAt < firstUnknown.createdAt ||
          (unknown.createdAt === firstUnknown.createdAt && unknown.id < firstUnknown.id)) firstUnknown = unknown;
      entries.push(unknown);
    }
  }
  if (storage.length !== count) throw new Error('文档槽扫描期间存储已变化');
  entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  if (firstUnknown && !entries.some(({ role }) => role === 'master')) firstUnknown.role = 'master';
  return entries;
}

type WritableDocIndex = {
  ok: true;
  entries: ResumeDocMeta[];
  raw: string | null;
  result: StorageWriteSuccess;
  backupKey?: string;
};

function indexCorruptBlocked(message: string): StorageFailure {
  return { ok: false, error: 'INDEX_CORRUPT_BLOCKED', message };
}

function prepareDocIndexForWrite(): WritableDocIndex | StorageFailure {
  const index = inspectResumeDocumentIndex();
  if (index.status === 'io_error') return { ok: false, error: 'STORAGE_UNAVAILABLE', message: index.reason };
  if (index.status === 'valid' && index.entries.length > 0) {
    return { ok: true, entries: index.entries, raw: index.raw, result: { ok: true } };
  }

  const storage = getLocalStorage();
  if (!storage) return { ok: false, error: 'STORAGE_UNAVAILABLE', message: 'localStorage is unavailable' };
  try {
    let backup = index.status === 'corrupt' ? ensureCorruptPayloadArchived(DOC_INDEX_KEY, index.raw, index.reason) : null;
    if (index.status === 'corrupt' && !backup) return indexCorruptBlocked('无法备份损坏的文档索引，未覆盖原始数据');
    const entries = scanResumeDocuments(storage);
    if (index.status !== 'corrupt' && entries.length === 0) {
      return { ok: true, entries, raw: index.raw, result: { ok: true } };
    }
    if (index.status === 'valid') {
      backup = ensureCorruptPayloadArchived(DOC_INDEX_KEY, index.raw, 'EMPTY_DOC_INDEX_WITH_ITEMS');
      if (!backup) return indexCorruptBlocked('无法备份空文档索引，未覆盖原始数据');
    }
    if (storage.getItem(DOC_INDEX_KEY) !== index.raw) return indexCorruptBlocked('文档索引已变化，未覆盖原始数据');

    const original = index.status === 'valid' ? prepareResumeSlotReplacement(DOC_INDEX_KEY, index.raw, backup?.key) : undefined;
    if (original?.ok === false) return original;
    const raw = JSON.stringify({ ...createStorageEnvelope(entries), generation: DOC_INDEX_GENERATION });
    const write = safeSetItem(DOC_INDEX_KEY, raw, backup?.key);
    if (!write.ok) return indexCorruptBlocked(`文档索引重建失败：${write.message ?? write.error}`);
    return {
      ok: true,
      entries,
      raw,
      backupKey: backup?.key,
      result: { ok: true, warning: 'INDEX_CORRUPT_RECOVERED', message: '已从本地文档槽重建文档索引' },
    };
  } catch (err) {
    return indexCorruptBlocked(`无法安全扫描文档槽：${err instanceof Error ? err.message : String(err)}`);
  }
}

export function listResumeDocuments(): ResumeDocMeta[] {
  const index = inspectResumeDocumentIndex();
  if (index.status === 'valid' && index.entries.length > 0) return index.entries;
  if (index.status === 'io_error') return [];
  const storage = getLocalStorage();
  try {
    return storage ? scanResumeDocuments(storage) : [];
  } catch {
    return [];
  }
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
  return parsed.doc.id === trimmedId ? parsed.doc : null;
}

export function saveResumeDocumentById(
  id: string,
  doc: ResumeDocument,
  metaPatch?: ResumeDocMetaPatch,
  activate?: ActiveResumeSaveOptions,
  { expectedRevision }: ResumeRevisionSaveOptions = {}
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

  if (expectedRevision !== undefined) {
    const current = readStorageItem(getDocItemKey(trimmedId));
    if (!current.ok) return current;
    const conflict = checkResumeRevision(current.raw, expectedRevision);
    if (conflict) return conflict;
  }
  const index = prepareDocIndexForWrite();
  if (!index.ok) return index;
  return saveIndexedDocument(validated, index, metaPatch, activate);
}

function saveIndexedDocument(
  validated: ResumeDocument,
  index: WritableDocIndex,
  metaPatch?: ResumeDocMetaPatch,
  activate?: ActiveResumeSaveOptions,
  createOnly = false
): StorageWriteResult {
  const trimmedId = validated.id;
  const itemEnvelope = createStorageEnvelope(validated);
  const itemKey = getDocItemKey(trimmedId);
  const previousItem = readStorageItem(itemKey);
  if (!previousItem.ok) return previousItem;
  if (createOnly && previousItem.raw !== null) {
    return { ok: false, error: 'WRITE_FAILED', message: '简历槽已被占用，未覆盖原始数据' };
  }
  const now = itemEnvelope.updatedAt;
  const list = index.entries;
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

  const itemRaw = serializeDocItem(itemEnvelope, nextMeta);
  const original = prepareResumeSlotReplacement(itemKey, previousItem.raw, index.backupKey);
  if (!original.ok) return original;
  const itemRes = safeSetItem(itemKey, itemRaw, index.backupKey);
  if (!itemRes.ok) return itemRes;

  const indexRes = writeDocIndex(index, list);
  if (!indexRes.ok) {
    restoreStorageItem(itemKey, previousItem.raw, itemRaw);
    return indexRes;
  }

  if (activate) {
    const activeRes = writeActiveResumeSlots(validated, JSON.stringify(itemEnvelope), activate, index.backupKey);
    if (!activeRes.ok) {
      restoreStorageItem(itemKey, previousItem.raw, itemRaw);
      restoreStorageItem(DOC_INDEX_KEY, index.raw, indexRes.raw);
      return activeRes;
    }
    return mergeWriteWarnings(index.result, activeRes);
  }
  return index.result;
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

function allocateUniqueManagedDocId(baseId: string, existingIds: Set<string>): string | null {
  const cleanBase = baseId.trim() || 'tailored';
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const suffix = createStableId('copy').replace(/^copy-/, '');
    const candidate = `${cleanBase}-${suffix}`;
    const current = readStorageItem(getDocItemKey(candidate));
    if (!current.ok) return null;
    if (!existingIds.has(candidate) && current.raw === null) return candidate;
  }
  return null;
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
  const index = prepareDocIndexForWrite();
  if (!index.ok) return { ...index, created: false };
  const list = index.entries;
  let existingMeta = list.find((item) => item.id === requestedId);
  const existingSlot = readStorageItem(getDocItemKey(requestedId));
  if (!existingSlot.ok) return { ...existingSlot, created: false };
  const parsed = existingSlot.raw === null ? undefined : parseResumeFromRawText(existingSlot.raw);
  const existingDoc = parsed?.ok && parsed.doc.id === requestedId ? parsed.doc : undefined;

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

  if (existingDoc && isSameManagedDerivationSource(existingDoc, existingMeta, validated, options)) {
    if (!existingMeta) {
      // Restore the pointer without replacing the saved body or avatar.
      const updatedAt = existingDoc.updatedAt || new Date().toISOString();
      existingMeta = {
        id: existingDoc.id,
        title: existingDoc.title,
        role: mergedMetaPatch.role ?? (list.length === 0 ? 'master' : 'tailored'),
        createdAt: updatedAt,
        updatedAt,
        ...(mergedMetaPatch.parentId ? { parentId: mergedMetaPatch.parentId } : {}),
        ...(existingDoc.targetRole ? { targetJobTitle: existingDoc.targetRole } : {}),
        ...(mergedMetaPatch.sourceQueueItemId ? { sourceQueueItemId: mergedMetaPatch.sourceQueueItemId } : {}),
      };
      const write = writeDocIndex(index, [...list, existingMeta]);
      if (!write.ok) return { ...write, created: false };
    }
    return { ...index.result, created: false, id: existingDoc.id, existingDoc, existingMeta, reassignedId: false };
  }

  let id = requestedId;
  if (existingMeta || existingSlot.raw !== null) {
    const allocated = allocateUniqueManagedDocId(requestedId, new Set(list.map((item) => item.id)));
    if (!allocated) return { ok: false, created: false, error: 'WRITE_FAILED', message: '无法安全分配新的简历 ID' };
    id = allocated;
  }
  const targetDoc = validated.id === id ? validated : { ...validated, id };
  const saveRes = saveIndexedDocument(targetDoc, index, mergedMetaPatch, options?.activate, true);
  if (!saveRes.ok) return { ...saveRes, created: false };
  return { ...saveRes, created: true, id, doc: targetDoc, reassignedId: id !== requestedId };
}

export const createManagedResumeSafe = saveManagedResumeIfAbsent;

export function deleteResumeDocumentById(id: string): boolean;
export function deleteResumeDocumentById(id: string, options: { detailed: true }): StorageWriteResult;
export function deleteResumeDocumentById(id: string, options?: { detailed: true }): boolean | StorageWriteResult {
  const result = deleteIndexedDocument(id.trim());
  return options?.detailed ? result : result.ok;
}

function deleteIndexedDocument(id: string): StorageWriteResult {
  if (!id) return { ok: false, error: 'VALIDATION_FAILED', message: 'Document id is required' };
  const index = prepareDocIndexForWrite();
  if (!index.ok) return index;
  const itemKey = getDocItemKey(id);
  const item = readStorageItem(itemKey);
  if (!item.ok) return item;
  const filtered = index.entries.filter((entry) => entry.id !== id);
  const existedInIndex = filtered.length !== index.entries.length;
  if (!existedInIndex && item.raw === null) return { ok: false, error: 'VALIDATION_FAILED', message: '未找到要删除的简历' };

  let writtenIndex: string | undefined;
  const updatedHints: { key: string; previous: string; written: string }[] = [];
  const rollbackDelete = () => {
    for (const hint of updatedHints) restoreStorageItem(hint.key, hint.previous, hint.written);
    if (writtenIndex) restoreStorageItem(DOC_INDEX_KEY, index.raw, writtenIndex);
  };
  if (existedInIndex) {
    const cleanedList = filtered.map((entry) => entry.parentId === id ? { ...entry, parentId: undefined } : entry);
    if (cleanedList.length > 0 && !cleanedList.some((entry) => entry.role === 'master')) {
      cleanedList[0] = { ...cleanedList[0], parentId: undefined, role: 'master' };
    }
    // Metadata changed by deletion must survive the next index rebuild as well.
    for (const [i, meta] of cleanedList.entries()) {
      if (meta === filtered[i]) continue;
      const key = getDocItemKey(meta.id);
      const previous = readStorageItem(key);
      if (!previous.ok) {
        rollbackDelete();
        return previous;
      }
      if (previous.raw === null) continue;
      const parsed = parseResumeFromRawText(previous.raw);
      if (!parsed.ok || parsed.doc.id !== meta.id) continue;
      const original = prepareResumeSlotReplacement(key, previous.raw, index.backupKey);
      if (!original.ok) {
        rollbackDelete();
        return original;
      }
      const next = serializeDocItem(parsed.envelope ?? createStorageEnvelope(parsed.doc), meta);
      const write = safeSetItem(key, next, index.backupKey);
      if (!write.ok) {
        rollbackDelete();
        return write;
      }
      updatedHints.push({ key, previous: previous.raw, written: next });
    }
    const write = writeDocIndex(index, cleanedList);
    if (!write.ok) {
      rollbackDelete();
      return write;
    }
    writtenIndex = write.raw;
  }
  if (item.raw !== null) {
    try {
      const storage = getLocalStorage();
      if (!storage || storage.getItem(itemKey) !== item.raw) throw new Error('文档槽已变化或无法读取');
      storage.removeItem(itemKey);
    } catch (err) {
      rollbackDelete();
      return { ok: false, error: 'WRITE_FAILED', message: err instanceof Error ? err.message : String(err) };
    }
  }
  return index.result;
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

/** Register the current document without writing either active slot. Existing entries count toward the cap. */
export function ensureDefaultMasterIndex(activeDoc: ResumeDocument, options?: { maxDocuments?: number }): ResumeDocMeta[];
export function ensureDefaultMasterIndex(
  activeDoc: ResumeDocument,
  options: { maxDocuments?: number; detailed: true }
): StorageWriteResult & { entries: ResumeDocMeta[] };
export function ensureDefaultMasterIndex(
  activeDoc: ResumeDocument,
  options?: { maxDocuments?: number; detailed?: true }
): ResumeDocMeta[] | (StorageWriteResult & { entries: ResumeDocMeta[] }) {
  const result = registerDefaultMaster(activeDoc, options?.maxDocuments);
  const entries = listResumeDocuments();
  return options?.detailed ? { ...result, entries } : entries;
}

function registerDefaultMaster(activeDoc: ResumeDocument, maxDocuments?: number): StorageWriteResult {
  const primary = readStorageItem(ACTIVE_RESUME_KEY);
  if (!primary.ok) return primary;
  const live = primary.raw === null ? undefined : parseResumeFromRawText(primary.raw);
  const backup = live?.ok ? undefined : readStorageItem(ACTIVE_RESUME_LAST_GOOD_KEY);
  if (backup?.ok === false) return backup;
  const recoverable = backup?.raw != null ? parseResumeFromRawText(backup.raw) : undefined;
  const validated = live?.ok ? live.doc : recoverable?.ok ? recoverable.doc : migrateResumeDocument(activeDoc);

  const index = prepareDocIndexForWrite();
  if (!index.ok) return index;
  const existing = index.entries.find((item) => item.id === validated.id);
  if (!existing && typeof maxDocuments === 'number' && index.entries.length >= maxDocuments) return index.result;

  const item = readStorageItem(getDocItemKey(validated.id));
  if (!item.ok) return item;
  if (item.raw !== null) {
    if (existing) return index.result;
    const parsed = parseResumeFromRawText(item.raw);
    if (!parsed.ok || parsed.doc.id !== validated.id) {
      return { ok: false, error: 'WRITE_FAILED', message: '文档槽无法校验，未覆盖原始数据' };
    }
    const timestamp = parsed.envelope?.updatedAt || parsed.doc.updatedAt || new Date().toISOString();
    const meta = readDocItemMeta(parsed.envelope, validated.id) ?? {
      id: validated.id,
      title: parsed.doc.title,
      role: index.entries.some((entry) => entry.role === 'master') ? 'tailored' : 'master',
      createdAt: timestamp,
      updatedAt: timestamp,
      ...(parsed.doc.targetRole ? { targetJobTitle: parsed.doc.targetRole } : {}),
    } satisfies ResumeDocMeta;
    const write = writeDocIndex(index, [...index.entries, meta]);
    return write.ok ? index.result : write;
  }
  return saveIndexedDocument(validated, index, {
    ...existing,
    role: existing?.role ?? (index.entries.some((entry) => entry.role === 'master') ? 'tailored' : 'master'),
  }, undefined, true);
}

export function commitSnapshotsRecovery(result: LoadSnapshotsResult): CommitRecoveryResult {
  const plan = pendingSnapshotsRecoveryPlans.get(result);
  if (!plan) {
    return { committed: false, corruptBackup: result.corruptBackup };
  }
  if (plan.committed) {
    return { committed: false, corruptBackup: result.corruptBackup };
  }
  plan.committed = true;

  const backup = ensureCorruptPayloadArchived(SNAPSHOTS_KEY, plan.expectedRaw, plan.reason);
  if (!backup) return { ok: false, committed: false, corruptBackup: result.corruptBackup };
  result.corruptBackup = backup;

  const serialized = JSON.stringify(createStorageEnvelope(result.snapshots));
  const storage = getLocalStorage();
  if (!storage) return { ok: false, committed: false, corruptBackup: backup };
  try {
    if (storage.getItem(SNAPSHOTS_KEY) !== plan.expectedRaw) {
      return { ok: true, committed: false, reason: 'stale_snapshot', corruptBackup: backup };
    }
  } catch {
    return { ok: false, committed: false, corruptBackup: backup };
  }

  const writeResult = writeStorageItem(storage, SNAPSHOTS_KEY, serialized);
  return { ok: writeResult.ok, committed: writeResult.ok, corruptBackup: backup, writeResult };
}

let observedSnapshotIds: Set<string> | undefined;
let callerSnapshotIds: Set<string> | undefined;

export function loadSnapshotsSafe(options?: LoadActiveResumeOptions): LoadSnapshotsResult {
  const result = readSnapshots(safeGetItem(SNAPSHOTS_KEY), options?.heal ?? true);
  callerSnapshotIds = observedSnapshotIds = new Set(result.snapshots.map(({ id }) => id));
  return result;
}

function readSnapshots(raw: string | null, shouldHeal: boolean): LoadSnapshotsResult {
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
      expectedRaw: raw,
      reason,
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
        ...record,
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
      expectedRaw: raw,
      reason: `SNAPSHOT_ITEMS_DROPPED:${droppedCorruptItems}`,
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
  const current = readStorageItem(SNAPSHOTS_KEY);
  if (!current.ok) return current;
  let validated: StoredResumeSnapshot[];
  try {
    validated = snapshots.map((snapshot) => ({ ...snapshot, document: migrateResumeDocument(snapshot.document) }));
  } catch (err) {
    return { ok: false, error: 'VALIDATION_FAILED', message: err instanceof Error ? err.message : String(err) };
  }
  const stored = readSnapshots(current.raw, false);
  const recovery = pendingSnapshotsRecoveryPlans.get(stored);
  const backup = recovery ? ensureCorruptPayloadArchived(SNAPSHOTS_KEY, recovery.expectedRaw, recovery.reason) : undefined;
  if (recovery && !backup) return { ok: false, error: 'WRITE_FAILED', message: '无法备份损坏的快照槽，未覆盖原始数据' };
  const storedIds = new Set(stored.snapshots.map(({ id }) => id));
  const merged = new Map<string, StoredResumeSnapshot>();
  for (const snapshot of validated) {
    const known = observedSnapshotIds?.has(snapshot.id) || callerSnapshotIds?.has(snapshot.id);
    if (stored.recoveredFromCorruption || !known || storedIds.has(snapshot.id)) merged.set(snapshot.id, snapshot);
  }
  // Only IDs previously returned to or supplied by the caller can be removed by omission.
  for (const snapshot of stored.snapshots) {
    if (!callerSnapshotIds?.has(snapshot.id) && !merged.has(snapshot.id)) merged.set(snapshot.id, snapshot);
  }
  const savedAtMs = ({ savedAt }: StoredResumeSnapshot) => {
    const timestamp = Date.parse(savedAt);
    return Number.isFinite(timestamp) ? timestamp : -Infinity;
  };
  const ordered = [...merged.values()].sort((a, b) => savedAtMs(b) - savedAtMs(a));
  const serialized = JSON.stringify(createStorageEnvelope(ordered));
  const original = recovery ? undefined : prepareResumeSlotReplacement(SNAPSHOTS_KEY, current.raw);
  if (original?.ok === false) return original;
  if ((recovery || original?.legacy) && safeGetItem(SNAPSHOTS_KEY) !== current.raw) {
    return { ok: false, error: 'WRITE_FAILED', message: '快照槽在备份期间发生变化，请重试' };
  }
  const result = safeSetItem(SNAPSHOTS_KEY, serialized, backup?.key);
  if (result.ok) {
    observedSnapshotIds = new Set(merged.keys());
    callerSnapshotIds = new Set(snapshots.map(({ id }) => id));
    if (original?.warning) return mergeWriteWarnings(result, original);
  }
  return result;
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
