import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readResumeBlob } from '../core/documentParser/fileSniffer';
import {
  exportChannelDraftMarkdown,
  exportNativeResumeJson,
  exportToDocxBlob,
  exportToJsonResume,
  exportToMarkdown,
  importResumeJson,
  maskDocumentForPrivacy,
} from '../core/importExport';
import {
  computeResumeContentFingerprint,
  migrateAndNormalizeResume,
  sanitizeResumeForVisibility,
  TargetProfileSchema,
  type ResumeDocument,
} from '../core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  ACTIVE_RESUME_KEY,
  ACTIVE_RESUME_LAST_GOOD_KEY,
  DOC_INDEX_KEY,
  DOC_ITEM_PREFIX,
  RESUME_MIGRATION_BACKUP_PREFIX,
  SNAPSHOTS_KEY,
  archiveCorruptPayload,
  clearResumeMigrationBackups,
  commitActiveResumeRecovery,
  createSnapshot,
  createStorageEnvelope,
  exportResumeMigrationBackup,
  listResumeDocuments,
  loadActiveResume,
  loadResumeDocumentById,
  loadSnapshotsSafe,
  readCorruptBackupRaw,
  restoreResumeMigrationBackup,
  saveActiveResume,
  saveResumeDocumentById,
  saveSnapshotsSafe,
} from '../core/storageRepository';
import { diffResumeDocuments, mergeResumeEvidence } from '../core/versionDiff';

const secrets = ['PATTERN-POLITICAL', 'PATTERN-MARITAL', 'PATTERN-EXPECTED', 'PATTERN-CURRENT',
  'PATTERN-LICENSE', 'PATTERN-PRIVATE-EVIDENCE', 'PATTERN-PRIVATE-ENTRY', 'PATTERN-REVIEW', 'PATTERN-HIDDEN', 'PATTERN-RAW'];
const date = '2026-11-24T10:00:00.000Z';

function legacyFixture(version: '1.0' | '1.1') {
  const { extensionBlocks: _blocks, evidenceRecords: _evidence, ...base } = structuredClone(DEFAULT_RESUME_DOCUMENT);
  return {
    ...base,
    id: 'legacy', schemaVersion: version, updatedAt: date,
    basics: { ...base.basics, hasAvatar: true, extraPronunciation: '原始发音' },
    experience: base.experience.map((item, index) => index === 0 ? {
      ...item, startDate: '2020年 1月', company: ' 原始公司 ',
      bullets: [{ id: 'keep-empty-note', text: '' }, ...item.bullets],
    } : item),
    customSections: [{ id: 'legacy-custom', title: ' 旧区块 ', items: [' 甲 ', '', '乙'] }],
    enTranslation: { customSections: { 'legacy-custom': { items: [' A ', '', 'B'] } } },
    verifiedFacts: [{ id: 'verified-1', question: '核对原文？', answer: '原始事实', createdAt: date }],
    oldExtension: { source: '保留', entries: [3, 2, 1] },
    preservedUnknownFields: { olderBackup: false },
  };
}

function cvFixture(): ResumeDocument {
  return migrateAndNormalizeResume({
    ...legacyFixture('1.1'),
    customSections: [
      { id: 'custom', title: 'LegacyCustomKeep', items: ['LegacyReadableItem'] },
      { id: 'hidden', title: 'PATTERN-HIDDEN', items: ['PATTERN-HIDDEN'] },
    ],
    layout: {
      ...DEFAULT_RESUME_DOCUMENT.layout,
      templateId: 'sidebar-ink-pro', preferredPageLimit: 'unlimited-cv',
      sectionSlots: [
        { ref: 'block:paper', visible: true }, { ref: 'custom:custom', visible: true },
        { ref: 'block:clinical', visible: true }, { ref: 'block:credential', visible: true },
        { ref: 'custom:hidden', visible: false }, { ref: 'core:education', visible: false },
        { ref: 'block:dossier', visible: true },
      ],
    },
    audienceProfile: {
      domainFamily: 'healthcare-pharma', secondaryDomainFamily: 'academic-research',
      submissionTrack: 'academic-clinical-cv', states: ['employed', 'student'], userConfirmed: true,
    },
    importMeta: { rawText: 'PATTERN-RAW PATTERN-POLITICAL PATTERN-LICENSE' },
    unmappedNotes: 'PATTERN-RAW',
    extensionBlocks: [
      { id: 'credential', kind: 'credentials', kindVersion: 1, title: 'LicenseSectionKeep', visibility: 'shareable', entries: [
        { id: 'doctor', fields: { name: 'Medical License', issuer: 'Medical Board', validUntil: '2030-12', licenseNo: 'PATTERN-LICENSE' } },
      ] },
      { id: 'paper', kind: 'publications', kindVersion: 1, title: 'PublicationSectionKeep', visibility: 'shareable', entries: [
        { id: 'trial-paper', fields: { title: 'Outcomes Paper', venue: 'Journal A', year: 2025, status: 'submitted' }, evidenceIds: ['paper-proof', 'private-proof'] },
        { id: 'review-paper', fields: { title: 'Second Paper' } },
        { id: 'unreleased-paper', visibility: 'private', fields: { title: 'PATTERN-PRIVATE-ENTRY' } },
      ] },
      { id: 'clinical', kind: 'clinical-practice', kindVersion: 1, title: 'ClinicalSectionKeep', visibility: 'shareable', entries: [
        { id: 'rotation', fields: { title: 'Surgical Rotation', department: 'Surgery', count: 12 } },
      ] },
      { id: 'portfolio', kind: 'portfolio', kindVersion: 1, title: 'PortfolioSectionKeep', entries: [
        { id: 'case-study', fields: { title: 'Case Study', link: 'https://example.test/case', tags: ['design', 'health'] }, visibility: 'shareable' },
        { id: 'pending-case', fields: { title: 'PATTERN-REVIEW' }, visibility: 'review-before-share' },
      ] },
      { id: 'lead', kind: 'leadership-scope', kindVersion: 1, title: 'LeadershipSectionKeep', visibility: 'shareable', entries: [
        { id: 'team', fields: { title: 'Team Lead', teamSize: 0, matrix: false } },
      ] },
      { id: 'dossier', kind: 'channel-dossier', kindVersion: 1, title: 'Local dossier', entries: [
        { id: 'dossier-entry', fields: { politicalStatus: 'PATTERN-POLITICAL', maritalStatus: 'PATTERN-MARITAL',
          expectedSalary: 'PATTERN-EXPECTED', currentSalary: 'PATTERN-CURRENT', earliestStartDate: '2027-01' } },
        { id: 'unapproved-entry', visibility: 'private', fields: { politicalStatus: 'SEPARATE-PRIVATE-ENTRY' } },
      ] },
    ],
    evidenceRecords: [
      { id: 'paper-proof', kind: 'outcome', label: '提交记录', value: { accepted: false }, state: 'document-checked', visibility: 'shareable',
        sourceRef: { section: 'block:paper', itemId: 'trial-paper', fieldPath: 'fields.status', excerpt: 'PATTERN-RAW' } },
      { id: 'private-proof', kind: 'text', label: 'PATTERN-PRIVATE-EVIDENCE', value: { text: 'PATTERN-PRIVATE-EVIDENCE' }, state: 'unresolved', visibility: 'private' },
      { id: 'number-proof', kind: 'credential', label: '证号副本', value: { text: 'PATTERN-LICENSE' }, state: 'imported', visibility: 'shareable',
        sourceRef: { section: 'block:credential', itemId: 'doctor', fieldPath: '/fields/licenseNo' } },
    ],
  });
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('Schema 2.0 migration and raw preservation', () => {
  it.each(['1.0', '1.1'] as const)('migrates %s idempotently without rewriting source values', (version) => {
    const legacy = legacyFixture(version);
    const upgraded = migrateAndNormalizeResume(legacy);
    expect(upgraded).toMatchObject({
      schemaVersion: '2.0', id: legacy.id, updatedAt: legacy.updatedAt, basics: { hasAvatar: true },
      customSections: legacy.customSections, enTranslation: legacy.enTranslation, verifiedFacts: legacy.verifiedFacts,
      preservedUnknownFields: { olderBackup: false, oldExtension: legacy.oldExtension, '/basics/extraPronunciation': '原始发音' },
      evidenceRecords: [], extensionBlocks: [],
    });
    expect(upgraded.experience).toEqual(legacy.experience);
    expect(upgraded.layout.sectionOrder).toEqual(legacy.layout.sectionOrder);
    expect(migrateAndNormalizeResume(upgraded)).toStrictEqual(upgraded);
  });

  it('backs up legacy primary, last_good, index, document and snapshot bytes before writes', () => {
    const legacy = legacyFixture('1.0');
    const itemKey = `${DOC_ITEM_PREFIX}${legacy.id}`;
    const meta = { id: legacy.id, title: legacy.title, role: 'tailored', parentId: 'master', createdAt: date, updatedAt: date };
    const snap = { id: 'legacy-snapshot', label: '旧基线', savedAt: date, fingerprint: 'old-fingerprint', overallScore: 71, document: legacy };
    const originals = {
      [ACTIVE_RESUME_KEY]: ` ${JSON.stringify(legacy)}\n`,
      [ACTIVE_RESUME_LAST_GOOD_KEY]: JSON.stringify(createStorageEnvelope(legacy), null, 1),
      [DOC_INDEX_KEY]: JSON.stringify(createStorageEnvelope([meta]), null, 1),
      [itemKey]: JSON.stringify(createStorageEnvelope({ ...legacy, schemaVersion: '1.1' }), null, 1),
      [SNAPSHOTS_KEY]: JSON.stringify([snap], null, 1),
    };
    for (const [key, raw] of Object.entries(originals)) localStorage.setItem(key, raw);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.schemaVersion).toBe('1.1');
    expect(JSON.parse(exportResumeMigrationBackup())).toEqual(originals);
    const loaded = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(loaded.doc.customSections).toStrictEqual(legacy.customSections);
    expect(listResumeDocuments()).toEqual([meta]);
    expect(loadResumeDocumentById(legacy.id)?.basics.hasAvatar).toBe(true);
    const historical = loadSnapshotsSafe().snapshots[0];
    expect(historical).toMatchObject({ id: 'legacy-snapshot', fingerprint: 'old-fingerprint', overallScore: 71 });

    const doc = cvFixture();
    expect(saveResumeDocumentById(doc.id, doc, undefined, { lastGood: 'required' }).ok).toBe(true);
    expect(saveActiveResume(doc).ok).toBe(true);
    const snapshot = createSnapshot(doc, { label: '新基线', overallScore: 86 });
    expect(saveSnapshotsSafe([historical, snapshot]).ok).toBe(true);
    expect(loadResumeDocumentById(doc.id)).toStrictEqual(doc);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT).doc).toStrictEqual(doc);
    expect(listResumeDocuments()[0]).toMatchObject({ role: 'tailored', parentId: 'master' });
    const saved = loadSnapshotsSafe().snapshots;
    expect(saved.find(({ id }) => id === snapshot.id)?.document).toStrictEqual(doc);
    expect(saved.find(({ id }) => id === historical.id)?.fingerprint).toBe('old-fingerprint');
    expect(JSON.parse(exportResumeMigrationBackup())).toEqual(originals);
    const current = localStorage.getItem(ACTIVE_RESUME_KEY);
    expect(restoreResumeMigrationBackup(ACTIVE_RESUME_KEY, 'stale').ok).toBe(false);
    expect(restoreResumeMigrationBackup(ACTIVE_RESUME_KEY, current).ok).toBe(true);
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBe(originals[ACTIVE_RESUME_KEY]);
    clearResumeMigrationBackups();
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBe(originals[ACTIVE_RESUME_KEY]);
    expect(localStorage.getItem(SNAPSHOTS_KEY)).not.toBeNull();
    expect(Object.keys(localStorage).filter((key) => key.startsWith(RESUME_MIGRATION_BACKUP_PREFIX))).toEqual([]);
  });

  it('keeps original roots if validation, backup quota or last_good write fails', () => {
    const primary = `\n${JSON.stringify(legacyFixture('1.0'))}`;
    const backup = JSON.stringify(createStorageEnvelope(legacyFixture('1.1')));
    localStorage.setItem(ACTIVE_RESUME_KEY, primary);
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, backup);
    const invalid = { ...cvFixture(), audienceProfile: { domainFamily: 'invalid' } } as unknown as ResumeDocument;
    expect(saveActiveResume(invalid)).toMatchObject({ ok: false, error: 'VALIDATION_FAILED' });
    const setItem = Storage.prototype.setItem;
    let blocked = `${RESUME_MIGRATION_BACKUP_PREFIX}${ACTIVE_RESUME_KEY}`;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === blocked) throw new DOMException('quota', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
    const read = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false });
    expect(commitActiveResumeRecovery(read).writeResult).toMatchObject({ ok: false, error: 'QUOTA_EXCEEDED' });
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBe(primary);
    blocked = ACTIVE_RESUME_LAST_GOOD_KEY;
    expect(saveActiveResume(cvFixture())).toMatchObject({ ok: false, error: 'QUOTA_EXCEEDED' });
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBe(primary);
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(backup);
  });

  it('reclaims corrupt backups before preserving legacy slots and skips a redundant snapshot copy when quota is tight', () => {
    const legacy = legacyFixture('1.0');
    const primary = JSON.stringify(legacy);
    localStorage.setItem(ACTIVE_RESUME_KEY, primary);
    localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify([{ id: 'old', label: '旧快照', savedAt: date, fingerprint: 'old', overallScore: 70, document: legacy }]));
    const corrupt = archiveCorruptPayload('previous', 'invalid payload', 'parse error');
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === RESUME_MIGRATION_BACKUP_PREFIX + SNAPSHOTS_KEY || (key === RESUME_MIGRATION_BACKUP_PREFIX + ACTIVE_RESUME_KEY && this.getItem(corrupt.key))) {
        throw new DOMException('quota', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    });
    const current = { ...cvFixture(), id: legacy.id };
    expect(saveActiveResume(current)).toMatchObject({ ok: true });
    expect(readCorruptBackupRaw(corrupt.key)).toBeNull();
    expect(localStorage.getItem(RESUME_MIGRATION_BACKUP_PREFIX + ACTIVE_RESUME_KEY)).toBe(primary);
    const oldSnapshot = loadSnapshotsSafe().snapshots[0];
    expect(saveSnapshotsSafe([oldSnapshot, createSnapshot(current, { label: '新快照', overallScore: 90 })])).toMatchObject({
      ok: true, warning: 'SNAPSHOT_MIGRATION_BACKUP_SKIPPED',
    });
    expect(loadSnapshotsSafe().snapshots.map(({ label }) => label)).toEqual(expect.arrayContaining(['旧快照', '新快照']));
    expect(saveActiveResume({ ...current, title: '再次保存' })).toMatchObject({ ok: true });
  });

  it('recovers from a corrupt primary using legacy last_good without rewriting the backup slot', () => {
    const corrupt = '{"data":';
    const backup = JSON.stringify(legacyFixture('1.0'), null, 2);
    localStorage.setItem(ACTIVE_RESUME_KEY, corrupt);
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, backup);
    const result = loadActiveResume(DEFAULT_RESUME_DOCUMENT);
    expect(result.recoveredFromLastGood).toBe(true);
    expect(result.doc.verifiedFacts?.[0].id).toBe('verified-1');
    expect(readCorruptBackupRaw(result.corruptBackup!.key)).toBe(corrupt);
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(backup);
  });
});

describe('P1 backup, disclosure and comparison', () => {
  it('round trips all six block kinds, slots and private fields in native JSON only', () => {
    const doc = cvFixture();
    const backup = exportNativeResumeJson(doc);
    expect(backup).toContain('PATTERN-LICENSE');
    expect(doc.extensionBlocks?.at(-1)?.visibility).toBe('review-before-share');
    expect(importResumeJson(`\uFEFF${backup}`)).toStrictEqual(doc);
    expect(importResumeJson(exportNativeResumeJson({ ...doc, schemaVersion: '1.1' }))).toStrictEqual({ ...doc, schemaVersion: '1.1' });
  });

  it.each(['a4-pdf', 'public-export', 'byok'] as const)('isolates private P1 data from the %s projection', (purpose) => {
    const doc = cvFixture();
    const result = sanitizeResumeForVisibility(doc, { purpose, track: 'cn-institutional', allowOptInIds: ['dossier', 'doctor', 'private-proof'] });
    for (const secret of secrets) expect(JSON.stringify(result)).not.toContain(secret);
    expect(result.evidenceRecords?.map(({ id }) => id)).toEqual(['paper-proof']);
    expect(result.extensionBlocks?.find(({ id }) => id === 'paper')?.entries[0].evidenceIds).toEqual(['paper-proof']);
    expect(result.extensionBlocks?.find(({ id }) => id === 'credential')?.entries[0].fields.name).toBe('Medical License');
    expect(doc.extensionBlocks?.find(({ id }) => id === 'credential')?.entries[0].fields.licenseNo).toBe('PATTERN-LICENSE');
  });

  it('blocks unlinked sensitive numbers, mixed-case private keys and evidence of hidden slots', () => {
    const doc = cvFixture();
    Object.assign(doc.extensionBlocks![0].entries[0].fields, { LICENSEno: 'LIC.2026#4321', idNumber: 'ID-LITERAL', CertificateNumber: 'CERT-LITERAL' });
    doc.extensionBlocks!.at(-1)!.entries[0].fields.IDNumber = '110108199408881234';
    doc.evidenceRecords!.push(...[
      { id: 'label-leak', label: '核验 LIC.2026#4321' },
      { id: 'value-leak', label: '已核验', value: { serial: 110108199408881234 } },
      { id: 'original-number-leak', label: '已核验', value: { number: 'PATTERN-LICENSE' } },
      { id: 'key-in-value', label: '已核验', value: { text: 'contains eXpectedSalary' } },
      { id: 'hidden-source', label: '隐藏教育证明', sourceRef: { section: 'education' } },
      { id: 'unauthorized-source', label: '渠道证明', sourceRef: { section: 'block:dossier', itemId: 'dossier-entry' } },
    ].map(({ id, label, value, sourceRef }) => ({ id, label, value: value ?? { checked: true }, sourceRef,
      kind: 'text' as const, visibility: 'shareable' as const, state: 'document-checked' as const })));
    const result = sanitizeResumeForVisibility(doc, { purpose: 'byok', allowOptInIds: ['dossier'] });
    expect(result.evidenceRecords?.map(({ id }) => id)).toEqual(['paper-proof']);
    expect(JSON.stringify(result.extensionBlocks)).not.toMatch(/LIC.2026|ID-LITERAL|CERT-LITERAL|110108199408/);
  });

  it('redacts hidden experience employers and portfolio links in preview objects and actual DOCX', async () => {
    const doc = cvFixture();
    doc.layout.sectionSlots!.push({ ref: 'core:experience', visible: false });
    doc.experience[0].company = '明文雇主研究中心';
    doc.basics.fullName = '周隐名';
    doc.basics.summary = '总结来自明文雇主研究中心，见 https://personal-work.example.test/case';
    const portfolio = doc.extensionBlocks!.find(({ id }) => id === 'portfolio')!;
    portfolio.title = '公开作品 · 周隐名';
    Object.assign(portfolio.entries[0].fields, { link: 'https://personal-work.example.test/case', url: 'https://portfolio-alt.example.test/page',
      tags: ['周隐名', '研究成果'], note: '详见 portfolio-alt.example.test/page' });
    doc.evidenceRecords!.push({ id: 'public-note', kind: 'text', label: '周隐名的作品证据', value: { note: '见 personal-work.example.test/case' }, visibility: 'shareable', state: 'user-confirmed' });
    const masked = maskDocumentForPrivacy(doc);
    expect(masked.experience).toEqual([]);
    expect(masked.preservedUnknownFields).toBeUndefined();
    expect(masked.extensionBlocks?.find(({ id }) => id === 'portfolio')?.entries[0].fields).toMatchObject({ link: '', url: '', tags: expect.arrayContaining(['研究成果']) });
    expect(masked.evidenceRecords?.map(({ id }) => id)).toContain('public-note');
    const zip = await JSZip.loadAsync(await readResumeBlob(await exportToDocxBlob(doc, { privacyMask: true })));
    for (const output of [JSON.stringify(masked), await zip.file('word/document.xml')!.async('string')]) {
      expect(output).toContain('公开作品');
      for (const secret of [...secrets, '明文雇主研究中心', '周隐名', 'personal-work.example.test', 'portfolio-alt.example.test']) {
        expect(output).not.toContain(secret);
      }
    }
  });

  it('excludes private data in all public formats and produces ordered, readable Markdown and Word sections', async () => {
    const doc = cvFixture();
    const json = exportToJsonResume(doc);
    const markdown = exportToMarkdown(doc);
    const zip = await JSZip.loadAsync(await readResumeBlob(await exportToDocxBlob(doc)));
    const xml = await zip.file('word/document.xml')!.async('string');
    for (const serialized of [JSON.stringify(json), markdown, xml]) {
      for (const secret of secrets) expect(serialized).not.toContain(secret);
      for (const text of ['Outcomes Paper', 'LegacyReadableItem', 'Surgical Rotation', 'Medical License', 'Case Study', 'Team Lead']) {
        expect(serialized).toContain(text);
      }
    }
    expect(json.publications).toContainEqual(expect.objectContaining({ name: 'Outcomes Paper', publisher: 'Journal A' }));
    expect(json.certificates).toContainEqual(expect.objectContaining({ name: 'Medical License', issuer: 'Medical Board' }));
    expect(json.education).toEqual([]);
    for (const output of [markdown, xml]) {
      const sections = ['PublicationSectionKeep', 'LegacyCustomKeep', 'ClinicalSectionKeep', 'LicenseSectionKeep'];
      expect(sections.map((section) => output.indexOf(section))).toEqual(
        sections.map((section) => output.indexOf(section)).sort((a, b) => a - b),
      );
      for (const section of sections) expect(output).toContain(section);
      expect(output).toContain('2030-12');
    }
  });

  it('requires dossier consent and restricts opted-in draft outputs to their own channel fields', () => {
    const doc = cvFixture();
    expect(exportChannelDraftMarkdown(doc, 'cn-institutional')).not.toContain('PATTERN-POLITICAL');
    const institutional = exportChannelDraftMarkdown(doc, 'cn-institutional', ['dossier']);
    const platform = exportChannelDraftMarkdown(doc, 'cn-platform-card', ['dossier']);
    expect(institutional).toContain('政治面貌: PATTERN-POLITICAL');
    expect(institutional).toContain('婚育状况: PATTERN-MARITAL');
    expect(platform).toContain('期望薪资: PATTERN-EXPECTED');
    expect(platform).toContain('最快到岗时间: 2027-01');
    for (const text of ['PATTERN-CURRENT', 'PATTERN-LICENSE', 'SEPARATE-PRIVATE-ENTRY']) {
      expect(institutional).not.toContain(text);
      expect(platform).not.toContain(text);
    }
    expect(institutional).not.toContain('PATTERN-EXPECTED');
    expect(platform).not.toContain('PATTERN-POLITICAL');
    expect(platform).not.toContain('PATTERN-MARITAL');
  });

  it('enforces block and entry opt-in for international channel drafts, including forged shareable dossiers', () => {
    const doc = cvFixture();
    const dossier = doc.extensionBlocks!.at(-1)!;
    dossier.visibility = 'shareable';
    Object.assign(dossier.entries[0].fields, { linkedinUrl: 'https://linkedin.example.test/alex', workAuthorization: 'Permit held' });
    dossier.entries.push({ id: 'other-entry', fields: { workAuthorization: 'Other permit' } });
    expect(migrateAndNormalizeResume(doc).extensionBlocks?.at(-1)?.visibility).toBe('review-before-share');
    expect(exportChannelDraftMarkdown(doc, 'international-en')).not.toContain('Permit held');
    const draft = exportChannelDraftMarkdown(doc, 'international-en', ['dossier-entry']);
    expect(draft).toContain('Permit held');
    expect(draft).toContain('https://linkedin.example.test/alex');
    expect(draft).not.toMatch(/Other permit|PATTERN-POLITICAL/);
    dossier.visibility = 'private';
    expect(exportChannelDraftMarkdown(doc, 'international-en', ['dossier', 'dossier-entry'])).not.toContain('Permit held');
  });

  it('retains publication title, publisher, full date, URL and abstract through public JSON Resume exchange', () => {
    const publication = { name: 'Cohort follow-up', publisher: 'Clinical Studies', releaseDate: '2025-09-24',
      url: 'https://example.test/paper', summary: 'Retrospective analysis.' };
    const input = JSON.stringify({ basics: { name: 'Researcher' }, publications: [publication] });
    expect(exportToJsonResume(importResumeJson(input)).publications).toEqual([publication]);
  });

  it('reports stable-ID field changes and order, and merges without raising disclosure', () => {
    const before = cvFixture();
    const after = structuredClone(before);
    after.audienceProfile!.states.push('leading');
    const credential = after.extensionBlocks!.find(({ id }) => id === 'credential')!;
    credential.entries[0].fields.validUntil = '2033-12';
    const paper = after.extensionBlocks!.find(({ id }) => id === 'paper')!;
    paper.entries[0].fields.status = 'published';
    paper.entries[2].visibility = 'shareable';
    paper.entries.reverse();
    after.evidenceRecords![0].state = 'user-confirmed';
    after.evidenceRecords![0].value.accepted = true;
    const diff = diffResumeDocuments(before, after);
    expect(diff.hasChanges).toBe(true);
    expect(diff.audienceProfileChanges).toEqual([expect.objectContaining({ field: 'states' })]);
    expect(diff.extensionBlockDiffs.find(({ id }) => id === 'paper')).toMatchObject({
      entryOrderChange: { field: 'entries.reordered' },
      entryDiffs: expect.arrayContaining([
        expect.objectContaining({ id: 'trial-paper', fieldChanges: [expect.objectContaining({ field: 'fields.status', before: 'submitted', after: 'published' })] }),
        expect.objectContaining({ id: 'unreleased-paper', fieldChanges: [expect.objectContaining({ field: 'visibility', before: 'private', after: 'shareable' })] }),
      ]),
    });
    expect(diff.extensionBlockDiffs.find(({ id }) => id === 'credential')?.entryDiffs[0].fieldChanges)
      .toEqual([expect.objectContaining({ field: 'fields.validUntil', before: '2030-12', after: '2033-12' })]);
    expect(diff.evidenceRecordDiffs[0].fieldChanges.map(({ field }) => field)).toEqual(['state', 'value.accepted']);
    const merged = mergeResumeEvidence(before, { ...after, extensionBlocks: [paper] });
    expect(merged.extensionBlocks?.find(({ id }) => id === 'paper')?.entries.map(({ id }) => id))
      .toEqual(paper.entries.map(({ id }) => id));
    expect(merged.extensionBlocks?.find(({ id }) => id === 'paper')?.entries[0].visibility).toBe('private');
    expect(merged.extensionBlocks?.find(({ id }) => id === 'credential')).toEqual(before.extensionBlocks![0]);
    expect(merged.customSections).toEqual(before.customSections);
  });

  it.each(['private', 'review-before-share'] as const)('keeps a one-sided %s block lock on newly imported entries', (visibility) => {
    const base = cvFixture();
    const incoming = structuredClone(base);
    const portfolio = base.extensionBlocks!.find(({ id }) => id === 'portfolio')!;
    portfolio.visibility = visibility;
    incoming.extensionBlocks!.find(({ id }) => id === 'portfolio')!.entries.push({
      id: 'new-entry', visibility: 'shareable', fields: { title: '新条目不能自动披露' },
    });
    const merged = mergeResumeEvidence(base, incoming);
    expect(merged.extensionBlocks?.find(({ id }) => id === 'portfolio')).toMatchObject({ visibility, entries: expect.arrayContaining([
      expect.objectContaining({ id: 'new-entry', visibility }),
    ]) });
    expect(exportToMarkdown(merged)).not.toContain('新条目不能自动披露');
    const draft = exportChannelDraftMarkdown(merged, 'cn-institutional', ['portfolio', 'new-entry']);
    if (visibility === 'private') expect(draft).not.toContain('新条目不能自动披露');
    else expect(draft).toContain('新条目不能自动披露');
  });

  it('accounts for layout visibility, order and CV page limits in comparisons', () => {
    const base = cvFixture();
    const incoming = structuredClone(base);
    incoming.layout.sectionSlots!.reverse();
    incoming.layout.sectionSlots![0].visible = false;
    incoming.layout.preferredPageLimit = '2-page';
    incoming.targetProfile = TargetProfileSchema.parse({ ...base.targetProfile, preferredPageLimit: 'unlimited-cv' });
    const report = diffResumeDocuments(base, incoming);
    expect(report.basicsChanges.map(({ field }) => field)).toEqual(['layout.sectionSlots', 'layout.preferredPageLimit', 'targetProfile.preferredPageLimit']);
    expect(report.basicsChanges[0].after).toContain('block:dossier（隐藏）');
    expect(report.summary.totalChanges).toBe(3);
  });

  it('fingerprints the audience, evidence, blocks and layout independently', () => {
    const doc = cvFixture();
    const base = computeResumeContentFingerprint(doc);
    const reordered = structuredClone(doc);
    reordered.audienceProfile!.states = ['student', 'employed', 'student'];
    expect(computeResumeContentFingerprint(reordered)).toBe(base);
    const edits: Array<(copy: ResumeDocument) => void> = [
      (copy) => { copy.audienceProfile!.states.push('leading'); },
      (copy) => { copy.extensionBlocks![0].entries[0].fields.validUntil = '2040'; },
      (copy) => { copy.evidenceRecords![0].state = 'unresolved'; },
      (copy) => { copy.layout.sectionSlots!.reverse(); },
      (copy) => { copy.layout.preferredPageLimit = '2-page'; },
    ];
    for (const edit of edits) {
      const copy = structuredClone(doc);
      edit(copy);
      expect(computeResumeContentFingerprint(copy)).not.toBe(base);
    }
    expect(computeResumeContentFingerprint(importResumeJson(exportNativeResumeJson(doc)))).toBe(base);
  });
});
