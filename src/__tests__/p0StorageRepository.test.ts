import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  ACTIVE_RESUME_KEY,
  ACTIVE_RESUME_LAST_GOOD_KEY,
  CORRUPT_BACKUPS_INDEX_KEY,
  CORRUPT_BACKUP_PREFIX,
  DOC_INDEX_KEY,
  DOC_ITEM_PREFIX,
  MAX_CORRUPT_BACKUPS,
  SNAPSHOTS_KEY,
  STORAGE_ENVELOPE_VERSION,
  StoredResumeSnapshot,
  archiveCorruptPayload,
  clearCorruptBackups,
  commitActiveResumeRecovery,
  commitSnapshotsRecovery,
  computeEnvelopeChecksum,
  createStorageEnvelope,
  deleteAvatarBlob,
  deleteResumeDocumentById,
  ensureDefaultMasterIndex,
  inspectResumeDocumentIndex,
  isStorageEnvelope,
  listCorruptBackups,
  listResumeDocuments,
  loadActiveResume,
  loadAvatarBlob,
  loadResumeDocumentById,
  loadSnapshotsSafe,
  readCorruptBackupRaw,
  saveActiveResume,
  saveAvatarBlob,
  saveManagedResumeIfAbsent,
  saveResumeDocumentById,
  saveSnapshotsSafe,
} from '../core/storageRepository';
import { ResumeDocument, getResumeContentFingerprint } from '../core/resumeSchema';

function makeDoc(overrides?: Partial<ResumeDocument>): ResumeDocument {
  return {
    ...DEFAULT_RESUME_DOCUMENT,
    basics: {
      ...DEFAULT_RESUME_DOCUMENT.basics,
      ...(overrides?.basics || {}),
    },
    ...overrides,
  };
}

describe('P0-2 Storage Repository (防丢存储底座)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. 正常保存与读取版本包络（含 checksum 校验与双槽滚动同步）', () => {
    const doc = makeDoc({
      id: 'doc-active-1',
      title: '高级前端工程师简历',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '林致远' },
    });

    const writeRes = saveActiveResume(doc);
    expect(writeRes).toEqual({ ok: true });

    const primaryRaw = localStorage.getItem(ACTIVE_RESUME_KEY);
    const lastGoodRaw = localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY);
    expect(primaryRaw).toBeTruthy();
    expect(lastGoodRaw).toBe(primaryRaw);

    const parsedEnvelope = JSON.parse(primaryRaw!);
    expect(isStorageEnvelope(parsedEnvelope)).toBe(true);
    expect(parsedEnvelope.schemaVersion).toBe(STORAGE_ENVELOPE_VERSION);
    expect(parsedEnvelope.checksum).toBe(computeEnvelopeChecksum(parsedEnvelope.data));

    const loaded = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(loaded.recoveredFromCorruption).toBe(false);
    expect(loaded.recoveredFromLastGood).toBe(false);
    expect(loaded.upgradedFromLegacy).toBe(false);
    expect(loaded.corruptBackup).toBeUndefined();
    expect(loaded.doc.basics.fullName).toBe('林致远');
    expect(loaded.doc.title).toBe('高级前端工程师简历');
  });

  it('2. 向后兼容读取旧版本无包络裸 JSON 并自动升级为包络 + 同步 last_good', () => {
    const legacyDoc = {
      ...makeDoc({
        id: 'legacy-v10-doc',
        title: '旧版未包络简历',
        basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '陈旧版' },
      }),
      schemaVersion: '1.0',
    };
    localStorage.setItem(ACTIVE_RESUME_KEY, JSON.stringify(legacyDoc));
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBeNull();

    const loaded = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(loaded.recoveredFromCorruption).toBe(false);
    expect(loaded.recoveredFromLastGood).toBe(false);
    expect(loaded.upgradedFromLegacy).toBe(true);
    expect(loaded.doc.schemaVersion).toBe('1.1');
    expect(loaded.doc.basics.fullName).toBe('陈旧版');

    // 自动升级后主键与备槽都应成为合法包络
    const upgradedPrimary = JSON.parse(localStorage.getItem(ACTIVE_RESUME_KEY)!);
    const upgradedLastGood = JSON.parse(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)!);
    expect(isStorageEnvelope(upgradedPrimary)).toBe(true);
    expect(isStorageEnvelope(upgradedLastGood)).toBe(true);
    expect(upgradedLastGood.data.basics.fullName).toBe('陈旧版');
  });

  it('3. 主键注入截断/非法 JSON 或篡改 checksum → 原文冷备并自动从 last_good 无损恢复', () => {
    const safeDoc = makeDoc({
      id: 'doc-safe-good',
      title: '珍贵手写简历',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '周无损' },
    });
    expect(saveActiveResume(safeDoc)).toEqual({ ok: true });

    // 3a: 注入截断非法 JSON
    const brokenRaw = '{"schemaVersion":1,"data":{"basics":{"fullName":"被截断了';
    localStorage.setItem(ACTIVE_RESUME_KEY, brokenRaw);

    const recovered = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(recovered.recoveredFromCorruption).toBe(true);
    expect(recovered.recoveredFromLastGood).toBe(true);
    expect(recovered.doc.basics.fullName).toBe('周无损');
    expect(recovered.corruptBackup).toBeDefined();
    expect(recovered.corruptBackup!.key.startsWith(CORRUPT_BACKUP_PREFIX)).toBe(true);
    expect(recovered.corruptBackup!.rawText).toBe(brokenRaw);
    expect(readCorruptBackupRaw(recovered.corruptBackup!.key)).toBe(brokenRaw);

    // 恢复后主键已自愈为有效包络
    const secondLoad = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(secondLoad.recoveredFromCorruption).toBe(false);
    expect(secondLoad.doc.basics.fullName).toBe('周无损');

    // 3b: 注入 checksum 被篡改的包络
    const validEnvelope = JSON.parse(localStorage.getItem(ACTIVE_RESUME_KEY)!);
    validEnvelope.data.basics.fullName = '恶意篡改';
    const tamperedRaw = JSON.stringify(validEnvelope);
    localStorage.setItem(ACTIVE_RESUME_KEY, tamperedRaw);

    const checksumRecovered = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(checksumRecovered.recoveredFromCorruption).toBe(true);
    expect(checksumRecovered.recoveredFromLastGood).toBe(true);
    expect(checksumRecovered.doc.basics.fullName).toBe('周无损');
    expect(checksumRecovered.corruptBackup?.rawText).toBe(tamperedRaw);

    // 3c: last_good 也损坏时回退 fallbackDoc
    localStorage.setItem(ACTIVE_RESUME_KEY, '{bad-primary');
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, '{bad-last-good');
    const fallbackRecovered = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(fallbackRecovered.recoveredFromCorruption).toBe(true);
    expect(fallbackRecovered.recoveredFromLastGood).toBe(false);
    expect(fallbackRecovered.doc.id).toBe(DEFAULT_RESUME_DOCUMENT.id);
  });

  it('4. 连续触发 5 次损坏冷备 → 环形索引严格保留最新 3 份，旧 key 被清理', () => {
    const keys: string[] = [];
    for (let i = 1; i <= 5; i += 1) {
      const rec = archiveCorruptPayload(ACTIVE_RESUME_KEY, `corrupt-payload-${i}`, `TEST_${i}`);
      keys.push(rec.key);
    }

    const index = listCorruptBackups();
    expect(index).toHaveLength(MAX_CORRUPT_BACKUPS);
    expect(index.map((item) => item.key)).toEqual(keys.slice(2));

    // 最旧 2 份的 localStorage key 已被物理清理
    expect(localStorage.getItem(keys[0])).toBeNull();
    expect(localStorage.getItem(keys[1])).toBeNull();

    // 最新 3 份完整保留原文
    expect(readCorruptBackupRaw(keys[2])).toBe('corrupt-payload-3');
    expect(readCorruptBackupRaw(keys[3])).toBe('corrupt-payload-4');
    expect(readCorruptBackupRaw(keys[4])).toBe('corrupt-payload-5');

    clearCorruptBackups();
    expect(listCorruptBackups()).toHaveLength(0);
    expect(localStorage.getItem(keys[4])).toBeNull();
  });

  it('5. 多文档索引初始化、新增派生文档（role: tailored + parentId）、读取、更新、删除', () => {
    const masterDoc = makeDoc({
      id: 'master-001',
      title: '主母版简历',
      targetRole: '前端架构师',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '赵母版' },
    });

    const initialized = ensureDefaultMasterIndex(masterDoc);
    expect(initialized).toHaveLength(1);
    expect(initialized[0]).toMatchObject({
      id: 'master-001',
      title: '主母版简历',
      role: 'master',
      targetJobTitle: '前端架构师',
    });
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeNull();
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBeNull();
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.id).toBe(masterDoc.id);
    expect(localStorage.getItem(`${DOC_ITEM_PREFIX}master-001`)).toBeTruthy();

    // 幂等调用不重复创建
    expect(ensureDefaultMasterIndex(masterDoc)).toHaveLength(1);

    // 新增针对特定岗位的派生文档
    const tailoredDoc = makeDoc({
      id: 'tailored-bytedance-001',
      title: '字节前端定制版',
      targetRole: '资深前端研发工程师',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '赵母版' },
    });
    const saveTailoredRes = saveResumeDocumentById(tailoredDoc.id, tailoredDoc, {
      role: 'tailored',
      parentId: 'master-001',
      targetJobTitle: '字节跳动 · 资深前端',
    });
    expect(saveTailoredRes).toEqual({ ok: true });

    const allMetas = listResumeDocuments();
    expect(allMetas).toHaveLength(2);
    expect(allMetas[1]).toMatchObject({
      id: 'tailored-bytedance-001',
      role: 'tailored',
      parentId: 'master-001',
      targetJobTitle: '字节跳动 · 资深前端',
    });

    // 按 ID 读取
    const loadedTailored = loadResumeDocumentById('tailored-bytedance-001');
    expect(loadedTailored?.id).toBe('tailored-bytedance-001');
    expect(loadedTailored?.title).toBe('字节前端定制版');

    // 更新派生文档与元数据
    const updatedDoc = { ...tailoredDoc, title: '字节前端定制版 v2' };
    expect(
      saveResumeDocumentById(tailoredDoc.id, updatedDoc, {
        title: '字节前端定制版 v2',
        targetJobTitle: '字节跳动 · 前端技术专家',
      })
    ).toEqual({ ok: true });
    expect(listResumeDocuments().find((m) => m.id === tailoredDoc.id)?.targetJobTitle).toBe(
      '字节跳动 · 前端技术专家'
    );
    expect(loadResumeDocumentById(tailoredDoc.id)?.title).toBe('字节前端定制版 v2');

    // 删除派生文档
    expect(deleteResumeDocumentById(tailoredDoc.id)).toBe(true);
    expect(deleteResumeDocumentById(tailoredDoc.id)).toBe(false);
    expect(loadResumeDocumentById(tailoredDoc.id)).toBeNull();
    expect(listResumeDocuments().map((m) => m.id)).toEqual(['master-001']);
    expect(localStorage.getItem(DOC_INDEX_KEY)).toBeTruthy();
  });

  it('6. 快照安全读写、损坏自动冷备与降级空数组、单条坏数据隔离', () => {
    const doc = makeDoc({ id: 'snap-doc-1', title: '快照测试简历' });
    const snap: StoredResumeSnapshot = {
      id: 'snap-1',
      label: '投递前基线',
      savedAt: '2026-11-24T10:00:00.000Z',
      fingerprint: getResumeContentFingerprint(doc),
      overallScore: 86,
      isBaseline: true,
      document: doc,
    };

    expect(saveSnapshotsSafe([snap])).toEqual({ ok: true });
    const okLoad = loadSnapshotsSafe();
    expect(okLoad.recoveredFromCorruption).toBe(false);
    expect(okLoad.droppedCorruptItems).toBe(0);
    expect(okLoad.snapshots).toHaveLength(1);
    expect(okLoad.snapshots[0].label).toBe('投递前基线');

    // 顶层损坏 JSON → 冷备 + 降级空数组
    const brokenSnapshotsRaw = '[{"id":"snap-1", broken json';
    localStorage.setItem(SNAPSHOTS_KEY, brokenSnapshotsRaw);
    const brokenLoad = loadSnapshotsSafe();
    expect(brokenLoad.snapshots).toEqual([]);
    expect(brokenLoad.recoveredFromCorruption).toBe(true);
    expect(brokenLoad.corruptBackup?.rawText).toBe(brokenSnapshotsRaw);
    expect(readCorruptBackupRaw(brokenLoad.corruptBackup!.key)).toBe(brokenSnapshotsRaw);
    expect(loadSnapshotsSafe({ heal: false })).toEqual({
      snapshots: [], recoveredFromCorruption: false, droppedCorruptItems: 0,
    });

    // 数组中混入单条损坏条目 → 隔离坏项，保留好项，并冷备原始数据
    const mixedRaw = JSON.stringify([snap, { id: 'bad-snap', document: { broken: true } }]);
    localStorage.setItem(SNAPSHOTS_KEY, mixedRaw);
    const mixedLoad = loadSnapshotsSafe();
    expect(mixedLoad.snapshots).toHaveLength(1);
    expect(mixedLoad.snapshots[0].id).toBe('snap-1');
    expect(mixedLoad.droppedCorruptItems).toBe(1);
    expect(mixedLoad.recoveredFromCorruption).toBe(true);
    expect(mixedLoad.corruptBackup?.rawText).toBe(mixedRaw);
    expect(readCorruptBackupRaw(mixedLoad.corruptBackup!.key)).toBe(mixedRaw);
    expect(loadSnapshotsSafe({ heal: false })).toEqual({
      snapshots: mixedLoad.snapshots, recoveredFromCorruption: false, droppedCorruptItems: 0,
    });
  });

  it('does not overwrite a snapshot update that lands during cold backup', () => {
    const corruptRaw = '[null]';
    const newerRaw = '[]';
    localStorage.setItem(SNAPSHOTS_KEY, corruptRaw);
    const recovery = loadSnapshotsSafe({ heal: false });
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toBe(corruptRaw);

    const setItem = Storage.prototype.setItem;
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      setItem.call(this, key, value);
      if (key === CORRUPT_BACKUPS_INDEX_KEY) setItem.call(this, SNAPSHOTS_KEY, newerRaw);
    });

    const result = commitSnapshotsRecovery(recovery);
    expect(result).toMatchObject({ committed: false, reason: 'stale_snapshot' });
    expect(readCorruptBackupRaw(result.corruptBackup!.key)).toBe(corruptRaw);
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toBe(newerRaw);
    expect(setSpy.mock.calls.some(([key]) => key === SNAPSHOTS_KEY)).toBe(false);
  });

  it('leaves corrupt snapshots untouched when the cold backup cannot be indexed', () => {
    const raw = '[null]';
    localStorage.setItem(SNAPSHOTS_KEY, raw);
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === CORRUPT_BACKUPS_INDEX_KEY) throw new DOMException('Storage full', 'QuotaExceededError');
      setItem.call(this, key, value);
    });

    expect(commitSnapshotsRecovery(loadSnapshotsSafe({ heal: false }))).toMatchObject({ ok: false, committed: false });
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toBe(raw);
  });

  it('7. 配额保护：QuotaExceededError 自动清理最旧冷备重试一次，仍满则优雅返回 QUOTA_EXCEEDED', () => {
    const b1 = archiveCorruptPayload(ACTIVE_RESUME_KEY, 'old-corrupt-1', 'FILL_1');
    archiveCorruptPayload(ACTIVE_RESUME_KEY, 'old-corrupt-2', 'FILL_2');

    const originalSetItem = Storage.prototype.setItem;
    let primaryAttempts = 0;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === ACTIVE_RESUME_KEY) {
        primaryAttempts += 1;
        if (primaryAttempts === 1) {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }
      }
      return originalSetItem.call(this, key, value);
    });

    const doc = makeDoc({ id: 'quota-retry-doc', title: '配额自救测试' });
    const retryRes = saveActiveResume(doc);
    expect(retryRes).toEqual({ ok: true });
    expect(primaryAttempts).toBe(2);
    // 最旧冷备已被清理以腾出配额
    expect(localStorage.getItem(b1.key)).toBeNull();

    // 持续配额满时不崩溃，返回结构化 QUOTA_EXCEEDED
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage full', 'QuotaExceededError');
    });
    const fullRes = saveActiveResume(doc);
    expect(fullRes.ok).toBe(false);
    if (!fullRes.ok) {
      expect(fullRes.error).toBe('QUOTA_EXCEEDED');
    }
  });

  it('8. jsdom 无 IndexedDB 环境下证件照接口安全降级不抛异常', async () => {
    const originalIdb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      await expect(saveAvatarBlob('doc-1', 'data:image/png;base64,AAAA')).resolves.toBe(false);
      await expect(loadAvatarBlob('doc-1')).resolves.toBeNull();
      await expect(deleteAvatarBlob('doc-1')).resolves.toBe(false);
    } finally {
      if (originalIdb) {
        Object.defineProperty(globalThis, 'indexedDB', originalIdb);
      } else {
        delete (globalThis as Record<string, unknown>).indexedDB;
      }
    }
  });

  it('9. 配额满 while 循环依次淘汰多份最旧冷备直至写入成功，且 last_good 失败时返回软告警而非整笔失败', () => {
    const b1 = archiveCorruptPayload(ACTIVE_RESUME_KEY, 'corrupt-1', 'FILL_1');
    const b2 = archiveCorruptPayload(ACTIVE_RESUME_KEY, 'corrupt-2', 'FILL_2');
    const b3 = archiveCorruptPayload(ACTIVE_RESUME_KEY, 'corrupt-3', 'FILL_3');

    const originalSetItem = Storage.prototype.setItem;
    let primaryAttempts = 0;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === ACTIVE_RESUME_KEY) {
        primaryAttempts += 1;
        // 前两次尝试抛配额满，直到淘汰 b1 和 b2 后第三次才成功
        if (primaryAttempts <= 2) {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }
      }
      return originalSetItem.call(this, key, value);
    });

    const doc = makeDoc({ id: 'quota-multi-evict', title: '多冷备循环自救' });
    const res = saveActiveResume(doc);
    expect(res).toEqual({ ok: true });
    expect(primaryAttempts).toBe(3);
    expect(localStorage.getItem(b1.key)).toBeNull();
    expect(localStorage.getItem(b2.key)).toBeNull();
    expect(localStorage.getItem(b3.key)).toBe('corrupt-3');
    expect(listCorruptBackups().map((item) => item.key)).toEqual([b3.key]);

    // 主槽写入成功而 last_good 持续配额满时，仍返回 ok: true + warning: LAST_GOOD_SKIPPED
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === ACTIVE_RESUME_LAST_GOOD_KEY) {
        throw new DOMException('Quota exceeded on last_good', 'QuotaExceededError');
      }
      return originalSetItem.call(this, key, value);
    });
    const partialRes = saveActiveResume(doc);
    expect(partialRes).toEqual({ ok: true, warning: 'LAST_GOOD_SKIPPED' });
  });

  it('10. saveActiveResume 在多文档索引包含 doc.id 时同步更新 rmp_doc_item_<id> 与索引 title/updatedAt', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-11-24T08:00:00.000Z'));
      const masterDoc = makeDoc({
        id: 'doc-sync-001',
        title: '初始标题',
        basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '王同步' },
      });
      ensureDefaultMasterIndex(masterDoc);
      const beforeMeta = listResumeDocuments().find((m) => m.id === 'doc-sync-001');
      expect(beforeMeta?.title).toBe('初始标题');
      expect(beforeMeta?.updatedAt).toBe('2026-11-24T08:00:00.000Z');

      vi.setSystemTime(new Date('2026-11-24T09:30:00.000Z'));
      const editedDoc = makeDoc({
        id: 'doc-sync-001',
        title: '精修后标题',
        basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '王同步·新版' },
      });
      expect(saveActiveResume(editedDoc)).toEqual({ ok: true });

      const syncedDoc = loadResumeDocumentById('doc-sync-001');
      expect(syncedDoc?.title).toBe('精修后标题');
      expect(syncedDoc?.basics.fullName).toBe('王同步·新版');

      const afterMeta = listResumeDocuments().find((m) => m.id === 'doc-sync-001');
      expect(afterMeta?.title).toBe('精修后标题');
      expect(afterMeta?.updatedAt).toBe('2026-11-24T09:30:00.000Z');

      // 未注册于索引的文档不会意外新增索引条目
      const unregisteredDoc = makeDoc({ id: 'unregistered-999', title: '未注册临时文档' });
      expect(saveActiveResume(unregisteredDoc)).toEqual({ ok: true });
      expect(listResumeDocuments().map((m) => m.id)).toEqual(['doc-sync-001']);
      expect(localStorage.getItem(`${DOC_ITEM_PREFIX}unregistered-999`)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('11. loadActiveResume({ heal: false }) 纯读不写盘，commitActiveResumeRecovery 幂等落盘冷备与自愈主键', () => {
    const safeDoc = makeDoc({
      id: 'strict-mode-safe',
      title: '完好备份文档',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '刘稳态' },
    });
    expect(saveActiveResume(safeDoc)).toEqual({ ok: true });

    const brokenRaw = '{"schemaVersion":1,"data":{"basics":{"fullName":"truncated';
    localStorage.setItem(ACTIVE_RESUME_KEY, brokenRaw);

    // 模拟 StrictMode 双次纯读：不修改主键，也不写入任何冷备
    const firstRead = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false });
    const secondRead = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false });
    expect(firstRead.recoveredFromCorruption).toBe(true);
    expect(firstRead.recoveredFromLastGood).toBe(true);
    expect(firstRead.doc.basics.fullName).toBe('刘稳态');
    expect(secondRead.recoveredFromCorruption).toBe(true);
    expect(secondRead.recoveredFromLastGood).toBe(true);
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBe(brokenRaw);
    expect(listCorruptBackups()).toHaveLength(0);

    // 首次提交落盘冷备并自愈主键；重复提交（同实例与另一实例）均幂等，仅保留 1 份冷备
    const firstCommit = commitActiveResumeRecovery(firstRead);
    expect(firstCommit.committed).toBe(true);
    expect(firstCommit.corruptBackup?.key.startsWith(CORRUPT_BACKUP_PREFIX)).toBe(true);
    expect(listCorruptBackups()).toHaveLength(1);
    expect(readCorruptBackupRaw(firstCommit.corruptBackup!.key)).toBe(brokenRaw);

    const repeatedSameCommit = commitActiveResumeRecovery(firstRead);
    expect(repeatedSameCommit.committed).toBe(false);
    expect(listCorruptBackups()).toHaveLength(1);

    const repeatedOtherCommit = commitActiveResumeRecovery(secondRead);
    expect(repeatedOtherCommit).toEqual({ ok: true, committed: false, reason: 'stale_snapshot' });
    expect(listCorruptBackups()).toHaveLength(1);

    // 主键已完成自愈，后续正常读取无损坏告警
    const cleanRead = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false });
    expect(cleanRead.recoveredFromCorruption).toBe(false);
    expect(cleanRead.doc.basics.fullName).toBe('刘稳态');
  });

  it('12. 删除母版自动晋升剩余首份文档为 master、清空悬空 parentId，且 saveActiveResume 同步 targetJobTitle', () => {
    const masterDoc = makeDoc({
      id: 'master-promote-1',
      title: '全量母版',
      targetRole: '前端架构师',
    });
    ensureDefaultMasterIndex(masterDoc);

    const tailoredA = makeDoc({
      id: 'tailored-a',
      title: '字节定向版',
      targetRole: '资深前端研发',
    });
    const tailoredB = makeDoc({
      id: 'tailored-b',
      title: '阿里定向版',
      targetRole: '前端技术专家',
    });
    expect(
      saveResumeDocumentById(tailoredA.id, tailoredA, {
        role: 'tailored',
        parentId: masterDoc.id,
        targetJobTitle: tailoredA.targetRole,
      })
    ).toEqual({ ok: true });
    expect(
      saveResumeDocumentById(tailoredB.id, tailoredB, {
        role: 'tailored',
        parentId: masterDoc.id,
        targetJobTitle: tailoredB.targetRole,
      })
    ).toEqual({ ok: true });

    // 删除母版：剩余定向版中指向该母版的 parentId 全部清空，且首份剩余文档自动晋升为 master
    expect(deleteResumeDocumentById(masterDoc.id)).toBe(true);
    const afterDelete = listResumeDocuments();
    expect(afterDelete).toHaveLength(2);
    expect(afterDelete[0]).toMatchObject({
      id: 'tailored-a',
      role: 'master',
    });
    expect(afterDelete[0].parentId).toBeUndefined();
    expect(afterDelete[1]).toMatchObject({
      id: 'tailored-b',
      role: 'tailored',
    });
    expect(afterDelete[1].parentId).toBeUndefined();

    // saveActiveResume 同步更新索引中的 targetJobTitle（包括修改与清空）
    const updatedMaster = makeDoc({
      id: 'tailored-a',
      title: '晋升后的母版',
      targetRole: 'Staff Frontend Engineer',
    });
    expect(saveActiveResume(updatedMaster)).toEqual({ ok: true });
    expect(listResumeDocuments().find((m) => m.id === 'tailored-a')).toMatchObject({
      title: '晋升后的母版',
      targetJobTitle: 'Staff Frontend Engineer',
    });

    const clearedRoleDoc = makeDoc({
      id: 'tailored-a',
      title: '晋升后的母版',
      targetRole: '   ',
    });
    expect(saveActiveResume(clearedRoleDoc)).toEqual({ ok: true });
    expect(listResumeDocuments().find((m) => m.id === 'tailored-a')?.targetJobTitle).toBeUndefined();
  });

  it('两槽都缺失时从已登记母版恢复；明确重置后不把原稿加载回活动槽', () => {
    const doc = makeDoc({ id: 'registered-doc', title: '已登记母版' });
    ensureDefaultMasterIndex(doc);
    const initial = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false });
    expect(initial.doc.id).toBe(doc.id);
    expect(commitActiveResumeRecovery(initial)).toMatchObject({ ok: true, committed: true });
    const raw = localStorage.getItem(ACTIVE_RESUME_KEY)!;
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(raw);

    archiveCorruptPayload(ACTIVE_RESUME_KEY, raw, 'ERROR_BOUNDARY_RESET');
    localStorage.removeItem(ACTIVE_RESUME_KEY);
    localStorage.removeItem(ACTIVE_RESUME_LAST_GOOD_KEY);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT).doc.id).toBe(DEFAULT_RESUME_DOCUMENT.id);
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeNull();
    expect(loadResumeDocumentById(doc.id)?.title).toBe(doc.title);
  });

  it.each(['missing-primary', 'legacy-primary', 'corrupt-primary', 'last-good-only'] as const)(
    '拒绝 %s 的过期恢复计划，不覆盖任何槽位', (race) => {
      const old = makeDoc({ id: 'race-doc', title: '旧稿' });
      const next = makeDoc({ id: old.id, title: '新版', updatedAt: '2026-11-28T12:00:00.000Z' });
      expect(saveActiveResume(old)).toEqual({ ok: true });
      if (race === 'missing-primary') localStorage.removeItem(ACTIVE_RESUME_KEY);
      else if (race === 'legacy-primary') localStorage.setItem(ACTIVE_RESUME_KEY, JSON.stringify(old));
      else localStorage.setItem(ACTIVE_RESUME_KEY, '{旧主槽损坏');
      const oldPrimary = localStorage.getItem(ACTIVE_RESUME_KEY);
      const recovery = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false });
      expect(recovery.doc.title).toBe(old.title);

      expect(saveActiveResume(next)).toEqual({ ok: true });
      const newPrimary = localStorage.getItem(ACTIVE_RESUME_KEY)!;
      const newLastGood = localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY);
      // Isolate a backup-only write: put the primary back to its read-time value.
      if (race === 'last-good-only') localStorage.setItem(ACTIVE_RESUME_KEY, oldPrimary!);
      expect(commitActiveResumeRecovery(recovery)).toEqual({ ok: true, committed: false, reason: 'stale_snapshot' });
      expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBe(race === 'last-good-only' ? oldPrimary : newPrimary);
      expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(newLastGood);
    }
  );

  it('默认立即恢复也会在归档之后重新核对活动槽和备槽', () => {
    const doc = makeDoc({ id: 'immediate-race', title: '旧稿' });
    const newer = JSON.stringify(createStorageEnvelope({ ...doc, title: '新稿' }));
    expect(saveActiveResume(doc)).toEqual({ ok: true });
    localStorage.setItem(ACTIVE_RESUME_KEY, '{主槽坏稿');
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      set.call(this, key, value);
      if (key === CORRUPT_BACKUPS_INDEX_KEY) {
        set.call(this, ACTIVE_RESUME_KEY, newer);
        set.call(this, ACTIVE_RESUME_LAST_GOOD_KEY, newer);
      }
    });
    loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBe(newer);
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(newer);
  });

  it('切换到另一份简历时不覆盖文档库未同步成功的活动原稿', () => {
    const a = makeDoc({ id: 'unsynced-a', title: '旧正文' });
    const b = makeDoc({ id: 'switch-to-b', title: '目标正文' });
    expect(saveResumeDocumentById(a.id, a, undefined, { lastGood: 'required' })).toEqual({ ok: true });
    expect(saveResumeDocumentById(b.id, b)).toEqual({ ok: true });
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === DOC_ITEM_PREFIX + a.id) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      set.call(this, key, value);
    });
    expect(saveActiveResume({ ...a, title: '尚未入库的新版' })).toMatchObject({ ok: true, warning: 'INDEX_SYNC_FAILED' });
    const slots = [ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY];
    const before = slots.map((key) => localStorage.getItem(key));
    expect(saveActiveResume(b, { lastGood: 'required' })).toMatchObject({ ok: false, error: 'WRITE_FAILED' });
    expect(slots.map((key) => localStorage.getItem(key))).toEqual(before);
  });

  it('缺主槽只修复主槽；旧格式升级不覆盖既有备槽和文档正文', () => {
    const old = makeDoc({ id: 'slot-doc', title: '旧稿' });
    const next = makeDoc({ id: old.id, title: '新版' });
    expect(saveResumeDocumentById(next.id, next)).toEqual({ ok: true });
    const lastGood = JSON.stringify(old);
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, lastGood);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT).recoveredFromLastGood).toBe(true);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.title).toBe('旧稿');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(lastGood);

    const newLastGood = JSON.stringify(createStorageEnvelope(next));
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, newLastGood);
    localStorage.setItem(ACTIVE_RESUME_KEY, JSON.stringify(old));
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT).upgradedFromLegacy).toBe(true);
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(newLastGood);
    expect(loadResumeDocumentById(next.id)?.title).toBe('新版');
  });

  it.each([ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY])('不会将 %s 的读取异常当成槽位缺项', (key) => {
    const doc = makeDoc({ id: 'io-doc', title: '保留原稿' });
    const primary = JSON.stringify(doc);
    const lastGood = JSON.stringify(createStorageEnvelope(doc));
    localStorage.setItem(ACTIVE_RESUME_KEY, primary);
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, lastGood);
    const getItem = Storage.prototype.getItem;
    const fail = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, slot) {
      if (slot === key) throw new DOMException('Read blocked', 'SecurityError');
      return getItem.call(this, slot);
    });
    const loaded = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    fail.mockRestore();
    expect(commitActiveResumeRecovery(loaded).committed).toBe(false);
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBe(primary);
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(lastGood);
  });

  it.each(['same-id', 'different-id'])('启动登记以实时活动稿为准，不倒写已有槽位（%s）', (caseId) => {
    const old = makeDoc({ id: 'startup-old', title: '过期稿', updatedAt: '2026-11-27T12:00:00.000Z' });
    const next = makeDoc({ id: caseId === 'same-id' ? old.id : 'startup-new', title: '新版', updatedAt: '2026-11-28T12:00:00.000Z' });
    expect(saveActiveResume(next)).toEqual({ ok: true });
    const slots = [ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY];
    const before = slots.map((key) => localStorage.getItem(key));
    expect(ensureDefaultMasterIndex(old).map(({ id, title }) => ({ id, title }))).toEqual([{ id: next.id, title: next.title }]);
    expect(slots.map((key) => localStorage.getItem(key))).toEqual(before);
    expect(loadResumeDocumentById(next.id)?.title).toBe(next.title);
  });

  it.each(['json', 'checksum', 'envelope', 'empty', 'missing'] as const)(
    '从文档槽恢复 %s 索引，保留旧正文、元数据与坏索引原件', (damage) => {
      expect(inspectResumeDocumentIndex()).toMatchObject({ status: 'missing' });
      const a = makeDoc({ id: 'recover-master', title: '母版正文' });
      const b = makeDoc({ id: 'recover-child', title: '定向正文' });
      const c = makeDoc({ id: 'recover-new', title: '新稿' });
      expect(saveResumeDocumentById(a.id, a, { title: '母版索引名', updatedAt: '2026-11-24T10:00:00.000Z' })).toEqual({ ok: true });
      expect(saveResumeDocumentById(b.id, b, {
        role: 'tailored', parentId: a.id, title: '定向索引名', updatedAt: '2026-11-25T10:00:00.000Z',
      })).toEqual({ ok: true });
      const metas = listResumeDocuments();
      const keys = [a.id, b.id].map((id) => `${DOC_ITEM_PREFIX}${id}`);
      const bodies = keys.map((key) => localStorage.getItem(key));
      const index = JSON.parse(localStorage.getItem(DOC_INDEX_KEY)!);
      const damaged = damage === 'json' ? '{截断' : damage === 'checksum' ? JSON.stringify({ ...index, checksum: 'bad' })
        : damage === 'envelope' ? JSON.stringify({ ...index, schemaVersion: 99 }) : '[]';
      if (damage === 'missing') localStorage.removeItem(DOC_INDEX_KEY);
      else localStorage.setItem(DOC_INDEX_KEY, damaged);
      expect(inspectResumeDocumentIndex().status).toBe(damage === 'empty' ? 'valid' : damage === 'missing' ? 'missing' : 'corrupt');
      expect(listResumeDocuments()).toEqual(expect.arrayContaining(metas));
      expect(saveResumeDocumentById(c.id, c)).toMatchObject({ ok: true, warning: 'INDEX_CORRUPT_RECOVERED' });

      if (damage !== 'missing') {
        const backup = listCorruptBackups().find((entry) => entry.sourceKey === DOC_INDEX_KEY);
        expect(readCorruptBackupRaw(backup!.key)).toBe(damaged);
      }
      expect(inspectResumeDocumentIndex().status).toBe('valid');
      const rebuilt = listResumeDocuments();
      expect(rebuilt).toHaveLength(3);
      expect(rebuilt).toEqual(expect.arrayContaining([...metas, expect.objectContaining({ id: c.id })]));
      expect(keys.map((key) => localStorage.getItem(key))).toEqual(bodies);
      expect(loadResumeDocumentById(c.id)?.title).toBe('新稿');
    }
  );

  it('重建跳过不匹配的 ID、非法 Schema 和错误校验和；旧槽正文可结合可信冷备恢复元数据', () => {
    const legacy = makeDoc({ id: 'legacy-item', title: '旧正文' });
    const badSchema = { ...legacy, id: 'invalid-schema', basics: { fullName: 17 } };
    localStorage.setItem(DOC_ITEM_PREFIX + legacy.id, JSON.stringify(createStorageEnvelope(legacy)));
    localStorage.setItem(DOC_ITEM_PREFIX + 'wrong-id', JSON.stringify(createStorageEnvelope(legacy)));
    localStorage.setItem(DOC_ITEM_PREFIX + badSchema.id, JSON.stringify(createStorageEnvelope(badSchema)));
    localStorage.setItem(DOC_ITEM_PREFIX + 'bad-checksum', JSON.stringify({
      ...createStorageEnvelope({ ...legacy, id: 'bad-checksum' }), checksum: 'bad',
    }));
    const hint = {
      id: legacy.id, title: '索引标题', role: 'master', createdAt: legacy.updatedAt, updatedAt: '2026-11-25T10:00:00.000Z',
    };
    archiveCorruptPayload(DOC_INDEX_KEY, JSON.stringify(createStorageEnvelope([hint])), 'PRIOR_INDEX');
    localStorage.setItem(DOC_INDEX_KEY, '{坏索引');

    const next = makeDoc({ id: 'new-managed', title: '新建' });
    expect(saveManagedResumeIfAbsent(next)).toMatchObject({ ok: true, created: true, warning: 'INDEX_CORRUPT_RECOVERED' });
    expect(listResumeDocuments()).toEqual([hint, expect.objectContaining({ id: next.id })]);
    expect(loadResumeDocumentById(legacy.id)?.title).toBe(legacy.title);
  });

  it.each(['backup', 'rebuild', 'scan', 'read'] as const)('阻断无法安全恢复的索引写入（%s）', (failure) => {
    const doc = makeDoc({ id: 'blocked-doc', title: '不能覆盖' });
    expect(saveResumeDocumentById(doc.id, doc)).toEqual({ ok: true });
    const key = DOC_ITEM_PREFIX + doc.id;
    const body = localStorage.getItem(key);
    const broken = '{坏索引';
    localStorage.setItem(DOC_INDEX_KEY, broken);
    const set = Storage.prototype.setItem;
    const get = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, slot, value) {
      if ((failure === 'backup' && slot.startsWith(CORRUPT_BACKUP_PREFIX)) || (failure === 'rebuild' && slot === DOC_INDEX_KEY)) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      set.call(this, slot, value);
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, slot) {
      if ((failure === 'read' && slot === DOC_INDEX_KEY) || (failure === 'scan' && slot === key)) {
        throw new DOMException('Read blocked', 'SecurityError');
      }
      return get.call(this, slot);
    });
    const error = failure === 'read' ? 'STORAGE_UNAVAILABLE' : 'INDEX_CORRUPT_BLOCKED';
    expect(inspectResumeDocumentIndex().status).toBe(failure === 'read' ? 'io_error' : 'corrupt');
    expect(saveResumeDocumentById(doc.id, { ...doc, title: '覆盖' })).toMatchObject({ ok: false, error });
    expect(saveManagedResumeIfAbsent(doc)).toMatchObject({ ok: false, error });
    expect(deleteResumeDocumentById(doc.id, { detailed: true })).toMatchObject({ ok: false, error });
    expect(ensureDefaultMasterIndex(doc, { detailed: true })).toMatchObject({ ok: false, error });
    vi.restoreAllMocks();
    expect(localStorage.getItem(DOC_INDEX_KEY)).toBe(broken);
    expect(localStorage.getItem(key)).toBe(body);
    if (failure === 'rebuild') expect(listCorruptBackups().some(({ key: backupKey }) => readCorruptBackupRaw(backupKey) === broken)).toBe(true);
  });

  it('自动同步和删除在坏索引上合并，删母版后再次重建仍保留晋升', () => {
    const master = makeDoc({ id: 'repair-a', title: '母版' });
    const child = makeDoc({ id: 'repair-b', title: '定向' });
    expect(saveResumeDocumentById(master.id, master)).toEqual({ ok: true });
    expect(saveResumeDocumentById(child.id, child, { parentId: master.id })).toEqual({ ok: true });
    localStorage.setItem(DOC_INDEX_KEY, '{坏索引 1');
    expect(saveActiveResume({ ...child, title: '定向新版' })).toMatchObject({ ok: true, warning: 'INDEX_CORRUPT_RECOVERED' });
    expect(loadResumeDocumentById(child.id)?.title).toBe('定向新版');

    localStorage.setItem(DOC_INDEX_KEY, '{坏索引 2');
    expect(deleteResumeDocumentById(master.id, { detailed: true })).toMatchObject({ ok: true, warning: 'INDEX_CORRUPT_RECOVERED' });
    localStorage.setItem(DOC_INDEX_KEY, '{坏索引 3');
    expect(ensureDefaultMasterIndex(child, { detailed: true })).toMatchObject({ ok: true, warning: 'INDEX_CORRUPT_RECOVERED' });
    expect(listResumeDocuments()).toEqual([expect.objectContaining({ id: child.id, role: 'master', title: '定向新版' })]);
    expect(listResumeDocuments()[0].parentId).toBeUndefined();
    expect(loadResumeDocumentById(master.id)).toBeNull();
  });

  it.each(['index', 'body', 'both'] as const)('活动槽写入后显式上报文档库配额失败（%s）', (phase) => {
    const doc = makeDoc({ id: 'quota-managed', title: '旧正文' });
    expect(saveResumeDocumentById(doc.id, doc)).toEqual({ ok: true });
    const beforeIndex = localStorage.getItem(DOC_INDEX_KEY);
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      const failing = phase === 'body' ? DOC_ITEM_PREFIX + doc.id : DOC_INDEX_KEY;
      if (key === failing || (phase === 'both' && key === ACTIVE_RESUME_LAST_GOOD_KEY)) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      set.call(this, key, value);
    });
    const next = { ...doc, title: '新版正文' };
    const saved = saveActiveResume(next);
    expect(saved).toMatchObject({ ok: true, warning: 'INDEX_SYNC_FAILED', message: expect.stringContaining('quota exceeded') });
    if (phase === 'both') expect(saved).toMatchObject({ warnings: ['LAST_GOOD_SKIPPED', 'INDEX_SYNC_FAILED'] });
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.title).toBe(next.title);
    expect(localStorage.getItem(DOC_INDEX_KEY)).toBe(beforeIndex);
    expect(loadResumeDocumentById(doc.id)?.title).toBe(phase === 'body' ? doc.title : next.title);
  });

  it('显式保存遇索引配额失败，保留旧正文和原活动槽；成功激活时透出备槽告警', () => {
    const doc = makeDoc({ id: 'save-managed-quota', title: '已保存正文' });
    expect(saveResumeDocumentById(doc.id, doc, undefined, { lastGood: 'required' })).toEqual({ ok: true });
    const slots = [DOC_INDEX_KEY, DOC_ITEM_PREFIX + doc.id, ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY];
    const before = slots.map((key) => localStorage.getItem(key));
    const set = Storage.prototype.setItem;
    let failing = DOC_INDEX_KEY;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === failing) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      set.call(this, key, value);
    });
    const next = { ...doc, title: '新版正文' };
    expect(saveResumeDocumentById(doc.id, next, undefined, { lastGood: 'required' })).toMatchObject({ ok: false, error: 'QUOTA_EXCEEDED' });
    expect(slots.map((key) => localStorage.getItem(key))).toEqual(before);
    failing = ACTIVE_RESUME_LAST_GOOD_KEY;
    expect(saveResumeDocumentById(doc.id, next, undefined, {})).toMatchObject({ ok: true, warning: 'LAST_GOOD_SKIPPED' });
    expect(loadResumeDocumentById(doc.id)?.title).toBe(next.title);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.title).toBe(next.title);
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(before[3]);
  });
});
