import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  ACTIVE_RESUME_KEY,
  ACTIVE_RESUME_LAST_GOOD_KEY,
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
  computeEnvelopeChecksum,
  deleteAvatarBlob,
  deleteResumeDocumentById,
  ensureDefaultMasterIndex,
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
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeTruthy();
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

    // 数组中混入单条损坏条目 → 隔离坏项，保留好项，并冷备原始数据
    const mixedRaw = JSON.stringify([snap, { id: 'bad-snap', document: { broken: true } }]);
    localStorage.setItem(SNAPSHOTS_KEY, mixedRaw);
    const mixedLoad = loadSnapshotsSafe();
    expect(mixedLoad.snapshots).toHaveLength(1);
    expect(mixedLoad.snapshots[0].id).toBe('snap-1');
    expect(mixedLoad.droppedCorruptItems).toBe(1);
    expect(mixedLoad.recoveredFromCorruption).toBe(true);
    expect(mixedLoad.corruptBackup?.rawText).toBe(mixedRaw);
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
    expect(repeatedOtherCommit.corruptBackup?.key).toBe(firstCommit.corruptBackup?.key);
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
});
