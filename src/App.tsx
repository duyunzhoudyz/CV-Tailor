import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Header, ListBoxSection } from 'react-aria-components';
import { z } from 'zod';
import {
  CareerStage,
  DomainFamilyId,
  InterviewPrepPack,
  ResumeDocument,
  ResumeLocale,
  RoleCategory,
  VerifiedFact,
  computeDeterministicHash,
  createStableId,
  getResumeContentFingerprint,
  normalizeBulletText,
  normalizeResumeDocument,
} from './core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT, SAMPLE_PRESETS } from './core/sampleResumes';
import {
  LicenseState,
  type UpgradeContext,
  getEffectiveCapabilities,
  getEffectiveEdition,
  isSandboxPreviewAllowed,
} from './core/editionManager';
import {
  buildSafeExportBasename,
  createResumePrivacyRedactor,
  createResumePrivacyRedactorWithOptions,
  exportAuditReportToMarkdown,
  exportToDocxBlob,
  exportToJsonResume,
  exportToMarkdown,
  maskDocumentForPrivacy,
} from './core/importExport';
import {
  AuditTargetRef,
  auditResumeDocument,
} from './methodology/resumeAuditEngine';
import {
  applyRelevanceReorderToDocument,
  computeRelevanceReorderPlan,
  extractJobMetadataFromJd,
  parseTieredJdRequirements,
} from './methodology/jdGapAnalyzer';
import { resolveLocalizedResumeView } from './methodology/localizedView';
import {
  METRIC_PLACEHOLDER_REGEX,
  buildSummaryExtraNumericSources,
  resolveScopedVerifiedFacts,
  verifyEditedCandidate,
  type BulletRiskAuditResult,
} from './methodology/aiRiskGuard';
import {
  getCareerStageProfile,
  getRoleCategoryProfile,
} from './methodology/careerProfiles';
import {
  inferAudienceCoordinates,
  preloadDomainPack,
  resolvePolicySync,
} from './methodology/policy/policyResolver';
import {
  type BatchBulletDiffItem,
  BatchPolishResult,
  buildLocalBatchPolishProposal,
  optimizeFullResumeBatchWithByok,
} from './methodology/resumeOptimizer';
import {
  ByokClientError,
  ByokConfig,
  isByokConfigUsable,
  loadByokConfig,
  saveByokConfig,
} from './byok/byokClient';
import { ProviderLogo } from './byok/providerLogos';
import { BrandLogoMark, BrandWordmark } from './components/BrandMark';
import {
  applyManualEnglishOverlayEdit,
  deriveStandaloneEnglishDocument,
  getEnglishTranslationStatus,
  hasEnglishTranslationCoverage,
  translateResumeIncrementalWithByok,
} from './core/bilingualTranslator';
import {
  getDeviceTokenExpiryMs,
  getPurchaseExpiryMs,
  parseTicketPayload,
  readCrossTabLicenseState,
  shouldSkipRecentLicenseVerify,
  subscribeCrossTabLicenseSync,
  verifyBootLicenseState,
  verifyCurrentDeviceToken,
} from './core/licenseService';
import { navigateToRoute, useAppRoute } from './core/appRouter';
import { I18nProvider, type UiLocale, useI18n, useOptionalI18n } from './core/i18n';
import {
  ACTIVE_RESUME_KEY,
  DOC_ITEM_PREFIX,
  type ActiveResumeSaveOptions,
  type CommitRecoveryResult,
  CorruptBackupRecord,
  LoadActiveResumeResult,
  LoadSnapshotsResult,
  ResumeDocMeta,
  type ResumeDocMetaPatch,
  StorageWriteResult,
  commitActiveResumeRecovery,
  commitSnapshotsRecovery,
  deleteAvatarBlob,
  deleteResumeDocumentById,
  ensureDefaultMasterIndex,
  getResumeRevision,
  listResumeDocuments,
  loadActiveResume,
  loadAvatarBlob,
  loadResumeDocumentById,
  loadSnapshotsSafe,
  readRecoverableActiveResume,
  readRecoverableResumeSlots,
  saveActiveResume,
  saveAvatarBlob,
  saveResumeDocumentById,
  saveSnapshotsSafe,
} from './core/storageRepository';
import { RESUME_TEMPLATES, getTemplateById } from './templates/templateCatalog';
import { ResumeSheetRenderer, type CanvasSelectTarget } from './templates/ResumeSheetRenderer';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  DEFAULT_PX_PER_MM,
  type PhysicalPageMetrics,
} from './templates/renderer/paginationEngine';
import {
  convergeSheetElasticAndPagination,
  measureSheetPageGeometry,
} from './templates/renderer/A4PageCanvas';
import { fitSheetToOnePageDom } from './templates/renderer/onePageFitter';
import {
  buildTemplateCssVars,
  getTemplateManifest,
  type TemplateLayoutCssInput,
  type TemplateRenderManifest,
} from './templates/renderer/templateManifest';
import { printResumeInIsolatedIframe } from './templates/renderer/printChannel';
import {
  ResumeEditorPanel,
  type EditorSectionKey,
  type FocusTargetEvent,
} from './components/ResumeEditorPanel';
import type { ResumeImportTab } from './components/ResumeImportModal';
import type { StoredSnapshot } from './components/SnapshotDrawer';
import type { BatchReviewSelection } from './components/BatchReviewModal';
import type {
  BatchJdQueueUpgradeContext,
  CreateTailoredDocResult,
} from './components/BatchJdQueueModal';
import type { ActivationLayoutCommitResult } from './components/EditionPricingModal';
import { clearPendingAtsFileHandoff } from './components/aha/BeforeAfterCurtainStage';
import type {
  DeliveryPackAutoExportTask,
  JobDeliveryPackTab,
} from './components/aha/JobDeliveryPackModal';
import type { ParsedResumeImportPreview } from './core/documentParser';
import {
  RiAddLine,
  RiAlertLine,
  RiArchiveLine,
  RiArrowGoBackLine,
  RiArrowGoForwardLine,
  RiArrowLeftRightLine,
  RiArrowRightLine,
  RiArrowUpLine,
  RiBriefcase4Line,
  RiCheckLine,
  RiCheckboxCircleLine,
  RiClipboardLine,
  RiCloseLine,
  RiContractUpDownLine,
  RiEditLine,
  RiEyeLine,
  RiEyeOffLine,
  RiFileCodeLine,
  RiFileCopy2Line,
  RiFileSearchLine,
  RiFileTextLine,
  RiFileWord2Line,
  RiFullscreenLine,
  RiGlobalLine,
  RiHistoryLine,
  RiKey2Line,
  RiLayoutGridLine,
  RiLayoutMasonryLine,
  RiMoonLine,
  RiMore2Line,
  RiPrinterLine,
  RiQuestionAnswerLine,
  RiRestartLine,
  RiSendPlaneLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiStackLine,
  RiStethoscopeLine,
  RiStopCircleLine,
  RiSubtractLine,
  RiSunLine,
  RiTimerFlashLine,
  RiTranslate2,
  RiUploadCloud2Line,
  RiVipCrownLine,
} from '@remixicon/react';
import { Button, buttonStyles } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Input } from '@/components/base/input/input';
import { Textarea } from '@/components/base/textarea/textarea';
import { Select, SelectItem } from '@/components/base/select/select';
import {
  Dropdown,
  DropdownDivider,
  DropdownGroup,
  DropdownItem,
  DropdownPopover,
  DropdownTrigger,
} from '@/components/base/dropdown/dropdown';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Slider } from '@/components/base/slider/slider';
import { Chip } from '@/components/base/badges/chip';
import { Switch } from '@/components/base/switch/switch';
import { ProgressBar } from '@/components/base/progress/progress';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Skeleton } from '@/components/base/skeleton/skeleton';
import { toast, type ToastOptions } from '@/components/base/toast/toast';
import { DirectionProvider } from '@/components/foundations/direction/direction';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';

const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const StandaloneAtsPage = lazy(() =>
  import('./pages/StandaloneAtsPage').then((m) => ({ default: m.StandaloneAtsPage }))
);
const loadBatchJdQueueModal = () => import('./components/BatchJdQueueModal');
const BatchJdQueueModal = lazy(() =>
  loadBatchJdQueueModal().then((m) => ({ default: m.BatchJdQueueModal }))
);

const AtsXrayInspector = lazy(() =>
  import('./templates/AtsXrayInspector').then((m) => ({ default: m.AtsXrayInspector }))
);
const RecruiterSkimInspector = lazy(() =>
  import('./templates/RecruiterSkimInspector').then((m) => ({
    default: m.RecruiterSkimInspector,
  }))
);
const MethodologyClinicPanel = lazy(() =>
  import('./components/MethodologyClinicPanel').then((m) => ({
    default: m.MethodologyClinicPanel,
  }))
);
const TemplateGalleryPanel = lazy(() =>
  import('./components/TemplateGalleryPanel').then((m) => ({
    default: m.TemplateGalleryPanel,
  }))
);
const ByokSettingsModal = lazy(() =>
  import('./components/ByokSettingsModal').then((m) => ({ default: m.ByokSettingsModal }))
);
const EditionPricingModal = lazy(() =>
  import('./components/EditionPricingModal').then((m) => ({
    default: m.EditionPricingModal,
  }))
);
const ResumeImportModal = lazy(() =>
  import('./components/ResumeImportModal').then((m) => ({ default: m.ResumeImportModal }))
);
const BatchReviewModal = lazy(() =>
  import('./components/BatchReviewModal').then((m) => ({ default: m.BatchReviewModal }))
);
const SnapshotDrawer = lazy(() =>
  import('./components/SnapshotDrawer').then((m) => ({ default: m.SnapshotDrawer }))
);
const DocumentHubDrawer = lazy(() =>
  import('./components/DocumentHubDrawer').then((m) => ({ default: m.DocumentHubDrawer }))
);
const loadEnglishTranslationModal = () => import('./components/EnglishTranslationModal');
const EnglishTranslationModal = lazy(() =>
  loadEnglishTranslationModal().then((m) => ({
    default: m.EnglishTranslationModal,
  }))
);
const QuickApplyCopyModal = lazy(() =>
  import('./components/QuickApplyCopyModal').then((m) => ({
    default: m.QuickApplyCopyModal,
  }))
);
const ProExportDecisionSheet = lazy(() =>
  import('./components/aha/ProExportDecisionSheet').then((m) => ({
    default: m.ProExportDecisionSheet,
  }))
);
const loadJobDeliveryPackModal = () => import('./components/aha/JobDeliveryPackModal');
const JobDeliveryPackModal = lazy(() =>
  loadJobDeliveryPackModal().then((m) => ({
    default: m.JobDeliveryPackModal,
  }))
);

// Hover and focus are speculative. A later open can still report a load failure.
function preheatModal(load: () => Promise<unknown>) {
  return () => { void load().catch(() => {}); };
}

const preheatBatchJdQueue = preheatModal(loadBatchJdQueueModal);
const preheatEnglishTranslation = preheatModal(loadEnglishTranslationModal);
const preheatJobDeliveryPack = preheatModal(loadJobDeliveryPackModal);

type LeftWorkspaceTab = 'editor' | 'clinic' | 'templates' | 'jobs' | 'bilingual' | 'delivery';
type RightPreviewMode = 'a4-paper' | 'ats-xray' | 'recruiter-skim';
type PreviewLayoutPatch = Partial<
  Pick<
    ResumeDocument['layout'],
    | 'compactLevel'
    | 'density'
    | 'fontScale'
    | 'accentColor'
    | 'sectionOrder'
    | 'autoBalanceOnePage'
  >
>;

const STORAGE_LICENSE_KEY = 'rmp_license_state_v1';
const STORAGE_WORKBENCH_WIDTH_KEY = 'rmp_workbench_width_v1';
const STORAGE_THEME_KEY = 'rmp_ui_theme_v1';
const STORAGE_INK_SAFE_PRINT_KEY = 'rmp_print_ink_safe_v1';
const LICENSE_RENEWAL_LEAD_MS = 5 * 60 * 1000;
const LICENSE_CLOCK_JUMP_TOLERANCE_MS = 5_000;
const MAX_SAFE_TIMEOUT_MS = 2_147_483_647;
const MAX_UNDO_HISTORY = 40;
const A4_BASE_WIDTH_PX = 794;
const A4_BASE_HEIGHT_PX = Math.round(A4_BASE_WIDTH_PX * (A4_HEIGHT_MM / A4_WIDTH_MM));
const MIN_ZOOM_PERCENT = 35;
const AUTO_FIT_MAX_ZOOM_PERCENT = 108;
const MAX_ZOOM_PERCENT = 160;
const TONAL_SOFT_ACTIVE_CLASS =
  'border-accent-500/30 bg-status-blue-background text-status-blue-text shadow-none hover:border-accent-500/45 hover:bg-status-blue-background/85 active:scale-[0.97] transition-[background-color,border-color,color,transform] duration-150';


function hasCustomSectionOrder(doc: ResumeDocument): boolean {
  const baseOrder = getTemplateById(doc.layout.templateId).recommendedSectionOrder;
  const currentOrder = doc.layout.sectionOrder;
  if (currentOrder.length !== baseOrder.length) return true;
  return currentOrder.some((section, index) => section !== baseOrder[index]);
}

type BatchBulletSection = 'experience' | 'projects';

function buildCompositeBulletKey(
  section: BatchBulletSection,
  itemId: string,
  bulletId: string
): string {
  return `${section}:${itemId}:${bulletId}`;
}

interface BatchBulletSourceSnapshot {
  textSnapshot: string;
  section: BatchBulletSection;
  parentId: string;
  parentFingerprint: string;
}

interface BatchSourceSnapshot {
  locale: ResumeLocale;
  summaryTextSnapshot: string;
  summaryDependencyFingerprint: string;
  bulletSnapshots: Record<string, BatchBulletSourceSnapshot>;
}

interface PendingBatchReviewState {
  proposal: BatchPolishResult;
  docId: string;
  verifiedFactAnswers: string[];
  sourceSnapshot: BatchSourceSnapshot;
}

type CompatibleStorageWriteResult = StorageWriteResult & {
  warning?: string;
  warnings?: string[];
};

type CompatibleCommitRecoveryResult = CommitRecoveryResult & {
  conflict?: boolean;
  skipped?: boolean;
  reason?: string;
};

interface StorageAlertState {
  severity: 'error' | 'warning';
  code: string;
  warningCodes?: string[];
}

const STORAGE_ALERT_TOAST_ID = 'rmp-storage-health-alert';

const EXTRA_PLACEHOLDER_REGEX =
  /(?:[\[［【]\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^\]］】]*[\]］】]|[(（]\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^)）]*[)）])/g;

function findRemainingPlaceholders(text: string): string[] {
  if (!text) return [];
  const found = new Set<string>();
  const baseMatches = text.match(new RegExp(METRIC_PLACEHOLDER_REGEX.source, 'g')) ?? [];
  for (const match of baseMatches) {
    if (match.trim()) found.add(match.trim());
  }
  const extraMatches = text.match(new RegExp(EXTRA_PLACEHOLDER_REGEX.source, 'g')) ?? [];
  for (const match of extraMatches) {
    if (match.trim()) found.add(match.trim());
  }
  return Array.from(found);
}

function buildSummaryDependencyFingerprint(doc: ResumeDocument): string {
  return JSON.stringify({
    summary: normalizeTextForComparison(doc.basics.summary),
    headline: normalizeTextForComparison(doc.basics.headline),
    targetRole: normalizeTextForComparison(doc.targetRole),
    experience: doc.experience.map((exp) => ({
      id: exp.id,
      company: normalizeTextForComparison(exp.company),
      role: normalizeTextForComparison(exp.role),
      startDate: exp.startDate,
      endDate: exp.endDate,
      bullets: exp.bullets.map((b) => [b.id, normalizeTextForComparison(b.text)]),
    })),
    projects: doc.projects.map((proj) => ({
      id: proj.id,
      name: normalizeTextForComparison(proj.name),
      role: normalizeTextForComparison(proj.role),
      summary: normalizeTextForComparison(proj.summary),
      bullets: proj.bullets.map((b) => [b.id, normalizeTextForComparison(b.text)]),
    })),
    skills: doc.skills.map((s) => [
      s.id,
      normalizeTextForComparison(s.category),
      s.items.map(normalizeTextForComparison),
    ]),
    education: doc.education.map((edu) => [
      edu.id,
      normalizeTextForComparison(edu.school),
      normalizeTextForComparison(edu.degree),
      normalizeTextForComparison(edu.major),
    ]),
  });
}

function buildBatchSourceSnapshot(doc: ResumeDocument): BatchSourceSnapshot {
  const bulletSnapshots: Record<string, BatchBulletSourceSnapshot> = {};
  for (const exp of doc.experience) {
    const parentFingerprint = JSON.stringify([
      normalizeTextForComparison(exp.company),
      normalizeTextForComparison(exp.role),
      exp.startDate,
      exp.endDate,
    ]);
    for (const b of exp.bullets) {
      bulletSnapshots[buildCompositeBulletKey('experience', exp.id, b.id)] = {
        textSnapshot: normalizeTextForComparison(b.text),
        section: 'experience',
        parentId: exp.id,
        parentFingerprint,
      };
    }
  }
  for (const proj of doc.projects) {
    const parentFingerprint = JSON.stringify([
      normalizeTextForComparison(proj.name),
      normalizeTextForComparison(proj.role),
      proj.startDate,
      proj.endDate,
    ]);
    for (const b of proj.bullets) {
      bulletSnapshots[buildCompositeBulletKey('projects', proj.id, b.id)] = {
        textSnapshot: normalizeTextForComparison(b.text),
        section: 'projects',
        parentId: proj.id,
        parentFingerprint,
      };
    }
  }
  return {
    locale: doc.locale,
    summaryTextSnapshot: normalizeTextForComparison(doc.basics.summary),
    summaryDependencyFingerprint: buildSummaryDependencyFingerprint(doc),
    bulletSnapshots,
  };
}

function isPureDerivedRatioAudit(audit: BulletRiskAuditResult): boolean {
  return (
    !audit.hasHardRisk &&
    audit.unverifiedNumbers.length === 0 &&
    audit.warnings.length > 0 &&
    audit.warnings.every((w) => w.code === 'DERIVED_RATIO')
  );
}

interface LiveBulletEntry {
  bulletId: string;
  text: string;
  section: BatchBulletSection;
  parentId: string;
  parentTitle: string;
  parentContextTitle: string;
  parentFingerprint: string;
  techStack: string[];
}

interface LiveBulletLookup {
  byCompositeKey: Map<string, LiveBulletEntry>;
  byBulletId: Map<string, LiveBulletEntry[]>;
}

function buildLiveBulletLookup(doc: ResumeDocument): LiveBulletLookup {
  const byCompositeKey = new Map<string, LiveBulletEntry>();
  const byBulletId = new Map<string, LiveBulletEntry[]>();
  const register = (entry: LiveBulletEntry) => {
    const compositeKey = buildCompositeBulletKey(entry.section, entry.parentId, entry.bulletId);
    byCompositeKey.set(compositeKey, entry);
    const list = byBulletId.get(entry.bulletId);
    if (list) {
      list.push(entry);
    } else {
      byBulletId.set(entry.bulletId, [entry]);
    }
  };
  for (const exp of doc.experience) {
    const parentFingerprint = JSON.stringify([
      normalizeTextForComparison(exp.company),
      normalizeTextForComparison(exp.role),
      exp.startDate,
      exp.endDate,
    ]);
    const parentTitle = normalizeTextForComparison(exp.company);
    const parentContextTitle = normalizeTextForComparison(`${exp.company} · ${exp.role}`);
    for (const b of exp.bullets) {
      register({
        bulletId: b.id,
        text: b.text,
        section: 'experience',
        parentId: exp.id,
        parentTitle,
        parentContextTitle,
        parentFingerprint,
        techStack: exp.techStack,
      });
    }
  }
  for (const proj of doc.projects) {
    const parentFingerprint = JSON.stringify([
      normalizeTextForComparison(proj.name),
      normalizeTextForComparison(proj.role),
      proj.startDate,
      proj.endDate,
    ]);
    const parentTitle = normalizeTextForComparison(proj.name);
    for (const b of proj.bullets) {
      register({
        bulletId: b.id,
        text: b.text,
        section: 'projects',
        parentId: proj.id,
        parentTitle,
        parentContextTitle: parentTitle,
        parentFingerprint,
        techStack: proj.techStack,
      });
    }
  }
  return { byCompositeKey, byBulletId };
}

function resolveLiveBulletEntry(
  detailItem: Pick<BatchBulletDiffItem, 'bulletId' | 'section' | 'itemId' | 'originalText' | 'contextTitle'>,
  lookup: LiveBulletLookup
): LiveBulletEntry | undefined {
  if (detailItem.section && detailItem.itemId) {
    return lookup.byCompositeKey.get(
      buildCompositeBulletKey(detailItem.section, detailItem.itemId, detailItem.bulletId)
    );
  }
  const candidates = lookup.byBulletId.get(detailItem.bulletId) ?? [];
  if (candidates.length <= 1) return candidates[0];

  const normalizedContext = normalizeTextForComparison(detailItem.contextTitle);
  const byContext = normalizedContext
    ? candidates.filter(
        (candidate) =>
          candidate.parentContextTitle === normalizedContext ||
          candidate.parentTitle === normalizedContext
      )
    : [];
  const contextPool = byContext.length > 0 ? byContext : candidates;
  if (contextPool.length === 1) return contextPool[0];

  const normalizedOriginal = normalizeTextForComparison(detailItem.originalText);
  const byText = contextPool.filter(
    (candidate) => normalizeTextForComparison(candidate.text) === normalizedOriginal
  );
  if (byText.length === 1) return byText[0];
  return undefined;
}

function isBatchSummaryStale(
  current: ResumeDocument,
  proposal: BatchPolishResult,
  snapshot?: BatchSourceSnapshot
): boolean {
  const currentSummaryNorm = normalizeTextForComparison(current.basics.summary);
  if (currentSummaryNorm !== normalizeTextForComparison(proposal.originalSummary)) {
    return true;
  }
  if (!snapshot) return false;
  if (currentSummaryNorm !== snapshot.summaryTextSnapshot) {
    return true;
  }
  return buildSummaryDependencyFingerprint(current) !== snapshot.summaryDependencyFingerprint;
}

function isBatchBulletStale(
  detailItem: Pick<BatchBulletDiffItem, 'bulletId' | 'section' | 'itemId' | 'originalText' | 'contextTitle'>,
  liveLookup: LiveBulletLookup,
  snapshot?: BatchSourceSnapshot
): boolean {
  const live = resolveLiveBulletEntry(detailItem, liveLookup);
  if (!live) return true;
  const compositeKey = buildCompositeBulletKey(live.section, live.parentId, live.bulletId);
  const snap = snapshot?.bulletSnapshots[compositeKey];
  if (snap) {
    if (
      live.section !== snap.section ||
      live.parentId !== snap.parentId ||
      live.parentFingerprint !== snap.parentFingerprint ||
      normalizeTextForComparison(live.text) !== snap.textSnapshot
    ) {
      return true;
    }
    return false;
  }
  return normalizeTextForComparison(live.text) !== normalizeTextForComparison(detailItem.originalText);
}

function computeStaleBatchKeys(
  current: ResumeDocument,
  proposal: BatchPolishResult,
  snapshot?: BatchSourceSnapshot
): string[] {
  const staleKeys: string[] = [];
  if (snapshot && current.locale !== snapshot.locale) {
    return ['__summary__', ...proposal.detailedUpdates.map((update) => update.bulletId)];
  }
  if (isBatchSummaryStale(current, proposal, snapshot)) {
    staleKeys.push('__summary__');
  }
  const liveLookup = buildLiveBulletLookup(current);
  for (const item of proposal.detailedUpdates) {
    if (isBatchBulletStale(item, liveLookup, snapshot)) {
      staleKeys.push(item.bulletId);
    }
  }
  return staleKeys;
}

function isSameResumeSnapshot(a: ResumeDocument, b: ResumeDocument): boolean {
  return (
    a.id === b.id &&
    a.title === b.title &&
    getResumeContentFingerprint(a) === getResumeContentFingerprint(b) &&
    JSON.stringify(a.layout) === JSON.stringify(b.layout) &&
    JSON.stringify(a.verifiedFacts ?? []) === JSON.stringify(b.verifiedFacts ?? []) &&
    JSON.stringify(a.enTranslation ?? null) === JSON.stringify(b.enTranslation ?? null)
  );
}

function readActiveStorageRevision(docId: string) {
  try {
    return {
      docId,
      primary: localStorage.getItem(ACTIVE_RESUME_KEY),
      indexed: localStorage.getItem(DOC_ITEM_PREFIX + docId),
    };
  } catch {
    return null;
  }
}

function describeStorageWriteIssue(res: CompatibleStorageWriteResult): StorageAlertState | null {
  if (!res.ok) {
    if (res.error === 'CONFLICT') return { severity: 'warning', code: 'CONFLICT' };
    if (res.error === 'QUOTA_EXCEEDED') {
      return {
        severity: 'error',
        code: 'QUOTA_EXCEEDED',
      };
    }
    if (res.error === 'STORAGE_UNAVAILABLE') {
      return {
        severity: 'error',
        code: 'STORAGE_UNAVAILABLE',
      };
    }
    return {
      severity: 'error',
      code: res.error || 'WRITE_FAILED',
    };
  }

  const warningCodes = [
    ...(typeof res.warning === 'string' && res.warning.trim() ? [res.warning.trim()] : []),
    ...(Array.isArray(res.warnings) ? res.warnings.map((w) => String(w).trim()).filter(Boolean) : []),
  ];
  if (warningCodes.length === 0) return null;

  if (warningCodes.some((code) => /INDEX_SYNC/i.test(code))) {
    return {
      severity: 'warning',
      code: 'INDEX_SYNC_FAILED',
      warningCodes,
    };
  }
  if (warningCodes.some((code) => /LAST_GOOD/i.test(code))) {
    return {
      severity: 'warning',
      code: 'LAST_GOOD_SKIPPED',
      warningCodes,
    };
  }
  return {
    severity: 'warning',
    code: warningCodes[0],
    warningCodes,
  };
}

function formatStorageAlertMessage(
  issue: StorageAlertState,
  uiLocale: UiLocale,
  t: (key: string, params?: Readonly<Record<string, string | number>>) => string
): string {
  if (issue.severity === 'error') {
    if (issue.code === 'QUOTA_EXCEEDED') return t('studio.storage.quotaExceeded');
    if (issue.code === 'STORAGE_UNAVAILABLE') return t('studio.storage.unavailable');
    return t('studio.storage.writeFailed');
  }
  if (issue.code === 'CONFLICT') return t('studio.storage.revisionConflict');
  if (issue.code === 'INDEX_SYNC_FAILED') return t('studio.storage.indexSyncFailed');
  if (issue.code === 'LAST_GOOD_SKIPPED') return t('studio.storage.lastGoodSkipped');
  const sep = uiLocale === 'en-US' ? ', ' : '、';
  const codes = (issue.warningCodes && issue.warningCodes.length > 0 ? issue.warningCodes : [issue.code]).join(sep);
  return t('studio.storage.genericWarning', { codes });
}

type PendingUpgradeContinuation =
  | {
      kind: 'batch-jd-queue';
      masterDocId: string;
      selectedQueueItemIds: string[];
    }
  | {
      kind: 'quota-import';
      pendingImport: PendingQuotaImport;
      replaceTargetId: string;
    }
  | {
      kind: 'delivery-pack';
      docId: string;
      redacted: boolean;
      tab: JobDeliveryPackTab;
    }
  | {
      kind: 'export-pdf';
      redacted?: boolean;
    }
  | {
      kind: 'doc-hub';
    };

function extractFactAnswerList(facts?: VerifiedFact[]): string[] {
  if (!facts || facts.length === 0) return [];
  return facts.map((f) => (f.answer || '').trim()).filter(Boolean);
}

function normalizeTextForComparison(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function resolveFreeExportAccentColor(
  baseDoc: ResumeDocument,
  fallbackTemplate: { id: string; defaultAccent: string }
): string {
  return baseDoc.layout.templateId === fallbackTemplate.id
    ? baseDoc.layout.accentColor || fallbackTemplate.defaultAccent
    : fallbackTemplate.defaultAccent;
}

function resolveDocumentPolicy(doc: ResumeDocument) {
  const inferred = inferAudienceCoordinates(doc);
  const preferredPageLimit =
    doc.targetProfile?.preferredPageLimit && doc.targetProfile.preferredPageLimit !== 'auto'
      ? doc.targetProfile.preferredPageLimit
      : doc.layout.preferredPageLimit;
  return resolvePolicySync({
    domainFamily: inferred.domainFamily,
    secondaryDomainFamily: inferred.secondaryDomainFamily,
    careerStage: inferred.careerStage,
    submissionTrack: inferred.submissionTrack,
    states: inferred.states,
    postingPolicy: doc.targetJd.trim() ? { jd: doc.targetJd } : undefined,
    userOverrides: {
      preferredPageLimit,
      showAvatar: doc.layout.showAvatar,
    },
  });
}

function isDocumentUnlimitedCvMode(
  doc: ResumeDocument,
  policy?: ReturnType<typeof resolveDocumentPolicy>
): boolean {
  const resolved = policy ?? resolveDocumentPolicy(doc);
  return (
    resolved.track.id === 'academic-clinical-cv' ||
    doc.targetProfile?.preferredPageLimit === 'unlimited-cv' ||
    doc.layout.preferredPageLimit === 'unlimited-cv'
  );
}

function hasVisibleSectionSlots(doc: ResumeDocument): boolean {
  return Boolean(doc.layout.sectionSlots?.some((slot) => slot.visible));
}

function resolveEffectivePrintManifest(
  templateId: string,
  doc: ResumeDocument
): TemplateRenderManifest {
  const baseManifest = getTemplateManifest(templateId);
  if (
    hasVisibleSectionSlots(doc) &&
    (baseManifest.shell === 'sidebar' || baseManifest.shell === 'split')
  ) {
    return { ...baseManifest, shell: 'single' };
  }
  return baseManifest;
}

function resolveEffectivePrintLayout<T extends TemplateLayoutCssInput>(
  layout: T,
  doc: ResumeDocument,
  policy?: ReturnType<typeof resolveDocumentPolicy>
): T {
  if (!isDocumentUnlimitedCvMode(doc, policy)) {
    return layout;
  }
  return {
    ...layout,
    autoBalanceOnePage: false,
    compactLevel: 0,
  };
}

function escapeRegExpForRedaction(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const PROTECTED_HYPHENATED_TECH_TERMS = new Set([
  'ai-driven',
  'ai-powered',
  'ai-native',
  'ai-based',
  'ai-assisted',
  'ai-first',
  'on-call',
  'on-prem',
  'on-premise',
  'on-premises',
  'on-site',
  'on-demand',
  'on-device',
  'in-house',
  'in-memory',
  'in-app',
  'in-place',
  'in-order',
  'in-flight',
  'in-browser',
  'data-driven',
  'data-intensive',
  'data-centric',
  'data-first',
  'data-pipeline',
  'open-source',
  'open-ended',
  'open-api',
  'open-telemetry',
]);

const PROTECTED_HYPHENATED_TECH_REGEX = new RegExp(
  `(?<![\\p{Script=Latin}\\p{M}-])(?:${Array.from(PROTECTED_HYPHENATED_TECH_TERMS)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExpForRedaction)
    .join('|')})(?![\\p{Script=Latin}\\p{M}-])`,
  'giu'
);

const CHINESE_UNIVERSITY_NEGATIVE_LOOKAHEAD =
  '(?!大学|学院|交通大学|理工大学|师范|医科大学|中学)';

function extractEnclosingHyphenatedWord(text: string, start: number, end: number): string | null {
  const isWordOrHyphen = (ch: string) => /[\p{Script=Latin}\p{M}-]/u.test(ch);
  let left = start;
  while (left > 0 && isWordOrHyphen(text[left - 1])) left -= 1;
  let right = end;
  while (right < text.length && isWordOrHyphen(text[right])) right += 1;
  const candidate = text.slice(left, right).replace(/^-+|-+$/g, '');
  if (!candidate.includes('-')) return null;
  return candidate.toLowerCase();
}

/**
 * Produces a fully privacy-redacted document for print/PDF cloning by redacting body prose
 * (summary, headline, experience/project bullets, custom sections, certifications, translations),
 * handling NFKC full-width / international / trunk-0 phone variants & locations/employers,
 * and projecting structured identity fields via maskDocumentForPrivacy.
 */
export function buildRedactedPrintDocument(source: ResumeDocument): ResumeDocument {
  const isEnglish = source.locale === 'en-US';
  const baseRedactor = createResumePrivacyRedactor(source);
  const contactBaseRedactor = createResumePrivacyRedactorWithOptions([source], {
    includeEmployers: false,
    includeLocations: false,
  });
  const placeholders = {
    name: isEnglish ? '[Redacted]' : '[已脱敏]',
    phone: isEnglish ? '[Phone Redacted]' : '[电话已脱敏]',
    email: isEnglish ? '[Email Redacted]' : '[邮箱已脱敏]',
    link: isEnglish ? '[Link Redacted]' : '[链接已脱敏]',
    company: isEnglish ? 'Company A' : '某企业',
    city: isEnglish ? '[City Redacted]' : '[城市已脱敏]',
  };
  const digitRuns = new Set<string>();
  const rawPhoneDigits = (source.basics.phone || '').normalize('NFKC').replace(/\D+/g, '');
  if (rawPhoneDigits.length >= 7) {
    digitRuns.add(rawPhoneDigits);
    for (let ccLen = 1; ccLen <= 3; ccLen += 1) {
      if (rawPhoneDigits.length - ccLen >= 7) {
        const local = rawPhoneDigits.slice(ccLen);
        digitRuns.add(local);
        if (!local.startsWith('0')) digitRuns.add(`0${local}`);
      }
    }
    if (rawPhoneDigits.startsWith('0') && rawPhoneDigits.length >= 8) {
      digitRuns.add(rawPhoneDigits.slice(1));
    }
  }
  const phonePatterns = Array.from(digitRuns).map((digits) => {
    const separated = digits.split('').join('[\\s\\-().–—]*');
    return `(?<!\\d)(?:(?:\\+|00)\\s*\\d{1,3}[\\s\\-().–—]*|0)?${separated}(?!\\d)`;
  });
  const locationTokens = Array.from(
    new Set(
      [
        source.basics.location,
        source.enTranslation?.basics?.location,
        ...source.experience.flatMap((e) => [
          e.location,
          source.enTranslation?.experience?.[e.id]?.location,
        ]),
        ...source.education.flatMap((edu) => [
          edu.location,
          source.enTranslation?.education?.[edu.id]?.location,
        ]),
      ]
        .map((v) => (v || '').normalize('NFKC').trim())
        .filter((v) => v.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);
  const linkTokens = Array.from(
    new Set(
      [source.basics.website, source.basics.github, ...source.projects.map((project) => project.link)]
        .flatMap((u) => {
          const norm = (u || '').normalize('NFKC').trim();
          if (!norm) return [];
          const stripped = norm.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
          return stripped && stripped !== norm ? [norm, stripped] : [norm];
        })
        .filter((v) => v.length >= 4)
    )
  ).sort((a, b) => b.length - a.length);
  const employerTokens = Array.from(
    new Set(
      source.experience
        .flatMap((e) => [e.company, source.enTranslation?.experience?.[e.id]?.company])
        .map((c) => (c || '').normalize('NFKC').trim())
        .filter(
          (c) =>
            c.length >= 2 &&
            !/^(?:某知名互联网企业|某科技企业|Tech Company|Company)\s+[A-Z0-9]+$/i.test(c)
        )
    )
  ).sort((a, b) => b.length - a.length);

  const normalizeTokenKey = (token: string) => token.toLowerCase().replace(/\s+/g, ' ').trim();
  const buildNamedTokenPattern = (token: string, kind: 'city' | 'company' | 'name') => {
    const parts = token.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '';
    const pattern = parts.map(escapeRegExpForRedaction).join('\\s+');
    if (parts.every((part) => /^[\p{Script=Latin}\p{M}]+$/u.test(part))) {
      const latinLetter = '[\\p{Script=Latin}\\p{M}]';
      return `(?<!${latinLetter})${pattern}(?!${latinLetter})`;
    }
    if (kind === 'city' && /\p{Script=Han}$/u.test(parts[parts.length - 1])) {
      return `${pattern}${CHINESE_UNIVERSITY_NEGATIVE_LOOKAHEAD}`;
    }
    return pattern;
  };
  const nameKinds = new Map<string, 'city' | 'company' | 'name'>();
  for (const token of locationTokens) nameKinds.set(normalizeTokenKey(token), 'city');
  for (const token of employerTokens) nameKinds.set(normalizeTokenKey(token), 'company');
  const personNameTokens: string[] = [];
  for (const rawName of [source.basics.fullName, source.enTranslation?.basics?.fullName]) {
    const name = rawName?.normalize('NFKC').trim();
    if (name) {
      const key = normalizeTokenKey(name);
      nameKinds.set(key, 'name');
      if (!personNameTokens.includes(key)) personNameTokens.push(key);
    }
  }
  const namedTokens = [...nameKinds.keys()].sort((a, b) => b.length - a.length);
  const genericCnPhonePattern =
    '(?<!\\d)(?:(?:\\+|00)\\s*86[\\s().–—-]*)?0?1[3-9]\\d[\\s().–—-]*\\d{4}[\\s().–—-]*\\d{4}(?!\\d)';
  const emailGroup = '(?<email>[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,})';
  const phoneGroup = `(?<phone>${[...phonePatterns, genericCnPhonePattern].join('|')})`;
  const linkGroup = linkTokens.length
    ? `(?<link>${[...linkTokens.map(escapeRegExpForRedaction), '\\b(?:https?:\\/\\/|www\\.)[^\\s,;，；)]+'].join('|')})`
    : '(?<link>\\b(?:https?:\\/\\/|www\\.)[^\\s,;，；)]+)';

  const privatePatterns = new RegExp(
    [
      emailGroup,
      phoneGroup,
      linkGroup,
      namedTokens.length &&
        `(?<privateName>${namedTokens
          .map((token) => buildNamedTokenPattern(token, nameKinds.get(token) ?? 'name'))
          .filter(Boolean)
          .join('|')})`,
    ]
      .filter(Boolean)
      .join('|'),
    'giu'
  );

  const contactOnlyPatterns = new RegExp(
    [
      emailGroup,
      phoneGroup,
      linkGroup,
      personNameTokens.length &&
        `(?<privateName>${personNameTokens
          .sort((a, b) => b.length - a.length)
          .map((token) => buildNamedTokenPattern(token, 'name'))
          .filter(Boolean)
          .join('|')})`,
    ]
      .filter(Boolean)
      .join('|'),
    'giu'
  );

  const localize = (text: string) => (isEnglish ? text.replaceAll('[已脱敏]', '[Redacted]') : text);

  const runProtectedBaseRedactor = (segment: string, redactorFn: (input: string) => string): string => {
    if (!segment) return segment;
    const savedTerms: string[] = [];
    const guarded = segment.replace(PROTECTED_HYPHENATED_TECH_REGEX, (term) => {
      const idx = savedTerms.length;
      savedTerms.push(term);
      return `\uE000${idx}\uE001`;
    });
    const redacted = localize(redactorFn(guarded));
    if (savedTerms.length === 0) return redacted;
    return redacted.replace(/\uE000(\d+)\uE001/g, (_, idxStr: string) => savedTerms[Number(idxStr)] ?? '');
  };

  const redactStr = (value: string): string => {
    if (!value) return value;
    const normalized = value.normalize('NFKC');
    let out = '';
    let start = 0;
    for (const match of normalized.matchAll(privatePatterns)) {
      const groups = match.groups!;
      const tokenKey = normalizeTokenKey(match[0]);
      const kind = groups.email
        ? 'email'
        : groups.phone
          ? 'phone'
          : groups.link
            ? 'link'
            : (nameKinds.get(tokenKey) ?? 'name');
      const end = match.index + match[0].length;
      out += runProtectedBaseRedactor(normalized.slice(start, match.index), baseRedactor);
      const enclosingHyphenated =
        kind === 'company' || kind === 'city'
          ? extractEnclosingHyphenatedWord(normalized, match.index, end)
          : null;
      const shouldPreserveHyphenated = Boolean(
        enclosingHyphenated && PROTECTED_HYPHENATED_TECH_TERMS.has(enclosingHyphenated)
      );
      out += shouldPreserveHyphenated ? match[0] : placeholders[kind];
      start = end;
    }
    return out + runProtectedBaseRedactor(normalized.slice(start), baseRedactor);
  };

  // Structured techStack & skills redact only contact/email/link/identity, preserving short tech tokens like "Go" / "Go1.22"
  const redactStructuredContactStr = (value: string): string => {
    if (!value) return value;
    const normalized = value.normalize('NFKC');
    let out = '';
    let start = 0;
    for (const match of normalized.matchAll(contactOnlyPatterns)) {
      const groups = match.groups!;
      const kind = groups.email
        ? 'email'
        : groups.phone
          ? 'phone'
          : groups.link
            ? 'link'
            : 'name';
      const end = match.index + match[0].length;
      out += localize(contactBaseRedactor(normalized.slice(start, match.index)));
      out += placeholders[kind];
      start = end;
    }
    return out + localize(contactBaseRedactor(normalized.slice(start)));
  };

  const masked = maskDocumentForPrivacy(source);
  return {
    ...masked,
    basics: {
      ...masked.basics,
      headline: redactStr(source.basics.headline),
      summary: redactStr(source.basics.summary),
    },
    experience: source.experience.map((exp, idx) => ({
      ...masked.experience[idx],
      role: redactStr(exp.role),
      department: exp.department ? redactStr(exp.department) : exp.department,
      techStack: exp.techStack.map(redactStructuredContactStr),
      bullets: exp.bullets.map((b) => ({ ...b, text: redactStr(b.text) })),
    })),
    projects: source.projects.map((proj, idx) => ({
      ...masked.projects[idx],
      name: redactStr(proj.name),
      role: redactStr(proj.role),
      summary: proj.summary ? redactStr(proj.summary) : proj.summary,
      techStack: proj.techStack.map(redactStructuredContactStr),
      bullets: proj.bullets.map((b) => ({ ...b, text: redactStr(b.text) })),
    })),
    skills: source.skills.map((group) => ({
      ...group,
      category: redactStructuredContactStr(group.category),
      items: group.items.map(redactStructuredContactStr),
    })),
    certifications: source.certifications.map((c) => redactStr(c)),
    customSections: (source.customSections || []).map((cs, idx) => ({
      ...masked.customSections?.[idx],
      id: cs.id,
      title: redactStr(cs.title),
      items: cs.items.map((item) => redactStr(item)),
    })),
    enTranslation: source.enTranslation
      ? {
          ...masked.enTranslation,
          basics: source.enTranslation.basics
            ? {
                ...masked.enTranslation?.basics,
                headline: source.enTranslation.basics.headline
                  ? redactStr(source.enTranslation.basics.headline)
                  : source.enTranslation.basics.headline,
                summary: source.enTranslation.basics.summary
                  ? redactStr(source.enTranslation.basics.summary)
                  : source.enTranslation.basics.summary,
              }
            : undefined,
          experience: source.enTranslation.experience
            ? Object.fromEntries(
                Object.entries(source.enTranslation.experience).map(([expId, expEn]) => [
                  expId,
                  {
                    ...masked.enTranslation?.experience?.[expId],
                    role: expEn.role && redactStr(expEn.role),
                    department: expEn.department && redactStr(expEn.department),
                    techStack: expEn.techStack?.map(redactStructuredContactStr),
                    bullets: expEn.bullets
                      ? Object.fromEntries(
                          Object.entries(expEn.bullets).map(([bId, bText]) => [
                            bId,
                            redactStr(bText),
                          ])
                        )
                      : undefined,
                  },
                ])
              )
            : undefined,
          projects: source.enTranslation.projects
            ? Object.fromEntries(
                Object.entries(source.enTranslation.projects).map(([pId, pEn]) => [
                  pId,
                  {
                    ...masked.enTranslation?.projects?.[pId],
                    name: pEn.name && redactStr(pEn.name),
                    role: pEn.role && redactStr(pEn.role),
                    techStack: pEn.techStack?.map(redactStructuredContactStr),
                    summary: pEn.summary ? redactStr(pEn.summary) : pEn.summary,
                    bullets: pEn.bullets
                      ? Object.fromEntries(
                          Object.entries(pEn.bullets).map(([bId, bText]) => [
                            bId,
                            redactStr(bText),
                          ])
                        )
                      : undefined,
                  },
                ])
              )
            : undefined,
          skills: source.enTranslation.skills
            ? Object.fromEntries(
                Object.entries(source.enTranslation.skills).map(([skId, skEn]) => [
                  skId,
                  {
                    ...masked.enTranslation?.skills?.[skId],
                    category: skEn.category ? redactStructuredContactStr(skEn.category) : skEn.category,
                    items: skEn.items?.map(redactStructuredContactStr),
                  },
                ])
              )
            : undefined,
          certifications: source.enTranslation.certifications?.map((c) => redactStr(c)),
          customSections: source.enTranslation.customSections
            ? Object.fromEntries(
                Object.entries(source.enTranslation.customSections).map(([csId, csEn]) => [
                  csId,
                  {
                    title: csEn.title ? redactStr(csEn.title) : csEn.title,
                    items: csEn.items?.map((item) => redactStr(item)),
                  },
                ])
              )
            : undefined,
        }
      : undefined,
  };
}

function computeDefaultWorkbenchWidth(): number {
  if (typeof window === 'undefined') return 560;
  const avail = Math.max(320, window.innerWidth - 68);
  if (window.innerWidth <= 1200) {
    return Math.min(440, Math.max(380, Math.round(avail * 0.44)));
  }
  return Math.min(820, Math.max(460, Math.round(Math.max(960, avail) * 0.42)));
}

function clampWorkbenchWidth(raw: number): number {
  if (typeof window === 'undefined') return Math.min(820, Math.max(380, raw));
  const avail = Math.max(320, window.innerWidth - 68);
  if (window.innerWidth <= 1200) {
    const maxAllowed = Math.min(450, Math.max(380, Math.round(avail * 0.45)));
    return Math.min(maxAllowed, Math.max(360, Math.round(raw)));
  }
  const maxAllowed = Math.max(520, Math.round(avail * 0.6));
  return Math.min(maxAllowed, Math.max(420, Math.round(raw)));
}

function computeAutoFitZoomPercent(
  stageWidth: number,
  stageHeight?: number,
  horizontalPaddingPx?: number,
  verticalPaddingPx?: number
): number {
  if (!Number.isFinite(stageWidth) || stageWidth <= 0) return 90;
  const hPadAllowance =
    typeof horizontalPaddingPx === 'number' && Number.isFinite(horizontalPaddingPx)
      ? Math.max(20, Math.ceil(horizontalPaddingPx) + 12)
      : stageWidth < 640
        ? 28
        : 60;
  const usableW = Math.max(240, stageWidth - hPadAllowance);
  const fitWidthPct = (usableW / A4_BASE_WIDTH_PX) * 100;

  let rawPct = fitWidthPct;
  if (typeof stageHeight === 'number' && Number.isFinite(stageHeight) && stageHeight > 0) {
    const vPadAllowance =
      typeof verticalPaddingPx === 'number' && Number.isFinite(verticalPaddingPx)
        ? Math.max(20, Math.ceil(verticalPaddingPx) + 16)
        : stageWidth < 640
          ? 24
          : 56;
    const usableH = Math.max(280, stageHeight - vPadAllowance);
    const fitHeightPct = (usableH / A4_BASE_HEIGHT_PX) * 100;
    rawPct = Math.min(fitWidthPct, fitHeightPct);
  }

  const snapped = Math.floor(rawPct / 5) * 5;
  return Math.min(AUTO_FIT_MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, snapped));
}

interface PendingQuotaImport {
  source: 'landing-sample' | 'ats-import' | 'studio-import';
  doc: ResumeDocument;
  label: string;
  presetId?: string;
  baselineScore?: number;
  successMessage: string;
  protectsUnindexedDraft?: boolean;
  handoffPreviewTemplateId?: string;
  handoffPreviewAccentColor?: string;
}

function unindexedRecoveryDrafts(index: ResumeDocMeta[]): ResumeDocument[] {
  const seen = new Set(index.map(({ id }) => id));
  return readRecoverableResumeSlots().flatMap(({ doc }) => {
    if (seen.has(doc.id)) return [];
    seen.add(doc.id);
    return [doc];
  });
}

interface DocHistoryState {
  present: ResumeDocument;
  past: ResumeDocument[];
  future: ResumeDocument[];
  lastEditAt: number;
}

type DocHistoryAction =
  | { type: 'SET'; next: ResumeDocument; coalesce?: boolean; now?: number }
  | { type: 'RESET'; next: ResumeDocument }
  | { type: 'UNDO' }
  | { type: 'REDO' };

const UNDO_COALESCE_WINDOW_MS = 850;

function docHistoryReducer(state: DocHistoryState, action: DocHistoryAction): DocHistoryState {
  if (action.type === 'RESET') {
    return {
      present: action.next,
      past: [],
      future: [],
      lastEditAt: 0,
    };
  }
  if (action.type === 'SET') {
    const now = action.now ?? Date.now();
    const shouldCoalesce =
      Boolean(action.coalesce) &&
      state.past.length > 0 &&
      state.present.id === action.next.id &&
      now - state.lastEditAt < UNDO_COALESCE_WINDOW_MS;
    if (shouldCoalesce) {
      return {
        present: action.next,
        past: state.past,
        future: [],
        lastEditAt: now,
      };
    }
    return {
      present: action.next,
      past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), state.present],
      future: [],
      lastEditAt: action.coalesce ? now : 0,
    };
  }
  if (action.type === 'UNDO') {
    if (state.past.length === 0) return state;
    const previous = state.past[state.past.length - 1];
    return {
      present: previous,
      past: state.past.slice(0, -1),
      future: [...state.future.slice(-(MAX_UNDO_HISTORY - 1)), state.present],
      lastEditAt: 0,
    };
  }
  if (action.type === 'REDO') {
    if (state.future.length === 0) return state;
    const restored = state.future[state.future.length - 1];
    return {
      present: restored,
      past: [...state.past.slice(-(MAX_UNDO_HISTORY - 1)), state.present],
      future: state.future.slice(0, -1),
      lastEditAt: 0,
    };
  }
  return state;
}

function stripHeavyImportTextForSnapshot(doc: ResumeDocument): ResumeDocument {
  if (!doc.importMeta?.rawText) return doc;
  return {
    ...doc,
    importMeta: {
      ...doc.importMeta,
      rawText: '',
    },
  };
}

const LicenseStateSchema = z.object({
  tier: z.enum(['community', 'pro']).default('community'),
  plan: z.enum(['monthly', 'lifetime']).optional(),
  licenseKey: z.string().default(''),
  ownerMasked: z.string().optional(),
  deviceToken: z.string().optional(),
  expiresAt: z.string().nullable().optional(),
  sandboxPreviewEnabled: z.boolean().default(false),
  activatedAt: z.string().optional(),
});

function triggerBrowserDownload(filename: string, content: string | Blob, mimeType?: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function notifyWarningToast(message: string, options?: ToastOptions) {
  const maybeWarning = (toast as typeof toast & { warning?: typeof toast.error }).warning;
  if (typeof maybeWarning === 'function') {
    if (options) {
      maybeWarning(message, options);
    } else {
      maybeWarning(message);
    }
    return;
  }
  if (options) {
    toast.error(message, options);
  } else {
    toast.error(message);
  }
}

function formatByokErrorForToast(
  err: ByokClientError,
  locale: UiLocale,
  translate: (key: string) => string,
  fallbackKey: string
): { message: string; description?: string } {
  if (locale !== 'en-US') {
    return {
      message: err.message,
      description: err.actionableFix || undefined,
    };
  }
  const msgKey = `byok.modal.error.${err.code}`;
  const hintKey = `${msgKey}.hint`;
  const translatedMsg = translate(msgKey);
  const translatedHint = translate(hintKey);
  const upstream = err.details?.upstreamMessage?.trim();
  const safeUpstream = upstream && !/[\u4e00-\u9fa5]/.test(upstream) ? upstream : undefined;
  return {
    message: translatedMsg !== msgKey ? translatedMsg : translate(fallbackKey),
    description: translatedHint !== hintKey ? translatedHint : safeUpstream,
  };
}

function formatUnknownErrorForToast(
  err: unknown,
  locale: UiLocale,
  translate: (key: string) => string,
  fallbackKey: string
): string {
  if (err instanceof Error && err.message.trim()) {
    if (locale !== 'en-US' || !/[\u4e00-\u9fa5]/.test(err.message)) {
      return err.message;
    }
  }
  return translate(fallbackKey);
}

const StandaloneDirectionBridge: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { locale } = useI18n();
  return <DirectionProvider locale={locale}>{children}</DirectionProvider>;
};

export const App: React.FC = () => {
  const existingI18n = useOptionalI18n();
  if (!existingI18n) {
    return (
      <I18nProvider>
        <StandaloneDirectionBridge>
          <AppInner />
        </StandaloneDirectionBridge>
      </I18nProvider>
    );
  }
  return <AppInner />;
};

const AppInner: React.FC = () => {
  const appRoute = useAppRoute();
  const { locale: uiLocale, toggleLocale: toggleUiLocale, t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const uiLocaleRef = useRef(uiLocale);
  uiLocaleRef.current = uiLocale;
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });
  const toggleDark = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#121212' : '#ffffff');
    try {
      localStorage.setItem(STORAGE_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  const [hasStoredLocalData, setHasStoredLocalData] = useState<boolean>(() => {
    try {
      return Boolean(readRecoverableActiveResume()) || listResumeDocuments().length > 0;
    } catch {
      return false;
    }
  });

  const [initialLoad] = useState<LoadActiveResumeResult>(() =>
    loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false })
  );
  const [docHistory, dispatchDoc] = useReducer(
    docHistoryReducer,
    initialLoad.doc,
    (initialDoc): DocHistoryState => ({
      present: initialDoc,
      past: [],
      future: [],
      lastEditAt: 0,
    })
  );
  const [corruptRecoveryBanner, setCorruptRecoveryBanner] = useState<{
    backup: CorruptBackupRecord;
    recoveredFromLastGood: boolean;
  } | null>(() =>
    initialLoad.recoveredFromCorruption && initialLoad.corruptBackup
      ? {
          backup: initialLoad.corruptBackup,
          recoveredFromLastGood: initialLoad.recoveredFromLastGood,
        }
      : null
  );
  const [storageAlertBanner, setStorageAlertBanner] = useState<StorageAlertState | null>(null);
  const lastStorageAlertKeyRef = useRef<string | null>(null);
  const resumeDoc = docHistory.present;
  const deferredResumeDoc = useDeferredValue(resumeDoc);
  const undoStackLength = docHistory.past.length;
  const redoStackLength = docHistory.future.length;

  const [activePresetId, setActivePresetId] = useState<string>(() => {
    const matched = SAMPLE_PRESETS.find((p) => p.document.id === resumeDoc.id);
    return matched ? matched.id : 'custom-imported';
  });

  const [licenseState, setRenderedLicenseState] = useState<LicenseState>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_LICENSE_KEY);
      if (raw) {
        const parsed = LicenseStateSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          return {
            ...parsed.data,
            sandboxPreviewEnabled: import.meta.env.PROD
              ? false
              : parsed.data.sandboxPreviewEnabled,
          };
        }
      }
    } catch {
      // ignore corrupted license cache
    }
    return { tier: 'community', licenseKey: '', sandboxPreviewEnabled: false };
  });

  const [byokConfig, setByokConfig] = useState<ByokConfig>(() => loadByokConfig());

  const [initialSnapshotsLoad] = useState<LoadSnapshotsResult>(() =>
    loadSnapshotsSafe({ heal: false })
  );
  const [snapshots, setSnapshots] = useState<StoredSnapshot[]>(() =>
    initialSnapshotsLoad.snapshots.map((item) => ({
      ...item,
      overallScore:
        typeof item.overallScore === 'number'
          ? item.overallScore
          : auditResumeDocument(item.document).overallScore,
    }))
  );

  const [baselineScore, setBaselineScore] = useState<number | null>(() => {
    const baseline = snapshots.find((s) => s.isBaseline && s.document.id === resumeDoc.id);
    return baseline ? baseline.overallScore : null;
  });

  const [prefilledUrlLicenseKey, setPrefilledUrlLicenseKey] = useState<string>('');
  const [atsInitialPreviewTemplateId, setAtsInitialPreviewTemplateId] = useState<string | undefined>(
    undefined
  );

  // Immediately read and strip sensitive ?key= from the address bar (search or hash query) on app boot
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const searchParams = new URLSearchParams(window.location.search);
      let rawKey = (searchParams.get('key') || '').trim().toUpperCase();
      let didStripSearch = false;
      if (searchParams.has('key')) {
        searchParams.delete('key');
        didStripSearch = true;
      }

      let nextHash = window.location.hash;
      let didStripHash = false;
      const hashQueryIdx = nextHash.indexOf('?');
      if (hashQueryIdx !== -1) {
        const hashPath = nextHash.slice(0, hashQueryIdx);
        const hashParams = new URLSearchParams(nextHash.slice(hashQueryIdx + 1));
        if (hashParams.has('key')) {
          if (!rawKey) {
            rawKey = (hashParams.get('key') || '').trim().toUpperCase();
          }
          hashParams.delete('key');
          const nextHashSearch = hashParams.toString();
          nextHash = `${hashPath}${nextHashSearch ? `?${nextHashSearch}` : ''}`;
          didStripHash = true;
        }
      }

      if (rawKey) {
        setPrefilledUrlLicenseKey(rawKey);
      }
      if ((didStripSearch || didStripHash) && typeof window.history?.replaceState === 'function') {
        const nextSearch = searchParams.toString();
        const cleanedUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${nextHash}`;
        window.history.replaceState(window.history.state, '', cleanedUrl);
      }
    } catch {
      // Ignore restricted URL / history environments
    }
  }, []);

  const [leftTab, setLeftTab] = useState<LeftWorkspaceTab>('editor');
  const [editorSection, setEditorSection] = useState<EditorSectionKey>('experience');
  const [mobilePane, setMobilePane] = useState<'workbench' | 'preview'>('workbench');
  const [previewMode, setPreviewMode] = useState<RightPreviewMode>('a4-paper');
  const [scoreDeltaBadge, setScoreDeltaBadge] = useState<number | null>(null);
  const scoreDeltaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevAuditScoreRef = useRef<{ docId: string; score: number } | null>(null);
  const [workbenchWidth, setWorkbenchWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_WORKBENCH_WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= 420) return clampWorkbenchWidth(saved);
    } catch {
      // ignore
    }
    return computeDefaultWorkbenchWidth();
  });
  const [isResizingSplit, setIsResizingSplit] = useState(false);
  const [isAutoFitZoom, setIsAutoFitZoom] = useState(true);
  const [zoomPercent, setZoomPercent] = useState<number>(() => {
    if (typeof window === 'undefined') return 90;
    const estHeight = Math.max(420, window.innerHeight - 104);
    if (window.innerWidth < 640) return computeAutoFitZoomPercent(window.innerWidth, estHeight);
    const estStage = window.innerWidth - 68 - computeDefaultWorkbenchWidth();
    return computeAutoFitZoomPercent(estStage, estHeight);
  });
  const [quickDeriveRole, setQuickDeriveRole] = useState('');
  const [quickDeriveJd, setQuickDeriveJd] = useState('');
  const [quickDeriveRoleTouched, setQuickDeriveRoleTouched] = useState(false);
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const workbenchScrollRef = useRef<HTMLDivElement | null>(null);
  const navRadioGroupRef = useRef<HTMLDivElement | null>(null);
  const contentLocaleRadioGroupRef = useRef<HTMLDivElement | null>(null);
  const compareStageRef = useRef<HTMLDivElement | null>(null);
  const workbenchScrollFade = useScrollFade();
  const previewScrollFade = useScrollFade();
  const [previewStageWidth, setPreviewStageWidth] = useState<number>(720);
  const [focusTarget, setFocusTarget] = useState<FocusTargetEvent | null>(null);
  const focusSeqRef = useRef(0);
  const [previewTemplateId, setPreviewTemplateId] = useState<string | null>(null);
  const [previewAccentColor, setPreviewAccentColor] = useState<string | null>(null);
  const [previewLayoutPatch, setPreviewLayoutPatch] = useState<PreviewLayoutPatch | null>(null);
  const [isTryOnCompareMode, setIsTryOnCompareMode] = useState(false);
  const [tryOnCompareSplit, setTryOnCompareSplit] = useState(50);
  const [exportFallbackTemplateId, setExportFallbackTemplateId] = useState<string | null>(null);
  const [privacyMask, setPrivacyMask] = useState(false);
  const [printPrivacyOverride, setPrintPrivacyOverride] = useState<boolean | null>(null);
  const [printDocumentOverride, setPrintDocumentOverride] = useState<{
    document: ResumeDocument;
    templateId: string;
  } | null>(null);
  const [inkSafePrint, setInkSafePrint] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_INK_SAFE_PRINT_KEY) === 'true';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_INK_SAFE_PRINT_KEY, String(inkSafePrint));
    } catch {
      // Keep the preference for this session if storage is unavailable.
    }
  }, [inkSafePrint]);
  const [highlightMetrics, setHighlightMetrics] = useState(true);
  const [physicalMetrics, setPhysicalMetrics] = useState<PhysicalPageMetrics | null>(null);
  const [isOnePageFitting, setIsOnePageFitting] = useState(false);
  const [justConvergedOnePage, setJustConvergedOnePage] = useState(false);
  const [openProseTightening, setOpenProseTightening] = useState(false);
  useEffect(() => {
    if (!openProseTightening) return;
    if (appRoute !== 'studio' || leftTab !== 'clinic') {
      setOpenProseTightening(false);
      return;
    }
    const timeout = setTimeout(() => setOpenProseTightening(false), 1000);
    return () => clearTimeout(timeout);
  }, [appRoute, leftTab, openProseTightening]);
  const focusProseTightening = useCallback((clinic: HTMLDivElement | null) => {
    if (!clinic || !openProseTightening) return;
    const frame = requestAnimationFrame(() => {
      const title = tRef.current('studio.clinic.proseTighteningTitle');
      const findTrigger = () => Array.from(clinic.querySelectorAll<HTMLButtonElement>('button[aria-expanded]'))
        .find((button) => button.textContent?.includes(title));
      let trigger = findTrigger();
      if (!trigger) {
        const auditTab = Array.from(clinic.querySelectorAll<HTMLButtonElement>('button[aria-pressed="false"]'))
          .find((button) => /^(6 维体检（|6D Audit \()/.test(button.textContent?.trim() ?? ''));
        if (auditTab) {
          flushSync(() => auditTab.click());
          trigger = findTrigger();
        }
      }
      if (trigger) {
        if (trigger.getAttribute('aria-expanded') === 'false') trigger.click();
        trigger.focus({ preventScroll: true });
        trigger.scrollIntoView?.({ block: 'center' });
      }
      setOpenProseTightening(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [openProseTightening]);
  const onePageConvergeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoFitRafRef = useRef<number | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarReloadTick, setAvatarReloadTick] = useState(0);

  const [isByokModalOpen, setIsByokModalOpen] = useState(false);
  const [isEditionModalOpen, setIsEditionModalOpen] = useState(false);
  const [upgradeContext, setUpgradeContext] = useState<UpgradeContext | null>(null);
  const pendingUpgradeContinuationRef = useRef<PendingUpgradeContinuation | null>(null);
  const committedActivationRef = useRef<{
    docId: string;
    doc: ResumeDocument;
    storageFailed: boolean;
  } | null>(null);
  const [proExportDecisionFormat, setProExportDecisionFormat] = useState<'pdf' | 'docx' | null>(null);
  const [proExportRedactedOverride, setProExportRedactedOverride] = useState<boolean | undefined>(
    undefined
  );
  const [isDeliveryPackOpen, setIsDeliveryPackOpen] = useState(false);
  const [deliveryPackInitialTab, setDeliveryPackInitialTab] = useState<JobDeliveryPackTab>('receipt');
  const [deliveryPackInitialRedacted, setDeliveryPackInitialRedacted] = useState<boolean | undefined>(
    undefined
  );
  const [deliveryPackAutoExportTask, setDeliveryPackAutoExportTask] =
    useState<DeliveryPackAutoExportTask | null>(null);
  const [showPeakEndCard, setShowPeakEndCard] = useState(false);
  const peakEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peakEndPausedRef = useRef(false);
  const derivedPreviewTemplateMapRef = useRef<Map<string, string>>(new Map());
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [resumeImportAfterByok, setResumeImportAfterByok] = useState(false);
  const [importModalTab, setImportModalTab] = useState<ResumeImportTab>('upload');
  const [importByokReturnTick, setImportByokReturnTick] = useState(0);
  const importTriggerRef = useRef<HTMLButtonElement | null>(null);
  const importReturnFocusElRef = useRef<HTMLElement | null>(null);
  const [isSnapshotDrawerOpen, setIsSnapshotDrawerOpen] = useState(false);
  const [isDocHubOpen, setIsDocHubOpen] = useState(false);
  const [isEnglishModalOpen, setIsEnglishModalOpen] = useState(false);
  const [isQuickApplyOpen, setIsQuickApplyOpen] = useState(false);
  const [isBatchJdModalOpen, setIsBatchJdModalOpen] = useState(false);
  const [batchJdRestoredSelectedIds, setBatchJdRestoredSelectedIds] = useState<string[] | null>(null);
  const [batchJdAutoDeriveIds, setBatchJdAutoDeriveIds] = useState<string[] | null>(null);
  const [pendingQuotaImport, setPendingQuotaImport] = useState<PendingQuotaImport | null>(null);
  const [quotaReplaceTargetId, setQuotaReplaceTargetId] = useState<string>('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [isPdfExporting, setIsPdfExporting] = useState(false);
  const pdfExportInFlightRef = useRef(false);

  const [docIndex, setDocIndex] = useState<ResumeDocMeta[]>(() => listResumeDocuments());

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchStreamStatus, setBatchStreamStatus] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationProgress, setTranslationProgress] = useState<{
    synced: number;
    total: number;
    pending: number;
  } | null>(null);
  const [pendingBatchReview, setPendingBatchReview] = useState<PendingBatchReviewState | null>(null);
  const batchAbortControllerRef = useRef<AbortController | null>(null);
  const batchReviewSessionSeqRef = useRef(0);
  const avatarLoadedDocIdRef = useRef<string | null>(null);
  const translationAbortRef = useRef<AbortController | null>(null);
  const bootLicenseToastSentRef = useRef(false);
  const licenseStateRef = useRef(licenseState);
  const applyLicenseState = useCallback((next: LicenseState) => {
    licenseStateRef.current = next;
    setRenderedLicenseState(next);
  }, []);
  useEffect(() => subscribeCrossTabLicenseSync(applyLicenseState), [applyLicenseState]);
  const setLicenseState = useCallback((next: LicenseState, previous?: LicenseState) => {
    const stored = previous && readCrossTabLicenseState(previous);
    if (stored) return applyLicenseState(stored);
    applyLicenseState(next);
    try {
      localStorage.setItem(STORAGE_LICENSE_KEY, JSON.stringify(next));
    } catch {
      // Storage errors cannot keep the current tab in Pro.
    }
  }, [applyLicenseState]);
  const licenseClockAnchorRef = useRef({ wallMs: Date.now(), monotonicMs: performance.now() });
  const warnedClockTokenRef = useRef<string | undefined>(undefined);
  const lastLicenseVerifyAtRef = useRef(0);
  const licenseVerifyInFlightRef = useRef(false);
  const pendingLicenseRecheckRef = useRef<'scheduled' | 'online' | null>(null);

  const openEditionModal = useCallback(
    (
      context: UpgradeContext = { trigger: 'general' },
      options?: { continuation?: PendingUpgradeContinuation }
    ) => {
      setIsByokModalOpen(false);
      setIsImportModalOpen(false);
      setResumeImportAfterByok(false);
      setIsSnapshotDrawerOpen(false);
      setIsDocHubOpen(false);
      setIsEnglishModalOpen(false);
      setIsQuickApplyOpen(false);
      setIsBatchJdModalOpen(false);
      setPendingBatchReview(null);
      if (options?.continuation?.kind !== 'quota-import') {
        setPendingQuotaImport(null);
        setQuotaReplaceTargetId('');
      }
      pendingUpgradeContinuationRef.current = options?.continuation ?? null;
      committedActivationRef.current = null;
      setProExportDecisionFormat(null);
      setProExportRedactedOverride(undefined);
      setIsDeliveryPackOpen(false);
      setUpgradeContext(context);
      setIsEditionModalOpen(true);
    },
    []
  );

  const checkCanCreateNewDocument = useCallback(
    (
      maxManagedDocuments: number,
      options?: {
        openModal?: boolean;
        resumeAction?: UpgradeContext['resumeAction'];
        toastMessage?: string;
      }
    ): { allowed: boolean; liveIndex: ReturnType<typeof listResumeDocuments> } => {
      const liveIndex = listResumeDocuments();
      const extraUnindexed = unindexedRecoveryDrafts(liveIndex);
      const totalDrafts = liveIndex.length + extraUnindexed.length;
      if (totalDrafts >= maxManagedDocuments) {
        setDocIndex(liveIndex);
        if (options?.toastMessage) {
          toast.info(options.toastMessage);
        }
        if (options?.openModal !== false) {
          openEditionModal({
            trigger: 'doc-quota',
            resumeDocId: latestResumeDocRef.current.id,
            resumeAction: options?.resumeAction,
          });
        }
        return { allowed: false, liveIndex };
      }
      return { allowed: true, liveIndex };
    },
    [openEditionModal]
  );

  const dismissPeakEndCard = useCallback(() => {
    if (peakEndTimerRef.current !== null) {
      clearTimeout(peakEndTimerRef.current);
      peakEndTimerRef.current = null;
    }
    peakEndPausedRef.current = false;
    setShowPeakEndCard(false);
  }, []);

  const triggerPeakEndCard = useCallback(() => {
    if (peakEndTimerRef.current !== null) {
      clearTimeout(peakEndTimerRef.current);
    }
    peakEndPausedRef.current = false;
    setShowPeakEndCard(true);
    peakEndTimerRef.current = setTimeout(() => {
      peakEndTimerRef.current = null;
      if (!peakEndPausedRef.current) {
        setShowPeakEndCard(false);
      }
    }, 4000);
  }, []);

  // Close transient menus whenever any Modal or Drawer opens (P1-8 overlay exclusivity)
  const hasAnyModalOrDrawerOpen =
    isByokModalOpen ||
    isEditionModalOpen ||
    isImportModalOpen ||
    isSnapshotDrawerOpen ||
    isDocHubOpen ||
    isEnglishModalOpen ||
    isQuickApplyOpen ||
    isBatchJdModalOpen ||
    Boolean(proExportDecisionFormat) ||
    isDeliveryPackOpen ||
    Boolean(pendingQuotaImport) ||
    Boolean(pendingBatchReview);

  useEffect(() => {
    if (hasAnyModalOrDrawerOpen) {
      setExportMenuOpen(false);
    }
  }, [hasAnyModalOrDrawerOpen]);

  // Reset left scroll fade when switching tabs or documents
  useEffect(() => {
    if (workbenchScrollRef.current) {
      workbenchScrollRef.current.scrollTop = 0;
    }
    workbenchScrollFade.reset();
  }, [leftTab, resumeDoc.id, workbenchScrollFade.reset]);

  // Reset right preview scroll fade when switching mode or documents
  useEffect(() => {
    if (previewViewportRef.current) {
      previewViewportRef.current.scrollTop = 0;
    }
    previewScrollFade.reset();
  }, [previewMode, resumeDoc.id, previewScrollFade.reset]);

  const clearExpiredPurchase = useCallback((
    state: LicenseState,
    now: number,
    { allowOnlineRecovery = false, previous = state }: { allowOnlineRecovery?: boolean; previous?: LicenseState } = {},
  ) => {
    const deadline = getPurchaseExpiryMs(state);
    if (deadline === null || now < deadline) {
      if (state.deviceToken && warnedClockTokenRef.current === state.deviceToken) {
        licenseClockAnchorRef.current = { wallMs: now, monotonicMs: performance.now() };
      }
      warnedClockTokenRef.current = undefined;
      return false;
    }
    const licenseClockAnchor = licenseClockAnchorRef.current;
    const estimatedNow = licenseClockAnchor.wallMs + Math.max(0, performance.now() - licenseClockAnchor.monotonicMs);
    const wallClockOnly = licenseClockAnchor.wallMs >= deadline ||
      (estimatedNow < deadline && now - estimatedNow > LICENSE_CLOCK_JUMP_TOLERANCE_MS);
    if (wallClockOnly && state.deviceToken && !state.deviceToken.startsWith('local.')) {
      // An explicit time ignores the wall clock. The verifier still checks the signature and stored clock floors.
      const checked = verifyBootLicenseState({ ...state, tier: 'pro' }, { nowSec: 0 });
      if (checked.deviceToken) {
        if (state.tier !== 'community') setLicenseState({ ...state, tier: 'community' }, previous);
        if (allowOnlineRecovery) return false;
        if (warnedClockTokenRef.current !== state.deviceToken) {
          warnedClockTokenRef.current = state.deviceToken;
          toast.info(tRef.current('studio.toast.licenseClockAhead'));
        }
        return true;
      }
    }
    setLicenseState({ ...state, tier: 'community', deviceToken: undefined }, previous);
    bootLicenseToastSentRef.current = true;
    toast.error(tRef.current('studio.toast.licenseExpired'));
    return true;
  }, [setLicenseState]);

  // Verify boot license state, renew sliding 7-day device ticket online (boot / visibility / scheduled / online),
  // preserve expired signed tickets for online recovery while clearing explicitly rejected/invalid ones.
  const runOnlineLicenseCheck = useCallback(
    (trigger: 'boot' | 'visibility' | 'scheduled' | 'online') => {
      const state = licenseStateRef.current;
      const isDevSandbox = isSandboxPreviewAllowed() && state.sandboxPreviewEnabled;
      const isRecoveryEligible =
        state.tier === 'community' &&
        Boolean(state.deviceToken) &&
        Boolean(state.licenseKey);

      if (isDevSandbox || (state.tier !== 'pro' && !isRecoveryEligible)) return;

      const now = Date.now();
      const allowOnlineRecovery = (trigger === 'boot' || trigger === 'online') && navigator.onLine;
      if (clearExpiredPurchase(state, now, { allowOnlineRecovery })) return;
      const current = licenseStateRef.current;
      if (current.deviceToken !== state.deviceToken) return;
      const expiryMs = current.deviceToken ? getDeviceTokenExpiryMs(current.deviceToken) : null;
      const isAtOrPastExpiry = expiryMs !== null && now >= expiryMs;

      if (
        trigger === 'visibility' &&
        current.tier === 'pro' &&
        !isAtOrPastExpiry &&
        now - lastLicenseVerifyAtRef.current < 60_000
      ) {
        return;
      }
      if (licenseVerifyInFlightRef.current) {
        if (trigger === 'online' || (trigger === 'scheduled' && !pendingLicenseRecheckRef.current)) {
          pendingLicenseRecheckRef.current = trigger;
        }
        return;
      }

      let tokenBeingChecked = current.deviceToken;
      if (current.tier === 'pro') {
        const verified = verifyBootLicenseState(current);
        if (verified.tier !== 'pro' || !verified.deviceToken) {
          setLicenseState(verified, current);
          if (!bootLicenseToastSentRef.current) {
            bootLicenseToastSentRef.current = true;
            toast.error(tRef.current('studio.toast.licenseInvalidOffline'));
          }
          return;
        }
        tokenBeingChecked = verified.deviceToken;
      }

      if (!tokenBeingChecked) return;
      if (current.tier === 'pro' && (trigger === 'boot' || trigger === 'visibility') &&
          shouldSkipRecentLicenseVerify(tokenBeingChecked)) return;

      licenseVerifyInFlightRef.current = true;
      lastLicenseVerifyAtRef.current = now;
      void verifyCurrentDeviceToken(tokenBeingChecked)
        .then((res) => {
          const latest = licenseStateRef.current;
          // Ignore stale verification if user replaced or cleared license while request was in flight
          if (latest.deviceToken !== tokenBeingChecked) return;
          if (res.valid) {
            const nextToken = res.renewedDeviceToken || latest.deviceToken;
            const restoredFromOfflineExpiry = latest.tier !== 'pro';
            const renewed: LicenseState = {
              ...latest,
              tier: 'pro',
              deviceToken: nextToken,
              expiresAt: parseTicketPayload(res.renewedDeviceToken ?? '')?.expiresAt ?? latest.expiresAt,
            };
            if (clearExpiredPurchase(renewed, Date.now(), { previous: latest })) return;
            if (restoredFromOfflineExpiry || nextToken !== latest.deviceToken) {
              setLicenseState(renewed, latest);
              if (restoredFromOfflineExpiry) {
                bootLicenseToastSentRef.current = false;
                toast.success(tRef.current('studio.toast.licenseRenewed'));
              }
            }
            return;
          }

          if (res.preserveTokenForOnlineRecovery === true) {
            if (clearExpiredPurchase(latest, Date.now())) return;
            // Offline ticket grace expired without server rejection: disable Pro immediately,
            // but retain the signed deviceToken so the `online` listener can renew automatically.
            if (latest.tier !== 'community') {
              setLicenseState({ ...latest, tier: 'community' }, latest);
            }
            if (!bootLicenseToastSentRef.current) {
              bootLicenseToastSentRef.current = true;
              toast.info(
                uiLocaleRef.current === 'en-US'
                  ? tRef.current('studio.toast.licenseOfflineGraceExpired')
                  : res.message || tRef.current('studio.toast.licenseOfflineGraceExpired')
              );
            }
            return;
          }

          const downgraded: LicenseState = {
            ...latest,
            tier: 'community',
            deviceToken: undefined,
          };
          setLicenseState(downgraded, latest);
          bootLicenseToastSentRef.current = true;
          const message = res.reason === 'EXPIRED'
            ? tRef.current('studio.toast.licenseExpired')
            : (uiLocaleRef.current === 'en-US' ? undefined : res.message) || tRef.current('studio.toast.licenseRevokedOrExpired');
          toast.error(message);
        })
        .finally(() => {
          licenseVerifyInFlightRef.current = false;
          const queued = pendingLicenseRecheckRef.current;
          pendingLicenseRecheckRef.current = null;
          if (queued) {
            runOnlineLicenseCheck(queued);
          }
        });
    },
    [clearExpiredPurchase, setLicenseState]
  );

  useEffect(() => {
    runOnlineLicenseCheck('boot');
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        runOnlineLicenseCheck('visibility');
      }
    };
    const onOnline = () => {
      runOnlineLicenseCheck('online');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, [runOnlineLicenseCheck]);

  // Stop paid access at the earlier deadline, even if renewal is in flight or paused offline.
  useEffect(() => {
    const { deviceToken, sandboxPreviewEnabled, tier } = licenseState;
    if (!deviceToken || (isSandboxPreviewAllowed() && sandboxPreviewEnabled)) return;

    const ticketExpMs = tier === 'pro' ? getDeviceTokenExpiryMs(deviceToken) : null;
    const purchaseExpiresAtMs = getPurchaseExpiryMs(licenseState);
    const purchaseDeadline = purchaseExpiresAtMs ?? Infinity;
    const effectiveDeadlineMs = Math.min(ticketExpMs ?? Infinity, purchaseDeadline);
    const now = Date.now();
    const leadTargetMs = ticketExpMs !== null && ticketExpMs < purchaseDeadline
      ? ticketExpMs - LICENSE_RENEWAL_LEAD_MS : Infinity;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const schedule = (targetMs: number) => {
      if (targetMs === Infinity) return;
      timerId = setTimeout(() => {
        if (licenseStateRef.current !== licenseState) return;
        const now = Date.now();
        if (now < targetMs) {
          schedule(targetMs);
          return;
        }
        runOnlineLicenseCheck('scheduled');
        if (now < purchaseDeadline) {
          schedule(now < effectiveDeadlineMs ? effectiveDeadlineMs : purchaseDeadline);
        }
      }, Math.min(Math.max(0, targetMs - Date.now()), MAX_SAFE_TIMEOUT_MS));
    };

    if (now < purchaseDeadline) {
      schedule(leadTargetMs > now && leadTargetMs < effectiveDeadlineMs
        ? leadTargetMs
        : effectiveDeadlineMs > now ? effectiveDeadlineMs : purchaseDeadline);
    }
    return () => clearTimeout(timerId);
  }, [licenseState, runOnlineLicenseCheck]);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sheetConvergeRef = useRef<(() => PhysicalPageMetrics | null) | null>(null);
  const latestResumeDocRef = useRef(resumeDoc);
  latestResumeDocRef.current = resumeDoc;
  const docHistoryRef = useRef(docHistory);
  docHistoryRef.current = docHistory;
  const pendingSaveDocRef = useRef<ResumeDocument | null>(null);
  const lastCommittedDocRef = useRef<ResumeDocument>(initialLoad.doc);
  const [initialActiveRevision] = useState(() => readActiveStorageRevision(initialLoad.doc.id));
  const activeStorageRevisionRef = useRef(initialActiveRevision);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deletedDocIdsRef = useRef<Set<string>>(new Set());
  const saveWriteFailureNotifiedRef = useRef(false);
  const prevRouteRef = useRef(appRoute);
  const cachedPhysicalMetricsRef = useRef<Map<string, PhysicalPageMetrics>>(new Map());
  const snapshotsDidMountRef = useRef(false);
  const initialSnapshotsRef = useRef(snapshots);
  const snapshotsAlertedRef = useRef(false);
  const studioBootCommittedRef = useRef(false);

  const cancelAutosaveTimer = useCallback(() => {
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }, []);

  const markActiveDocCommitted = useCallback((doc: ResumeDocument) => {
    saveWriteFailureNotifiedRef.current = false;
    if (pendingSaveDocRef.current?.id === doc.id) {
      pendingSaveDocRef.current = null;
    }
    lastCommittedDocRef.current = doc;
    setHasStoredLocalData(true);
    setDocIndex(listResumeDocuments());
  }, []);

  const reportStorageWriteResult = useCallback(
    (
      res: CompatibleStorageWriteResult,
      options?: { silentToast?: boolean; silentErrorToast?: boolean }
    ) => {
      const issue = describeStorageWriteIssue(res);
      if (!issue) {
        setStorageAlertBanner(null);
        lastStorageAlertKeyRef.current = null;
        toast.dismiss(STORAGE_ALERT_TOAST_ID);
        return;
      }
      setStorageAlertBanner(issue);
      const shouldSuppressToast =
        Boolean(options?.silentToast) ||
        (issue.severity === 'error' && Boolean(options?.silentErrorToast));
      if (shouldSuppressToast) return;
      const alertKey = `${issue.severity}:${issue.code}`;
      if (lastStorageAlertKeyRef.current === alertKey) return;
      lastStorageAlertKeyRef.current = alertKey;
      const message = formatStorageAlertMessage(issue, uiLocaleRef.current, tRef.current);
      if (issue.code === 'CONFLICT') {
        toast.info(message, { id: STORAGE_ALERT_TOAST_ID, duration: Infinity });
      } else if (issue.severity === 'error') {
        toast.error(message, { id: STORAGE_ALERT_TOAST_ID, duration: Infinity });
      } else {
        notifyWarningToast(message, { id: STORAGE_ALERT_TOAST_ID, duration: Infinity });
      }
    },
    []
  );

  const getActiveSaveConflict = useCallback((replacingDocId?: string): Extract<StorageWriteResult, { ok: false }> | undefined => {
    const saved = activeStorageRevisionRef.current;
    if (!saved) return;
    const current = readActiveStorageRevision(saved.docId);
    if (!current) return { ok: false, error: 'STORAGE_UNAVAILABLE' };
    if (saved.indexed === current.indexed) {
      if (saved.primary === current.primary) return;
      if (replacingDocId) {
        // Explicit deletion can replace a primary slot that holds the same copy as the library.
        const active = readRecoverableActiveResume();
        const indexed = loadResumeDocumentById(replacingDocId);
        if (active?.source === 'active' && active.doc.id === replacingDocId && indexed &&
            getResumeRevision(active.doc) === getResumeRevision(indexed)) return;
      }
    }
    return {
      ok: false,
      error: 'CONFLICT',
      reason: 'conflict',
      latestDoc: saved.indexed !== current.indexed
        ? loadResumeDocumentById(saved.docId)
        : readRecoverableActiveResume()?.doc ?? null,
    };
  }, []);

  const saveActiveWithRevision = useCallback((
    doc: ResumeDocument,
    options?: ActiveResumeSaveOptions,
    replacingDocId?: string,
  ) => {
    const conflict = getActiveSaveConflict(replacingDocId);
    if (conflict) return conflict;
    const saved = activeStorageRevisionRef.current;
    let expectedRevision: string | null | undefined;
    // The repository compares both copies against one revision. Keep the checks for
    // index-only startup, recovery, and partially synced saves on their own baselines.
    if (saved?.docId === doc.id) {
      const primary = saved.primary === null ? null : readRecoverableActiveResume();
      const indexed = saved.indexed === null ? null : loadResumeDocumentById(doc.id);
      if (saved.primary === null && saved.indexed === null) {
        expectedRevision = null;
      } else if (primary?.source === 'active' && primary.doc.id === doc.id) {
        const primaryRevision = getResumeRevision(primary.doc);
        if (saved.indexed === null || (indexed && getResumeRevision(indexed) === primaryRevision)) {
          expectedRevision = primaryRevision;
        }
      }
    }
    const result = saveActiveResume(doc, { ...options, expectedRevision });
    if (result.ok) activeStorageRevisionRef.current = readActiveStorageRevision(doc.id);
    return result;
  }, [getActiveSaveConflict]);

  const commitActiveDocNow = useCallback(
    (
      doc: ResumeDocument,
      options?: ActiveResumeSaveOptions,
      reportOptions?: { silentToast?: boolean; silentErrorToast?: boolean }
    ): StorageWriteResult => {
      if (deletedDocIdsRef.current.has(doc.id)) {
        if (pendingSaveDocRef.current?.id === doc.id) {
          pendingSaveDocRef.current = null;
        }
        return { ok: true };
      }
      const res = saveActiveWithRevision(doc, options);
      if (res.ok) markActiveDocCommitted(doc);
      reportStorageWriteResult(res, reportOptions);
      return res;
    },
    [markActiveDocCommitted, reportStorageWriteResult, saveActiveWithRevision]
  );

  const flushPendingActiveSave = useCallback(
    (options?: { silent?: boolean }): StorageWriteResult | null => {
      cancelAutosaveTimer();
      const dirty = pendingSaveDocRef.current;
      if (!dirty) return null;
      if (deletedDocIdsRef.current.has(dirty.id)) {
        pendingSaveDocRef.current = null;
        return null;
      }
      if (dirty === lastCommittedDocRef.current) {
        pendingSaveDocRef.current = null;
        return null;
      }
      const res = saveActiveWithRevision(dirty);
      if (res.ok) {
        markActiveDocCommitted(dirty);
        reportStorageWriteResult(res, { silentToast: options?.silent });
      } else {
        reportStorageWriteResult(res, {
          silentToast: Boolean(options?.silent) || saveWriteFailureNotifiedRef.current,
        });
        if (!options?.silent) {
          saveWriteFailureNotifiedRef.current = true;
        }
      }
      return res;
    },
    [cancelAutosaveTimer, markActiveDocCommitted, reportStorageWriteResult, saveActiveWithRevision]
  );

  // Commit deferred cold-backup/healing and register default master index once Studio is entered (StrictMode-safe).
  // Respects the current edition document cap and never lets stale boot recovery overwrite a newer active slot.
  useEffect(() => {
    if (appRoute !== 'studio' || studioBootCommittedRef.current) return;
    studioBootCommittedRef.current = true;
    const hadExternalConflict = Boolean(getActiveSaveConflict());
    let skipStaleBootRegister = false;

    if (latestResumeDocRef.current === initialLoad.doc) {
      const activeRecovery = commitActiveResumeRecovery(initialLoad) as CompatibleCommitRecoveryResult;
      if (activeRecovery.corruptBackup) {
        setCorruptRecoveryBanner((prev) =>
          prev ? { ...prev, backup: activeRecovery.corruptBackup! } : prev
        );
      }
      if (activeRecovery.writeResult) {
        reportStorageWriteResult(activeRecovery.writeResult);
      }

      const liveSlot = readRecoverableActiveResume();
      const hasNewerSlotOnDisk = Boolean(
        liveSlot && !isSameResumeSnapshot(liveSlot.doc, initialLoad.doc)
      );
      const neededBootRecovery =
        initialLoad.recoveredFromCorruption ||
        initialLoad.recoveredFromLastGood ||
        initialLoad.upgradedFromLegacy;
      const recoveryRefusedOrConflicted =
        activeRecovery.conflict === true ||
        activeRecovery.skipped === true ||
        hasNewerSlotOnDisk ||
        (activeRecovery.committed === false && neededBootRecovery);

      if (recoveryRefusedOrConflicted) {
        skipStaleBootRegister = true;
        const latestLoad = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false });
        const freshIndex = listResumeDocuments();
        setDocIndex(freshIndex);
        if (freshIndex.length > 0 || Boolean(liveSlot)) {
          setHasStoredLocalData(true);
        }
        if (
          pendingSaveDocRef.current === null &&
          !isSameResumeSnapshot(latestLoad.doc, latestResumeDocRef.current)
        ) {
          latestResumeDocRef.current = latestLoad.doc;
          lastCommittedDocRef.current = latestLoad.doc;
          activeStorageRevisionRef.current = readActiveStorageRevision(latestLoad.doc.id);
          dispatchDoc({ type: 'RESET', next: latestLoad.doc });
          const matchedPreset = SAMPLE_PRESETS.find((p) => p.document.id === latestLoad.doc.id);
          setActivePresetId(matchedPreset ? matchedPreset.id : 'custom-imported');
          const matchedBaseline = snapshots.find(
            (s) => s.isBaseline && s.document.id === latestLoad.doc.id
          );
          setBaselineScore(matchedBaseline ? matchedBaseline.overallScore : null);
          if (!latestLoad.recoveredFromCorruption) {
            setCorruptRecoveryBanner(null);
          }
          notifyWarningToast(tRef.current('studio.toast.bootRecoveryLoadedNewer'));
        } else {
          notifyWarningToast(tRef.current('studio.toast.bootRecoveryConflict'));
        }
      }
    }

    if (!skipStaleBootRegister) {
      const maxDocs = getEffectiveCapabilities(licenseStateRef.current).maxManagedDocuments;
      const initializedIndex = ensureDefaultMasterIndex(latestResumeDocRef.current, {
        maxDocuments: maxDocs,
      });
      if (pendingSaveDocRef.current === null) {
        lastCommittedDocRef.current = latestResumeDocRef.current;
      }
      if (!hadExternalConflict) {
        activeStorageRevisionRef.current = readActiveStorageRevision(latestResumeDocRef.current.id);
      }
      setDocIndex(initializedIndex);
      if (initializedIndex.length > 0) {
        setHasStoredLocalData(true);
      }
    }

    if (
      initialSnapshotsLoad.recoveredFromCorruption ||
      initialSnapshotsLoad.droppedCorruptItems > 0
    ) {
      const recovery = commitSnapshotsRecovery(initialSnapshotsLoad);
      if (recovery.committed && !snapshotsAlertedRef.current) {
        snapshotsAlertedRef.current = true;
        notifyWarningToast(
          initialSnapshotsLoad.droppedCorruptItems > 0
            ? tRef.current('studio.toast.snapshotsDroppedCorrupt', {
                count: initialSnapshotsLoad.droppedCorruptItems,
              })
            : tRef.current('studio.toast.snapshotsCorruptCleared')
        );
      } else if (recovery.ok === false) {
        notifyWarningToast(tRef.current('studio.toast.snapshotsRecoveryFailed'));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appRoute]);

  // Synchronously flush any unsaved edit within the 350ms debounce window when leaving Studio,
  // and clear unconfirmed ATS handoff state when leaving ATS.
  useEffect(() => {
    if (prevRouteRef.current === 'studio' && appRoute !== 'studio') {
      flushPendingActiveSave();
    }
    if (prevRouteRef.current === 'ats' && appRoute !== 'ats') {
      clearPendingAtsFileHandoff();
      setAtsInitialPreviewTemplateId(undefined);
    }
    prevRouteRef.current = appRoute;
  }, [appRoute, flushPendingActiveSave]);

  const updateResumeDoc = useCallback((change: ResumeDocument | ((current: ResumeDocument) => ResumeDocument), coalesce = true) => {
    const current = pendingSaveDocRef.current ?? latestResumeDocRef.current;
    const next = typeof change === 'function' ? change(current) : change;
    if (typeof change === 'function' && next === current) return;
    deletedDocIdsRef.current.delete(next.id);
    pendingSaveDocRef.current = next === lastCommittedDocRef.current ? null : next;
    dispatchDoc({ type: 'SET', next, coalesce });
  }, []);

  const handleUndo = useCallback(() => {
    const past = docHistoryRef.current.past;
    if (past.length === 0) return;
    const nextPresent = past[past.length - 1];
    cancelAutosaveTimer();
    pendingSaveDocRef.current =
      nextPresent === lastCommittedDocRef.current || deletedDocIdsRef.current.has(nextPresent.id)
        ? null
        : nextPresent;
    dispatchDoc({ type: 'UNDO' });
    toast.info(t('studio.toast.undone'), { id: 'studio-history-toast', duration: 1800 });
  }, [cancelAutosaveTimer, t]);

  const handleRedo = useCallback(() => {
    const future = docHistoryRef.current.future;
    if (future.length === 0) return;
    const nextPresent = future[future.length - 1];
    cancelAutosaveTimer();
    pendingSaveDocRef.current =
      nextPresent === lastCommittedDocRef.current || deletedDocIdsRef.current.has(nextPresent.id)
        ? null
        : nextPresent;
    dispatchDoc({ type: 'REDO' });
    toast.info(t('studio.toast.redone'), { id: 'studio-history-toast', duration: 1800 });
  }, [cancelAutosaveTimer, t]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (inEditable) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  useEffect(() => {
    return () => {
      batchReviewSessionSeqRef.current += 1;
      batchAbortControllerRef.current?.abort();
      batchAbortControllerRef.current = null;
      translationAbortRef.current?.abort();
      translationAbortRef.current = null;
      if (scoreDeltaTimerRef.current !== null) clearTimeout(scoreDeltaTimerRef.current);
      if (onePageConvergeTimerRef.current !== null) clearTimeout(onePageConvergeTimerRef.current);
      if (autoFitRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(autoFitRafRef.current);
        autoFitRafRef.current = null;
      }
      if (peakEndTimerRef.current !== null) clearTimeout(peakEndTimerRef.current);
    };
  }, []);

  const resetTransientDocState = useCallback(() => {
    setPreviewTemplateId(null);
    setPreviewAccentColor(null);
    setPreviewLayoutPatch(null);
    setIsTryOnCompareMode(false);
    setTryOnCompareSplit(50);
    setFocusTarget(null);
    setPhysicalMetrics(null);
    if (autoFitRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(autoFitRafRef.current);
    }
    autoFitRafRef.current = null;
    if (onePageConvergeTimerRef.current !== null) {
      clearTimeout(onePageConvergeTimerRef.current);
      onePageConvergeTimerRef.current = null;
    }
    setIsOnePageFitting(false);
    setJustConvergedOnePage(false);
    setPendingBatchReview(null);
    setBatchStreamStatus(null);
    setDeliveryPackAutoExportTask(null);
    setDeliveryPackInitialRedacted(undefined);
    batchReviewSessionSeqRef.current += 1;
    batchAbortControllerRef.current?.abort();
    batchAbortControllerRef.current = null;
    setIsBatchRunning(false);
    translationAbortRef.current?.abort();
    translationAbortRef.current = null;
    setIsTranslating(false);
    setTranslationProgress(null);
    dismissPeakEndCard();
  }, [dismissPeakEndCard]);

  const cloneAvatarForDerivedDoc = useCallback((sourceId: string, targetDoc: ResumeDocument) => {
    if (!targetDoc.basics.hasAvatar) return;
    void loadAvatarBlob(sourceId)
      .then(async (blob) => {
        if (!blob) return false;
        return saveAvatarBlob(targetDoc.id, blob);
      })
      .catch(() => false)
      .then((copied) => {
        if (copied) {
          if (latestResumeDocRef.current.id === targetDoc.id) {
            setAvatarReloadTick((tick) => tick + 1);
          }
          return;
        }
        const current = latestResumeDocRef.current;
        if (current.id === targetDoc.id) {
          if (current.basics.hasAvatar) {
            const fixedDoc: ResumeDocument = {
              ...current,
              basics: { ...current.basics, hasAvatar: false },
            };
            dispatchDoc({ type: 'RESET', next: fixedDoc });
            commitActiveDocNow(fixedDoc);
          }
          return;
        }
        const storedTarget = loadResumeDocumentById(targetDoc.id);
        if (storedTarget && storedTarget.basics.hasAvatar) {
          saveResumeDocumentById(targetDoc.id, {
            ...storedTarget,
            basics: { ...storedTarget.basics, hasAvatar: false },
          });
        }
      });
  }, [commitActiveDocNow]);

  useEffect(() => {
    if (appRoute !== 'studio') return;
    cancelAutosaveTimer();
    if (deletedDocIdsRef.current.has(resumeDoc.id) || resumeDoc === lastCommittedDocRef.current) {
      // Undo returning to the committed snapshot or a deleted document must immediately clear any dirty draft.
      pendingSaveDocRef.current = null;
      return;
    }
    pendingSaveDocRef.current = resumeDoc;
    autosaveTimerRef.current = setTimeout(() => {
      autosaveTimerRef.current = null;
      if (
        pendingSaveDocRef.current !== resumeDoc ||
        deletedDocIdsRef.current.has(resumeDoc.id)
      ) {
        return;
      }
      commitActiveDocNow(resumeDoc);
    }, 350);
    return () => cancelAutosaveTimer();
  }, [appRoute, resumeDoc, cancelAutosaveTimer, commitActiveDocNow]);

  // Load persisted portrait avatar for the current document from IndexedDB (revoking Blob URLs on switch/unmount)
  // Always respect resumeDoc.basics.hasAvatar so restoring a foreign or avatar-less snapshot never leaks the old portrait
  // while keeping the IndexedDB blob intact for Ctrl+Z undo restoration.
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    if (!resumeDoc.basics.hasAvatar) {
      avatarLoadedDocIdRef.current = null;
      setAvatarUrl(null);
      return;
    }
    const switchedDoc = avatarLoadedDocIdRef.current !== resumeDoc.id;
    if (switchedDoc) {
      setAvatarUrl(null);
    }
    void loadAvatarBlob(resumeDoc.id).then((stored) => {
      if (cancelled) return;
      avatarLoadedDocIdRef.current = resumeDoc.id;
      if (typeof stored === 'string') {
        setAvatarUrl(stored);
      } else if (stored instanceof Blob) {
        objectUrl = URL.createObjectURL(stored);
        setAvatarUrl(objectUrl);
      } else {
        setAvatarUrl(null);
      }
    });
    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [resumeDoc.id, resumeDoc.basics.hasAvatar, avatarReloadTick]);

  const [domainPackLoadTick, setDomainPackLoadTick] = useState(0);
  const preloadedDomainFamiliesRef = useRef<Set<DomainFamilyId>>(new Set());
  const resolvedPolicy = useMemo(
    () => resolveDocumentPolicy(resumeDoc),
    [resumeDoc, domainPackLoadTick]
  );

  useEffect(() => {
    const familiesToPreload = [
      resolvedPolicy.domainFamily,
      resolvedPolicy.secondaryDomainFamily,
    ].filter(
      (family): family is DomainFamilyId =>
        Boolean(family && family !== 'general' && !preloadedDomainFamiliesRef.current.has(family))
    );
    if (familiesToPreload.length === 0) return;
    let cancelled = false;
    for (const family of familiesToPreload) {
      preloadedDomainFamiliesRef.current.add(family);
    }
    void Promise.all(familiesToPreload.map((family) => preloadDomainPack(family)))
      .then(() => {
        if (!cancelled) {
          setDomainPackLoadTick((tick) => tick + 1);
        }
      })
      .catch(() => {
        for (const family of familiesToPreload) {
          preloadedDomainFamiliesRef.current.delete(family);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedPolicy.domainFamily, resolvedPolicy.secondaryDomainFamily]);

  const effectiveAvatarUrl = resumeDoc.basics.hasAvatar === true ? avatarUrl : null;
  const effectivePreviewAvatarUrl = resolvedPolicy.showAvatar ? effectiveAvatarUrl : null;

  // Flush pending edits synchronously before tab closes or unmount; never resurrect deleted docs or discard failed writes
  useEffect(() => {
    const flushNow = () => {
      cancelAutosaveTimer();
      const dirty = pendingSaveDocRef.current;
      if (!dirty) return;
      if (deletedDocIdsRef.current.has(dirty.id) || dirty === lastCommittedDocRef.current) {
        pendingSaveDocRef.current = null;
        return;
      }
      const res = saveActiveWithRevision(dirty);
      if (res.ok) {
        lastCommittedDocRef.current = dirty;
        pendingSaveDocRef.current = null;
      }
      reportStorageWriteResult(res);
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      pdfExportInFlightRef.current = false;
      flushNow();
    };
  }, [cancelAutosaveTimer, reportStorageWriteResult, saveActiveWithRevision]);

  useEffect(() => {
    if (!snapshotsDidMountRef.current) {
      snapshotsDidMountRef.current = true;
      return;
    }
    if (snapshots === initialSnapshotsRef.current) {
      return;
    }
    const res = saveSnapshotsSafe(snapshots);
    if (!res.ok) {
      toast.error(tRef.current('studio.toast.snapshotSaveFailed'));
    }
  }, [snapshots]);

  const effectiveTier = getEffectiveEdition(licenseState);
  const capabilities = getEffectiveCapabilities(licenseState);
  const savedTemplate = getTemplateById(resumeDoc.layout.templateId);
  const isSavedTemplateProLocked = savedTemplate.tier === 'pro' && !capabilities.allowProTemplates;
  const activePreviewTemplateId = capabilities.allowProTemplates
    ? null
    : previewTemplateId || (isSavedTemplateProLocked ? savedTemplate.id : null);
  const exportTemplateId = isSavedTemplateProLocked ? 'ats-standard' : savedTemplate.id;
  const exportTemplate = getTemplateById(exportTemplateId);

  const auditSourceDoc = deferredResumeDoc.id === resumeDoc.id ? deferredResumeDoc : resumeDoc;
  const deferredNormalizedDoc = useMemo(() => normalizeResumeDocument(auditSourceDoc), [auditSourceDoc]);
  const auditReport = useMemo(
    () => auditResumeDocument(deferredNormalizedDoc, { uiLocale }),
    [deferredNormalizedDoc, uiLocale]
  );
  const highPriorityIssueCount = useMemo(
    () => auditReport.actionableChecklist.filter((item) => item.severity === 'high').length,
    [auditReport.actionableChecklist]
  );
  const translationStatus = useMemo(() => getEnglishTranslationStatus(resumeDoc), [resumeDoc]);
  const pendingTranslationCount = useMemo(() => {
    const lockedSet = new Set(translationStatus.lockedBlockIds);
    return translationStatus.staleBlockIds.filter((id) => !lockedSet.has(id)).length;
  }, [translationStatus]);
  const masterDocument = useMemo<ResumeDocument | null>(() => {
    const masterMeta = docIndex.find((d) => d.role === 'master');
    if (!masterMeta) return null;
    if (masterMeta.id === resumeDoc.id) return resumeDoc;
    return loadResumeDocumentById(masterMeta.id);
  }, [docIndex, resumeDoc]);
  // Match delivery receipt baseline strictly by currentDoc.id (or confirmed same-lineage parent master; never unrelated docs)
  const baselineDocument = useMemo<ResumeDocument | null>(() => {
    const exactBaseline = snapshots.find(
      (s) => s.isBaseline && s.document.id === resumeDoc.id
    );
    if (exactBaseline) return exactBaseline.document;
    const currentMeta = docIndex.find((d) => d.id === resumeDoc.id);
    if (currentMeta?.parentId) {
      const parentBaseline = snapshots.find(
        (s) => s.isBaseline && s.document.id === currentMeta.parentId
      );
      if (parentBaseline) return parentBaseline.document;
      if (masterDocument && masterDocument.id === currentMeta.parentId) {
        return masterDocument;
      }
      return loadResumeDocumentById(currentMeta.parentId);
    }
    return null;
  }, [docIndex, masterDocument, resumeDoc.id, snapshots]);
  const freeExportAccentColor = useMemo(
    () => resolveFreeExportAccentColor(resumeDoc, exportTemplate),
    [exportTemplate, resumeDoc]
  );
  const effectiveDisplayTemplateId =
    exportFallbackTemplateId || activePreviewTemplateId || resumeDoc.layout.templateId;
  const currentTemplate = getTemplateById(effectiveDisplayTemplateId);
  const currentTemplateName = uiLocale === 'en-US' ? currentTemplate.englishCode : currentTemplate.name;
  const showTryOnDock = Boolean(activePreviewTemplateId) && previewMode === 'a4-paper';
  const useTryOnToolsMenu = showTryOnDock && previewStageWidth < 580;
  const compactPreviewButtons = showTryOnDock || previewStageWidth < 560;
  const showsSavedProTryOn = isSavedTemplateProLocked && !previewTemplateId;
  const previewDoc = isOnePageFitting || deferredResumeDoc.id !== resumeDoc.id ||
    deferredResumeDoc.layout !== resumeDoc.layout || deferredResumeDoc.locale !== resumeDoc.locale
    ? resumeDoc
    : deferredResumeDoc;
  const sheetGeometryFingerprint = useMemo(
    () =>
      computeDeterministicHash(
        JSON.stringify({
          basics: previewDoc.basics,
          experience: previewDoc.experience,
          projects: previewDoc.projects,
          skills: previewDoc.skills,
          education: previewDoc.education,
          certifications: previewDoc.certifications,
          customSections: previewDoc.customSections,
          extensionBlocks: previewDoc.extensionBlocks ?? [],
          sectionSlots: previewDoc.layout.sectionSlots ?? null,
          showAvatar: Boolean(effectivePreviewAvatarUrl) && previewDoc.layout.showAvatar !== false,
          enTranslation: previewDoc.locale === 'zh-CN' ? null : (previewDoc.enTranslation ?? null),
        })
      ).toString(16),
    [
      effectivePreviewAvatarUrl,
      previewDoc.basics,
      previewDoc.certifications,
      previewDoc.customSections,
      previewDoc.education,
      previewDoc.enTranslation,
      previewDoc.experience,
      previewDoc.extensionBlocks,
      previewDoc.layout.sectionSlots,
      previewDoc.layout.showAvatar,
      previewDoc.locale,
      previewDoc.projects,
      previewDoc.skills,
    ]
  );
  const effectiveRenderDoc = useMemo<ResumeDocument>(() => {
    if (printDocumentOverride?.document.id === previewDoc.id &&
        printDocumentOverride.templateId === effectiveDisplayTemplateId) {
      return printDocumentOverride.document;
    }
    if (!activePreviewTemplateId || !previewLayoutPatch || exportFallbackTemplateId) return previewDoc;
    return { ...previewDoc, layout: { ...previewDoc.layout, ...previewLayoutPatch } };
  }, [activePreviewTemplateId, effectiveDisplayTemplateId, exportFallbackTemplateId, previewDoc, previewLayoutPatch, printDocumentOverride]);
  const effectivePrintPrivacyMask = printPrivacyOverride ?? privacyMask;
  const renderedSheetDoc = useMemo<ResumeDocument>(() => {
    if (!effectivePrintPrivacyMask) return effectiveRenderDoc;
    return buildRedactedPrintDocument(effectiveRenderDoc);
  }, [effectivePrintPrivacyMask, effectiveRenderDoc]);
  const compareSheetDoc = useMemo(() => {
    if (!isTryOnCompareMode || !effectivePrintPrivacyMask) return previewDoc;
    return buildRedactedPrintDocument(previewDoc);
  }, [effectivePrintPrivacyMask, isTryOnCompareMode, previewDoc]);
  const handleSelectCanvasBlock = useCallback((target: CanvasSelectTarget) => {
    setLeftTab('editor');
    setMobilePane('workbench');
    setEditorSection(target.section);
    setFocusTarget({ section: target.section, itemId: target.itemId, seq: ++focusSeqRef.current });
  }, []);
  const effectiveDisplayAccent = exportFallbackTemplateId
    ? freeExportAccentColor
    : activePreviewTemplateId
      ? previewAccentColor || previewLayoutPatch?.accentColor || currentTemplate.defaultAccent
      : resumeDoc.layout.accentColor || currentTemplate.defaultAccent;
  const isMeasuredPreview = physicalMetrics && physicalMetrics.measured !== false && physicalMetrics.contentHeightPx > 0;
  const isUnlimitedCvMode = isDocumentUnlimitedCvMode(resumeDoc, resolvedPolicy);
  const isOnePageFitterBlocked =
    resolvedPolicy.track.allowOnePageFitter === false || isUnlimitedCvMode;
  const effectiveMeasuredLayout = useMemo(
    () => resolveEffectivePrintLayout(effectiveRenderDoc.layout, resumeDoc, resolvedPolicy),
    [effectiveRenderDoc.layout, resolvedPolicy, resumeDoc]
  );
  const currentCompactLevel = effectiveMeasuredLayout.compactLevel ?? 0;
  const onePageDisabledTooltip = isUnlimitedCvMode
    ? uiLocale === 'en-US'
      ? 'Academic/Clinical multi-page CV mode active — forced 1-page compression is disabled'
      : '当前为学术/临床长 CV 多页模式，已关闭强制压一页'
    : uiLocale === 'en-US'
      ? 'Forced 1-page compression is disabled for the current submission track'
      : '当前投递轨已关闭强制压一页';
  const canFitPreviewOnePage = Boolean(isMeasuredPreview && physicalMetrics.actualPageCount > 1);
  const previewFillLabel = isMeasuredPreview
    ? `${physicalMetrics.actualFillPercent}% · ${physicalMetrics.actualPageCount} ${t('studio.preview.pageUnit')}`
    : `${auditReport.estimatedPageFillPercent}%`;
  const autoBalanceFlag =
    isUnlimitedCvMode || effectiveMeasuredLayout.autoBalanceOnePage === false ? '0' : '1';
  const canvasTransitionKey = `${effectiveDisplayTemplateId}|${effectiveDisplayAccent}|${Math.round(currentCompactLevel)}|${autoBalanceFlag}|${effectiveRenderDoc.layout.density}|${effectiveRenderDoc.layout.fontScale}`;
  const effectiveSectionOrderKey = effectiveRenderDoc.layout.sectionOrder.join(',');
  const metricsVersionKey = useMemo(
    () =>
      [
        resumeDoc.id,
        sheetGeometryFingerprint,
        effectiveDisplayTemplateId,
        effectiveRenderDoc.layout.density,
        effectiveRenderDoc.layout.fontScale,
        currentCompactLevel,
        autoBalanceFlag,
        effectiveRenderDoc.layout.headingFont || 'auto',
        effectiveRenderDoc.layout.bodyFont || 'auto',
        effectiveSectionOrderKey,
        resumeDoc.locale,
      ].join('::'),
    [
      resumeDoc.id,
      sheetGeometryFingerprint,
      effectiveDisplayTemplateId,
      effectiveRenderDoc.layout.density,
      effectiveRenderDoc.layout.fontScale,
      currentCompactLevel,
      autoBalanceFlag,
      effectiveRenderDoc.layout.headingFont,
      effectiveRenderDoc.layout.bodyFont,
      effectiveSectionOrderKey,
      resumeDoc.locale,
    ]
  );
  const metricsVersionKeyRef = useRef(metricsVersionKey);
  metricsVersionKeyRef.current = metricsVersionKey;
  const effectiveDisplayTemplateIdRef = useRef(effectiveDisplayTemplateId);
  effectiveDisplayTemplateIdRef.current = effectiveDisplayTemplateId;
  const previewLayoutPatchRef = useRef(previewLayoutPatch);
  previewLayoutPatchRef.current = previewLayoutPatch;
  const previewAccentColorRef = useRef(previewAccentColor);
  previewAccentColorRef.current = previewAccentColor;

  // Pulse "+N" green badge for 2.5s whenever audit score improves on the active document
  useEffect(() => {
    const prev = prevAuditScoreRef.current;
    const nextScore = auditReport.overallScore;
    if (!prev || prev.docId !== deferredNormalizedDoc.id) {
      prevAuditScoreRef.current = { docId: deferredNormalizedDoc.id, score: nextScore };
      setScoreDeltaBadge(null);
      return;
    }
    if (nextScore > prev.score) {
      const delta = Math.round(nextScore - prev.score);
      if (delta > 0) {
        setScoreDeltaBadge(delta);
        if (scoreDeltaTimerRef.current !== null) clearTimeout(scoreDeltaTimerRef.current);
        scoreDeltaTimerRef.current = setTimeout(() => {
          scoreDeltaTimerRef.current = null;
          setScoreDeltaBadge(null);
        }, 2500);
      }
    }
    prevAuditScoreRef.current = { docId: deferredNormalizedDoc.id, score: nextScore };
  }, [deferredNormalizedDoc.id, auditReport.overallScore]);

  // Exit 50/50 split compare automatically whenever try-on ends or user leaves A4 paper view
  useEffect(() => {
    if (!activePreviewTemplateId || previewMode !== 'a4-paper') {
      setIsTryOnCompareMode(false);
    }
  }, [activePreviewTemplateId, previewMode]);

  useEffect(() => {
    const cached = cachedPhysicalMetricsRef.current.get(metricsVersionKey) ?? null;
    setPhysicalMetrics(cached);
  }, [metricsVersionKey]);

  const handleCancelTranslation = useCallback(() => {
    if (!translationAbortRef.current) return;
    translationAbortRef.current.abort();
    translationAbortRef.current = null;
    setIsTranslating(false);
    setTranslationProgress(null);
    toast.info(t('studio.toast.bilingualCancelled'));
  }, [t]);

  const handleSyncIncrementalTranslation = async (options?: {
    forceAll?: boolean;
    glossary?: Record<string, string>;
    targetLocale?: ResumeLocale;
  }) => {
    if (!capabilities.allowAiBilingualTranslate) {
      toast.info(t('studio.toast.bilingualProOnly'));
      openEditionModal({
        trigger: 'bilingual',
        resumeDocId: resumeDoc.id,
        resumeAction: 'bilingual',
      });
      return;
    }
    translationAbortRef.current?.abort();
    const controller = new AbortController();
    translationAbortRef.current = controller;
    const startDocId = resumeDoc.id;

    setIsTranslating(true);
    setTranslationProgress(null);
    try {
      const res = await translateResumeIncrementalWithByok({
        config: byokConfig,
        doc: resumeDoc,
        forceAll: Boolean(options?.forceAll),
        glossary: options?.glossary,
        signal: controller.signal,
        getCurrentDocument: () => latestResumeDocRef.current,
        onChunkCommitted: (partial) => {
          if (controller.signal.aborted || latestResumeDocRef.current.id !== startDocId) {
            return;
          }
          const synced = partial.translatedBlockIds.length;
          const pending = partial.pendingBlockIds.length;
          setTranslationProgress({
            synced,
            total: synced + pending,
            pending,
          });
          const liveDoc = latestResumeDocRef.current;
          updateResumeDoc(
            {
              ...liveDoc,
              enTranslation: partial.overlay,
              updatedAt: new Date().toISOString(),
            },
            true
          );
        },
      });
      if (controller.signal.aborted || latestResumeDocRef.current.id !== startDocId) {
        return;
      }
      const latestDoc = latestResumeDocRef.current;
      if (!res.didInvokeModel) {
        updateResumeDoc(
          {
            ...latestDoc,
            locale: options?.targetLocale || latestDoc.locale,
            enTranslation: res.overlay,
            updatedAt: new Date().toISOString(),
          },
          false
        );
        toast.info(tRef.current('studio.toast.bilingualUpToDate'));
        return;
      }
      if (res.translatedBlockIds.length > 0) {
        updateResumeDoc(
          {
            ...latestDoc,
            locale:
              options?.targetLocale ||
              (latestDoc.locale === 'zh-CN' ? 'bilingual' : latestDoc.locale),
            enTranslation: res.overlay,
            updatedAt: new Date().toISOString(),
          },
          false
        );
      }
      if (res.pendingBlockIds.length > 0) {
        notifyWarningToast(
          res.translatedBlockIds.length > 0
            ? tRef.current('studio.toast.bilingualPartial', {
                synced: res.translatedBlockIds.length,
                pending: res.pendingBlockIds.length,
              })
            : tRef.current('studio.toast.bilingualIncomplete', {
                pending: res.pendingBlockIds.length,
              })
        );
      } else if (res.translatedBlockIds.length > 0) {
        toast.success(
          tRef.current('studio.toast.bilingualSynced', { count: res.translatedBlockIds.length })
        );
      } else {
        toast.info(tRef.current('studio.toast.bilingualUpToDate'));
      }
    } catch (err) {
      if (controller.signal.aborted || latestResumeDocRef.current.id !== startDocId) {
        return;
      }
      if (err instanceof ByokClientError) {
        const localized = formatByokErrorForToast(
          err,
          uiLocaleRef.current,
          tRef.current,
          'studio.toast.bilingualFailed'
        );
        toast.error(
          localized.message,
          localized.description ? { description: localized.description } : undefined
        );
        if (err.code === 'MISSING_KEY') {
          setIsByokModalOpen(true);
        }
      } else {
        toast.error(
          formatUnknownErrorForToast(
            err,
            uiLocaleRef.current,
            tRef.current,
            'studio.toast.bilingualFailed'
          )
        );
      }
    } finally {
      if (translationAbortRef.current === controller) {
        translationAbortRef.current = null;
        setIsTranslating(false);
        setTranslationProgress(null);
      }
    }
  };

  const handleDeriveStandaloneEnglish = (derivedFromModal?: ResumeDocument) => {
    if (!translationStatus.hasOverlay || translationStatus.coveredBlockCount === 0) {
      notifyWarningToast(t('studio.toast.bilingualDeriveNeedTranslation'));
      return;
    }
    const liveCaps = getEffectiveCapabilities(licenseStateRef.current);
    const quota = checkCanCreateNewDocument(liveCaps.maxManagedDocuments, {
      resumeAction: 'bilingual',
      toastMessage: t('studio.toast.docQuotaLimit', { max: liveCaps.maxManagedDocuments }),
    });
    if (!quota.allowed) {
      return;
    }
    const sourceDocId = resumeDoc.id;
    const flushRes = flushPendingActiveSave();
    if (flushRes && !flushRes.ok) {
      return;
    }
    const derived = derivedFromModal ?? deriveStandaloneEnglishDocument(resumeDoc);
    deletedDocIdsRef.current.delete(derived.id);
    const saveRes = saveResumeDocumentById(derived.id, derived, {
      role: 'tailored',
      parentId: sourceDocId,
      title: derived.title,
      targetJobTitle: derived.targetRole || undefined,
    });
    if (!saveRes.ok) {
      toast.error(t('studio.toast.deriveEnglishSaveFailed'));
      return;
    }
    const activeRes = commitActiveDocNow(derived, undefined, { silentErrorToast: true });
    if (!activeRes.ok) {
      setDocIndex(listResumeDocuments());
      toast.error(t('studio.toast.deriveEnglishSwitchFailed'));
      return;
    }
    resetTransientDocState();
    dispatchDoc({ type: 'RESET', next: derived });
    setActivePresetId('custom-imported');
    setBaselineScore(null);
    setDocIndex(listResumeDocuments());
    setIsEnglishModalOpen(false);
    cloneAvatarForDerivedDoc(sourceDocId, derived);
    toast.success(t('studio.toast.deriveEnglishSuccess', { title: derived.title }));
  };

  const handleSwitchDocument = (docId: string, explicitPreviewTemplateId?: string) => {
    if (docId === resumeDoc.id) {
      if (explicitPreviewTemplateId && !capabilities.allowProTemplates) {
        const previewTpl = getTemplateById(explicitPreviewTemplateId);
        if (previewTpl.id === explicitPreviewTemplateId && previewTpl.tier === 'pro') {
          setPreviewTemplateId(previewTpl.id);
          setPreviewAccentColor(previewTpl.defaultAccent);
          setPreviewLayoutPatch(
            !hasCustomSectionOrder(resumeDoc)
              ? { sectionOrder: previewTpl.recommendedSectionOrder }
              : null
          );
          setPreviewMode('a4-paper');
        }
      }
      setIsDocHubOpen(false);
      return;
    }
    const flushRes = flushPendingActiveSave();
    if (flushRes && !flushRes.ok) {
      return;
    }
    const target = loadResumeDocumentById(docId);
    if (!target) {
      toast.error(t('studio.toast.docNotFound'));
      setDocIndex(listResumeDocuments());
      return;
    }
    if (unindexedRecoveryDrafts(listResumeDocuments()).some(({ id }) => id !== target.id)) {
      toast.error(t('studio.toast.docSwitchBlockedUnindexed'));
      return;
    }
    const result = saveActiveWithRevision(target, { lastGood: 'required' });
    if (!result.ok) {
      reportStorageWriteResult(result, { silentToast: result.error !== 'CONFLICT' });
      if (result.error === 'CONFLICT') return;
      toast.error(
        result.error === 'QUOTA_EXCEEDED'
          ? t('studio.toast.docSwitchQuotaFull')
          : t('studio.toast.docSwitchWriteFailed')
      );
      return;
    }
    reportStorageWriteResult(result);
    deletedDocIdsRef.current.delete(target.id);
    markActiveDocCommitted(target);
    resetTransientDocState();
    dispatchDoc({ type: 'RESET', next: target });
    // Strictly consume per-docId recommended template only when switching to that target docId
    const queuedPreviewId =
      derivedPreviewTemplateMapRef.current.get(target.id) ||
      explicitPreviewTemplateId ||
      null;
    if (queuedPreviewId) {
      derivedPreviewTemplateMapRef.current.delete(target.id);
      const previewTpl = getTemplateById(queuedPreviewId);
      if (
        previewTpl.id === queuedPreviewId &&
        previewTpl.tier === 'pro' &&
        !capabilities.allowProTemplates
      ) {
        setPreviewTemplateId(previewTpl.id);
        setPreviewAccentColor(previewTpl.defaultAccent);
        setPreviewLayoutPatch(
          !hasCustomSectionOrder(target)
            ? { sectionOrder: previewTpl.recommendedSectionOrder }
            : null
        );
        setPreviewMode('a4-paper');
      }
    }
    const matchedPreset = SAMPLE_PRESETS.find((p) => p.document.id === target.id);
    setActivePresetId(matchedPreset ? matchedPreset.id : 'custom-imported');
    const matchedBaseline = snapshots.find((s) => s.isBaseline && s.document.id === target.id);
    setBaselineScore(matchedBaseline ? matchedBaseline.overallScore : null);
    setIsDocHubOpen(false);
    toast.success(t('studio.toast.docSwitched', { title: target.title }));
  };

  const handleCreateTailoredFromMaster = (params: {
    parentId: string;
    title: string;
    targetRole: string;
    targetJd: string;
  }): boolean => {
    const liveCaps = getEffectiveCapabilities(licenseStateRef.current);
    const quota = checkCanCreateNewDocument(liveCaps.maxManagedDocuments, {
      resumeAction: 'derive-jd',
      toastMessage: t('studio.toast.freeDocQuotaLimit', { max: liveCaps.maxManagedDocuments }),
    });
    if (!quota.allowed) {
      return false;
    }
    const flushRes = flushPendingActiveSave();
    if (flushRes && !flushRes.ok) {
      return false;
    }
    const sourceDoc =
      params.parentId === resumeDoc.id
        ? resumeDoc
        : loadResumeDocumentById(params.parentId) || masterDocument || resumeDoc;
    const nowIso = new Date().toISOString();
    const newDoc: ResumeDocument = {
      ...structuredClone(sourceDoc),
      id: createStableId('resume-tailored'),
      title: params.title.trim() || `${params.targetRole || '目标岗位'} · 定向版`,
      targetRole: params.targetRole.trim() || sourceDoc.targetRole,
      targetJd: params.targetJd.trim(),
      updatedAt: nowIso,
    };
    deletedDocIdsRef.current.delete(newDoc.id);
    const saveRes = saveResumeDocumentById(newDoc.id, newDoc, {
      role: 'tailored',
      parentId: sourceDoc.id,
      title: newDoc.title,
      targetJobTitle: newDoc.targetRole || undefined,
    });
    if (!saveRes.ok) {
      toast.error(t('studio.toast.deriveTailoredSaveFailed'));
      return false;
    }
    const activeRes = commitActiveDocNow(newDoc, undefined, { silentErrorToast: true });
    if (!activeRes.ok) {
      setDocIndex(listResumeDocuments());
      toast.error(t('studio.toast.deriveTailoredSwitchFailed'));
      return false;
    }
    resetTransientDocState();
    dispatchDoc({ type: 'RESET', next: newDoc });
    setActivePresetId('custom-imported');
    setBaselineScore(null);
    setDocIndex(listResumeDocuments());
    setIsDocHubOpen(false);
    setLeftTab('clinic');
    setMobilePane('workbench');
    cloneAvatarForDerivedDoc(sourceDoc.id, newDoc);
    toast.success(t('studio.toast.deriveTailoredSuccess', { title: newDoc.title }));
    return true;
  };

  const handleSetMasterRole = (docId: string) => {
    const conflict = getActiveSaveConflict();
    if (conflict) {
      reportStorageWriteResult(conflict);
      return;
    }
    const currentList = listResumeDocuments();
    for (const meta of currentList) {
      if (meta.id !== docId && meta.role !== 'master') continue;
      const docToUpdate = loadResumeDocumentById(meta.id);
      if (!docToUpdate) continue;
      const result = saveResumeDocumentById(meta.id, docToUpdate, {
        role: meta.id === docId ? 'master' : 'tailored',
      }, undefined, { expectedRevision: getResumeRevision(docToUpdate) });
      if (!result.ok) {
        reportStorageWriteResult(result);
        return;
      }
      if (meta.id === resumeDoc.id) activeStorageRevisionRef.current = readActiveStorageRevision(meta.id);
    }
    setDocIndex(listResumeDocuments());
    toast.success(t('studio.toast.masterRoleSwitched'));
  };

  const handleDeleteDocument = (docId: string) => {
    const flushRes = flushPendingActiveSave();
    if (flushRes && !flushRes.ok) return;
    const index = listResumeDocuments();
    if (index.length <= 1 || !index.some(({ id }) => id === docId)) return;
    const deletingActive = docId === resumeDoc.id;
    const slots = readRecoverableResumeSlots();
    const mustReplaceSlots = deletingActive || slots.some(({ doc }) => doc.id === docId);
    const nextActive = deletingActive
      ? index.filter(({ id }) => id !== docId).map(({ id }) => loadResumeDocumentById(id)).find(Boolean)
      : mustReplaceSlots ? resumeDoc : null;
    if (mustReplaceSlots && !nextActive) {
      toast.error(t('studio.toast.docDeleteNoFallback'));
      return;
    }
    if (nextActive && slots.some(({ doc }) =>
      doc.id !== docId && doc.id !== nextActive.id && !index.some(({ id }) => id === doc.id)
    )) {
      toast.error(t('studio.quota.protectUnindexed'));
      return;
    }
    if (nextActive) {
      const result = saveActiveWithRevision(nextActive, { lastGood: 'required' }, deletingActive ? undefined : docId);
      if (!result.ok) {
        reportStorageWriteResult(result, { silentToast: result.error !== 'CONFLICT' });
        if (result.error === 'CONFLICT') return;
        toast.error(
          result.error === 'QUOTA_EXCEEDED'
            ? t('studio.toast.docDeleteQuotaFull')
            : t('studio.toast.docDeleteFallbackFailed')
        );
        return;
      }
      reportStorageWriteResult(result);
    } else {
      const conflict = getActiveSaveConflict();
      if (conflict) {
        reportStorageWriteResult(conflict);
        return;
      }
    }
    if (!deleteResumeDocumentById(docId)) {
      if (nextActive) {
        const rollbackRes = saveActiveWithRevision(resumeDoc);
        reportStorageWriteResult(rollbackRes, { silentToast: true });
      }
      toast.error(t('studio.toast.docDeleteIndexFailed'));
      return;
    }
    const survivingId = deletingActive && nextActive ? nextActive.id : resumeDoc.id;
    activeStorageRevisionRef.current = readActiveStorageRevision(survivingId);

    deletedDocIdsRef.current.add(docId);
    if (pendingSaveDocRef.current?.id === docId) {
      cancelAutosaveTimer();
      pendingSaveDocRef.current = null;
    }
    void deleteAvatarBlob(docId);
    if (deletingActive && nextActive) {
      cancelAutosaveTimer();
      resetTransientDocState();
      deletedDocIdsRef.current.delete(nextActive.id);
      pendingSaveDocRef.current = null;
      lastCommittedDocRef.current = nextActive;
      saveWriteFailureNotifiedRef.current = false;
      dispatchDoc({ type: 'RESET', next: nextActive });
      const matchedPreset = SAMPLE_PRESETS.find((p) => p.document.id === nextActive.id);
      setActivePresetId(matchedPreset ? matchedPreset.id : 'custom-imported');
      setBaselineScore(null);
    }
    setDocIndex(listResumeDocuments());
    toast.info(t('studio.toast.docDeleted'));
  };

  const handleSwitchLocale = (nextLocale: ResumeLocale) => {
    updateResumeDoc(
      {
        ...resumeDoc,
        updatedAt: new Date().toISOString(),
        locale: nextLocale,
      },
      false
    );
    if (nextLocale !== 'zh-CN' && !hasEnglishTranslationCoverage(resumeDoc)) {
      if (capabilities.allowAiBilingualTranslate && isByokConfigUsable(byokConfig)) {
        void handleSyncIncrementalTranslation({ forceAll: false, targetLocale: nextLocale });
      } else if (!capabilities.allowAiBilingualTranslate) {
        toast.info(t('studio.toast.localeSwitchedProHint'));
      } else {
        toast.info(t('studio.toast.localeSwitchedByokHint'));
      }
    }
  };

  const handleSaveByok = (next: ByokConfig) => {
    saveByokConfig(next);
    setByokConfig(next);
    toast.success(t('studio.toast.byokConfigured', { model: next.model }));
  };

  const handleLoadPresetSample = (presetId: string) => {
    const preset = SAMPLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const tpl = getTemplateById(preset.recommendedTemplate);
    const allowedTemplateId =
      tpl.tier === 'pro' && !capabilities.allowProTemplates ? 'ats-standard' : tpl.id;
    const nextDoc: ResumeDocument = normalizeResumeDocument({
      ...structuredClone(preset.document),
      id: createStableId('sample'),
      updatedAt: new Date().toISOString(),
      layout: {
        ...preset.document.layout,
        templateId: allowedTemplateId,
      },
    });
    const sampleKey = `studio.sample.${preset.id}`;
    const translatedSample = t(sampleKey);
    const sampleLabel = translatedSample !== sampleKey ? translatedSample : preset.label;
    requestDocumentImport({
      source: 'landing-sample',
      doc: nextDoc,
      label: sampleLabel,
      presetId,
      successMessage: t('studio.toast.sampleLoaded', { label: sampleLabel }),
    });
  };

  const handleApplyStageStrategy = (stage: CareerStage, roleCategory: RoleCategory) => {
    const stageProfile = getCareerStageProfile(stage);
    const roleProfile = getRoleCategoryProfile(roleCategory);
    const targetTpl = getTemplateById(
      stage.startsWith('campus')
        ? stageProfile.recommendedTemplateFallback
        : roleProfile.recommendedTemplateId
    );
    const finalTplId =
      targetTpl.tier === 'pro' && !capabilities.allowProTemplates
        ? stageProfile.recommendedTemplateFallback === 'executive-slate-pro'
          ? 'ats-standard'
          : stageProfile.recommendedTemplateFallback
        : targetTpl.id;

    updateResumeDoc({
      ...resumeDoc,
      updatedAt: new Date().toISOString(),
      layout: {
        ...resumeDoc.layout,
        templateId: finalTplId,
        sectionOrder: stageProfile.recommendedSectionOrder,
      },
    });
    const stageKey = `studio.strategy.stage.${stage}`;
    const roleKey = `studio.strategy.role.${roleCategory}`;
    const translatedStage = t(stageKey);
    const translatedRole = t(roleKey);
    toast.success(
      t('studio.toast.strategyMatched', {
        stage: translatedStage !== stageKey ? translatedStage : stageProfile.shortLabel,
        role: translatedRole !== roleKey ? translatedRole : roleProfile.label,
      })
    );
  };

  const handleConfirmOldResumeImport = (preview: ParsedResumeImportPreview) => {
    const importedDoc = preview.document;
    const tpl = getTemplateById(importedDoc.layout.templateId);
    const safeTplId =
      tpl.tier === 'pro' && !capabilities.allowProTemplates ? 'ats-standard' : tpl.id;

    requestDocumentImport({
      source: 'studio-import',
      doc: { ...importedDoc, layout: { ...importedDoc.layout, templateId: safeTplId } },
      label: preview.sourceFileName,
      baselineScore: preview.initialAudit.overallScore,
      successMessage: t('studio.toast.oldResumeImported', {
        score: preview.initialAudit.overallScore,
      }),
    });
  };

  const handleSaveSnapshot = (customLabel: string) => {
    if (snapshots.length >= capabilities.maxStoredSnapshots) {
      toast.error(t('studio.toast.snapshotLimitReached', { max: capabilities.maxStoredSnapshots }));
      openEditionModal({
        trigger: 'doc-quota',
        resumeDocId: resumeDoc.id,
      });
      return;
    }
    const doc = normalizeResumeDocument(latestResumeDocRef.current);
    const snap: StoredSnapshot = {
      id: createStableId('snap'),
      label: customLabel,
      savedAt: new Date().toISOString(),
      fingerprint: getResumeContentFingerprint(doc),
      overallScore: auditResumeDocument(doc, { uiLocale }).overallScore,
      document: stripHeavyImportTextForSnapshot(doc),
    };
    setSnapshots((prev) => [snap, ...prev]);
    toast.success(t('studio.toast.snapshotSaved', { label: customLabel }));
  };

  const handleCancelBatchRewrite = useCallback(() => {
    batchReviewSessionSeqRef.current += 1;
    batchAbortControllerRef.current?.abort();
    batchAbortControllerRef.current = null;
    setIsBatchRunning(false);
    setBatchStreamStatus(null);
    toast.info(t('studio.toast.batchCancelled'));
  }, [t]);

  /**
   * Pure offline 3-bullet rule trial CTA in ResumeEditorPanel: strictly local, zero network / zero BYOK calls
   * even when a valid BYOK API key is configured.
   */
  const handleRunLocalOfflineTrial = useCallback(() => {
    batchReviewSessionSeqRef.current += 1;
    batchAbortControllerRef.current?.abort();
    batchAbortControllerRef.current = null;
    setIsBatchRunning(false);
    setBatchStreamStatus(null);

    const current = latestResumeDocRef.current;
    const batchSource = resolveLocalizedResumeView(current);
    const sourceSnapshot = buildBatchSourceSnapshot(batchSource);
    const localBatch = buildLocalBatchPolishProposal(batchSource, 3);
    setPendingBatchReview({
      proposal: localBatch,
      docId: current.id,
      verifiedFactAnswers: extractFactAnswerList(current.verifiedFacts),
      sourceSnapshot,
    });
    const bulletCount = localBatch.detailedUpdates.length;
    if (bulletCount > 0) {
      toast.info(t('studio.toast.batchOfflineTrialReady', { count: bulletCount }));
    } else if (localBatch.polishedSummary.trim().length > 0) {
      toast.info(t('studio.toast.batchOfflineTrialSummaryOnly'));
    } else {
      toast.info(t('studio.toast.batchOfflineTrialNoChanges'));
    }
  }, [t]);

  const handleRunBatchRewrite = async (mode: 'full' | 'low-score-trial') => {
    if (mode === 'full' && !capabilities.allowFullBatchRewrite) {
      openEditionModal({
        trigger: 'batch-polish',
        resumeDocId: resumeDoc.id,
        resumeAction: 'batch-polish',
      });
      return;
    }
    const sessionSeq = ++batchReviewSessionSeqRef.current;
    const startDoc = resolveLocalizedResumeView(latestResumeDocRef.current);
    const startSnapshot = buildBatchSourceSnapshot(startDoc);
    const currentFacts = extractFactAnswerList(startDoc.verifiedFacts);
    const hasByokReady = isByokConfigUsable(byokConfig);
    if (!hasByokReady) {
      batchAbortControllerRef.current?.abort();
      batchAbortControllerRef.current = null;
      setIsBatchRunning(false);
      setBatchStreamStatus(null);
      const localBatch = buildLocalBatchPolishProposal(
        startDoc,
        mode === 'low-score-trial' ? 3 : 8
      );
      setPendingBatchReview({
        proposal: localBatch,
        docId: startDoc.id,
        verifiedFactAnswers: currentFacts,
        sourceSnapshot: startSnapshot,
      });
      toast.info(t('studio.toast.batchOfflineNoByok'));
      return;
    }
    batchAbortControllerRef.current?.abort();
    const controller = new AbortController();
    batchAbortControllerRef.current = controller;
    const startDocId = startDoc.id;
    const shouldAbortRemainingChunks = () => {
      if (sessionSeq !== batchReviewSessionSeqRef.current || controller.signal.aborted) {
        return true;
      }
      const live = latestResumeDocRef.current;
      return live.id !== startDocId || live.locale !== startDoc.locale;
    };

    setIsBatchRunning(true);
    setBatchStreamStatus(t('studio.batch.connecting'));
    try {
      const batchRes = await optimizeFullResumeBatchWithByok({
        config: byokConfig,
        doc: startDoc,
        onlyLowScoreThreshold: mode === 'low-score-trial' ? 85 : undefined,
        maxBullets: mode === 'low-score-trial' ? 3 : undefined,
        verifiedFacts: startDoc.verifiedFacts,
        signal: controller.signal,
        getLatestDoc: () => latestResumeDocRef.current,
        isDocumentChanged: shouldAbortRemainingChunks,
        shouldHaltDispatch: shouldAbortRemainingChunks,
        onStreamProgress: (info) => {
          if (!controller.signal.aborted && sessionSeq === batchReviewSessionSeqRef.current) {
            if (uiLocaleRef.current === 'en-US') {
              setBatchStreamStatus(
                info.streamedChars > 0
                  ? tRef.current('studio.batch.streamingChars', { chars: info.streamedChars })
                  : tRef.current('studio.batch.connecting')
              );
            } else {
              setBatchStreamStatus(info.stageText);
            }
          }
        },
        onProgress: (info) => {
          if (!controller.signal.aborted && sessionSeq === batchReviewSessionSeqRef.current) {
            if (info.totalChunks <= 1) {
              setBatchStreamStatus(tRef.current('studio.batch.verifyingRiskGuard'));
            } else if (info.failedBulletIds.length > 0) {
              setBatchStreamStatus(
                tRef.current('studio.batch.chunkProgressWithFailed', {
                  completed: info.completedChunks,
                  total: info.totalChunks,
                  bulletsDone: info.completedBullets,
                  bulletsTotal: info.totalBullets,
                  failed: info.failedBulletIds.length,
                })
              );
            } else {
              setBatchStreamStatus(
                tRef.current('studio.batch.chunkProgress', {
                  completed: info.completedChunks,
                  total: info.totalChunks,
                  bulletsDone: info.completedBullets,
                  bulletsTotal: info.totalBullets,
                })
              );
            }
          }
        },
      });
      const liveAfter = latestResumeDocRef.current;
      if (
        !controller.signal.aborted &&
        sessionSeq === batchReviewSessionSeqRef.current &&
        liveAfter.id === startDocId &&
        liveAfter.locale === startDoc.locale
      ) {
        const arrivalStaleKeys = computeStaleBatchKeys(
          resolveLocalizedResumeView(liveAfter), batchRes, startSnapshot
        );
        setPendingBatchReview({
          proposal: batchRes,
          docId: startDocId,
          verifiedFactAnswers: currentFacts,
          sourceSnapshot: startSnapshot,
        });
        if (arrivalStaleKeys.length > 0) {
          toast.info(tRef.current('studio.toast.batchSourceEditsLocked'));
        }
        const retryableCount =
          batchRes.retryableBulletIds?.length ?? batchRes.failedBulletIds?.length ?? 0;
        if (batchRes.partialSuccess || retryableCount > 0) {
          notifyWarningToast(
            tRef.current('studio.toast.batchPartialSuccess', {
              succeeded: batchRes.succeededChunks ?? 0,
              total: batchRes.totalChunks ?? 1,
              failed: retryableCount,
            })
          );
        }
      }
    } catch (err) {
      if (
        controller.signal.aborted ||
        sessionSeq !== batchReviewSessionSeqRef.current ||
        latestResumeDocRef.current.id !== startDocId
      ) {
        return;
      }
      if (err instanceof ByokClientError) {
        const localized = formatByokErrorForToast(
          err,
          uiLocaleRef.current,
          tRef.current,
          'studio.toast.batchFailed'
        );
        toast.error(
          localized.message,
          localized.description ? { description: localized.description } : undefined
        );
        if (err.code === 'MISSING_KEY') {
          setIsByokModalOpen(true);
        }
      } else {
        toast.error(
          formatUnknownErrorForToast(
            err,
            uiLocaleRef.current,
            tRef.current,
            'studio.toast.batchFailed'
          )
        );
      }
    } finally {
      if (batchAbortControllerRef.current === controller) {
        batchAbortControllerRef.current = null;
        setIsBatchRunning(false);
        setBatchStreamStatus(null);
      }
    }
  };

  const batchReviewStaleKeys = useMemo(() => {
    if (!pendingBatchReview) return [];
    if (resumeDoc.id !== pendingBatchReview.docId) {
      return ['__summary__', ...pendingBatchReview.proposal.detailedUpdates.map((u) => u.bulletId)];
    }
    return computeStaleBatchKeys(
      resolveLocalizedResumeView(resumeDoc),
      pendingBatchReview.proposal,
      pendingBatchReview.sourceSnapshot
    );
  }, [pendingBatchReview, resumeDoc]);

  const handleApplyBatchSelection = (selection: BatchReviewSelection) => {
    if (!pendingBatchReview) return;
    const { proposal, docId, sourceSnapshot } = pendingBatchReview;
    const current = latestResumeDocRef.current;

    if (current.id !== docId) {
      toast.error(t('studio.toast.batchDocSwitched'));
      setPendingBatchReview(null);
      return;
    }

    const liveView = resolveLocalizedResumeView(current);
    const isSameLocale = current.locale === sourceSnapshot.locale;
    const selectedSet = new Set(selection.selectedBulletIds);
    const liveBulletLookup = buildLiveBulletLookup(liveView);

    const staleSkippedKeys = new Set<string>(selection.staleSkippedKeys ?? []);
    const confirmedDerivedSet = new Set<string>(selection.confirmedDerivedKeys ?? []);
    const summaryExtraSources = buildSummaryExtraNumericSources(liveView);
    let blockedRiskCount = 0;
    let appliedCount = 0;

    // Items locked/unselected due to Risk Guard in BatchReviewModal are reported explicitly via selection.riskUncheckedCount
    const riskUncheckedCount = selection.riskUncheckedCount ?? 0;

    // 1. Validate & resolve summary against live source snapshot + Risk Guard
    let nextSummary: string | undefined;
    if (selection.applySummary) {
      const candidateSummary = (selection.editedSummary ?? proposal.polishedSummary).trim();
      if (!isSameLocale || isBatchSummaryStale(liveView, proposal, sourceSnapshot)) {
        staleSkippedKeys.add('__summary__');
      } else if (candidateSummary) {
        const check = verifyEditedCandidate(
          liveView.basics.summary,
          candidateSummary,
          resolveScopedVerifiedFacts(current.verifiedFacts, { section: 'basics' }, current),
          { extraNumericSources: summaryExtraSources }
        );
        const summaryAllowed =
          findRemainingPlaceholders(candidateSummary).length === 0 &&
          (check.passed ||
            (confirmedDerivedSet.has('__summary__') && isPureDerivedRatioAudit(check)));
        if (summaryAllowed) {
          nextSummary = candidateSummary;
          appliedCount += 1;
        } else {
          blockedRiskCount += 1;
        }
      }
    }

    // 2. Validate & resolve selected bullets (experience & projects) against live source snapshot + Risk Guard
    // Key verified writes by composite `${section}:${itemId}:${bulletId}` so duplicate bullet.id values
    // across different experiences/projects can never cross-write rewrites or verified numbers.
    const verifiedBulletWrites = new Map<
      string,
      { text: string; methodologyTag: ResumeDocument['experience'][number]['bullets'][number]['methodologyTag'] }
    >();
    const seenCompositeKeys = new Set<string>();
    const matchedSelectedIds = new Set<string>();

    for (const detailItem of proposal.detailedUpdates) {
      const bulletId = detailItem.bulletId;
      if (!selectedSet.has(bulletId)) continue;
      matchedSelectedIds.add(bulletId);
      const liveEntry = resolveLiveBulletEntry(detailItem, liveBulletLookup);
      if (
        !isSameLocale ||
        !liveEntry ||
        isBatchBulletStale(detailItem, liveBulletLookup, sourceSnapshot)
      ) {
        staleSkippedKeys.add(bulletId);
        continue;
      }
      const compositeKey = buildCompositeBulletKey(liveEntry.section, liveEntry.parentId, bulletId);
      if (seenCompositeKeys.has(compositeKey)) continue;
      seenCompositeKeys.add(compositeKey);
      const candidateText = (selection.editedBullets?.[bulletId] ?? detailItem.rewrittenText).trim();
      if (!candidateText || findRemainingPlaceholders(candidateText).length > 0) {
        blockedRiskCount += 1;
        continue;
      }
      const scopedFacts = resolveScopedVerifiedFacts(
        current.verifiedFacts,
        {
          section: liveEntry.section,
          itemId: liveEntry.parentId,
          bulletId,
        },
        current
      );
      const check = verifyEditedCandidate(liveEntry.text, candidateText, scopedFacts, {
        techStack: liveEntry.techStack,
      });
      const bulletAllowed =
        check.passed ||
        (confirmedDerivedSet.has(bulletId) && isPureDerivedRatioAudit(check));
      if (!bulletAllowed) {
        blockedRiskCount += 1;
        continue;
      }
      verifiedBulletWrites.set(compositeKey, {
        text: candidateText,
        methodologyTag: detailItem.frameworkApplied,
      });
      appliedCount += 1;
    }

    for (const bulletId of selectedSet) {
      if (!matchedSelectedIds.has(bulletId)) {
        staleSkippedKeys.add(bulletId);
      }
    }

    const staleSkippedCount = staleSkippedKeys.size;
    const detailJoiner = uiLocale === 'en-US' ? '; ' : '，';

    if (appliedCount === 0) {
      const zeroParts: string[] = [];
      if (riskUncheckedCount > 0) {
        zeroParts.push(t('studio.toast.batchDetailRiskUnchecked', { count: riskUncheckedCount }));
      }
      if (blockedRiskCount > 0) {
        zeroParts.push(t('studio.toast.batchDetailRiskReverify', { count: blockedRiskCount }));
      }
      if (staleSkippedCount > 0) {
        zeroParts.push(t('studio.toast.batchDetailStaleSkipped', { count: staleSkippedCount }));
      }
      if (zeroParts.length > 0) {
        toast.error(
          t('studio.toast.batchAppliedZeroWithReasons', { reasons: zeroParts.join(detailJoiner) })
        );
      } else {
        toast.info(t('studio.toast.batchAppliedZeroNoneSelected'));
      }
      if (riskUncheckedCount === 0 && blockedRiskCount === 0) {
        setPendingBatchReview(null);
      }
      return;
    }

    let nextDoc: ResumeDocument;
    if (current.locale === 'en-US' && current.enTranslation) {
      nextDoc = current;
      if (nextSummary !== undefined) {
        nextDoc = applyManualEnglishOverlayEdit(nextDoc, 'basics', (overlay) => ({
          ...overlay,
          basics: { ...overlay.basics, summary: nextSummary },
        }));
      }
      for (const section of ['experience', 'projects'] as const) {
        for (const entry of current[section]) {
          const writes: Record<string, string> = {};
          const tagWrites = new Map<
            string,
            ResumeDocument['experience'][number]['bullets'][number]['methodologyTag']
          >();
          for (const bullet of entry.bullets) {
            const compositeKey = buildCompositeBulletKey(section, entry.id, bullet.id);
            const hit = verifiedBulletWrites.get(compositeKey);
            if (hit) {
              writes[bullet.id] = normalizeBulletText(hit.text);
              tagWrites.set(bullet.id, hit.methodologyTag);
            }
          }
          if (Object.keys(writes).length === 0) continue;
          nextDoc = {
            ...nextDoc,
            [section]: nextDoc[section].map((item) =>
              item.id === entry.id
                ? {
                    ...item,
                    bullets: item.bullets.map((b) =>
                      tagWrites.has(b.id) ? { ...b, methodologyTag: tagWrites.get(b.id) } : b
                    ),
                  }
                : item
            ),
          };
          const blockId = `${section === 'experience' ? 'exp' : 'proj'}:${entry.id}`;
          nextDoc = applyManualEnglishOverlayEdit(nextDoc, blockId, (overlay) => ({
            ...overlay,
            [section]: {
              ...overlay[section],
              [entry.id]: {
                ...overlay[section]?.[entry.id],
                bullets: { ...overlay[section]?.[entry.id]?.bullets, ...writes },
              },
            },
          }));
        }
      }
    } else {
      const applyEntryBullets = (
        section: BatchBulletSection,
        entryId: string,
        bullets: ResumeDocument['experience'][number]['bullets']
      ) =>
        bullets.map((bullet) => {
          const hit = verifiedBulletWrites.get(
            buildCompositeBulletKey(section, entryId, bullet.id)
          );
          return hit ? { ...bullet, ...hit, text: normalizeBulletText(hit.text) } : bullet;
        });
      nextDoc = {
        ...current,
        updatedAt: new Date().toISOString(),
        basics: nextSummary === undefined ? current.basics : { ...current.basics, summary: nextSummary },
        experience: current.experience.map((entry) => ({
          ...entry,
          bullets: applyEntryBullets('experience', entry.id, entry.bullets),
        })),
        projects: current.projects.map((entry) => ({
          ...entry,
          bullets: applyEntryBullets('projects', entry.id, entry.bullets),
        })),
      };
    }
    updateResumeDoc(nextDoc, false);
    setPendingBatchReview(null);
    const detailParts: string[] = [];
    if (riskUncheckedCount > 0) {
      detailParts.push(t('studio.toast.batchDetailRiskUnchecked', { count: riskUncheckedCount }));
    }
    if (blockedRiskCount > 0) {
      detailParts.push(t('studio.toast.batchDetailRiskBlocked', { count: blockedRiskCount }));
    }
    if (staleSkippedCount > 0) {
      detailParts.push(t('studio.toast.batchDetailStaleSkipped', { count: staleSkippedCount }));
    }
    if (detailParts.length > 0) {
      notifyWarningToast(
        t('studio.toast.batchAppliedWithDetails', {
          count: appliedCount,
          details: detailParts.join(detailJoiner),
        })
      );
    } else {
      toast.success(t('studio.toast.batchApplied', { count: appliedCount }));
    }
  };

  const handleLocateIssue = (ref: AuditTargetRef) => {
    setMobilePane('workbench');
    if (ref.section === 'layout') {
      setLeftTab('templates');
      return;
    }
    setLeftTab('editor');
    setFocusTarget({ ...ref, seq: ++focusSeqRef.current });
  };

  const currentTieredJd = useMemo(
    () =>
      leftTab === 'jobs' && resumeDoc.targetJd.trim()
        ? parseTieredJdRequirements(resumeDoc.targetJd, resumeDoc.targetProfile?.roleCategory, resumeDoc)
        : null,
    [leftTab, resumeDoc]
  );

  const currentReorderPlan = useMemo(
    () => (leftTab === 'jobs' && resumeDoc.targetJd.trim() ? computeRelevanceReorderPlan(resumeDoc) : null),
    [leftTab, resumeDoc]
  );

  const handleApplyRelevanceReorder = useCallback(
    (nextDoc: ResumeDocument, summary: string) => {
      updateResumeDoc(
        {
          ...nextDoc,
          layout: latestResumeDocRef.current.layout,
        },
        false
      );
      toast.success(summary);
    },
    [updateResumeDoc]
  );

  const handleHideAvatarForCompliance = useCallback(() => {
    updateResumeDoc(
      {
        ...resumeDoc,
        updatedAt: new Date().toISOString(),
        layout: { ...resumeDoc.layout, showAvatar: false },
      },
      false
    );
    toast.success(t('studio.toast.avatarHiddenCompliance'));
  }, [resumeDoc, t, updateResumeDoc]);

  const handleAlignHeadlineToTarget = useCallback(
    (suggestedHeadline: string) => {
      const cleaned = suggestedHeadline.trim();
      if (!cleaned) return;
      updateResumeDoc(
        {
          ...resumeDoc,
          updatedAt: new Date().toISOString(),
          basics: { ...resumeDoc.basics, headline: cleaned },
        },
        false
      );
      toast.success(t('studio.toast.headlineAligned', { headline: cleaned }));
    },
    [resumeDoc, t, updateResumeDoc]
  );

  const handleAdoptMissingKeyword = (kw: string) => {
    const trimmedKw = kw.trim();
    if (!trimmedKw) return;
    const current = latestResumeDocRef.current;
    const isEnglish = current.locale === 'en-US';
    const keyword = trimmedKw.toLowerCase();

    if (isEnglish && current.enTranslation) {
      const alreadyExists = current.skills.some((group) => {
        const translated = current.enTranslation?.skills?.[group.id];
        const effectiveItems = translated?.items?.some((item) => item.trim())
          ? translated.items
          : group.items;
        return effectiveItems.some((item) => item.trim().toLowerCase() === keyword);
      });
      if (alreadyExists) return;

      const hadExistingGroups = current.skills.length > 0;
      const first = current.skills[0] ?? {
        id: createStableId('sk'),
        category: '核心技能',
        items: [],
      };
      const translated = current.enTranslation.skills?.[first.id];
      const existingFirstItems = translated?.items?.some((item) => item.trim())
        ? translated.items
        : first.items;
      // A new overlay group needs a Chinese structural row ID with empty items; adopted English title & keyword stay in enTranslation only.
      const baseDoc = hadExistingGroups ? current : { ...current, skills: [first] };
      const nextDoc = applyManualEnglishOverlayEdit(baseDoc, `skill:${first.id}`, (overlay) => ({
        ...overlay,
        skills: {
          ...overlay.skills,
          [first.id]: {
            category: hadExistingGroups ? translated?.category : 'Skills',
            items: [...existingFirstItems, trimmedKw],
          },
        },
      }));
      updateResumeDoc(nextDoc, false);
      toast.success(t('studio.toast.keywordAdded', { keyword: trimmedKw }));
      return;
    }

    const alreadyExists = current.skills.some((group) =>
      group.items.some((item) => item.trim().toLowerCase() === keyword)
    );
    if (alreadyExists) return;

    const first = current.skills[0] ?? {
      id: createStableId('sk'),
      category: isEnglish ? 'Skills' : '核心技能',
      items: [],
    };
    updateResumeDoc(
      {
        ...current,
        updatedAt: new Date().toISOString(),
        skills: [{ ...first, items: [...first.items, trimmedKw] }, ...current.skills.slice(1)],
      },
      false
    );
    toast.success(t('studio.toast.keywordAdded', { keyword: trimmedKw }));
  };

  const a4Scale = zoomPercent / 100;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_WORKBENCH_WIDTH_KEY, String(workbenchWidth));
    } catch {
      // ignore
    }
  }, [workbenchWidth]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setWorkbenchWidth((prev) => clampWorkbenchWidth(prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const getViewportPadding = useCallback(
    (el: HTMLElement): { horizontal?: number; vertical?: number } => {
      if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
        return {};
      }
      const style = window.getComputedStyle(el);
      const padL = parseFloat(style.paddingLeft) || 0;
      const padR = parseFloat(style.paddingRight) || 0;
      const padT = parseFloat(style.paddingTop) || 0;
      const padB = parseFloat(style.paddingBottom) || 0;
      return {
        horizontal: padL + padR > 0 ? padL + padR : undefined,
        vertical: padT + padB > 0 ? padT + padB : undefined,
      };
    },
    []
  );

  useEffect(() => {
    if (appRoute !== 'studio') return;
    const viewport = previewViewportRef.current;
    if (!viewport) return;

    const syncStage = () => {
      const width = viewport.clientWidth;
      const height = viewport.clientHeight;
      if (width > 0) {
        setPreviewStageWidth(width);
        if (isAutoFitZoom && previewMode === 'a4-paper') {
          const pad = getViewportPadding(viewport);
          setZoomPercent(
            computeAutoFitZoomPercent(width, height > 0 ? height : undefined, pad.horizontal, pad.vertical)
          );
        }
      }
    };

    syncStage();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => syncStage());
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [appRoute, getViewportPadding, isAutoFitZoom, mobilePane, previewMode, workbenchWidth]);

  const handleStartSplitResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = workbenchWidth;
      setIsResizingSplit(true);
      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        setWorkbenchWidth(clampWorkbenchWidth(startWidth + (ev.clientX - startX)));
      };
      const onUp = () => {
        setIsResizingSplit(false);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [workbenchWidth]
  );

  const handleFitPreviewToStage = useCallback(() => {
    setIsAutoFitZoom(true);
    const viewport = previewViewportRef.current;
    const width = viewport?.clientWidth || 0;
    const height = viewport?.clientHeight || 0;
    if (viewport && width > 0) {
      const pad = getViewportPadding(viewport);
      setZoomPercent(
        computeAutoFitZoomPercent(width, height > 0 ? height : undefined, pad.horizontal, pad.vertical)
      );
    }
  }, [getViewportPadding]);

  const handleResetCompactLevel = useCallback(() => {
    setJustConvergedOnePage(false);
    if (activePreviewTemplateId) {
      setPreviewLayoutPatch((prev) => ({ ...(prev ?? {}), compactLevel: 0 }));
      toast.info(t('studio.toast.compactResetTryOn'));
      return;
    }
    updateResumeDoc(
      {
        ...resumeDoc,
        updatedAt: new Date().toISOString(),
        layout: {
          ...resumeDoc.layout,
          compactLevel: 0,
        },
      },
      false
    );
    toast.info(t('studio.toast.compactReset'));
  }, [activePreviewTemplateId, resumeDoc, t, updateResumeDoc]);

  const handlePhysicalMetricsChange = useCallback(
    (next: PhysicalPageMetrics | null, versionKeyOverride?: string) => {
      const versionKey = versionKeyOverride ?? metricsVersionKeyRef.current;
      if (versionKeyOverride !== undefined && versionKeyOverride !== metricsVersionKeyRef.current) {
        return;
      }
      if (
        !next ||
        next.measured === false ||
        next.contentHeightPx <= 0 ||
        next.pageHeightPx <= 0 ||
        next.actualPageCount <= 0
      ) {
        const cached = cachedPhysicalMetricsRef.current.get(versionKey) ?? null;
        setPhysicalMetrics(cached);
        return;
      }
      const cache = cachedPhysicalMetricsRef.current;
      if (cache.size >= 30 && !cache.has(versionKey)) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey) cache.delete(oldestKey);
      }
      cache.set(versionKey, next);
      setPhysicalMetrics(next);
    },
    []
  );

  const commitImportedDocument = useCallback((params: PendingQuotaImport, doc: ResumeDocument, meta: ResumeDocMetaPatch) => {
    const preserveBackup = readRecoverableResumeSlots().some(({ source, doc: backup }) =>
      source === 'last_good' && backup.id !== doc.id
    );
    if (initialLoad.recoveredFromCorruption) {
      commitActiveResumeRecovery(initialLoad, { healPrimary: false });
    }
    const result = saveResumeDocumentById(doc.id, doc, meta, { lastGood: preserveBackup ? 'preserve' : 'required' });
    if (!result.ok) {
      toast.error(t('studio.toast.importStorageFailed'));
      return false;
    }
    deletedDocIdsRef.current.delete(doc.id);
    activeStorageRevisionRef.current = readActiveStorageRevision(doc.id);
    markActiveDocCommitted(doc);
    resetTransientDocState();
    setActivePresetId(params.presetId ?? 'custom-imported');
    setBaselineScore(params.baselineScore ?? null);
    if (params.source === 'studio-import' && params.baselineScore !== undefined) {
      const baselineSnap: StoredSnapshot = {
        id: createStableId('baseline'),
        label: `老简历基线 · ${params.label}`,
        savedAt: new Date().toISOString(),
        fingerprint: getResumeContentFingerprint(doc),
        overallScore: params.baselineScore,
        isBaseline: true,
        document: stripHeavyImportTextForSnapshot(normalizeResumeDocument(doc)),
      };
      setSnapshots((prev) => [
        baselineSnap,
        ...prev
          .filter((s) => !(s.isBaseline && s.document.id === doc.id))
          .slice(0, Math.max(0, capabilities.maxStoredSnapshots - 1)),
      ]);
    }
    dispatchDoc({ type: 'RESET', next: doc });
    if (params.handoffPreviewTemplateId) {
      const handoffTpl = getTemplateById(params.handoffPreviewTemplateId);
      if (
        handoffTpl.id === params.handoffPreviewTemplateId &&
        handoffTpl.tier === 'pro' &&
        !getEffectiveCapabilities(licenseStateRef.current).allowProTemplates
      ) {
        setPreviewTemplateId(handoffTpl.id);
        setPreviewAccentColor(params.handoffPreviewAccentColor || handoffTpl.defaultAccent);
        setPreviewLayoutPatch(
          !hasCustomSectionOrder(doc)
            ? { sectionOrder: handoffTpl.recommendedSectionOrder }
            : null
        );
        setPreviewMode('a4-paper');
      }
    }
    setEditorSection('experience');
    setLeftTab(params.source === 'studio-import' ? 'clinic' : 'editor');
    setMobilePane('workbench');
    navigateToRoute('studio');
    toast.success(params.successMessage);
    return true;
  }, [capabilities.maxStoredSnapshots, initialLoad, markActiveDocCommitted, resetTransientDocState, t]);

  const requestDocumentImport = useCallback(
    (params: PendingQuotaImport) => {
      const currentIndex = listResumeDocuments();
      const maxDocs = getEffectiveCapabilities(licenseStateRef.current).maxManagedDocuments;
      const originals = unindexedRecoveryDrafts(currentIndex);
      const occupiedIds = new Set([...currentIndex, ...originals, latestResumeDocRef.current].map(({ id }) => id.trim()));
      let importId = params.doc.id.trim();
      while (!importId || occupiedIds.has(importId)) importId = createStableId('resume-import');
      if (importId !== params.doc.id) params = { ...params, doc: { ...params.doc, id: importId } };
      if (originals.length > 0 && currentIndex.length + originals.length > maxDocs) {
        setDocIndex(currentIndex);
        setQuotaReplaceTargetId('');
        setPendingQuotaImport({ ...params, protectsUnindexedDraft: true });
        return;
      }

      let existingDocs = currentIndex;
      for (const original of originals) {
        const isActive = activeStorageRevisionRef.current?.docId === original.id;
        const conflict = isActive && getActiveSaveConflict();
        if (conflict) {
          reportStorageWriteResult(conflict);
          return;
        }
        const master = existingDocs.find((d) => d.role === 'master');
        const archiveRes = saveResumeDocumentById(original.id, original, {
          role: master ? 'tailored' : 'master',
          parentId: master?.id,
        });
        existingDocs = listResumeDocuments();
        setDocIndex(existingDocs);
        if (!archiveRes.ok || !existingDocs.some(({ id }) => id === original.id) ||
            JSON.stringify(loadResumeDocumentById(original.id)) !== JSON.stringify(original)) {
          toast.error(t('studio.toast.importArchiveFailed'));
          return;
        }
        if (isActive) activeStorageRevisionRef.current = readActiveStorageRevision(original.id);
        setHasStoredLocalData(true);
      }

      if (existingDocs.length >= maxDocs) {
        const activeInIndex = currentIndex.find((d) => d.id === latestResumeDocRef.current.id);
        const defaultTarget =
          activeInIndex ??
          currentIndex.find((d) => d.role === 'tailored') ??
          currentIndex[currentIndex.length - 1];
        setDocIndex(existingDocs);
        setQuotaReplaceTargetId(defaultTarget?.id ?? '');
        setPendingQuotaImport(params);
        return;
      }

      const flushRes = flushPendingActiveSave();
      if (flushRes && !flushRes.ok) return;
      const parentMaster = existingDocs.find((d) => d.role === 'master');
      commitImportedDocument(params, params.doc, {
        role: parentMaster ? 'tailored' : 'master',
        parentId: parentMaster?.id,
        title: params.doc.title,
        targetJobTitle: params.doc.targetRole || undefined,
      });
    },
    [commitImportedDocument, flushPendingActiveSave, getActiveSaveConflict, reportStorageWriteResult, t]
  );

  const handleResolveQuotaKeepExisting = useCallback(() => {
    const original = pendingQuotaImport?.protectsUnindexedDraft && unindexedRecoveryDrafts(listResumeDocuments())[0];
    if (original && original.id !== latestResumeDocRef.current.id) {
      const flushRes = flushPendingActiveSave();
      if (flushRes && !flushRes.ok) return;
      if (!commitActiveDocNow(original, { lastGood: 'preserve' }, { silentErrorToast: true }).ok) {
        toast.error(t('studio.toast.openLocalDraftFailed'));
        return;
      }
      resetTransientDocState();
      setActivePresetId('custom-imported');
      setBaselineScore(null);
      dispatchDoc({ type: 'RESET', next: original });
    }
    setPendingQuotaImport(null);
    setQuotaReplaceTargetId('');
    navigateToRoute('studio');
  }, [commitActiveDocNow, flushPendingActiveSave, pendingQuotaImport, resetTransientDocState, t]);

  const handleResolveQuotaReplaceCurrent = useCallback(() => {
    if (!pendingQuotaImport || !quotaReplaceTargetId) return;
    const pending = pendingQuotaImport;
    const currentDocs = listResumeDocuments();
    if (unindexedRecoveryDrafts(currentDocs).length > 0) {
      setPendingQuotaImport({ ...pending, protectsUnindexedDraft: true });
      return;
    }
    const flushRes = flushPendingActiveSave();
    if (flushRes && !flushRes.ok) {
      return;
    }

    const existingMeta = currentDocs.find((d) => d.id === quotaReplaceTargetId);
    if (!existingMeta) {
      toast.error(t('studio.toast.quotaReplaceNotFound'));
      return;
    }

    const replacedDoc: ResumeDocument = normalizeResumeDocument({
      ...pending.doc,
      id: existingMeta.id,
      updatedAt: new Date().toISOString(),
    });
    const committed = commitImportedDocument(pending, replacedDoc, {
      role: existingMeta.role,
      parentId: existingMeta.parentId,
      title: replacedDoc.title,
      targetJobTitle: replacedDoc.targetRole || undefined,
    });
    if (committed) {
      setPendingQuotaImport(null);
      setQuotaReplaceTargetId('');
    }
  }, [commitImportedDocument, flushPendingActiveSave, pendingQuotaImport, quotaReplaceTargetId, t]);

  const handleResolveQuotaUpgrade = useCallback(() => {
    const pending = pendingQuotaImport;
    const targetId = quotaReplaceTargetId;
    setPendingQuotaImport(null);
    setQuotaReplaceTargetId('');
    navigateToRoute('studio');
    openEditionModal(
      {
        trigger: 'doc-quota',
        resumeDocId: latestResumeDocRef.current.id,
        resumeAction: 'derive-jd',
      },
      pending
        ? {
            continuation: {
              kind: 'quota-import',
              pendingImport: pending,
              replaceTargetId: targetId,
            },
          }
        : undefined
    );
  }, [openEditionModal, pendingQuotaImport, quotaReplaceTargetId]);

  const handleEnterStudioFromLanding = useCallback(
    (options?: { sampleId?: string; templateId?: string; accentColor?: string }) => {
      if (options?.templateId) {
        const tpl = getTemplateById(options.templateId);
        if (tpl.tier === 'pro' && !capabilities.allowProTemplates) {
          const current = latestResumeDocRef.current;
          setPreviewTemplateId(tpl.id);
          setPreviewAccentColor(options.accentColor || tpl.defaultAccent);
          setPreviewLayoutPatch(
            !hasCustomSectionOrder(current)
              ? { sectionOrder: tpl.recommendedSectionOrder }
              : null
          );
          setPreviewMode('a4-paper');
          navigateToRoute('studio');
          return;
        }
        const current = latestResumeDocRef.current;
        const nextAccent = options.accentColor || tpl.defaultAccent;
        const layoutChanged =
          current.layout.templateId !== tpl.id ||
          current.layout.accentColor.toUpperCase() !== nextAccent.toUpperCase();
        setPreviewTemplateId(null);
        setPreviewAccentColor(null);
        setPreviewLayoutPatch(null);
        if (layoutChanged) {
          updateResumeDoc(
            {
              ...current,
              updatedAt: new Date().toISOString(),
              layout: {
                ...current.layout,
                templateId: tpl.id,
                accentColor: nextAccent,
              },
            },
            false
          );
        }
        navigateToRoute('studio');
        return;
      }

      if (options?.sampleId) {
        const preset = SAMPLE_PRESETS.find((p) => p.id === options.sampleId);
        if (preset) {
          const tpl = getTemplateById(preset.recommendedTemplate);
          const allowedTemplateId =
            tpl.tier === 'pro' && !capabilities.allowProTemplates ? 'ats-standard' : tpl.id;
          const nextDoc: ResumeDocument = normalizeResumeDocument({
            ...structuredClone(preset.document),
            id: createStableId('sample'),
            updatedAt: new Date().toISOString(),
            layout: {
              ...preset.document.layout,
              templateId: allowedTemplateId,
            },
          });

          const sampleKey = `studio.sample.${preset.id}`;
          const translatedSample = t(sampleKey);
          const sampleLabel = translatedSample !== sampleKey ? translatedSample : preset.label;
          requestDocumentImport({
            source: 'landing-sample',
            doc: nextDoc,
            label: sampleLabel,
            presetId: preset.id,
            successMessage: t('studio.toast.sampleLoadedAsDoc', { label: sampleLabel }),
          });
          return;
        }
      }
      navigateToRoute('studio');
    },
    [capabilities.allowProTemplates, requestDocumentImport, t, updateResumeDoc]
  );

  const handleImportFromStandaloneAts = useCallback(
    (payload: {
      resume: ResumeDocument;
      jdText?: string;
      previewTemplateId?: string;
      previewAccentColor?: string;
    }) => {
      const requestedPreviewId = payload.previewTemplateId || undefined;
      const requestedTpl = requestedPreviewId ? getTemplateById(requestedPreviewId) : null;
      const isRequestedPro = Boolean(requestedTpl && requestedTpl.id === requestedPreviewId && requestedTpl.tier === 'pro');
      const allowProNow = getEffectiveCapabilities(licenseStateRef.current).allowProTemplates;

      const baseTpl = getTemplateById(payload.resume.layout.templateId);
      const safeTplId =
        allowProNow && requestedTpl && requestedTpl.id === requestedPreviewId
          ? requestedTpl.id
          : baseTpl.tier === 'pro' && !allowProNow
            ? 'ats-standard'
            : baseTpl.id;
      const safeAccent =
        allowProNow && requestedTpl && requestedTpl.id === requestedPreviewId
          ? payload.previewAccentColor || requestedTpl.defaultAccent
          : payload.resume.layout.accentColor;

      const mergedJd = payload.jdText?.trim() || payload.resume.targetJd || '';
      const finalDoc: ResumeDocument = normalizeResumeDocument({
        ...structuredClone(payload.resume),
        id: createStableId('ats-import'),
        targetJd: mergedJd,
        updatedAt: new Date().toISOString(),
        layout: {
          ...payload.resume.layout,
          templateId: safeTplId,
          accentColor: safeAccent,
        },
      });
      const initialAudit = auditResumeDocument(finalDoc);
      requestDocumentImport({
        source: 'ats-import',
        doc: finalDoc,
        label: finalDoc.title || finalDoc.basics.fullName || 'ATS 导入简历',
        presetId: 'custom-imported',
        baselineScore: initialAudit.overallScore,
        handoffPreviewTemplateId: !allowProNow && isRequestedPro ? requestedTpl!.id : undefined,
        handoffPreviewAccentColor:
          !allowProNow && isRequestedPro
            ? payload.previewAccentColor || requestedTpl!.defaultAccent
            : undefined,
        successMessage: mergedJd
          ? t('studio.toast.atsImportedWithJd', { score: initialAudit.overallScore })
          : t('studio.toast.atsImported', { score: initialAudit.overallScore }),
      });
    },
    [requestDocumentImport, t]
  );

  const handleCreateTailoredFromBatchQueue = useCallback(
    (
      tailoredDoc: ResumeDocument,
      meta: {
        company: string;
        roleTitle: string;
        jdText: string;
        recommendedPreviewTemplateId?: string;
      }
    ): CreateTailoredDocResult => {
      const currentDocs = listResumeDocuments();
      const liveCapabilities = getEffectiveCapabilities(licenseStateRef.current);
      const sourceMaster = masterDocument || latestResumeDocRef.current;
      const recommendedTplId = meta.recommendedPreviewTemplateId || tailoredDoc.layout.templateId;
      const recommendedTpl = getTemplateById(recommendedTplId);
      const mustPreviewPro = recommendedTpl.tier === 'pro' && !liveCapabilities.allowProTemplates;

      // P0-04: Never overwrite an existing same-lineage tailored document when queue link persistence failed
      const existingMeta = currentDocs.find((d) => d.id === tailoredDoc.id);
      const existingStored = existingMeta ? loadResumeDocumentById(tailoredDoc.id) : null;
      if (
        existingMeta &&
        existingStored &&
        existingMeta.role === 'tailored' &&
        (!existingMeta.parentId || existingMeta.parentId === sourceMaster.id)
      ) {
        if (mustPreviewPro && !derivedPreviewTemplateMapRef.current.has(existingMeta.id)) {
          derivedPreviewTemplateMapRef.current.set(existingMeta.id, recommendedTpl.id);
        }
        return { docId: existingMeta.id, created: false };
      }

      const quota = checkCanCreateNewDocument(liveCapabilities.maxManagedDocuments, {
        openModal: false,
      });
      if (!quota.allowed) {
        return null;
      }

      const preDeriveSaveRes = commitActiveDocNow(latestResumeDocRef.current);
      if (!preDeriveSaveRes.ok && preDeriveSaveRes.error === 'CONFLICT') return null;
      const occupiedIds = new Set(quota.liveIndex.map((d) => d.id));
      let targetId = tailoredDoc.id.trim();
      while (!targetId || occupiedIds.has(targetId)) {
        targetId = createStableId('tailored');
      }

      const baseTpl = getTemplateById(tailoredDoc.layout.templateId);
      const safeTplId =
        baseTpl.tier === 'pro' && !liveCapabilities.allowProTemplates ? 'ats-standard' : baseTpl.id;
      const finalDoc: ResumeDocument = normalizeResumeDocument({
        ...tailoredDoc,
        id: targetId,
        targetRole: meta.roleTitle.trim() || tailoredDoc.targetRole,
        targetJd: meta.jdText.trim() || tailoredDoc.targetJd,
        updatedAt: new Date().toISOString(),
        layout: {
          ...tailoredDoc.layout,
          templateId: safeTplId,
        },
      });
      const saveRes = saveResumeDocumentById(finalDoc.id, finalDoc, {
        role: 'tailored',
        parentId: sourceMaster.id,
        title: finalDoc.title,
        targetJobTitle: finalDoc.targetRole || undefined,
      });
      if (!saveRes.ok) {
        toast.error(t('studio.toast.deriveTailoredSaveFailed'));
        return null;
      }
      if (mustPreviewPro) {
        derivedPreviewTemplateMapRef.current.set(finalDoc.id, recommendedTpl.id);
      }
      setHasStoredLocalData(true);
      setDocIndex(listResumeDocuments());
      cloneAvatarForDerivedDoc(sourceMaster.id, finalDoc);
      return { docId: finalDoc.id, created: true };
    },
    [checkCanCreateNewDocument, cloneAvatarForDerivedDoc, commitActiveDocNow, masterDocument, t]
  );

  const executeDocxExport = useCallback(
    (options?: { forceFreeFallback?: boolean; overrideRedacted?: boolean; overrideDoc?: ResumeDocument }) => {
      setExportMenuOpen(false);
      const sourceDoc = options?.overrideDoc ?? latestResumeDocRef.current;
      const allowProNow = getEffectiveCapabilities(licenseStateRef.current).allowProTemplates;
      const savedTpl = getTemplateById(sourceDoc.layout.templateId);
      const mustFallbackFree =
        options?.forceFreeFallback === true || (savedTpl.tier === 'pro' && !allowProNow);
      const fallbackTpl = getTemplateById(exportTemplateId);
      const targetDoc: ResumeDocument = mustFallbackFree
        ? {
            ...sourceDoc,
            layout: {
              ...sourceDoc.layout,
              templateId: exportTemplateId,
              accentColor: resolveFreeExportAccentColor(sourceDoc, fallbackTpl),
            },
          }
        : sourceDoc;
      if (mustFallbackFree) {
        toast.info(t('studio.toast.docxFreeFallback', { name: fallbackTpl.name }));
      }
      const isMasked = options?.overrideRedacted ?? privacyMask;
      const targetPolicy = resolveDocumentPolicy(targetDoc);
      const allowExportAvatar = targetPolicy.showAvatar;
      const docxTargetDoc: ResumeDocument = allowExportAvatar
        ? targetDoc
        : {
            ...targetDoc,
            layout: {
              ...targetDoc.layout,
              showAvatar: false,
            },
          };
      const resolveAvatarDataUrl = async (): Promise<string | null> => {
        if (isMasked || !allowExportAvatar) return null;
        if (!docxTargetDoc.basics.hasAvatar || docxTargetDoc.layout.showAvatar === false) {
          return null;
        }
        const stored = await loadAvatarBlob(docxTargetDoc.id);
        if (typeof stored === 'string' && stored.startsWith('data:')) return stored;
        if (stored instanceof Blob) {
          return await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(stored);
          });
        }
        return null;
      };
      void resolveAvatarDataUrl()
        .then((avatarDataUrl) =>
          exportToDocxBlob(docxTargetDoc, {
            avatarDataUrl,
            privacyMask: isMasked,
            showAvatar: allowExportAvatar,
          })
        )
        .then((blob) => {
          const baseName = buildSafeExportBasename(docxTargetDoc, isMasked);
          triggerBrowserDownload(`${baseName}.docx`, blob);
          toast.success(
            isMasked ? t('studio.toast.docxExportedMasked') : t('studio.toast.docxExported')
          );
          triggerPeakEndCard();
        })
        .catch(() => {
          toast.error(t('studio.toast.docxExportFailed'));
        });
    },
    [exportTemplateId, privacyMask, t, triggerPeakEndCard]
  );

  const handleExportDocx = useCallback(() => {
    setExportMenuOpen(false);
    const allowProNow = getEffectiveCapabilities(licenseStateRef.current).allowProTemplates;
    if (!allowProNow && (Boolean(activePreviewTemplateId) || isSavedTemplateProLocked)) {
      setProExportDecisionFormat('docx');
      return;
    }
    executeDocxExport();
  }, [activePreviewTemplateId, executeDocxExport, isSavedTemplateProLocked]);

  const syncPaginationBeforePrint = useCallback(
    (overrides?: {
      layoutOverride?: TemplateLayoutCssInput;
      templateIdOverride?: string;
      accentOverride?: string | null;
      expectedDocId?: string;
      expectedTemplateId?: string;
      expectedSheetEl?: HTMLElement | null;
      preferConvergeHandle?: boolean;
    }) => {
      const sheetEl = sheetRef.current;
      if (!sheetEl || !sheetEl.isConnected) return;

      const liveDocId = sheetEl.dataset.docId;
      const liveTemplateId = sheetEl.dataset.templateId;
      const activeDocId = latestResumeDocRef.current.id;
      const activeTemplateId = effectiveDisplayTemplateIdRef.current;

      // 实时画布必须与当前激活文档及模板一致，避免跨帧切换后误写旧模板 CSS 变量或错报指标
      if (
        (liveDocId && liveDocId !== activeDocId) ||
        (liveTemplateId && liveTemplateId !== activeTemplateId)
      ) {
        return;
      }
      if (overrides?.expectedSheetEl && sheetEl !== overrides.expectedSheetEl) {
        return;
      }
      if (
        overrides?.expectedDocId !== undefined &&
        (liveDocId !== overrides.expectedDocId || activeDocId !== overrides.expectedDocId)
      ) {
        return;
      }
      if (
        overrides?.expectedTemplateId !== undefined &&
        (liveTemplateId !== overrides.expectedTemplateId ||
          activeTemplateId !== overrides.expectedTemplateId)
      ) {
        return;
      }

      const verifiedVersionKey = metricsVersionKeyRef.current;

      const { pageHeightPx, scale, hasRealDomLayout } = measureSheetPageGeometry(sheetEl, {
        fallbackScale: a4Scale,
      });
      // Do not run pagination or wipe offsets when the sheet is display:none (e.g. mobile edit pane);
      // printResumeInIsolatedIframe lays out and converges the clone at full 210mm width.
      if (!hasRealDomLayout) {
        return;
      }

      const expectedCompactAttr =
        overrides?.layoutOverride !== undefined
          ? String(Math.round(overrides.layoutOverride.compactLevel ?? 0))
          : null;
      const canUseConvergeHandle =
        Boolean(sheetConvergeRef.current) &&
        (!overrides ||
          (overrides.preferConvergeHandle &&
            (expectedCompactAttr === null || sheetEl.dataset.compactLevel === expectedCompactAttr)));

      if (canUseConvergeHandle && sheetConvergeRef.current) {
        const nextMetrics = sheetConvergeRef.current();
        if (nextMetrics && verifiedVersionKey === metricsVersionKeyRef.current) {
          handlePhysicalMetricsChange(nextMetrics, verifiedVersionKey);
          return nextMetrics;
        }
        return;
      }

      const activeDoc = latestResumeDocRef.current;
      const targetTemplateId =
        overrides?.templateIdOverride ||
        liveTemplateId ||
        activeTemplateId;
      const targetManifest = resolveEffectivePrintManifest(targetTemplateId, activeDoc);
      const rawTargetLayout = overrides?.layoutOverride ?? effectiveRenderDoc.layout;
      const targetLayout = resolveEffectivePrintLayout(rawTargetLayout, activeDoc);
      const targetAccent =
        overrides?.accentOverride !== undefined ? overrides.accentOverride : effectiveDisplayAccent;

      const converged = convergeSheetElasticAndPagination(
        sheetEl,
        { manifest: targetManifest, layout: targetLayout, accentColor: targetAccent },
        { pageHeightPx, scale, hasRealDomLayout: true }
      );
      if (verifiedVersionKey === metricsVersionKeyRef.current) {
        handlePhysicalMetricsChange(converged.metrics, verifiedVersionKey);
        return converged.metrics;
      }
    },
    [
      a4Scale,
      effectiveDisplayAccent,
      effectiveRenderDoc.layout,
      handlePhysicalMetricsChange,
    ]
  );

  const handleAutoFitOnePage = useCallback(() => {
    if (pdfExportInFlightRef.current) return;
    const guardDoc = latestResumeDocRef.current;
    const guardPolicy = resolveDocumentPolicy(guardDoc);
    const guardUnlimitedCv =
      guardPolicy.track.id === 'academic-clinical-cv' ||
      guardDoc.targetProfile?.preferredPageLimit === 'unlimited-cv' ||
      guardDoc.layout.preferredPageLimit === 'unlimited-cv';
    if (guardPolicy.track.allowOnePageFitter === false || guardUnlimitedCv) {
      toast.info(
        guardUnlimitedCv
          ? uiLocale === 'en-US'
            ? 'Academic/Clinical multi-page CV mode active — forced 1-page compression is disabled'
            : '当前为学术/临床长 CV 多页模式，已关闭强制压一页'
          : uiLocale === 'en-US'
            ? 'Forced 1-page compression is disabled for the current submission track'
            : '当前投递轨已关闭强制压一页'
      );
      return;
    }
    if (!sheetRef.current) {
      toast.info(t('studio.toast.onePageNeedSheetView'));
      return;
    }

    if (autoFitRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(autoFitRafRef.current);
      autoFitRafRef.current = null;
    }

    // The fitter probes the live DOM and needs the latest text before measuring.
    flushSync(() => setIsOnePageFitting(true));
    const sheetEl = sheetRef.current;
    if (!sheetEl) {
      setIsOnePageFitting(false);
      return;
    }
    const liveDoc = latestResumeDocRef.current;
    const activeTpl = getTemplateById(activePreviewTemplateId || liveDoc.layout.templateId);
    const manifest = resolveEffectivePrintManifest(activeTpl.id, liveDoc);
    const baseLayout = activePreviewTemplateId && previewLayoutPatch
      ? { ...liveDoc.layout, ...previewLayoutPatch }
      : liveDoc.layout;
    const accentOverride = activePreviewTemplateId
      ? previewAccentColor || previewLayoutPatch?.accentColor || activeTpl.defaultAccent
      : liveDoc.layout.accentColor;
    const pageHeightPx =
      physicalMetrics?.pageHeightPx && physicalMetrics.pageHeightPx > 0
        ? physicalMetrics.pageHeightPx
        : A4_HEIGHT_MM * DEFAULT_PX_PER_MM;

    // 求解前保存内联样式，避免压缩级别未变化未触发重渲染时残留临时样式
    const initialVars = buildTemplateCssVars(manifest, baseLayout, accentOverride);
    const savedInlineVars = new Map<string, string>();
    for (const prop of Object.keys(initialVars)) {
      savedInlineVars.set(prop, sheetEl.style.getPropertyValue(prop));
    }

    const applyLevel = (level: number) => {
      const nextLayout = { ...baseLayout, compactLevel: level };
      const vars = buildTemplateCssVars(manifest, nextLayout, accentOverride);
      for (const [prop, val] of Object.entries(vars)) {
        if (!savedInlineVars.has(prop)) {
          savedInlineVars.set(prop, sheetEl.style.getPropertyValue(prop));
        }
        sheetEl.style.setProperty(prop, val);
      }
    };

    let res: ReturnType<typeof fitSheetToOnePageDom>;
    try {
      res = fitSheetToOnePageDom(sheetEl, pageHeightPx, applyLevel, {
        scale: a4Scale,
        currentCompactLevel: baseLayout.compactLevel ?? 0,
      });
    } catch (error) {
      setIsOnePageFitting(false);
      throw error;
    } finally {
      for (const [prop, prevVal] of savedInlineVars.entries()) {
        if (prevVal) {
          sheetEl.style.setProperty(prop, prevVal);
        } else {
          sheetEl.style.removeProperty(prop);
        }
      }
    }

    if (res.unmeasured) {
      setIsOnePageFitting(false);
      setJustConvergedOnePage(false);
      toast.info(t('studio.toast.onePageUnmeasured'));
      return;
    }

    // 下一帧重跑全量收敛与物理分页并刷新度量，执行前严格核验画布、文档与模板身份防跨帧样式污染
    const expectedDocId = sheetEl.dataset.docId || liveDoc.id;
    const expectedTemplateId = sheetEl.dataset.templateId || activeTpl.id;
    const expectedSheetEl = sheetEl;
    const changesCompactLevel = res.fitted && res.compactLevel !== (baseLayout.compactLevel ?? 0);
    const nextSyncedLayout: TemplateLayoutCssInput = {
      ...baseLayout,
      compactLevel: changesCompactLevel ? res.compactLevel : baseLayout.compactLevel,
    };
    const syncOptions = {
      layoutOverride: nextSyncedLayout,
      templateIdOverride: expectedTemplateId,
      accentOverride,
      expectedDocId,
      expectedTemplateId,
      expectedSheetEl,
      preferConvergeHandle: true,
    };
    const showOverflowGuidance = (overflowMm: number) => {
      setJustConvergedOnePage(false);
      toast.info(t('studio.toast.onePageReadabilityFloor', { mm: Math.round(overflowMm) }), {
        id: 'studio-one-page-overflow',
        actions: [{
          label: t('studio.clinic.openProseTightening'),
          onClick: () => {
            setLeftTab('clinic');
            setMobilePane('workbench');
            setOpenProseTightening(true);
          },
        }],
      });
    };
    if (!res.fitted) {
      showOverflowGuidance(res.remainingOverflowPx / (physicalMetrics?.pxPerMm || DEFAULT_PX_PER_MM));
    }

    const isCurrentFit = () => {
      const current = latestResumeDocRef.current;
      return current.id === expectedDocId && current.id === liveDoc.id && current.layout === liveDoc.layout &&
        sheetRef.current === expectedSheetEl && effectiveDisplayTemplateIdRef.current === expectedTemplateId &&
        previewLayoutPatchRef.current === previewLayoutPatch && previewAccentColorRef.current === previewAccentColor;
    };
    const syncAndReportFit = () => {
      let metrics: PhysicalPageMetrics | undefined;
      try {
        if (!isCurrentFit()) return;
        metrics = syncPaginationBeforePrint(syncOptions);
      } finally {
        setIsOnePageFitting(false);
      }
      if (!res.fitted || !isCurrentFit()) return;
      if (!metrics || metrics.measured === false || metrics.actualPageCount !== 1 || metrics.overflowMm > 0.1) {
        if (changesCompactLevel) syncPaginationBeforePrint({ ...syncOptions, layoutOverride: baseLayout, preferConvergeHandle: false });
        if (metrics && metrics.measured !== false) showOverflowGuidance(metrics.overflowMm);
        else {
          setJustConvergedOnePage(false);
          toast.info(t('studio.toast.onePageUnmeasured'));
        }
        return;
      }
      if (changesCompactLevel) {
        if (activePreviewTemplateId) {
          // Keep Pro try-on compaction sandboxed so the saved document stays untouched.
          setPreviewLayoutPatch((prev) => ({ ...(prev ?? {}), compactLevel: res.compactLevel }));
        } else {
          updateResumeDoc((current) => current.id !== liveDoc.id || current.layout !== liveDoc.layout ? current : {
            ...current,
            updatedAt: new Date().toISOString(),
            layout: { ...current.layout, compactLevel: res.compactLevel },
          }, false);
        }
      }
      if (res.compactLevel === 0) {
        toast.info(t('studio.toast.onePageAlreadyFits'));
        return;
      }
      setJustConvergedOnePage(true);
      if (onePageConvergeTimerRef.current !== null) clearTimeout(onePageConvergeTimerRef.current);
      onePageConvergeTimerRef.current = setTimeout(() => {
        onePageConvergeTimerRef.current = null;
        setJustConvergedOnePage(false);
      }, 3000);
      toast.success(t('studio.toast.onePageFitted', { level: res.compactLevel }));
    };
    if (typeof requestAnimationFrame === 'function') {
      autoFitRafRef.current = requestAnimationFrame(() => {
        autoFitRafRef.current = null;
        syncAndReportFit();
      });
    } else {
      syncAndReportFit();
    }
  }, [
    a4Scale,
    activePreviewTemplateId,
    physicalMetrics,
    previewAccentColor,
    previewLayoutPatch,
    syncPaginationBeforePrint,
    t,
    uiLocale,
    updateResumeDoc,
  ]);
  const autoFitOnePageRef = useRef(handleAutoFitOnePage);
  autoFitOnePageRef.current = handleAutoFitOnePage;
  const fitOnePageFromCanvas = useCallback(() => autoFitOnePageRef.current(), []);

  const handleExportSourceJson = useCallback(() => {
    const doc = normalizeResumeDocument(latestResumeDocRef.current);
    triggerBrowserDownload(
      `${doc.basics.fullName || 'resume'}.resumemaker.json`,
      JSON.stringify(doc, null, 2),
      'application/json;charset=utf-8'
    );
    setExportMenuOpen(false);
    toast.success(t('studio.toast.exportedSourceJson'));
  }, [t]);

  const handleExportJsonResume = useCallback(() => {
    triggerBrowserDownload(
      `${resumeDoc.basics.fullName || 'resume'}.jsonresume.json`,
      JSON.stringify(exportToJsonResume(resumeDoc), null, 2),
      'application/json;charset=utf-8'
    );
    setExportMenuOpen(false);
    toast.success(t('studio.toast.exportedJsonResume'));
  }, [resumeDoc, t]);

  const handleExportMarkdown = useCallback(() => {
    triggerBrowserDownload(
      `${resumeDoc.basics.fullName || 'resume'}.md`,
      exportToMarkdown(resumeDoc),
      'text/markdown;charset=utf-8'
    );
    setExportMenuOpen(false);
    toast.success(t('studio.toast.exportedMarkdown'));
  }, [resumeDoc, t]);

  const handleOpenQuickApply = useCallback(() => {
    setExportMenuOpen(false);
    setIsQuickApplyOpen(true);
  }, []);

  const openImportModalFromElement = useCallback((triggerEl?: HTMLElement | null) => {
    const activeEl =
      triggerEl ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null) ??
      importTriggerRef.current;
    importReturnFocusElRef.current = activeEl;
    setIsImportModalOpen(true);
  }, []);

  const executePdfExport = useCallback(
    (options?: {
      allowFreeFallback?: boolean;
      overrideDoc?: ResumeDocument;
      overrideTemplateId?: string;
      waitForTemplateSync?: boolean;
      redactedOverride?: boolean;
    }) => {
      if (pdfExportInFlightRef.current) {
        toast.info(t('studio.export.pdfInProgress'));
        return;
      }

      pdfExportInFlightRef.current = true;

      const targetDoc = options?.overrideDoc ?? latestResumeDocRef.current;
      const allowProNow = getEffectiveCapabilities(licenseStateRef.current).allowProTemplates;
      const frozenDocId = targetDoc.id;
      const frozenRedacted = options?.redactedOverride ?? privacyMask;
      const needsRedactionSync = frozenRedacted !== effectivePrintPrivacyMask;
      const frozenNeedsFreeFallback =
        !allowProNow &&
        (options?.allowFreeFallback === true ||
          isSavedTemplateProLocked ||
          Boolean(activePreviewTemplateId));
      const frozenTargetTemplateId = frozenNeedsFreeFallback
        ? exportTemplateId
        : options?.overrideTemplateId || targetDoc.layout.templateId;
      const frozenTargetTemplate = getTemplateById(frozenTargetTemplateId);
      const frozenTargetManifest = resolveEffectivePrintManifest(
        frozenTargetTemplate.id,
        targetDoc
      );
      const rawFrozenExportLayout: ResumeDocument['layout'] =
        !frozenNeedsFreeFallback && !options?.overrideDoc && activePreviewTemplateId && previewLayoutPatch
          ? { ...targetDoc.layout, ...previewLayoutPatch }
          : targetDoc.layout;
      const frozenExportLayout = resolveEffectivePrintLayout(rawFrozenExportLayout, targetDoc);
      const frozenExportAccent = frozenNeedsFreeFallback
        ? freeExportAccentColor
        : !options?.overrideDoc && activePreviewTemplateId
          ? previewAccentColor || previewLayoutPatch?.accentColor || frozenTargetTemplate.defaultAccent
          : targetDoc.layout.accentColor || frozenTargetTemplate.defaultAccent;
      const needsViewSwitch = previewMode !== 'a4-paper';

      // The print channel clones this sheet. Commit the frozen document and privacy state before it reads the DOM.
      flushSync(() => {
        setIsPdfExporting(true);
        setPrintPrivacyOverride(frozenRedacted);
        setPrintDocumentOverride({
          document: frozenExportLayout === targetDoc.layout ? targetDoc : { ...targetDoc, layout: frozenExportLayout },
          templateId: frozenTargetTemplateId,
        });
        if (frozenNeedsFreeFallback) setExportFallbackTemplateId(frozenTargetTemplateId);
        if (needsViewSwitch) setPreviewMode('a4-paper');
      });
      if (frozenNeedsFreeFallback) {
        toast.info(t('studio.toast.pdfFreeFallback', { name: frozenTargetTemplate.name }));
      }

      const waitFrames = (frames: number) =>
        new Promise<void>((resolve) => {
          const tick = (remaining: number) => {
            if (remaining <= 0) {
              resolve();
              return;
            }
            if (typeof requestAnimationFrame === 'function') {
              requestAnimationFrame(() => tick(remaining - 1));
            } else {
              setTimeout(() => tick(remaining - 1), 0);
            }
          };
          tick(frames);
        });

      void (async () => {
        try {
          if (
            needsViewSwitch ||
            frozenNeedsFreeFallback ||
            options?.waitForTemplateSync ||
            needsRedactionSync ||
            options?.redactedOverride !== undefined
          ) {
            await waitFrames(2);
          }

          // Verify the rendered A4 sheet and active document still match the frozen export target (including privacy mask) before cloning
          const expectedPrivacyAttr = frozenRedacted ? 'true' : 'false';
          const isTargetSheetValid = (sheet: HTMLElement | null): sheet is HTMLElement => {
            const allowProAtPrint = getEffectiveCapabilities(
              licenseStateRef.current
            ).allowProTemplates;
            return Boolean(
              sheet &&
                latestResumeDocRef.current.id === frozenDocId &&
                sheet.dataset.docId === frozenDocId &&
                sheet.dataset.templateId === frozenTargetTemplateId &&
                sheet.dataset.privacyMask === expectedPrivacyAttr &&
                (allowProAtPrint || frozenTargetTemplate.tier !== 'pro')
            );
          };

          const liveSheet = sheetRef.current;
          if (!isTargetSheetValid(liveSheet)) {
            toast.info(t('studio.export.pdfAbortedMismatch'));
            return;
          }

          const safeBase = buildSafeExportBasename(targetDoc, frozenRedacted);
          const safeTitle = `${safeBase}-${frozenTargetTemplate.name}`;
          let abortedForMismatch = false;
          const result = await printResumeInIsolatedIframe({
            documentTitle: safeTitle,
            sheetElement: liveSheet,
            resolveSheetElement: () => sheetRef.current,
            expectedDocId: frozenDocId,
            expectedTemplateId: frozenTargetTemplateId,
            expectedPrivacyMask: frozenRedacted,
            inkSafePrint,
            beforeClone: () => {
              const allowProAtPrint = getEffectiveCapabilities(
                licenseStateRef.current
              ).allowProTemplates;
              if (!allowProAtPrint && frozenTargetTemplate.tier === 'pro') {
                abortedForMismatch = true;
                return false;
              }
              const currentSheet = sheetRef.current;
              if (isTargetSheetValid(currentSheet)) {
                syncPaginationBeforePrint({
                  expectedDocId: frozenDocId,
                  expectedTemplateId: frozenTargetTemplateId,
                  preferConvergeHandle: true,
                });
              }
              return true;
            },
            rebalanceClonedSheet: (adoptedSheet) => {
              const { pageHeightPx, scale, hasRealDomLayout } = measureSheetPageGeometry(
                adoptedSheet,
                { rulerEl: null, fallbackScale: 1 }
              );
              convergeSheetElasticAndPagination(
                adoptedSheet,
                {
                  manifest: frozenTargetManifest,
                  layout: frozenExportLayout,
                  accentColor: frozenExportAccent,
                },
                {
                  pageHeightPx,
                  scale,
                  hasRealDomLayout,
                  preserveExistingWhenUnmeasurable: true,
                }
              );
            },
          });
          if (abortedForMismatch) {
            toast.info(t('studio.export.pdfAbortedMismatch'));
          } else if (!result.usedIframe) {
            toast.info(t('studio.export.pdfUnavailable'));
          } else {
            if (result.fontTimedOut) {
              toast.info(t('studio.toast.pdfFontFallback'));
            }
            triggerPeakEndCard();
          }
        } catch {
          toast.info(t('studio.export.pdfUnavailable'));
        } finally {
          setPrintPrivacyOverride(null);
          setPrintDocumentOverride(null);
          setExportFallbackTemplateId(null);
          pdfExportInFlightRef.current = false;
          setIsPdfExporting(false);
        }
      })();
    },
    [
      activePreviewTemplateId,
      effectivePrintPrivacyMask,
      exportTemplateId,
      freeExportAccentColor,
      inkSafePrint,
      isSavedTemplateProLocked,
      previewAccentColor,
      previewLayoutPatch,
      previewMode,
      privacyMask,
      syncPaginationBeforePrint,
      t,
      triggerPeakEndCard,
    ]
  );

  const handleExportPdf = useCallback(
    (options?: { redactedOverride?: boolean }) => {
      if (pdfExportInFlightRef.current) {
        toast.info(t('studio.export.pdfInProgress'));
        return;
      }
      const allowProNow = getEffectiveCapabilities(licenseStateRef.current).allowProTemplates;
      if (!allowProNow && (Boolean(activePreviewTemplateId) || isSavedTemplateProLocked)) {
        setProExportRedactedOverride(options?.redactedOverride);
        setProExportDecisionFormat('pdf');
        return;
      }
      executePdfExport({ redactedOverride: options?.redactedOverride });
    },
    [activePreviewTemplateId, executePdfExport, isSavedTemplateProLocked, t]
  );

  const handleCommitActivationLayout = useCallback(
    (context?: UpgradeContext | null): ActivationLayoutCommitResult => {
      const current = latestResumeDocRef.current;
      if (context?.resumeDocId && context.resumeDocId !== current.id) {
        committedActivationRef.current = {
          docId: current.id,
          doc: current,
          storageFailed: false,
        };
        return { ok: false, docMismatch: true };
      }

      const targetTemplateId =
        context?.templateId ||
        (context?.trigger === 'template' || context?.trigger === 'export-pro'
          ? previewTemplateId || (isSavedTemplateProLocked ? savedTemplate.id : null)
          : null);
      const matchesActivePreview = Boolean(
        activePreviewTemplateId &&
          targetTemplateId &&
          targetTemplateId === activePreviewTemplateId
      );
      const shouldApplyPatch =
        matchesActivePreview && Boolean(previewLayoutPatch || previewAccentColor);

      if (!targetTemplateId && !shouldApplyPatch) {
        committedActivationRef.current = {
          docId: current.id,
          doc: current,
          storageFailed: false,
        };
        return { ok: true };
      }

      const resolvedTpl = getTemplateById(targetTemplateId || current.layout.templateId);
      const patchToApply = matchesActivePreview ? previewLayoutPatch : null;
      const resolvedAccent = matchesActivePreview
        ? previewAccentColor || previewLayoutPatch?.accentColor || resolvedTpl.defaultAccent
        : targetTemplateId && targetTemplateId !== current.layout.templateId
          ? resolvedTpl.defaultAccent
          : current.layout.accentColor;

      // Preserve user's customized sectionOrder; otherwise commit try-on or template recommended order
      const nextLayout: ResumeDocument['layout'] = {
        ...current.layout,
        ...(patchToApply ?? {}),
        templateId: resolvedTpl.id,
        accentColor: resolvedAccent,
        sectionOrder:
          patchToApply?.sectionOrder ??
          (!hasCustomSectionOrder(current)
            ? resolvedTpl.recommendedSectionOrder
            : current.layout.sectionOrder),
      };
      const nextDoc: ResumeDocument = {
        ...current,
        updatedAt: new Date().toISOString(),
        layout: nextLayout,
      };

      const saveRes = commitActiveDocNow(nextDoc, undefined, { silentErrorToast: true });
      if (!saveRes.ok) {
        committedActivationRef.current = {
          docId: current.id,
          doc: current,
          storageFailed: true,
        };
        toast.error(t('studio.toast.activationStorageFailed'));
        return { ok: false, storageFailed: true };
      }

      latestResumeDocRef.current = nextDoc;
      updateResumeDoc(nextDoc, false);
      setPreviewTemplateId(null);
      setPreviewAccentColor(null);
      setPreviewLayoutPatch(null);
      setIsTryOnCompareMode(false);
      committedActivationRef.current = {
        docId: nextDoc.id,
        doc: nextDoc,
        storageFailed: false,
      };
      return { ok: true, committedTemplateName: resolvedTpl.name };
    },
    [
      activePreviewTemplateId,
      commitActiveDocNow,
      isSavedTemplateProLocked,
      previewAccentColor,
      previewLayoutPatch,
      previewTemplateId,
      savedTemplate.id,
      t,
      updateResumeDoc,
    ]
  );

  const handleActivationSuccess = useCallback(
    (context?: UpgradeContext | null) => {
      const current = latestResumeDocRef.current;
      if (context?.resumeDocId && context.resumeDocId !== current.id) {
        pendingUpgradeContinuationRef.current = null;
        committedActivationRef.current = null;
        setIsEditionModalOpen(false);
        setUpgradeContext(null);
        toast.info(t('studio.toast.activationDocSwitched'));
        return;
      }

      let committed = committedActivationRef.current;
      if (!committed) {
        const commitRes = handleCommitActivationLayout(context);
        if (!commitRes.ok && commitRes.storageFailed) {
          return;
        }
        committed = committedActivationRef.current;
      }

      if (committed?.storageFailed) {
        toast.error(t('studio.toast.activationStorageFailed'));
        return;
      }

      const nextDoc =
        committed && committed.docId === latestResumeDocRef.current.id
          ? committed.doc
          : latestResumeDocRef.current;
      const continuation = pendingUpgradeContinuationRef.current;
      pendingUpgradeContinuationRef.current = null;
      committedActivationRef.current = null;

      setPreviewTemplateId(null);
      setPreviewAccentColor(null);
      setPreviewLayoutPatch(null);
      setIsTryOnCompareMode(false);
      setIsEditionModalOpen(false);
      setUpgradeContext(null);

      switch (context?.resumeAction) {
        case 'export-pdf':
          executePdfExport({
            overrideDoc: nextDoc,
            overrideTemplateId: nextDoc.layout.templateId,
            waitForTemplateSync: true,
            redactedOverride:
              continuation?.kind === 'export-pdf' ? continuation.redacted : undefined,
          });
          break;
        case 'export-docx':
          executeDocxExport({ overrideDoc: nextDoc });
          break;
        case 'export-delivery-pack': {
          const frozenPack =
            continuation?.kind === 'delivery-pack' && continuation.docId === nextDoc.id
              ? continuation
              : null;
          const frozenRedacted = frozenPack ? frozenPack.redacted : privacyMask;
          setDeliveryPackInitialTab(frozenPack?.tab ?? 'receipt');
          setDeliveryPackInitialRedacted(frozenRedacted);
          setDeliveryPackAutoExportTask({
            requestId: createStableId('zip-resume'),
            docId: nextDoc.id,
            redacted: frozenRedacted,
            templateId: nextDoc.layout.templateId,
          });
          setIsDeliveryPackOpen(true);
          break;
        }
        case 'batch-polish':
          void handleRunBatchRewrite('full');
          break;
        case 'bilingual':
          setIsEnglishModalOpen(true);
          break;
        case 'derive-jd': {
          if (continuation?.kind === 'quota-import') {
            requestDocumentImport(continuation.pendingImport);
          } else if (continuation?.kind === 'batch-jd-queue') {
            const activeMaster = masterDocument || nextDoc;
            if (
              !continuation.masterDocId ||
              activeMaster.id === continuation.masterDocId ||
              listResumeDocuments().some((d) => d.id === continuation.masterDocId)
            ) {
              setBatchJdRestoredSelectedIds(continuation.selectedQueueItemIds);
              setBatchJdAutoDeriveIds(
                continuation.selectedQueueItemIds.length > 0
                  ? continuation.selectedQueueItemIds
                  : null
              );
            }
            setIsBatchJdModalOpen(true);
          } else {
            setIsDocHubOpen(true);
          }
          break;
        }
        case 'apply-template':
          toast.success(
            t('studio.toast.activationTemplateApplied', {
              name: getTemplateById(nextDoc.layout.templateId).name,
            })
          );
          break;
        default:
          break;
      }
    },
    [
      executeDocxExport,
      executePdfExport,
      handleCommitActivationLayout,
      handleRunBatchRewrite,
      masterDocument,
      privacyMask,
      requestDocumentImport,
      t,
    ]
  );

  const handleLocateAtsXraySection = useCallback((sectionKey: string) => {
    const mapped: EditorSectionKey =
      sectionKey === 'summary' || sectionKey === 'basics'
        ? 'basics'
        : sectionKey === 'experience'
          ? 'experience'
          : sectionKey === 'projects'
            ? 'projects'
            : sectionKey === 'skills'
              ? 'skills'
              : 'education';
    setLeftTab('editor');
    setMobilePane('workbench');
    setEditorSection(mapped);
    setFocusTarget({ section: mapped, seq: ++focusSeqRef.current });
  }, []);

  const handleStartCompareDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const updateFromClientX = (clientX: number) => {
      const rect = compareStageRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const pct = ((clientX - rect.left) / rect.width) * 100;
      setTryOnCompareSplit(Math.max(10, Math.min(90, pct)));
    };
    updateFromClientX(e.clientX);
    const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, []);

  const quotaReplaceTargetMeta =
    docIndex.find((d) => d.id === quotaReplaceTargetId) ?? null;

  const quotaConflictModal = pendingQuotaImport ? (
    <Modal
      isOpen={Boolean(pendingQuotaImport)}
      onOpenChange={(open) => {
        if (!open) {
          setPendingQuotaImport(null);
          setQuotaReplaceTargetId('');
        }
      }}
      size="md"
    >
      <ModalHeader
        icon={RiFileCopy2Line}
        title={t('studio.quota.title', { max: capabilities.maxManagedDocuments })}
        description={t('studio.quota.description', { label: pendingQuotaImport.label })}
        closeLabel={t('common.close')}
      />
      <ModalBody>
        <p className="text-body-2-regular text-text-secondary">
          {pendingQuotaImport.protectsUnindexedDraft
            ? t('studio.quota.protectUnindexed')
            : quotaReplaceTargetMeta
              ? t('studio.quota.replaceExplanation', { title: quotaReplaceTargetMeta.title })
              : t('studio.quota.clearSlot')}
        </p>
      </ModalBody>
      <ModalFooter className="flex-wrap sm:justify-between">
        <Button variant="secondary" onClick={handleResolveQuotaKeepExisting}>
          {t(pendingQuotaImport.protectsUnindexedDraft ? 'studio.quota.keepUnindexed' : 'studio.quota.keepExisting')}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {quotaReplaceTargetMeta && !pendingQuotaImport.protectsUnindexedDraft ? (
            <Button variant="secondary" onClick={handleResolveQuotaReplaceCurrent}>
              {quotaReplaceTargetMeta.id === resumeDoc.id
                ? t('studio.quota.replaceCurrent')
                : t('studio.quota.replaceNamed', { title: quotaReplaceTargetMeta.title })}
            </Button>
          ) : null}
          <Button
            variant="primary"
            leadingIcon={RiVipCrownLine}
            onClick={handleResolveQuotaUpgrade}
          >
            {t('studio.quota.upgradePro')}
          </Button>
        </div>
      </ModalFooter>
    </Modal>
  ) : null;

  if (appRoute === 'landing') {
    return (
      <>
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-background-full p-6">
              <Skeleton className="h-[480px] w-full max-w-5xl rounded-3xl" />
            </div>
          }
        >
          <LandingPage
            onEnterStudio={handleEnterStudioFromLanding}
            onOpenAts={(tplId) => {
              setAtsInitialPreviewTemplateId(tplId);
              navigateToRoute('ats');
            }}
            hasExistingLocalData={hasStoredLocalData || docIndex.length > 1}
            isDark={isDark}
            onToggleDark={toggleDark}
          />
        </Suspense>
        {quotaConflictModal}
      </>
    );
  }

  if (appRoute === 'ats') {
    return (
      <>
        <Suspense
          fallback={
            <div className="flex min-h-screen items-center justify-center bg-background-full p-6">
              <Skeleton className="h-[480px] w-full max-w-5xl rounded-3xl" />
            </div>
          }
        >
          <StandaloneAtsPage
            initialPreviewTemplateId={atsInitialPreviewTemplateId}
            onBackLanding={() => navigateToRoute('landing')}
            onOpenStudio={() => navigateToRoute('studio')}
            onImportToStudio={handleImportFromStandaloneAts}
            isDark={isDark}
            onToggleDark={toggleDark}
          />
        </Suspense>
        {quotaConflictModal}
      </>
    );
  }

  const isEn = uiLocale === 'en-US';
  const isByokReady = isByokConfigUsable(byokConfig);
  const activeDocMeta = docIndex.find((d) => d.id === resumeDoc.id);
  const maxDocsLabel = Number.isFinite(capabilities.maxManagedDocuments)
    ? String(capabilities.maxManagedDocuments)
    : '∞';
  const translationCoveragePct =
    translationStatus.totalBlockCount > 0
      ? Math.round((translationStatus.coveredBlockCount / translationStatus.totalBlockCount) * 100)
      : 0;
  const contentLocaleBadgeLabel =
    resumeDoc.locale === 'en-US'
      ? isEn
        ? 'Content: EN'
        : '正文: EN'
      : resumeDoc.locale === 'bilingual'
        ? isEn
          ? 'Content: Bi'
          : '正文: 双语'
        : isEn
          ? 'Content: ZH'
          : '正文: 中文';

  const quickSwitcherSelectedKey = docIndex.some((d) => d.id === resumeDoc.id)
    ? `doc:${resumeDoc.id}`
    : SAMPLE_PRESETS.some((p) => p.id === activePresetId)
      ? `sample:${activePresetId}`
      : null;

  const quickSwitcherFullTitle = activeDocMeta
    ? `${activeDocMeta.role === 'master' ? (isEn ? 'Master' : '母版') : isEn ? 'Role' : '定向'} · ${activeDocMeta.title}`
    : resumeDoc.title || t('studio.header.sampleImported');

  const leftNavItems = [
    {
      id: 'editor' as const,
      group: 'create' as const,
      label: t('studio.nav.edit'),
      icon: RiEditLine,
      ariaLabel: t('studio.nav.editAria'),
    },
    {
      id: 'clinic' as const,
      group: 'create' as const,
      label: t('studio.nav.clinic'),
      icon: RiStethoscopeLine,
      badge: String(auditReport.overallScore),
      ariaLabel: t('studio.nav.clinicAria', { score: auditReport.overallScore }),
    },
    {
      id: 'templates' as const,
      group: 'create' as const,
      label: t('studio.nav.templates'),
      icon: RiLayoutMasonryLine,
      ariaLabel: t('studio.nav.templatesAria', { count: RESUME_TEMPLATES.length }),
    },
    {
      id: 'jobs' as const,
      group: 'deliver' as const,
      label: isEn ? 'Roles' : '多岗',
      icon: RiBriefcase4Line,
      badge: docIndex.length > 1 ? String(docIndex.length) : undefined,
      ariaLabel: isEn
        ? `Multi-role library (${docIndex.length})`
        : `多岗与简历库 (${docIndex.length})`,
    },
    {
      id: 'bilingual' as const,
      group: 'deliver' as const,
      label: isEn ? 'Lang' : '双语',
      icon: RiTranslate2,
      badge: pendingTranslationCount > 0 ? String(pendingTranslationCount) : undefined,
      ariaLabel: isEn
        ? pendingTranslationCount > 0
          ? `Résumé language & translation (${pendingTranslationCount} pending)`
          : 'Résumé language & translation'
        : pendingTranslationCount > 0
          ? `简历语言与双语翻译 (${pendingTranslationCount} 项待同步)`
          : '简历语言与双语翻译',
    },
    {
      id: 'delivery' as const,
      group: 'deliver' as const,
      label: isEn ? 'Deliver' : '交付',
      icon: RiSendPlaneLine,
      badge: snapshots.length > 0 ? String(snapshots.length) : undefined,
      ariaLabel: isEn
        ? `Delivery & exports (${snapshots.length} snapshots)`
        : `投递与导出交付 (${snapshots.length} 份快照)`,
    },
  ] as const;

  const openDeliveryPackModal = (tab: JobDeliveryPackTab = 'receipt') => {
    setDeliveryPackInitialTab(tab);
    setDeliveryPackInitialRedacted(undefined);
    setDeliveryPackAutoExportTask(null);
    setIsDeliveryPackOpen(true);
  };

  const openBilingualPanel = () => {
    setLeftTab('bilingual');
    setMobilePane('workbench');
  };

  const handleOpenHeaderEdition = () => openEditionModal({
    trigger: activePreviewTemplateId ? 'template' : 'general',
    templateId: activePreviewTemplateId || undefined,
    templateName: activePreviewTemplateId ? currentTemplate.name : undefined,
    resumeDocId: resumeDoc.id,
    resumeAction: activePreviewTemplateId ? 'apply-template' : undefined,
  });

  return (
    <div className="app-studio-shell flex h-screen flex-col overflow-hidden bg-background-full text-text-primary">
      {/* Airy Linear/Figma-style Top Bar (52px, zero language-control confusion, zero crowding at 1024/1280/1440px) */}
      <header
        data-testid="studio-top-header"
        className="no-print z-30 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-separator-border bg-background-primary-default px-3"
      >
        {/* Left: Brand (back to Landing) + Pro Pill + Quick Document / Sample Switcher */}
        <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-2 max-sm:overflow-hidden">
          <button
            type="button"
            onClick={() => {
              flushPendingActiveSave();
              navigateToRoute('landing');
            }}
            title={t('studio.header.backLanding')}
            aria-label={t('studio.header.backLanding')}
            className="inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg px-1 py-0.5 transition-colors hover:bg-background-secondary-hover outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring max-sm:size-11 max-sm:focus-visible:ring-inset"
          >
            <BrandLogoMark className="size-8 sm:hidden" />
            <BrandWordmark size="sm" className="hidden sm:inline-flex" />
          </button>

          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiVipCrownLine}
            aria-label={
              effectiveTier === 'pro'
                ? t('studio.header.editionPro')
                : t('studio.header.editionFree')
            }
            title={
              effectiveTier === 'pro'
                ? t('studio.header.editionPro')
                : t('studio.header.editionFree')
            }
            onClick={handleOpenHeaderEdition}
            className={cx(
              'hidden shrink-0 whitespace-nowrap rounded-full px-2.5 sm:inline-flex',
              effectiveTier === 'pro'
                ? 'border-status-orange-text/30 bg-status-orange-background/45 text-status-orange-text hover:bg-status-orange-background/70'
                : 'border-accent-500/35 bg-status-blue-background/35 text-accent-600 hover:bg-status-blue-background/60'
            )}
            contentClassName="px-0 text-caption-1-semibold"
          >
            {effectiveTier === 'pro'
              ? t('studio.header.proBadge')
              : t('studio.header.upgradePro')}
          </Button>

          <div className="hidden h-4 w-px shrink-0 bg-separator-border sm:block" />

          <div
            title={quickSwitcherFullTitle}
            className="hidden w-[164px] min-w-0 sm:block md:w-[196px] xl:w-[230px]"
          >
            <Select
              aria-label={t('studio.header.sampleSwitcher')}
              size="sm"
              triggerClassName="h-8"
              selectedKey={quickSwitcherSelectedKey}
              placeholder={resumeDoc.title || t('studio.header.sampleImported')}
              onSelectionChange={(k) => {
                const key = String(k);
                if (key.startsWith('doc:')) {
                  handleSwitchDocument(key.slice(4));
                } else if (key.startsWith('sample:')) {
                  handleLoadPresetSample(key.slice(7));
                }
              }}
            >
              <ListBoxSection id="section-my-resumes" className="flex flex-col gap-0.5">
                <Header className="px-2 pt-1 pb-0.5 text-caption-2-semibold text-text-tertiary">
                  {isEn ? 'My Résumé Library' : '我的简历库'}
                </Header>
                {docIndex.map((docMeta) => {
                  const itemLabel = `${docMeta.role === 'master' ? (isEn ? 'Master' : '母版') : isEn ? 'Role' : '定向'} · ${docMeta.title}`;
                  return (
                    <SelectItem
                      key={`doc:${docMeta.id}`}
                      id={`doc:${docMeta.id}`}
                      textValue={itemLabel}
                    >
                      {itemLabel}
                    </SelectItem>
                  );
                })}
              </ListBoxSection>
              <ListBoxSection
                id="section-builtin-samples"
                className="mt-1 flex flex-col gap-0.5 border-t border-separator-border pt-1.5"
              >
                <Header className="px-2 pt-0.5 pb-0.5 text-caption-2-semibold text-text-tertiary">
                  {isEn ? 'Built-in Role Samples' : '内置场景示例'}
                </Header>
                {SAMPLE_PRESETS.map((p) => {
                  const sampleLabel = `${isEn ? 'Sample' : '示例'} · ${t(`studio.sample.${p.id}`)}`;
                  return (
                    <SelectItem
                      key={`sample:${p.id}`}
                      id={`sample:${p.id}`}
                      textValue={sampleLabel}
                    >
                      {sampleLabel}
                    </SelectItem>
                  );
                })}
              </ListBoxSection>
            </Select>
          </div>
        </div>

        {/* Right: Undo/Redo + Import + BYOK Status + Unambiguous Software UI Language + Theme + More Exports (...) + Primary Export PDF */}
        <div className="flex shrink-0 items-center gap-1.5">
          <IconButton
            size="small"
            icon={RiArrowGoBackLine}
            aria-label={t('studio.header.undo')}
            title={`${t('studio.header.undo')} (Ctrl+Z)`}
            disabled={undoStackLength === 0}
            onClick={handleUndo}
            className="hidden shrink-0 md:inline-flex"
          />
          <IconButton
            size="small"
            icon={RiArrowGoForwardLine}
            aria-label={t('studio.header.redo')}
            title={`${t('studio.header.redo')} (Ctrl+Shift+Z)`}
            disabled={redoStackLength === 0}
            onClick={handleRedo}
            className="hidden shrink-0 md:inline-flex"
          />

          <div className="mx-0.5 hidden h-4 w-px shrink-0 bg-separator-border md:block" />

          <Button
            ref={importTriggerRef}
            variant="secondary"
            size="small"
            leadingIcon={RiUploadCloud2Line}
            aria-label={t('studio.header.importShort')}
            onClick={() => openImportModalFromElement(importTriggerRef.current)}
            title={t('studio.header.importTitle')}
            className="shrink-0 whitespace-nowrap max-sm:size-11 max-sm:gap-0 max-sm:p-0"
            contentClassName="max-sm:hidden"
          >
            {t('studio.header.importShort')}
          </Button>

          <Button
            variant="secondary"
            size="small"
            data-testid="topbar-byok-button"
            aria-label={
              isByokReady
                ? t('studio.header.modelSettingsWithModel', { model: byokConfig.model })
                : `${t('studio.header.modelSettings')} · ${isEn ? 'AI: Local' : 'AI 未配置'}`
            }
            onClick={() => setIsByokModalOpen(true)}
            title={
              isByokReady
                ? `${t('studio.header.modelSettingsWithModel', { model: byokConfig.model })} (${isEn ? 'BYOK Ready' : 'BYOK 已就绪'})`
                : isEn
                  ? 'AI not configured (offline features ready) — click to set up BYOK'
                  : 'AI 未配置（离线功能完整可用）— 点击配置 BYOK 模型密钥'
            }
            className="hidden shrink-0 whitespace-nowrap sm:inline-flex"
            contentClassName="inline-flex items-center gap-1.5 px-0.5"
          >
            {isByokReady ? (
              <>
                <ProviderLogo providerId={byokConfig.presetId} className="size-4 shrink-0" />
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full bg-status-lime-text"
                />
                <span className="hidden max-w-[96px] truncate text-caption-1-medium text-text-primary xl:inline">
                  {byokConfig.model}
                </span>
              </>
            ) : (
              <>
                <RiKey2Line className="size-3.5 shrink-0 text-foreground-icon-tertiary" aria-hidden />
                <span className="hidden text-caption-1-medium text-text-secondary md:inline">
                  {isEn ? 'AI: Local' : 'AI 未配置'}
                </span>
              </>
            )}
          </Button>

          {/* The ONLY language control in the top bar: unmistakably scoped to software UI language */}
          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiGlobalLine}
            onClick={toggleUiLocale}
            data-testid="topbar-ui-locale-toggle"
            aria-label={t('studio.header.uiLanguage')}
            title={
              isEn
                ? 'Switch software UI language (EN / 中). Does not affect résumé content language.'
                : '切换软件界面语言（中/EN），不影响简历正文语言'
            }
            className="shrink-0 whitespace-nowrap px-2 max-sm:min-h-11 max-sm:min-w-11 max-sm:[&>svg]:hidden"
            contentClassName="px-0 text-caption-1-semibold"
          >
            <span className="hidden sm:inline">{isEn ? 'UI: EN' : '界面: 中'}</span>
            <span className="sm:hidden">{isEn ? 'EN' : '中'}</span>
          </Button>

          <IconButton
            size="small"
            icon={isDark ? RiSunLine : RiMoonLine}
            aria-label={isDark ? t('studio.header.toggleLight') : t('studio.header.toggleDark')}
            title={isDark ? t('studio.header.toggleLight') : t('studio.header.toggleDark')}
            onClick={toggleDark}
            className="hidden shrink-0 sm:inline-flex"
          />

          {/* Single Unified More Exports & Actions Menu (...) */}
          <div className="inline-flex shrink-0">
            <Dropdown isOpen={exportMenuOpen} onOpenChange={setExportMenuOpen}>
              <DropdownTrigger
                aria-label={t('studio.header.exportOther')}
                className={cx(
                  buttonStyles.base,
                  buttonStyles.size.small,
                  buttonStyles.variant.secondary,
                  buttonStyles.iconOnlySize.small,
                  'shrink-0 rounded-2lg max-sm:size-11'
                )}
              >
                <RiMore2Line className="size-4" aria-hidden />
              </DropdownTrigger>
              <DropdownPopover
                aria-label={t('studio.header.exportOther')}
                placement="bottom end"
                variant="compact"
              >
                <DropdownItem
                  onSelect={() => {
                    setExportMenuOpen(false);
                    handleOpenHeaderEdition();
                  }}
                  className="border border-accent-500/35 bg-status-blue-background/35 text-accent-600 sm:hidden"
                >
                  <RiVipCrownLine className="size-4 shrink-0" aria-hidden />
                  <span>{t(effectiveTier === 'pro' ? 'studio.header.edition' : 'studio.header.upgradePro')}</span>
                </DropdownItem>
                <DropdownGroup label={t('studio.header.exportGroup')}>
                  <div onMouseEnter={preheatJobDeliveryPack} onFocus={preheatJobDeliveryPack}>
                    <DropdownItem
                      onSelect={() => {
                        setExportMenuOpen(false);
                        openDeliveryPackModal('receipt');
                      }}
                    >
                      <RiArchiveLine className="size-4 text-accent-600" aria-hidden />
                      <span>{t('studio.header.deliveryPack')} (.zip)</span>
                    </DropdownItem>
                  </div>
                  <Switch size="sm" isSelected={inkSafePrint} onChange={setInkSafePrint} className="rounded-xl px-2 py-1.5">
                    {t('studio.export.inkSafePrint')}
                  </Switch>
                  <DropdownItem onSelect={handleExportDocx}>
                    <RiFileWord2Line className="size-4 text-accent-600" />
                    <span>{t('studio.header.exportWord')}</span>
                  </DropdownItem>
                  <DropdownItem onSelect={handleOpenQuickApply}>
                    <RiClipboardLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.exportQuickApply')}</span>
                  </DropdownItem>
                  <DropdownItem onSelect={handleExportSourceJson}>
                    <RiFileCodeLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.exportSourceJson')}</span>
                  </DropdownItem>
                  <DropdownItem onSelect={handleExportJsonResume}>
                    <RiFileCodeLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.exportJsonResume')}</span>
                  </DropdownItem>
                  <DropdownItem onSelect={handleExportMarkdown}>
                    <RiFileTextLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.exportMarkdown')}</span>
                  </DropdownItem>
                </DropdownGroup>

                <DropdownDivider />

                <DropdownGroup label={t('studio.header.moreSamplesGroup')}>
                  {SAMPLE_PRESETS.map((p) => (
                    <DropdownItem
                      key={p.id}
                      onSelect={() => {
                        setExportMenuOpen(false);
                        handleLoadPresetSample(p.id);
                      }}
                    >
                      <RiFileTextLine className="size-4 text-foreground-icon-secondary" />
                      <span className="truncate">{t(`studio.sample.${p.id}`)}</span>
                    </DropdownItem>
                  ))}
                </DropdownGroup>

                <DropdownDivider />

                <DropdownGroup label={t('studio.header.moreNavGroup')}>
                  <DropdownItem
                    onSelect={() => {
                      setExportMenuOpen(false);
                      setIsByokModalOpen(true);
                    }}
                    className="sm:hidden"
                  >
                    {isByokReady ? (
                      <ProviderLogo providerId={byokConfig.presetId} className="size-4 shrink-0" />
                    ) : (
                      <RiKey2Line className="size-4 shrink-0 text-foreground-icon-tertiary" aria-hidden />
                    )}
                    <span className="truncate">
                      {isByokReady
                        ? `${t('studio.header.modelSettings')} · ${byokConfig.model}`
                        : `${t('studio.header.modelSettings')} · ${isEn ? 'AI: Local' : 'AI 未配置'}`}
                    </span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setExportMenuOpen(false);
                      handleUndo();
                    }}
                    className="md:hidden"
                  >
                    <RiArrowGoBackLine className="size-4 text-foreground-icon-secondary" />
                    <span>
                      {undoStackLength === 0
                        ? t('studio.header.undoEmpty')
                        : t('studio.header.undo')}
                    </span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setExportMenuOpen(false);
                      handleRedo();
                    }}
                    className="md:hidden"
                  >
                    <RiArrowGoForwardLine className="size-4 text-foreground-icon-secondary" />
                    <span>
                      {redoStackLength === 0
                        ? t('studio.header.redoEmpty')
                        : t('studio.header.redo')}
                    </span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setExportMenuOpen(false);
                      toggleDark();
                    }}
                    className="sm:hidden"
                  >
                    {isDark ? (
                      <RiSunLine className="size-4 text-foreground-icon-secondary" />
                    ) : (
                      <RiMoonLine className="size-4 text-foreground-icon-secondary" />
                    )}
                    <span>
                      {isDark ? t('studio.header.toggleLight') : t('studio.header.toggleDark')}
                    </span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setExportMenuOpen(false);
                      flushPendingActiveSave();
                      navigateToRoute('ats');
                    }}
                  >
                    <RiFileSearchLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.atsCheck')}</span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setExportMenuOpen(false);
                      flushPendingActiveSave();
                      navigateToRoute('landing');
                    }}
                  >
                    <RiLayoutGridLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.backLanding')}</span>
                  </DropdownItem>
                </DropdownGroup>
              </DropdownPopover>
            </Dropdown>
          </div>

          <Button
            variant="primary"
            size="small"
            leadingIcon={RiPrinterLine}
            aria-label={t('studio.action.exportPdf')}
            title={t('studio.action.exportPdf')}
            aria-busy={isPdfExporting || undefined}
            className="shrink-0 max-sm:min-h-11 max-[360px]:size-11 max-[360px]:gap-0 max-[360px]:p-0"
            contentClassName="max-[360px]:hidden"
            onClick={() => handleExportPdf()}
          >
            {t('studio.action.exportPdf')}
          </Button>
        </div>
      </header>

      {corruptRecoveryBanner ? (
        <div
          role="alert"
          className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-status-orange-text/20 bg-status-orange-background/80 px-4 py-2 text-caption-1-medium text-status-orange-text"
        >
          <span>
            {corruptRecoveryBanner.recoveredFromLastGood
              ? t('studio.storage.corruptRecovered')
              : t('studio.storage.corruptFallback')}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                triggerBrowserDownload(
                  `cv-tailor-corrupt-backup-${Date.now()}.txt`,
                  corruptRecoveryBanner.backup.rawText,
                  'text/plain;charset=utf-8'
                );
              }}
            >
              {t('studio.storage.exportCorruptRaw')}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setCorruptRecoveryBanner(null)}
            >
              {t('studio.storage.dismissAlert')}
            </Button>
          </div>
        </div>
      ) : null}

      {storageAlertBanner ? (
        <div
          role="alert"
          data-testid="storage-health-alert-banner"
          className={cx(
            'no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-caption-1-medium',
            storageAlertBanner.severity === 'error'
              ? 'border-status-rose-text/25 bg-status-rose-background/85 text-status-rose-text'
              : 'border-status-orange-text/25 bg-status-orange-background/85 text-status-orange-text'
          )}
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <RiAlertLine className="size-4 shrink-0" aria-hidden />
            <span>{formatStorageAlertMessage(storageAlertBanner, uiLocale, t)}</span>
          </span>
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="xs" onClick={handleExportSourceJson}>
              {t('studio.storage.exportJsonBackupNow')}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setStorageAlertBanner(null)}
            >
              {t('studio.storage.dismissAlert')}
            </Button>
          </div>
        </div>
      ) : null}

      {/* 3-Zone Independent-Scroll Studio Shell: Left 6-Item Workflow Rail | Center Focused Workbench | Right Pinned A4 Canvas */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Zone 1: 6-Item Full-Workflow Navigation Rail (Bottom bar on mobile <1024px, Left 70px rail on desktop lg+) */}
        <nav
          aria-label={t('studio.nav.modeLabel')}
          className="no-print order-last grid shrink-0 grid-cols-7 items-center gap-1 border-t border-separator-border bg-background-primary-default px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:order-none lg:flex lg:w-[70px] lg:flex-col lg:justify-start lg:overflow-x-hidden lg:overflow-y-auto lg:border-e lg:border-t-0 lg:px-1.5 lg:py-2.5"
        >
          <div
            ref={navRadioGroupRef}
            role="radiogroup"
            aria-label={t('studio.nav.modeLabel')}
            className="col-span-6 grid min-w-0 grid-cols-6 items-center gap-1 lg:flex lg:w-full lg:flex-col lg:gap-1.5"
          >
            {leftNavItems.map((item, idx) => {
              const active = leftTab === item.id;
              const Icon = item.icon;
              const showGroupDivider = idx === 3;
              const hasBadge = 'badge' in item && Boolean(item.badge);
              return (
                <React.Fragment key={item.id}>
                  {showGroupDivider ? (
                    <div
                      aria-hidden="true"
                      className="my-1 hidden h-px w-9 shrink-0 bg-separator-border lg:block"
                    />
                  ) : null}
                  <Button
                    variant="ghost"
                    size="small"
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    aria-label={item.ariaLabel}
                    onKeyDown={(e) => {
                      let nextIdx: number | null = null;
                      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                        nextIdx = (idx + 1) % leftNavItems.length;
                      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                        nextIdx = (idx - 1 + leftNavItems.length) % leftNavItems.length;
                      } else if (e.key === 'Home') {
                        nextIdx = 0;
                      } else if (e.key === 'End') {
                        nextIdx = leftNavItems.length - 1;
                      }
                      if (nextIdx === null) return;
                      e.preventDefault();
                      setLeftTab(leftNavItems[nextIdx].id);
                      setMobilePane('workbench');
                      const radios =
                        navRadioGroupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]');
                      radios?.[nextIdx]?.focus();
                    }}
                    onClick={() => {
                      setLeftTab(item.id);
                      setMobilePane('workbench');
                    }}
                    className={cx(
                      'relative flex h-12 w-full min-w-0 flex-col gap-0.5 rounded-xl border px-1 transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] lg:h-14 lg:shrink-0',
                      active
                        ? 'border-accent-500/30 bg-status-blue-background text-status-blue-text shadow-none hover:bg-status-blue-background/85 active:bg-status-blue-background'
                        : 'border-transparent bg-transparent text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary active:bg-background-secondary-active',
                      active &&
                        mobilePane === 'preview' &&
                        'max-lg:border-transparent max-lg:bg-transparent max-lg:text-text-secondary max-lg:hover:bg-background-secondary-hover max-lg:hover:text-text-primary'
                    )}
                    contentClassName={cx(
                      'flex w-full min-w-0 flex-col items-center justify-center gap-0.5 px-0',
                      hasBadge && 'pt-1.5'
                    )}
                  >
                    <Icon className="size-[17px] shrink-0" aria-hidden />
                    <span className="w-full truncate text-caption-2-medium">{item.label}</span>
                    {hasBadge ? (
                      <span
                        data-testid={`nav-badge-${item.id}`}
                        className={cx(
                          'pointer-events-none absolute top-0.5 end-0.5 rounded-full px-1 py-px text-caption-2-semibold leading-none tabular-nums',
                          active
                            ? cx(
                                'bg-accent-600/15 text-status-blue-text',
                                mobilePane === 'preview' &&
                                  'max-lg:bg-background-tertiary-default max-lg:text-text-secondary'
                              )
                            : item.id === 'bilingual'
                              ? 'bg-status-yellow-background text-status-yellow-text'
                              : 'bg-background-tertiary-default text-text-secondary'
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </Button>
                </React.Fragment>
              );
            })}
          </div>
          {/* Narrow-screen (<1024px) Pinned Preview Canvas Toggle so A4 canvas gets full height */}
          <Button
            variant="ghost"
            size="small"
            aria-pressed={mobilePane === 'preview'}
            aria-label={t('studio.nav.previewAria')}
            onClick={() => setMobilePane('preview')}
            className={cx(
              'relative flex h-12 w-full min-w-0 flex-col gap-0.5 rounded-xl border px-1 transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] lg:hidden',
              mobilePane === 'preview'
                ? 'border-accent-500/30 bg-status-blue-background text-status-blue-text hover:bg-status-blue-background/85'
                : 'border-transparent bg-transparent text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary active:bg-background-secondary-active'
            )}
            contentClassName="flex w-full min-w-0 flex-col items-center justify-center gap-0.5 px-0"
          >
            <RiEyeLine className="size-[17px] shrink-0" aria-hidden />
            <span className="w-full truncate text-caption-2-medium">{t('studio.nav.preview')}</span>
          </Button>
        </nav>

        {/* Zone 2: Independently Scrollable Focused Workbench Column (Adaptive + User Resizable + ScrollFade) */}
        <aside
          style={{ '--workbench-w': `${workbenchWidth}px` } as React.CSSProperties}
          className={cx(
            'no-print relative min-h-0 flex-1 flex-col overflow-hidden border-b border-separator-border bg-background-secondary-default/40 lg:flex lg:w-[var(--workbench-w)] lg:flex-none lg:border-e-0 lg:border-b-0',
            mobilePane === 'workbench' ? 'flex' : 'hidden'
          )}
        >
          <div
            ref={workbenchScrollRef}
            onScroll={workbenchScrollFade.onScroll}
            className="min-h-0 flex-1 overflow-y-auto p-3.5"
          >
            {leftTab === 'editor' ? (
            <ResumeEditorPanel
              document={resumeDoc}
              audit={auditReport}
              byokConfig={byokConfig}
              avatarUrl={effectiveAvatarUrl}
              onAvatarChange={setAvatarUrl}
              focusTarget={focusTarget}
              onConsumeFocusTarget={() => setFocusTarget(null)}
              controlledSection={editorSection}
              onSectionChange={setEditorSection}
              auditScore={auditReport.overallScore}
              highPriorityIssueCount={highPriorityIssueCount}
              onQuickBatchTry={handleRunLocalOfflineTrial}
              hasUsableByok={isByokConfigUsable(byokConfig)}
              onJumpToClinic={() => setLeftTab('clinic')}
              scoreDeltaBadge={scoreDeltaBadge}
              uiLanguage={uiLocale}
              onChangeDocument={(next, opts) => updateResumeDoc(next, opts?.coalesce ?? true)}
              onApplyStageStrategy={handleApplyStageStrategy}
              onRequestOpenByok={() => setIsByokModalOpen(true)}
            />
          ) : null}

          <Suspense
            fallback={
              <div className="space-y-3 p-1">
                <Skeleton className="h-24 w-full rounded-2xl" />
                <Skeleton className="h-48 w-full rounded-2xl" />
              </div>
            }
          >
            {leftTab === 'clinic' ? (
              <div ref={focusProseTightening} className="space-y-3">
                {isBatchRunning && batchStreamStatus ? (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent-500/30 bg-status-blue-background/35 px-3.5 py-2 text-caption-1-medium text-status-blue-text"
                  >
                    <span className="min-w-0 flex-1 truncate">{batchStreamStatus}</span>
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiStopCircleLine}
                      onClick={handleCancelBatchRewrite}
                    >
                      {t('studio.batch.cancel')}
                    </Button>
                  </div>
                ) : null}
                <MethodologyClinicPanel
                  document={resumeDoc}
                  onChangeDocument={(next) => updateResumeDoc(next, false)}
                  previewTemplateId={activePreviewTemplateId}
                  audit={auditReport}
                  baselineScore={baselineScore}
                  canUseBatchRewrite={capabilities.allowFullBatchRewrite}
                  canExportAuditReport={capabilities.allowAtsXrayExportReport}
                  isBatchRunning={isBatchRunning}
                  onRunBatchRewrite={handleRunBatchRewrite}
                  onExportAuditReport={() => {
                    const doc = normalizeResumeDocument(latestResumeDocRef.current);
                    triggerBrowserDownload(
                      `${doc.basics.fullName || 'resume'}-audit-report.md`,
                      exportAuditReportToMarkdown(doc, auditResumeDocument(doc, { uiLocale })),
                      'text/markdown;charset=utf-8'
                    );
                    toast.success(t('studio.toast.exportedAuditReport'));
                  }}
                  onOpenUpgradeModal={() =>
                    openEditionModal({
                      trigger: 'interview',
                      resumeDocId: resumeDoc.id,
                    })
                  }
                  onLocateIssue={handleLocateIssue}
                  onInsertCoachedBullet={(target, bulletText, tag) => {
                    const current = latestResumeDocRef.current;
                    const normalizedText = normalizeBulletText(bulletText);
                    const sectionKey = target.section === 'experience' ? 'experience' : 'projects';
                    if (!current[sectionKey].some((item) => item.id === target.id)) return;
                    const newBullet = {
                      id: createStableId('coached'),
                      text: normalizedText,
                      methodologyTag: tag,
                    };
                    let nextDoc: ResumeDocument =
                      sectionKey === 'experience'
                        ? {
                            ...current,
                            updatedAt: new Date().toISOString(),
                            experience: current.experience.map((e) =>
                              e.id === target.id ? { ...e, bullets: [...e.bullets, newBullet] } : e
                            ),
                          }
                        : {
                            ...current,
                            updatedAt: new Date().toISOString(),
                            projects: current.projects.map((p) =>
                              p.id === target.id ? { ...p, bullets: [...p.bullets, newBullet] } : p
                            ),
                          };
                    if (current.locale === 'en-US' && current.enTranslation) {
                      const blockId = `${sectionKey === 'experience' ? 'exp' : 'proj'}:${target.id}`;
                      nextDoc = applyManualEnglishOverlayEdit(nextDoc, blockId, (overlay) => ({
                        ...overlay,
                        [sectionKey]: {
                          ...overlay[sectionKey],
                          [target.id]: {
                            ...overlay[sectionKey]?.[target.id],
                            bullets: {
                              ...overlay[sectionKey]?.[target.id]?.bullets,
                              [newBullet.id]: normalizedText,
                            },
                          },
                        },
                      }));
                    }
                    updateResumeDoc(nextDoc, false);
                    toast.success(t('studio.toast.coachedBulletInserted'));
                  }}
                  masterDocument={masterDocument}
                  byokConfig={byokConfig}
                  canUseInterviewPrep={capabilities.allowInterviewPrep}
                  onUpdateVerifiedFacts={(facts: VerifiedFact[]) => {
                    const current = latestResumeDocRef.current;
                    updateResumeDoc(
                      {
                        ...current,
                        verifiedFacts: facts,
                        updatedAt: new Date().toISOString(),
                      },
                      false
                    );
                  }}
                  onAdoptKeyword={handleAdoptMissingKeyword}
                  onUpdateInterviewPrep={(pack: InterviewPrepPack) => {
                    const current = latestResumeDocRef.current;
                    updateResumeDoc(
                      {
                        ...current,
                        interviewPrep: pack,
                        updatedAt: new Date().toISOString(),
                      },
                      false
                    );
                  }}
                  onOpenByokModal={() => setIsByokModalOpen(true)}
                />
              </div>
            ) : null}

            {leftTab === 'templates' ? (
              <TemplateGalleryPanel
                document={effectiveRenderDoc}
                capabilities={capabilities}
                previewTemplateId={activePreviewTemplateId}
                previewAccentColor={previewAccentColor}
                physicalMetrics={physicalMetrics}
                uiLanguage={uiLocale}
                onSelectTemplate={(tpl) => {
                  setPreviewTemplateId(null);
                  setPreviewAccentColor(null);
                  setPreviewLayoutPatch(null);
                  setIsTryOnCompareMode(false);
                  updateResumeDoc({
                    ...resumeDoc,
                    updatedAt: new Date().toISOString(),
                    layout: {
                      ...resumeDoc.layout,
                      templateId: tpl.id,
                      accentColor: tpl.defaultAccent,
                      sectionOrder: tpl.recommendedSectionOrder,
                      compactLevel: 0,
                    },
                  });
                  toast.success(t('studio.toast.templateSwitched', { name: tpl.name }));
                }}
                onPreviewProTemplate={(tpl) => {
                  const next = previewTemplateId === tpl.id ? null : tpl.id;
                  setPreviewTemplateId(next);
                  setPreviewAccentColor(next ? tpl.defaultAccent : null);
                  setPreviewLayoutPatch(
                    next && !hasCustomSectionOrder(resumeDoc)
                      ? { sectionOrder: tpl.recommendedSectionOrder }
                      : null
                  );
                  if (!next) setIsTryOnCompareMode(false);
                  setPreviewMode('a4-paper');
                }}
                onChangeLayout={(patch) => {
                  if (activePreviewTemplateId) {
                    const sandboxKeys: PreviewLayoutPatch = {};
                    const restPatch: Partial<ResumeDocument['layout']> = {};
                    for (const [k, v] of Object.entries(patch) as Array<
                      [keyof ResumeDocument['layout'], ResumeDocument['layout'][keyof ResumeDocument['layout']]]
                    >) {
                      if (
                        k === 'accentColor' ||
                        k === 'compactLevel' ||
                        k === 'density' ||
                        k === 'fontScale' ||
                        k === 'sectionOrder' ||
                        k === 'autoBalanceOnePage'
                      ) {
                        (sandboxKeys as Record<string, unknown>)[k] = v;
                      } else {
                        (restPatch as Record<string, unknown>)[k] = v;
                      }
                    }
                    if (Object.keys(sandboxKeys).length > 0) {
                      if (sandboxKeys.accentColor) {
                        setPreviewAccentColor(sandboxKeys.accentColor);
                      }
                      setPreviewLayoutPatch((prev) => ({ ...(prev ?? {}), ...sandboxKeys }));
                    }
                    if (Object.keys(restPatch).length === 0) return;
                    updateResumeDoc({
                      ...resumeDoc,
                      updatedAt: new Date().toISOString(),
                      layout: { ...resumeDoc.layout, ...restPatch },
                    });
                    return;
                  }
                  updateResumeDoc({
                    ...resumeDoc,
                    updatedAt: new Date().toISOString(),
                    layout: { ...resumeDoc.layout, ...patch },
                  });
                }}
                onChangeLocale={handleSwitchLocale}
                onJumpToBilingual={() => setLeftTab('bilingual')}
                onAutoFitOnePage={handleAutoFitOnePage}
                onResetCompactLevel={handleResetCompactLevel}
                onOpenUpgradeModal={(tpl) => {
                  const targetTpl = tpl ?? currentTemplate;
                  openEditionModal({
                    trigger: 'template',
                    templateId: targetTpl.id,
                    templateName: targetTpl.name,
                    resumeDocId: resumeDoc.id,
                    resumeAction: 'apply-template',
                  });
                }}
              />
            ) : null}
          </Suspense>

          {/* Tab 4: Multi-Role Command Center (一母多投指挥中心 — merged library + inline quick derive) */}
          {leftTab === 'jobs' ? (
            <div data-testid="left-panel-jobs" className="space-y-3.5">
              {/* Unified Résumé Library Card (eliminates single-doc self-duplication) */}
              <div className="space-y-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <RiBriefcase4Line className="size-4 shrink-0 text-accent-600" aria-hidden />
                      <h2 className="text-headline-semibold text-text-primary">
                        {isEn ? 'Multi-Role Command Center' : '一母多投指挥中心'}
                      </h2>
                    </div>
                    <p className="mt-1 text-caption-1-regular text-text-secondary">
                      {isEn
                        ? 'Maintain one verified master résumé and branch isolated copies for each target role.'
                        : '维护一份真实母版，按目标岗位直接派生独立定向版，彻底杜绝串稿。'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Chip color="blue" variant="caption" className="tabular-nums">
                      {docIndex.length} / {maxDocsLabel}
                    </Chip>
                    {docIndex.length >= capabilities.maxManagedDocuments && effectiveTier !== 'pro' ? (
                      <Button
                        variant="secondary"
                        size="xs"
                        leadingIcon={RiVipCrownLine}
                        onClick={() =>
                          openEditionModal({
                            trigger: 'doc-quota',
                            resumeDocId: resumeDoc.id,
                            resumeAction: 'derive-jd',
                          })
                        }
                      >
                        {isEn ? 'Unlock' : '扩容'}
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-2">
                  {docIndex.map((docMeta) => {
                    const isCurrent = docMeta.id === resumeDoc.id;
                    return (
                      <div
                        key={docMeta.id}
                        className={cx(
                          'flex items-center justify-between gap-2.5 rounded-2xl border px-3 py-2.5 transition-colors',
                          isCurrent
                            ? 'border-accent-500/45 bg-status-blue-background/30'
                            : 'border-separator-border bg-background-secondary-default/70 hover:border-border-button-hover'
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip
                              color={docMeta.role === 'master' ? 'blue' : 'purple'}
                              variant="caption"
                            >
                              {docMeta.role === 'master'
                                ? isEn
                                  ? 'Master'
                                  : '母版'
                                : isEn
                                  ? 'Tailored'
                                  : '定向版'}
                            </Chip>
                            <span className="truncate text-body-2-semibold text-text-primary">
                              {docMeta.title}
                            </span>
                          </div>
                          {docMeta.targetJobTitle ? (
                            <p className="mt-0.5 truncate text-caption-2-regular text-text-secondary">
                              {isEn ? 'Target: ' : '目标岗位：'}
                              {docMeta.targetJobTitle}
                            </p>
                          ) : null}
                        </div>
                        {isCurrent ? (
                          <Chip color="lime" variant="caption" className="shrink-0">
                            {isEn ? 'In Use' : '使用中'}
                          </Chip>
                        ) : (
                          <Button
                            variant="secondary"
                            size="xs"
                            aria-label={
                              isEn ? `Switch to ${docMeta.title}` : `快速切换至 ${docMeta.title}`
                            }
                            onClick={() => handleSwitchDocument(docMeta.id)}
                            className="shrink-0"
                          >
                            {isEn ? 'Switch' : '切换'}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Inline Quick Derive Form (Work immediately inside sidebar without modal hopping) */}
              <form
                data-testid="inline-quick-derive-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleanedRole = quickDeriveRole.trim();
                  const cleanedJd = quickDeriveJd.trim();
                  if (!cleanedRole && !cleanedJd) return;
                  const inferred = cleanedJd ? extractJobMetadataFromJd(cleanedJd) : null;
                  const finalRole = cleanedRole || inferred?.role || resumeDoc.targetRole || '';
                  const finalTitle =
                    cleanedRole ||
                    [inferred?.company, inferred?.role].filter(Boolean).join(' · ') ||
                    `${finalRole || (isEn ? 'Target Role' : '目标岗位')} · ${isEn ? 'Tailored' : '定向版'}`;
                  const created = handleCreateTailoredFromMaster({
                    parentId: masterDocument?.id || resumeDoc.id,
                    title: finalTitle,
                    targetRole: finalRole,
                    targetJd: cleanedJd,
                  });
                  if (created) {
                    setQuickDeriveRole('');
                    setQuickDeriveJd('');
                    setQuickDeriveRoleTouched(false);
                  }
                }}
                className="space-y-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-body-2-semibold text-text-primary">
                      {isEn ? 'Quick Branch Tailored Résumé' : '快速派生岗位定向版'}
                    </h3>
                    <p className="mt-0.5 text-caption-2-regular text-text-tertiary">
                      {isEn
                        ? 'Enter target role/company or paste a JD to branch & diagnose immediately.'
                        : '填写目标岗位/公司并粘贴 JD，一键从母版派生独立定向版并直达差距体检。'}
                    </p>
                  </div>
                </div>

                <Input
                  label={isEn ? 'Target Role / Company' : '目标岗位 / 公司'}
                  size="small"
                  value={quickDeriveRole}
                  onChange={(val) => {
                    setQuickDeriveRole(val);
                    setQuickDeriveRoleTouched(val.trim().length > 0);
                  }}
                  placeholder={
                    isEn ? 'e.g. Stripe · Senior Frontend Engineer' : '如：字节跳动 · 高级前端工程师'
                  }
                />

                <Textarea
                  label={isEn ? 'Target JD (paste to auto-detect role & match gaps)' : '目标岗位 JD（选填，粘贴自动识别岗位并诊断缺口）'}
                  size="small"
                  rows={3}
                  autoResize
                  value={quickDeriveJd}
                  onChange={(val) => {
                    setQuickDeriveJd(val);
                    if (!quickDeriveRoleTouched && val.trim()) {
                      const meta = extractJobMetadataFromJd(val);
                      const autoLabel = [meta.company, meta.role].filter(Boolean).join(' · ');
                      if (autoLabel) setQuickDeriveRole(autoLabel);
                    }
                  }}
                  placeholder={
                    isEn
                      ? 'Paste job requirements here…'
                      : '粘贴目标岗位职责与任职要求，系统将自动提取硬技能关键词…'
                  }
                />

                <Button
                  type="submit"
                  variant="secondary"
                  size="small"
                  leadingIcon={RiAddLine}
                  disabled={!quickDeriveRole.trim() && !quickDeriveJd.trim()}
                  className="w-full border-accent-500/40 bg-status-blue-background/35 text-status-blue-text hover:border-accent-500/55 hover:bg-status-blue-background/55"
                >
                  {isEn ? 'Create & Switch Tailored Résumé' : '一键派生岗位定向版并切换'}
                </Button>
              </form>

              {/* Current JD Tiered Split & 1-Click Relevance Reorder Quick Card */}
              {currentTieredJd && currentReorderPlan ? (
                <div
                  data-testid="jobs-jd-relevance-card"
                  className="space-y-2.5 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-body-2-semibold text-text-primary">
                      <RiTimerFlashLine className="size-4 shrink-0 text-accent-600" aria-hidden />
                      <span>
                        {isEn
                          ? 'Active JD Tiering & Relevance Reorder'
                          : '当前 JD 分层与相关性一键重排'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <Chip color="blue" variant="caption" className="tabular-nums">
                        {isEn
                          ? `Must ${currentTieredJd.mustHaveKeywords.length}`
                          : `硬门槛 ${currentTieredJd.mustHaveKeywords.length}`}
                      </Chip>
                      <Chip color="cyan" variant="caption" className="tabular-nums">
                        {isEn
                          ? `Bonus ${currentTieredJd.niceToHaveKeywords.length}`
                          : `加分项 ${currentTieredJd.niceToHaveKeywords.length}`}
                      </Chip>
                    </div>
                  </div>
                  <p className="text-caption-1-regular text-text-secondary">
                    {currentReorderPlan.hasRecommendedChange
                      ? isEn
                        ? 'Higher-relevance projects or top bullets can be promoted for this JD while strictly keeping work chronology intact.'
                        : '检测到可按当前 JD 相关性置顶的高匹配项目或段内王牌要点（严守工作经历时间倒序，支持 Ctrl+Z 一步撤销）。'
                      : isEn
                        ? 'Current project order and opening bullets are already well aligned with the active target JD.'
                        : '当前项目顺序与段内要点已处于目标 JD 高相关位次，可切至右侧「HR 6秒视线」检视首屏表现。'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {currentReorderPlan.hasRecommendedChange ? (
                      <Button
                        variant="primary"
                        size="xs"
                        leadingIcon={RiArrowUpLine}
                        onClick={() => {
                          const movedProjects = currentReorderPlan.recommendedProjectOrder.filter(
                            (item) => item.currentIndex !== item.recommendedIndex
                          ).length;
                          const pinnedBullets =
                            currentReorderPlan.experienceBulletPinSuggestions.length;
                          const nextDoc = applyRelevanceReorderToDocument(
                            resumeDoc,
                            currentReorderPlan,
                            { reorderProjects: true, pinTopExperienceBullets: true }
                          );
                          handleApplyRelevanceReorder(
                            nextDoc,
                            isEn
                              ? `Applied JD relevance reorder (${movedProjects} project rank update(s), ${pinnedBullets} top bullet pin(s) — Ctrl+Z to undo)`
                              : `已完成相关性重排（调整 ${movedProjects} 个项目位次、置顶 ${pinnedBullets} 条王牌要点，Ctrl+Z 可一步撤销）`
                          );
                        }}
                      >
                        {isEn ? 'Pin Top-Relevant Projects' : '一键置顶高相关项目'}
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiTimerFlashLine}
                      onClick={() => {
                        setPreviewMode('recruiter-skim');
                        setMobilePane('preview');
                      }}
                    >
                      {isEn ? 'Inspect 6s HR Skim' : '打开 HR 6秒视线'}
                    </Button>
                  </div>
                </div>
              ) : null}

              {/* Compact Secondary Tools: Batch JD Queue & Full Library / Cross-Version Diff */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3.5 shadow-2xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-body-2-semibold text-text-primary">
                      <RiStackLine className="size-4 shrink-0 text-accent-600" aria-hidden />
                      <span>{isEn ? 'Batch JD Queue' : '多 JD 批量排胜率'}</span>
                    </div>
                    <p className="text-caption-1-regular text-text-secondary">
                      {isEn
                        ? 'Rank 3–10 JDs locally and recall buried master evidence.'
                        : '一次粘贴 3–10 个 JD 本地排序胜率并召回母版实证。'}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiStackLine}
                    onClick={() => setIsBatchJdModalOpen(true)}
                    onMouseEnter={preheatBatchJdQueue}
                    onFocus={preheatBatchJdQueue}
                    className="w-full"
                  >
                    {isEn ? 'Open Batch JD Queue' : '多 JD 批量胜率队列'}
                  </Button>
                </div>

                <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3.5 shadow-2xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-body-2-semibold text-text-primary">
                      <RiFileCopy2Line className="size-4 shrink-0 text-foreground-icon-primary" aria-hidden />
                      <span>{isEn ? 'Library & Diff' : '简历库与版本 Diff'}</span>
                    </div>
                    <p className="text-caption-1-regular text-text-secondary">
                      {isEn
                        ? 'Switch master role, free slots, or compare word-level diffs.'
                        : '指定母版、释放槽位，或跨版本对比词级差异。'}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiFileCopy2Line}
                    aria-label={t('studio.jobs.openDocsAndDiffAria')}
                    onClick={() => setIsDocHubOpen(true)}
                    className="w-full"
                  >
                    {t('studio.jobs.openDocsAndDiff')}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Tab 5: Résumé Language & Bilingual Translation Center (zero Emoji + full arrow-key radiogroup + inline section sync overview) */}
          {leftTab === 'bilingual' ? (
            <div data-testid="left-panel-bilingual" className="space-y-3.5">
              {/* Unambiguous Separation Callout (RemixIcon only, zero native Emoji) */}
              <div className="rounded-2xl border border-accent-500/25 bg-status-blue-background/30 p-3.5">
                <div className="flex items-start gap-2.5">
                  <RiGlobalLine className="mt-0.5 size-4 shrink-0 text-accent-600" aria-hidden />
                  <p className="text-caption-1-regular leading-relaxed text-text-secondary">
                    {isEn ? (
                      <>
                        This panel controls{' '}
                        <span className="text-caption-1-semibold text-text-primary">
                          A4 résumé output language & English translation
                        </span>{' '}
                        only. To switch software UI language, click{' '}
                        <span className="inline-flex items-center gap-0.5 text-caption-1-semibold text-text-primary">
                          <RiGlobalLine
                            className="inline size-3.5 align-text-bottom text-accent-600"
                            aria-hidden="true"
                          />
                          <span>UI</span>
                        </span>{' '}
                        in the top-right bar.
                      </>
                    ) : (
                      <>
                        此区域仅控制{' '}
                        <span className="text-caption-1-semibold text-text-primary">
                          A4 简历输出语言与英文翻译
                        </span>
                        ；软件界面语言请点击顶栏右上角{' '}
                        <span className="inline-flex items-center gap-0.5 text-caption-1-semibold text-text-primary">
                          <RiGlobalLine
                            className="inline size-3.5 align-text-bottom text-accent-600"
                            aria-hidden="true"
                          />
                          <span>界面</span>
                        </span>{' '}
                        切换。
                      </>
                    )}
                  </p>
                </div>
              </div>

              {/* Résumé Output Language Mode Cards (bound to resumeDoc.locale + Arrow-key & roving tabIndex) */}
              <div className="space-y-2.5 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
                <div>
                  <h2 className="text-headline-semibold text-text-primary">
                    {isEn ? 'A4 Résumé Output Language' : '简历正文输出语言'}
                  </h2>
                  <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                    {isEn
                      ? 'Changes the language rendered on your A4 résumé sheet and exports.'
                      : '即时切换右侧 A4 纸张与导出文件（PDF / Word）的简历语言形态。'}
                  </p>
                </div>

                {(() => {
                  const contentLocaleOptions = [
                    {
                      id: 'zh-CN' as const,
                      title: isEn ? 'Chinese Only (纯中文)' : '纯中文简历',
                      desc: isEn
                        ? 'Standard Chinese headings and body content for domestic roles.'
                        : '标准中文分节标题与正文，适合国内校招/社招网申。',
                      tag: 'ZH',
                    },
                    {
                      id: 'en-US' as const,
                      title: isEn ? 'English Only (EN)' : '纯英文简历',
                      desc: isEn
                        ? 'Full English headings and translated bullets for global hiring teams.'
                        : '纯英文分节标题与英文履历正文，适合外企与海外岗位。',
                      tag: 'EN',
                    },
                    {
                      id: 'bilingual' as const,
                      title: isEn ? 'Bilingual Side-by-Side (中英双语)' : '中英双语对照',
                      desc: isEn
                        ? 'Displays Chinese and English together for cross-border teams.'
                        : '中文与英文要点同页双语呈现，适合跨国与双语团队。',
                      tag: isEn ? 'ZH / EN' : '双语',
                    },
                  ] as const;

                  return (
                    <div
                      ref={contentLocaleRadioGroupRef}
                      role="radiogroup"
                      aria-label={isEn ? 'A4 résumé output language' : '简历正文输出语言'}
                      className="space-y-2"
                    >
                      {contentLocaleOptions.map((opt, idx) => {
                        const selected = resumeDoc.locale === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            tabIndex={selected ? 0 : -1}
                            onKeyDown={(e) => {
                              let nextIdx: number | null = null;
                              if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                                nextIdx = (idx + 1) % contentLocaleOptions.length;
                              } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                                nextIdx =
                                  (idx - 1 + contentLocaleOptions.length) %
                                  contentLocaleOptions.length;
                              } else if (e.key === 'Home') {
                                nextIdx = 0;
                              } else if (e.key === 'End') {
                                nextIdx = contentLocaleOptions.length - 1;
                              }
                              if (nextIdx === null) return;
                              e.preventDefault();
                              handleSwitchLocale(contentLocaleOptions[nextIdx].id);
                              const radios =
                                contentLocaleRadioGroupRef.current?.querySelectorAll<HTMLElement>(
                                  '[role="radio"]'
                                );
                              radios?.[nextIdx]?.focus();
                            }}
                            onClick={() => handleSwitchLocale(opt.id)}
                            className={cx(
                              'flex w-full cursor-pointer items-start justify-between gap-3 rounded-2xl border p-3 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                              selected
                                ? 'border-accent-500 bg-status-blue-background/35'
                                : 'border-separator-border bg-background-secondary-default/65 hover:border-border-button-hover hover:bg-background-secondary-hover'
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-body-2-semibold text-text-primary">
                                  {opt.title}
                                </span>
                                <Chip color={selected ? 'blue' : 'neutral'} variant="caption">
                                  {opt.tag}
                                </Chip>
                              </div>
                              <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                                {opt.desc}
                              </p>
                            </div>
                            <span
                              aria-hidden
                              className={cx(
                                'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
                                selected
                                  ? 'border-accent-600 bg-accent-600 text-text-white'
                                  : 'border-foreground-icon-tertiary bg-background-primary-default'
                              )}
                            >
                              {selected ? <RiCheckLine className="size-3.5" /> : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* English Translation Coverage + Inline Core Block Status Overview */}
              <div className="space-y-3 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-body-2-semibold text-text-primary">
                    {isEn ? 'English Translation Sync Status' : '英文翻译覆盖与同步进度'}
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {pendingTranslationCount > 0 ? (
                      <Chip color="yellow" variant="caption" className="tabular-nums">
                        {isEn
                          ? `${pendingTranslationCount} pending`
                          : `${pendingTranslationCount} 个区块待同步`}
                      </Chip>
                    ) : translationStatus.hasOverlay ? (
                      <Chip color="lime" variant="caption">
                        {isEn ? 'All synced' : '已全部同步'}
                      </Chip>
                    ) : (
                      <Chip color="neutral" variant="caption">
                        {isEn ? 'Not translated yet' : '尚未生成英译'}
                      </Chip>
                    )}
                    {translationStatus.lockedBlockIds.length > 0 ? (
                      <Chip color="blue" variant="caption" className="tabular-nums">
                        {isEn
                          ? `${translationStatus.lockedBlockIds.length} locked`
                          : `${translationStatus.lockedBlockIds.length} 处手修锁定`}
                      </Chip>
                    ) : null}
                  </div>
                </div>

                <ProgressBar
                  label={isEn ? 'Block translation coverage' : '区块英文覆盖率'}
                  value={translationCoveragePct}
                  valueLabel={`${translationStatus.coveredBlockCount} / ${translationStatus.totalBlockCount} (${translationCoveragePct}%)`}
                  size="md"
                />

                {/* Inline Core Section Sync Overview */}
                {(() => {
                  const staleSet = new Set(translationStatus.staleBlockIds);
                  const lockedSet = new Set(translationStatus.lockedBlockIds);
                  const sectionGroups: Array<{
                    key: string;
                    label: string;
                    ids: string[];
                  }> = [
                    {
                      key: 'basics',
                      label: isEn ? 'Basics & Summary' : '基础信息与总结',
                      ids: ['basics'],
                    },
                    ...(resumeDoc.experience.length > 0
                      ? [
                          {
                            key: 'experience',
                            label: isEn
                              ? `Experience (${resumeDoc.experience.length})`
                              : `工作经历（${resumeDoc.experience.length} 段）`,
                            ids: resumeDoc.experience.map((e) => `exp:${e.id}`),
                          },
                        ]
                      : []),
                    ...(resumeDoc.projects.length > 0
                      ? [
                          {
                            key: 'projects',
                            label: isEn
                              ? `Projects (${resumeDoc.projects.length})`
                              : `核心项目（${resumeDoc.projects.length} 个）`,
                            ids: resumeDoc.projects.map((p) => `proj:${p.id}`),
                          },
                        ]
                      : []),
                    ...(resumeDoc.skills.length > 0
                      ? [
                          {
                            key: 'skills',
                            label: isEn
                              ? `Skills (${resumeDoc.skills.length})`
                              : `专业技能（${resumeDoc.skills.length} 组）`,
                            ids: resumeDoc.skills.map((s) => `skill:${s.id}`),
                          },
                        ]
                      : []),
                    ...(resumeDoc.education.length > 0
                      ? [
                          {
                            key: 'education',
                            label: isEn
                              ? `Education (${resumeDoc.education.length})`
                              : `教育背景（${resumeDoc.education.length} 段）`,
                            ids: resumeDoc.education.map((ed) => `edu:${ed.id}`),
                          },
                        ]
                      : []),
                  ];

                  return (
                    <div
                      data-testid="bilingual-section-status-list"
                      className="divide-y divide-separator-border rounded-2xl border border-separator-border bg-background-secondary-default/65"
                    >
                      {sectionGroups.map((group) => {
                        const lockedCount = group.ids.filter((id) => lockedSet.has(id)).length;
                        const pendingCount = group.ids.filter(
                          (id) => staleSet.has(id) && !lockedSet.has(id)
                        ).length;
                        const allLocked = lockedCount === group.ids.length && group.ids.length > 0;
                        const statusMeta = !translationStatus.hasOverlay
                          ? {
                              color: 'neutral' as const,
                              text: isEn ? 'Untranslated' : '待首次翻译',
                            }
                          : allLocked
                            ? {
                                color: 'blue' as const,
                                text: isEn ? 'Locked' : '已手修锁定',
                              }
                            : pendingCount > 0
                              ? {
                                  color: 'yellow' as const,
                                  text:
                                    group.ids.length > 1
                                      ? isEn
                                        ? `${pendingCount}/${group.ids.length} pending`
                                        : `${pendingCount}/${group.ids.length} 待同步`
                                      : isEn
                                        ? 'Pending sync'
                                        : '待同步',
                                }
                              : {
                                  color: 'lime' as const,
                                  text: isEn ? 'Synced' : '已同步',
                                };

                        return (
                          <div
                            key={group.key}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-caption-1-regular"
                          >
                            <span className="truncate text-text-primary">{group.label}</span>
                            <Chip color={statusMeta.color} variant="caption" className="shrink-0">
                              {statusMeta.text}
                            </Chip>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}

                {isTranslating ? (
                  <div
                    role="status"
                    data-testid="bilingual-shard-progress-banner"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent-500/30 bg-status-blue-background/35 px-3 py-2 text-caption-1-medium text-status-blue-text"
                  >
                    <span className="min-w-0 flex-1 truncate tabular-nums">
                      {translationProgress
                        ? t('studio.bilingual.progressSyncing', {
                            synced: translationProgress.synced,
                            total: translationProgress.total,
                          })
                        : t('studio.bilingual.progressStarting')}
                    </span>
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiStopCircleLine}
                      onClick={handleCancelTranslation}
                    >
                      {t('studio.bilingual.cancelSync')}
                    </Button>
                  </div>
                ) : null}

                <div className="flex flex-col gap-2">
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={RiTranslate2}
                    disabled={isTranslating}
                    onClick={() => setIsEnglishModalOpen(true)}
                    onMouseEnter={preheatEnglishTranslation}
                    onFocus={preheatEnglishTranslation}
                    className="w-full border-accent-500/40 bg-status-blue-background/35 text-status-blue-text hover:border-accent-500/55 hover:bg-status-blue-background/55"
                  >
                    {isTranslating
                      ? t('studio.header.bilingualSyncing')
                      : isEn
                        ? 'Open Bilingual Translation & Glossary Studio'
                        : '打开双语分块精译与术语表工坊'}
                  </Button>

                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiFileCopy2Line}
                    disabled={!translationStatus.hasOverlay || translationStatus.coveredBlockCount === 0}
                    onClick={() => handleDeriveStandaloneEnglish()}
                    className="w-full"
                  >
                    {isEn ? 'Derive Standalone English Edition' : '快速派生独立英文版'}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Tab 6: Delivery & Export Center (Pre-send 4-point checklist + Delivery Pack + clear export hierarchy) */}
          {leftTab === 'delivery' ? (
            <div data-testid="left-panel-delivery" className="space-y-3.5">
              {/* Pre-Delivery 4-Point Final Checklist (Instant value on open!) */}
              {(() => {
                const hasMeasuredPages = Boolean(
                  physicalMetrics &&
                    physicalMetrics.measured !== false &&
                    physicalMetrics.contentHeightPx > 0
                );
                const pageFitOk = hasMeasuredPages
                  ? physicalMetrics!.actualPageCount === 1
                  : auditReport.pageFitStatus === 'ideal-one-page';
                const missingContacts = [
                  !resumeDoc.basics.fullName.trim() ? (isEn ? 'Name' : '姓名') : null,
                  !resumeDoc.basics.phone.trim() ? (isEn ? 'Phone' : '手机') : null,
                  !resumeDoc.basics.email.trim() ? (isEn ? 'Email' : '邮箱') : null,
                ].filter((item): item is string => Boolean(item));
                const contactsOk = missingContacts.length === 0;
                const atsScoreOk = auditReport.overallScore >= 80;

                return (
                  <div
                    data-testid="delivery-precheck-card"
                    className="space-y-2.5 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <RiShieldCheckLine className="size-4 shrink-0 text-accent-600" aria-hidden />
                        <h2 className="text-body-2-semibold text-text-primary">
                          {isEn ? 'Pre-Send 4-Point Checklist' : '投递前 4 项终检清单'}
                        </h2>
                      </div>
                      <Chip
                        color={pageFitOk && contactsOk && atsScoreOk ? 'lime' : 'blue'}
                        variant="caption"
                      >
                        {pageFitOk && contactsOk && atsScoreOk
                          ? isEn
                            ? 'Ready'
                            : '已就绪'
                          : isEn
                            ? 'Review before sending'
                            : '投递前核对'}
                      </Chip>
                    </div>

                    <div className="divide-y divide-separator-border rounded-2xl border border-separator-border bg-background-secondary-default/65">
                      {/* 1. One-Page A4 Fit */}
                      <div className="flex items-center justify-between gap-2 px-3 py-2 text-caption-1-regular">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {pageFitOk ? (
                            <RiCheckboxCircleLine className="size-3.5 shrink-0 text-status-lime-text" aria-hidden />
                          ) : (
                            <RiAlertLine className="size-3.5 shrink-0 text-status-orange-text" aria-hidden />
                          )}
                          <span className="truncate text-text-primary">
                            {isEn ? '1-Page A4 Fit' : '1 页 A4 适配'}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="text-caption-2-medium text-text-secondary tabular-nums">
                            {hasMeasuredPages
                              ? `${physicalMetrics!.actualFillPercent}% · ${physicalMetrics!.actualPageCount}${isEn ? 'p' : ' 页'}`
                              : `${auditReport.estimatedPageFillPercent}%`}
                          </span>
                          {hasMeasuredPages && physicalMetrics!.actualPageCount > 1 ? (
                            <Button
                              variant="secondary"
                              size="xs"
                              onClick={handleAutoFitOnePage}
                              className="h-5 px-1.5 text-caption-2-semibold"
                            >
                              {isEn ? 'Fit 1p' : '压至一页'}
                            </Button>
                          ) : null}
                        </div>
                      </div>

                      {/* 2. Privacy Mask Sync Toggle */}
                      <div className="flex items-center justify-between gap-2 px-3 py-2 text-caption-1-regular">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {privacyMask ? (
                            <RiEyeOffLine className="size-3.5 shrink-0 text-status-blue-text" aria-hidden />
                          ) : (
                            <RiEyeLine className="size-3.5 shrink-0 text-foreground-icon-secondary" aria-hidden />
                          )}
                          <span className="truncate text-text-primary">
                            {isEn ? 'Privacy Redaction' : '脱敏保护开关'}
                          </span>
                        </div>
                        <Button
                          variant="secondary"
                          size="xs"
                          aria-pressed={privacyMask}
                          onClick={() => setPrivacyMask((v) => !v)}
                          className={cx('h-6 px-2', privacyMask && TONAL_SOFT_ACTIVE_CLASS)}
                        >
                          {privacyMask
                            ? isEn
                              ? 'Masked ON'
                              : '已开启脱敏'
                            : isEn
                              ? 'Full Name'
                              : '实名完整'}
                        </Button>
                      </div>

                      {/* 3. Contact Completeness */}
                      <div className="flex items-center justify-between gap-2 px-3 py-2 text-caption-1-regular">
                        <div className="flex min-w-0 items-center gap-1.5">
                          {contactsOk ? (
                            <RiCheckboxCircleLine className="size-3.5 shrink-0 text-status-lime-text" aria-hidden />
                          ) : (
                            <RiAlertLine className="size-3.5 shrink-0 text-status-orange-text" aria-hidden />
                          )}
                          <span className="truncate text-text-primary">
                            {isEn ? 'Contact Details' : '联系方式完整度'}
                          </span>
                        </div>
                        {contactsOk ? (
                          <span className="shrink-0 text-caption-2-medium text-status-lime-text">
                            {isEn ? 'Name · Phone · Email OK' : '姓名 / 手机 / 邮箱齐全'}
                          </span>
                        ) : (
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                              setLeftTab('editor');
                              setEditorSection('basics');
                              setMobilePane('workbench');
                            }}
                            className="h-5 px-1.5 text-caption-2-semibold text-status-orange-text"
                          >
                            {isEn
                              ? `Missing ${missingContacts.join(', ')}`
                              : `补全 ${missingContacts.join(' / ')}`}
                          </Button>
                        )}
                      </div>

                      {/* 4. Current ATS Score */}
                      <div className="flex items-center justify-between gap-2 px-3 py-2 text-caption-1-regular">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <RiStethoscopeLine className="size-3.5 shrink-0 text-accent-600" aria-hidden />
                          <span className="truncate text-text-primary">
                            {isEn ? 'ATS Audit Score' : '当前 ATS 体检分'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setLeftTab('clinic');
                            setMobilePane('workbench');
                          }}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md text-caption-2-semibold text-accent-600 tabular-nums transition-opacity hover:opacity-80 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                        >
                          <span>
                            {auditReport.overallScore}/100 ({auditReport.grade}
                            {isEn ? '' : ' 级'})
                          </span>
                          <RiArrowRightLine className="size-3" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Flagship Hero Card: Zero-Key Job Delivery Pack */}
              <div className="space-y-3 rounded-3xl border border-accent-500/35 bg-background-primary-default p-4 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-status-blue-background text-accent-600">
                      <RiArchiveLine className="size-4.5" aria-hidden />
                    </span>
                    <h3 className="text-body-semibold text-text-primary">
                      {isEn ? 'Zero-Key Job Delivery Pack' : '无 Key 一岗一投递包'}
                    </h3>
                  </div>
                  <Chip color="lime" variant="caption">
                    {isEn ? '0 Key · Local' : '无需 API Key'}
                  </Chip>
                </div>
                <p className="text-caption-1-regular leading-relaxed text-text-secondary">
                  {isEn
                    ? 'Preview and bundle tailored Word (.docx), zero-fabrication cover letter, targeted interview follow-up questions, and change receipt in one click.'
                    : '基于当前简历与目标 JD 在本地零编造生成：定制 Word (.docx) + 零编造求职信 + 面试追问提纲 + 变更回执，全部内容免费完整预览。'}
                </p>
                <Button
                  variant="secondary"
                  size="small"
                  leadingIcon={RiArchiveLine}
                  onClick={() => openDeliveryPackModal('receipt')}
                  onMouseEnter={preheatJobDeliveryPack}
                  onFocus={preheatJobDeliveryPack}
                  className="w-full border-accent-500/40 bg-status-blue-background/35 text-status-blue-text hover:border-accent-500/55 hover:bg-status-blue-background/55"
                >
                  {isEn ? 'Open Job Delivery Pack' : '打开岗位投递包'}
                </Button>
              </div>

              {/* Practical Utility Matrix: Quick Apply + Version Snapshots */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3.5 shadow-2xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-body-2-semibold text-text-primary">
                      <RiClipboardLine className="size-4 shrink-0 text-accent-600" aria-hidden />
                      <span>{isEn ? 'Quick-Apply Copy' : '网申表单一键复制'}</span>
                    </div>
                    <p className="text-caption-1-regular text-text-secondary">
                      {isEn
                        ? 'Copy clean plain-text fields for Beisen, Moka, and portal forms.'
                        : '按北森 / Moka / 大厂官网字段拆解纯文本，点击即复制。'}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiClipboardLine}
                    onClick={handleOpenQuickApply}
                    className="w-full"
                  >
                    {isEn ? 'Open Quick-Apply' : '打开网申复制'}
                  </Button>
                </div>

                <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3.5 shadow-2xs">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex items-center gap-1.5 text-body-2-semibold text-text-primary">
                        <RiHistoryLine className="size-4 shrink-0 text-accent-600" aria-hidden />
                        <span>{isEn ? 'Snapshots' : '历史版本快照'}</span>
                      </span>
                      <Chip color="neutral" variant="caption" className="tabular-nums">
                        {snapshots.length}/{capabilities.maxStoredSnapshots}
                      </Chip>
                    </div>
                    <p className="text-caption-1-regular text-text-secondary">
                      {isEn
                        ? 'Save milestones and roll back safely before major edits.'
                        : '定格关键版本与老简历基线，随时一键无损回滚。'}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiHistoryLine}
                    onClick={() => setIsSnapshotDrawerOpen(true)}
                    className="w-full"
                  >
                    {isEn ? 'Manage Snapshots' : '管理版本快照'}
                  </Button>
                </div>
              </div>

              {/* Export Formats with Corrected Visual Hierarchy (M8: High-freq PDF/Word prominent, low-freq backup muted link) */}
              <div className="space-y-2.5 rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
                <h3 className="text-body-2-semibold text-text-primary">
                  {isEn ? 'Export & Local Backup' : '单文件导出与本地备份'}
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={RiPrinterLine}
                    disabled={isPdfExporting}
                    onClick={() => handleExportPdf()}
                    className="w-full justify-start border-accent-500/40 bg-status-blue-background/35 text-status-blue-text hover:border-accent-500/55 hover:bg-status-blue-background/55"
                  >
                    {isEn ? 'Vector PDF' : '矢量 PDF'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={RiFileWord2Line}
                    onClick={handleExportDocx}
                    className="w-full justify-start"
                  >
                    {isEn ? 'Word (.docx)' : '原生 Word'}
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiFileCodeLine}
                      onClick={handleExportJsonResume}
                      className="w-full justify-start"
                    >
                      JSON Resume
                    </Button>
                    <p className="px-1 text-caption-2-regular text-text-tertiary">
                      {isEn ? 'Open standard schema' : 'JSON Resume 标准格式'}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiFileTextLine}
                      onClick={handleExportMarkdown}
                      className="w-full justify-start"
                    >
                      Markdown (.md)
                    </Button>
                    <p className="px-1 text-caption-2-regular text-text-tertiary">
                      {isEn ? 'Plain-text / blog reuse' : '纯文本 / 个人主页复用'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator-border pt-2.5">
                  <button
                    type="button"
                    data-testid="delivery-source-backup-link"
                    onClick={handleExportSourceJson}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-caption-1-medium text-text-secondary transition-colors hover:text-text-primary outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <RiFileCodeLine className="size-3.5 shrink-0 text-foreground-icon-tertiary" aria-hidden />
                    <span>{isEn ? 'Export studio backup (.json)' : '导出源码备份 (.json)'}</span>
                  </button>
                  <span className="text-caption-2-regular text-text-tertiary">
                    {isEn ? 'Full studio backup file' : '工作台完整备份文件'}
                  </span>
                </div>
              </div>
            </div>
          ) : null}
          </div>
          <ScrollFade
            progress={workbenchScrollFade.progress}
            surfaceClassName="from-background-secondary-default"
          />
        </aside>

        {/* Interactive Split Resizer Handle (Desktop lg+) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('studio.header.splitResizerAria')}
          aria-valuemin={420}
          aria-valuemax={1000}
          aria-valuenow={workbenchWidth}
          tabIndex={0}
          title={t('studio.header.splitResizerTitle')}
          onPointerDown={handleStartSplitResize}
          onDoubleClick={() => setWorkbenchWidth(computeDefaultWorkbenchWidth())}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setWorkbenchWidth((w) => clampWorkbenchWidth(w - 24));
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              setWorkbenchWidth((w) => clampWorkbenchWidth(w + 24));
            }
          }}
          className={cx(
            'no-print group relative hidden w-2 shrink-0 cursor-col-resize items-center justify-center border-x border-separator-border/70 bg-background-secondary-default/70 transition-colors hover:bg-accent-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring lg:flex',
            isResizingSplit ? 'bg-accent-500/20' : ''
          )}
        >
          <span
            className={cx(
              'h-10 w-1 rounded-full transition-colors',
              isResizingSplit
                ? 'bg-accent-600'
                : 'bg-border-button-default group-hover:bg-accent-500'
            )}
          />
        </div>

        {/* Zone 3: Permanently Pinned Live A4 Canvas Stage (Never blanks out while left scrolls) */}
        <section
          id="print-stage-wrapper"
          className={cx(
            'studio-canvas-stage min-h-0 flex-1 flex-col overflow-hidden lg:flex',
            mobilePane === 'preview' ? 'flex' : 'hidden'
          )}
        >
          <div
            data-testid="preview-stage-toolbar"
            className={cx(
              'no-print flex shrink-0 items-center justify-between gap-x-2 gap-y-1.5 border-b border-separator-border bg-background-primary-default/90 px-2.5 py-1.5 backdrop-blur-xs sm:px-3.5',
              !showTryOnDock && 'flex-wrap'
            )}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                title={currentTemplateName}
                className="min-w-0 truncate text-body-2-medium text-text-primary"
              >
                {currentTemplateName}
              </span>
              <Chip
                color={
                  isUnlimitedCvMode
                    ? 'blue'
                    : (isMeasuredPreview
                          ? physicalMetrics.actualFillPercent <= 100 && physicalMetrics.actualFillPercent >= 70
                          : auditReport.pageFitStatus === 'ideal-one-page')
                      ? 'lime'
                      : (isMeasuredPreview ? physicalMetrics.actualFillPercent < 70 : auditReport.pageFitStatus === 'underfilled')
                        ? 'neutral'
                        : 'orange'
                }
                variant="caption"
                className="shrink-0"
                title={previewFillLabel}
              >
                {useTryOnToolsMenu && isMeasuredPreview
                  ? `${physicalMetrics.actualPageCount} ${t('studio.preview.pageUnit')}`
                  : previewFillLabel}
              </Chip>
              {previewMode === 'a4-paper' &&
              !useTryOnToolsMenu &&
              (canFitPreviewOnePage || currentCompactLevel > 0 || isOnePageFitterBlocked) ? (
                <div className="flex shrink-0 items-center gap-1">
                  {isOnePageFitterBlocked ? (
                    <>
                      <Button
                        variant="secondary"
                        size="xs"
                        leadingIcon={RiContractUpDownLine}
                        disabled
                        aria-label={t('studio.preview.fitOnePage')}
                        title={onePageDisabledTooltip}
                        iconOnly={showTryOnDock}
                        className="shrink-0"
                      >
                        {t('studio.preview.fitOnePage')}
                      </Button>
                      {!showTryOnDock ? (
                        <Chip
                          color="blue"
                          variant="caption"
                          data-testid="cv-multipage-guard-badge"
                          title={onePageDisabledTooltip}
                          className="shrink-0"
                        >
                          {isUnlimitedCvMode
                            ? isEn
                              ? 'Multi-page CV · Free'
                              : '长 CV 多页保护 · 免费'
                            : isEn
                              ? 'No 1-page clamp'
                              : '已关闭强压一页'}
                        </Chip>
                      ) : null}
                    </>
                  ) : canFitPreviewOnePage ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiContractUpDownLine}
                      aria-label={t('studio.preview.fitOnePage')}
                      title={t('studio.preview.fitOnePage')}
                      iconOnly={showTryOnDock}
                      onClick={handleAutoFitOnePage}
                      className="shrink-0 border-accent-500/35 bg-status-blue-background/40 text-status-blue-text hover:bg-status-blue-background/65"
                    >
                      {t('studio.preview.fitOnePage')}
                    </Button>
                  ) : null}
                  {currentCompactLevel > 0 ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      leadingIcon={RiRestartLine}
                      aria-label={t('studio.preview.resetFit')}
                      title={t('studio.preview.resetFit')}
                      iconOnly={showTryOnDock}
                      onClick={handleResetCompactLevel}
                      className="shrink-0"
                    >
                      {t('studio.preview.resetFit')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className={cx('flex items-center gap-1.5', !showTryOnDock && 'flex-wrap')}>
              {useTryOnToolsMenu ? (
                <Dropdown>
                  <DropdownTrigger
                    aria-label={t('studio.preview.tools')}
                    className={cx(buttonStyles.base, buttonStyles.size.xs, buttonStyles.variant.secondary, buttonStyles.iconOnlySize.xs, 'shrink-0')}
                  >
                    <RiMore2Line className="size-3.5" aria-hidden />
                  </DropdownTrigger>
                  <DropdownPopover aria-label={t('studio.preview.tools')} placement="bottom end" variant="compact">
                    <DropdownItem onSelect={openBilingualPanel}>
                      <RiTranslate2 className="size-4 shrink-0" aria-hidden />
                      {contentLocaleBadgeLabel}
                    </DropdownItem>
                    <DropdownItem selected={privacyMask} onSelect={() => setPrivacyMask((value) => !value)}>
                      <RiEyeOffLine className="size-4 shrink-0" aria-hidden />
                      {t('studio.preview.mask')}
                    </DropdownItem>
                    <DropdownItem selected={highlightMetrics} onSelect={() => setHighlightMetrics((value) => !value)}>
                      <RiSparkling2Line className="size-4 shrink-0" aria-hidden />
                      {t('studio.preview.metrics')}
                    </DropdownItem>
                    {canFitPreviewOnePage && !isOnePageFitterBlocked ? (
                      <DropdownItem onSelect={handleAutoFitOnePage}>{t('studio.preview.fitOnePage')}</DropdownItem>
                    ) : null}
                    {currentCompactLevel > 0 ? (
                      <DropdownItem onSelect={handleResetCompactLevel}>{t('studio.preview.resetFit')}</DropdownItem>
                    ) : null}
                  </DropdownPopover>
                </Dropdown>
              ) : (
                <button
                  type="button"
                  data-testid="canvas-content-locale-pill"
                  onClick={openBilingualPanel}
                  title={
                    isEn
                      ? 'Current A4 résumé content language — click to open Bilingual panel'
                      : '当前简历正文输出语言，点击前往左侧「双语」面板切换或精译'
                  }
                  aria-label={
                    isEn
                      ? `${contentLocaleBadgeLabel} — open Bilingual panel`
                      : `${contentLocaleBadgeLabel}（点击前往左侧双语面板）`
                  }
                  className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border border-separator-border bg-background-secondary-default px-2 text-caption-2-medium text-text-secondary transition-colors hover:border-border-button-hover hover:bg-background-secondary-hover hover:text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <RiTranslate2 className="size-3 shrink-0 text-accent-600" aria-hidden />
                  <span className={showTryOnDock ? 'sr-only' : undefined}>{contentLocaleBadgeLabel}</span>
                </button>
              )}

              {previewMode === 'a4-paper' && !useTryOnToolsMenu ? (
                <>
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={privacyMask ? RiEyeOffLine : RiEyeLine}
                    aria-label={privacyMask ? t('studio.preview.masked') : t('studio.preview.mask')}
                    title={privacyMask ? t('studio.preview.masked') : t('studio.preview.mask')}
                    aria-pressed={privacyMask}
                    onClick={() => setPrivacyMask((v) => !v)}
                    className={cx(
                      'shrink-0 active:scale-[0.97]',
                      privacyMask && TONAL_SOFT_ACTIVE_CLASS,
                      compactPreviewButtons && 'size-6 gap-0 p-0'
                    )}
                    contentClassName={compactPreviewButtons ? 'hidden' : undefined}
                  >
                    {privacyMask ? t('studio.preview.masked') : t('studio.preview.mask')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiSparkling2Line}
                    aria-label={
                      highlightMetrics ? t('studio.preview.metrics') : t('studio.preview.plain')
                    }
                    title={highlightMetrics ? t('studio.preview.metrics') : t('studio.preview.plain')}
                    aria-pressed={highlightMetrics}
                    onClick={() => setHighlightMetrics((v) => !v)}
                    className={cx(
                      'shrink-0 active:scale-[0.97]',
                      highlightMetrics && TONAL_SOFT_ACTIVE_CLASS,
                      compactPreviewButtons && 'size-6 gap-0 p-0'
                    )}
                    contentClassName={compactPreviewButtons ? 'hidden' : undefined}
                  >
                    {highlightMetrics ? t('studio.preview.metrics') : t('studio.preview.plain')}
                  </Button>
                </>
              ) : null}
              {previewMode === 'a4-paper' ? (
                <div className="flex shrink-0 items-center gap-1">
                  {previewStageWidth >= 680 ? (
                    <div className="flex w-[76px] items-center 2xl:w-[96px]">
                      <Slider
                        aria-label={t('studio.preview.zoomLabel')}
                        thumbLabel={t('studio.preview.zoomLabel')}
                        showTooltip={false}
                        minValue={MIN_ZOOM_PERCENT}
                        maxValue={MAX_ZOOM_PERCENT}
                        step={5}
                        value={zoomPercent}
                        onChange={(val) => {
                          setIsAutoFitZoom(false);
                          setZoomPercent(val);
                        }}
                      />
                    </div>
                  ) : (
                    <Button
                      variant="secondary"
                      size="xs"
                      iconOnly
                      leadingIcon={RiSubtractLine}
                      aria-label={t('studio.preview.zoomOut')}
                      disabled={zoomPercent <= MIN_ZOOM_PERCENT}
                      onClick={() => {
                        setIsAutoFitZoom(false);
                        setZoomPercent((prev) => Math.max(MIN_ZOOM_PERCENT, prev - 5));
                      }}
                      className="shrink-0"
                    />
                  )}
                  <span className="w-9 shrink-0 text-center font-mono text-caption-1-medium text-text-secondary tabular-nums">
                    {zoomPercent}%
                  </span>
                  {previewStageWidth < 680 ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      iconOnly
                      leadingIcon={RiAddLine}
                      aria-label={t('studio.preview.zoomIn')}
                      disabled={zoomPercent >= MAX_ZOOM_PERCENT}
                      onClick={() => {
                        setIsAutoFitZoom(false);
                        setZoomPercent((prev) => Math.min(MAX_ZOOM_PERCENT, prev + 5));
                      }}
                      className="shrink-0"
                    />
                  ) : null}
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={showTryOnDock ? RiFullscreenLine : undefined}
                    iconOnly={showTryOnDock}
                    aria-label={t('studio.preview.fitStage')}
                    aria-pressed={isAutoFitZoom}
                    onClick={handleFitPreviewToStage}
                    title={
                      isEn
                        ? 'Auto-fit full A4 page to viewport height & width'
                        : '自动适高完整展示整张 A4 纸张'
                    }
                    className={cx(
                      'shrink-0 active:scale-[0.97]',
                      isAutoFitZoom && TONAL_SOFT_ACTIVE_CLASS
                    )}
                  >
                    {t('studio.preview.fitStage')}
                  </Button>
                </div>
              ) : null}

              <SegmentedControl
                aria-label={t('studio.preview.modeSwitch')}
                className="shrink-0"
                selectedKeys={[previewMode]}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0];
                  if (first) setPreviewMode(String(first) as RightPreviewMode);
                }}
              >
                <SegmentedControlItem id="a4-paper" className="gap-1 px-2 py-0.5 text-caption-1-medium">
                  <RiEyeLine className="size-3.5" aria-hidden />
                  <span className={showTryOnDock ? 'sr-only' : undefined}>{t('studio.preview.sheet')}</span>
                </SegmentedControlItem>
                <SegmentedControlItem
                  id="ats-xray"
                  aria-label={t('studio.preview.atsXray')}
                  className="gap-1 px-2 py-0.5 text-caption-1-medium"
                >
                  <RiFileSearchLine className="size-3.5" aria-hidden />
                  <span className={showTryOnDock ? 'sr-only' : undefined}>
                    {previewStageWidth < 580
                      ? t('studio.preview.atsXrayShort')
                      : t('studio.preview.atsXray')}
                  </span>
                </SegmentedControlItem>
                <SegmentedControlItem
                  id="recruiter-skim"
                  aria-label={isEn ? '6s HR Skim' : 'HR 6秒视线'}
                  className="gap-1 px-2 py-0.5 text-caption-1-medium"
                >
                  <RiTimerFlashLine className="size-3.5" aria-hidden />
                  <span className={showTryOnDock ? 'sr-only' : undefined}>
                    {previewStageWidth < 580
                      ? isEn
                        ? '6s HR'
                        : 'HR 6秒'
                      : isEn
                        ? '6s HR Skim'
                        : 'HR 6秒视线'}
                  </span>
                </SegmentedControlItem>
              </SegmentedControl>
            </div>
          </div>

          {/* Independently Scrollable Centered Paper Viewport with BoardUI ScrollFade */}
          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <div
              ref={previewViewportRef}
              onScroll={previewScrollFade.onScroll}
              className={cx(
                'print-sheet-scroll-container flex min-h-0 flex-1 overflow-auto p-2.5 sm:p-6',
                showTryOnDock && 'scroll-pb-24'
              )}
            >
              {previewMode === 'a4-paper' ? (
                <div
                  className={cx('a4-preview-scale-outer', showTryOnDock && 'mb-24 sm:mb-14')}
                  style={
                    {
                      '--a4-scale': String(a4Scale),
                      '--a4-content-h':
                        physicalMetrics &&
                        physicalMetrics.measured !== false &&
                        physicalMetrics.contentHeightPx > 0
                          ? `${Math.ceil(physicalMetrics.contentHeightPx)}px`
                          : '297mm',
                    } as React.CSSProperties
                  }
                >
                  <div ref={compareStageRef} className="a4-preview-scale-host relative">
                    <ResumeSheetRenderer
                      document={renderedSheetDoc}
                      sheetRef={sheetRef}
                      convergeRef={sheetConvergeRef}
                      privacyMask={effectivePrintPrivacyMask}
                      highlightMetrics={highlightMetrics}
                      previewTemplateId={exportFallbackTemplateId ?? activePreviewTemplateId}
                      previewAccentColor={
                        exportFallbackTemplateId
                          ? freeExportAccentColor
                          : previewAccentColor || previewLayoutPatch?.accentColor || null
                      }
                      avatarUrl={effectivePreviewAvatarUrl}
                      transitionKey={canvasTransitionKey}
                      overflowMm={
                        isOnePageFitterBlocked || physicalMetrics?.measured === false
                          ? undefined
                          : physicalMetrics?.overflowMm
                      }
                      onOnePageFit={isOnePageFitterBlocked ? undefined : fitOnePageFromCanvas}
                      isOnePageFitting={isOnePageFitting}
                      justConvergedOnePage={justConvergedOnePage}
                      onSelectCanvasBlock={handleSelectCanvasBlock}
                      inkSafePrint={inkSafePrint}
                      onPhysicalMetricsChange={handlePhysicalMetricsChange}
                    />

                    {/* 50/50 Live Split Curtain Overlay: Free Single-Column (Left) vs Pro Flagship (Right) */}
                    {isTryOnCompareMode &&
                    activePreviewTemplateId &&
                    !exportFallbackTemplateId ? (
                      <div
                        data-testid="canvas-tryon-compare-overlay"
                        className="no-print pointer-events-none absolute inset-0 z-30 overflow-hidden"
                      >
                        <div
                          aria-hidden="true"
                          className="absolute inset-0"
                          style={{
                            clipPath: `inset(0 ${100 - tryOnCompareSplit}% 0 0)`,
                          }}
                        >
                          <ResumeSheetRenderer
                            document={compareSheetDoc}
                            privacyMask={effectivePrintPrivacyMask}
                            highlightMetrics={highlightMetrics}
                            previewTemplateId={exportTemplateId}
                            previewAccentColor={freeExportAccentColor}
                            avatarUrl={effectivePreviewAvatarUrl}
                            thumbnailMode
                          />
                        </div>

                        <span className="absolute start-3 top-3 inline-flex items-center rounded-full border border-separator-border bg-background-primary-default/92 px-2.5 py-1 text-caption-2-semibold text-text-primary shadow-sm backdrop-blur-xs">
                          {t('studio.preview.compareFreeLabel')}
                        </span>
                        <span className="absolute end-3 top-3 inline-flex items-center rounded-full bg-accent-600 px-2.5 py-1 text-caption-2-semibold text-text-white shadow-sm">
                          {t('studio.preview.compareProLabel', { name: currentTemplateName })}
                        </span>

                        <div
                          role="slider"
                          tabIndex={0}
                          aria-label={t('studio.preview.compareHandleAria')}
                          aria-valuemin={10}
                          aria-valuemax={90}
                          aria-valuenow={Math.round(tryOnCompareSplit)}
                          onPointerDown={handleStartCompareDrag}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowLeft') {
                              e.preventDefault();
                              setTryOnCompareSplit((prev) => Math.max(10, prev - 5));
                            } else if (e.key === 'ArrowRight') {
                              e.preventDefault();
                              setTryOnCompareSplit((prev) => Math.min(90, prev + 5));
                            }
                          }}
                          style={{ left: `${tryOnCompareSplit}%` }}
                          className="pointer-events-auto absolute inset-y-0 -translate-x-1/2 cursor-ew-resize px-2 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                        >
                          <div className="relative flex h-full w-0.5 items-center justify-center bg-accent-600 shadow-sm">
                            <span className="flex size-8 items-center justify-center rounded-full border border-accent-600 bg-background-primary-default text-accent-600 shadow-md">
                              <RiArrowLeftRightLine className="size-4" aria-hidden />
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : previewMode === 'ats-xray' ? (
                <Suspense fallback={<Skeleton className="h-[600px] w-full max-w-[210mm] rounded-3xl" />}>
                  <AtsXrayInspector
                    document={effectiveRenderDoc}
                    audit={auditReport}
                    activeTemplateId={effectiveDisplayTemplateId}
                    rawExtractedText={resumeDoc.importMeta?.rawText || undefined}
                    onLocateSection={handleLocateAtsXraySection}
                    onAdoptKeyword={handleAdoptMissingKeyword}
                    onOpenImportModal={() => openImportModalFromElement()}
                    onOpenQuickApplyCopy={() => setIsQuickApplyOpen(true)}
                  />
                </Suspense>
              ) : (
                <Suspense fallback={<Skeleton className="h-[600px] w-full max-w-[210mm] rounded-3xl" />}>
                  <RecruiterSkimInspector
                    document={effectiveRenderDoc}
                    audit={auditReport}
                    activeTemplateId={effectiveDisplayTemplateId}
                    onLocateIssue={handleLocateIssue}
                    onApplyRelevanceReorder={handleApplyRelevanceReorder}
                    onHideAvatar={handleHideAvatarForCompliance}
                    onAlignHeadline={handleAlignHeadlineToTarget}
                    onAdoptKeyword={handleAdoptMissingKeyword}
                  />
                </Suspense>
              )}
            </div>
            <ScrollFade
              progress={previewScrollFade.progress}
              surfaceClassName={
                isDark ? 'from-background-secondary-default' : 'from-background-tertiary-default'
              }
              className="no-print"
            />
            {showTryOnDock ? (
              <div className="no-print pointer-events-none absolute inset-x-0 bottom-3 z-40 flex justify-center px-2">
                <div
                  role="group"
                  aria-label={t('studio.preview.proTryOn')}
                  aria-describedby={showsSavedProTryOn ? 'saved-pro-tryon-description' : undefined}
                  data-testid="pro-tryon-capsule"
                  className="pointer-events-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-3xl border border-border-button-default bg-background-primary-default/85 px-3 py-2 shadow-md backdrop-blur-md"
                >
                  <span
                    className="min-w-0 truncate text-caption-1-semibold text-text-primary"
                    title={showsSavedProTryOn ? t('studio.preview.downgradedTryOn') : currentTemplateName}
                  >
                    {t('studio.preview.tryOnWithName', { name: currentTemplateName })}
                  </span>
                  {showsSavedProTryOn ? (
                    <span id="saved-pro-tryon-description" className="sr-only">{t('studio.preview.downgradedTryOn')}</span>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-center gap-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiArrowLeftRightLine}
                      aria-pressed={isTryOnCompareMode}
                      onClick={() => setIsTryOnCompareMode((prev) => !prev)}
                      className={cx(isTryOnCompareMode && TONAL_SOFT_ACTIVE_CLASS)}
                    >
                      {t(isTryOnCompareMode ? 'studio.preview.exitCompare' : 'studio.preview.compareFree')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setIsTryOnCompareMode(false);
                        setPreviewLayoutPatch(null);
                        if (previewTemplateId) {
                          setPreviewTemplateId(null);
                          setPreviewAccentColor(null);
                        } else if (isSavedTemplateProLocked) {
                          const doc = latestResumeDocRef.current;
                          updateResumeDoc({
                            ...doc,
                            updatedAt: new Date().toISOString(),
                            layout: { ...doc.layout, templateId: 'ats-standard' },
                          }, false);
                        }
                      }}
                    >
                      {t(showsSavedProTryOn
                        ? 'studio.preview.switchFreeTemplate'
                        : 'studio.preview.exitTryOn')}
                    </Button>
                    <Button
                      size="xs"
                      onClick={() => openEditionModal({
                        trigger: 'template',
                        templateId: currentTemplate.id,
                        templateName: currentTemplateName,
                        resumeDocId: resumeDoc.id,
                        resumeAction: 'apply-template',
                      })}
                    >
                      {t('studio.preview.keepAndUpgrade')}
                      <span className="sr-only">{t('studio.preview.keepFlagship')}</span>
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </main>

      {/* Lazy-Loaded BoardUI Modals & Drawers */}
      <Suspense fallback={null}>
        {isByokModalOpen ? (
          <ByokSettingsModal
            isOpen={isByokModalOpen}
            config={byokConfig}
            onSave={handleSaveByok}
            onClose={() => {
              setIsByokModalOpen(false);
              if (resumeImportAfterByok) {
                setResumeImportAfterByok(false);
                setImportByokReturnTick((tick) => tick + 1);
                setIsImportModalOpen(true);
              }
            }}
          />
        ) : null}

        {isEditionModalOpen ? (
          <EditionPricingModal
            isOpen={isEditionModalOpen}
            licenseState={licenseState}
            upgradeContext={upgradeContext}
            prefilledLicenseKey={prefilledUrlLicenseKey}
            onConsumePrefilledKey={() => setPrefilledUrlLicenseKey('')}
            previewDocument={
              upgradeContext?.templateId && upgradeContext.templateId === activePreviewTemplateId
                ? effectiveRenderDoc
                : resumeDoc
            }
            onUpdateLicense={(next) => {
              bootLicenseToastSentRef.current = false;
              lastLicenseVerifyAtRef.current = Date.now();
              setLicenseState(next);
            }}
            onCommitActivationLayout={handleCommitActivationLayout}
            onActivationSuccess={handleActivationSuccess}
            onClose={() => {
              const continuation = pendingUpgradeContinuationRef.current;
              const wasCommitted = Boolean(committedActivationRef.current);
              pendingUpgradeContinuationRef.current = null;
              committedActivationRef.current = null;
              setIsEditionModalOpen(false);
              setUpgradeContext(null);
              if (!wasCommitted && continuation?.kind === 'quota-import') {
                setPendingQuotaImport(continuation.pendingImport);
                setQuotaReplaceTargetId(continuation.replaceTargetId);
              }
            }}
          />
        ) : null}

        {proExportDecisionFormat ? (
          <ProExportDecisionSheet
            isOpen={Boolean(proExportDecisionFormat)}
            onClose={() => {
              setProExportDecisionFormat(null);
              setProExportRedactedOverride(undefined);
            }}
            format={proExportDecisionFormat}
            document={resumeDoc}
            proDocument={effectiveRenderDoc}
            previewTemplate={currentTemplate}
            previewAccentColor={previewAccentColor || previewLayoutPatch?.accentColor || currentTemplate.defaultAccent}
            fallbackTemplate={exportTemplate}
            avatarUrl={effectivePreviewAvatarUrl}
            privacyMask={proExportRedactedOverride ?? privacyMask}
            highlightMetrics={highlightMetrics}
            onUnlockAndExport={() => {
              const targetFormat = proExportDecisionFormat;
              const frozenRedacted = proExportRedactedOverride;
              openEditionModal(
                {
                  trigger: 'export-pro',
                  templateId: currentTemplate.id,
                  templateName: currentTemplate.name,
                  resumeDocId: resumeDoc.id,
                  resumeAction: targetFormat === 'pdf' ? 'export-pdf' : 'export-docx',
                },
                targetFormat === 'pdf' && frozenRedacted !== undefined
                  ? { continuation: { kind: 'export-pdf', redacted: frozenRedacted } }
                  : undefined
              );
            }}
            onContinueFreeExport={() => {
              const targetFormat = proExportDecisionFormat;
              const frozenRedacted = proExportRedactedOverride;
              setProExportDecisionFormat(null);
              setProExportRedactedOverride(undefined);
              if (targetFormat === 'pdf') {
                executePdfExport({ allowFreeFallback: true, redactedOverride: frozenRedacted });
              } else {
                executeDocxExport({ forceFreeFallback: true });
              }
            }}
          />
        ) : null}

        {isDeliveryPackOpen ? (
          <JobDeliveryPackModal
            isOpen={isDeliveryPackOpen}
            onClose={() => {
              setIsDeliveryPackOpen(false);
              setDeliveryPackAutoExportTask(null);
              setDeliveryPackInitialRedacted(undefined);
            }}
            currentDoc={effectiveRenderDoc}
            baselineDoc={baselineDocument}
            masterDoc={masterDocument}
            activeTemplateId={effectiveDisplayTemplateId}
            activeTemplateName={currentTemplate.name}
            audit={auditReport}
            allowJobDeliveryPack={capabilities.allowJobDeliveryPack}
            initialRedacted={deliveryPackInitialRedacted ?? privacyMask}
            initialTab={deliveryPackInitialTab}
            autoExportTask={deliveryPackAutoExportTask}
            onConsumeAutoExportTask={(requestId) =>
              setDeliveryPackAutoExportTask((prev) =>
                prev?.requestId === requestId ? null : prev
              )
            }
            onTriggerPrintPdf={(redactedFlag) =>
              handleExportPdf({ redactedOverride: redactedFlag })
            }
            onExportFreeDocx={(redactedFlag) =>
              executeDocxExport({ forceFreeFallback: true, overrideRedacted: redactedFlag })
            }
            onOpenUpgrade={({ redacted, activeTab }) =>
              openEditionModal(
                {
                  trigger: 'delivery-pack',
                  templateId: activePreviewTemplateId || undefined,
                  templateName: activePreviewTemplateId ? currentTemplate.name : undefined,
                  resumeDocId: resumeDoc.id,
                  resumeAction: 'export-delivery-pack',
                },
                {
                  continuation: {
                    kind: 'delivery-pack',
                    docId: resumeDoc.id,
                    redacted,
                    tab: activeTab,
                  },
                }
              )
            }
          />
        ) : null}

        {isImportModalOpen || resumeImportAfterByok ? (
          <ResumeImportModal
            isOpen={isImportModalOpen}
            fallbackDoc={resumeDoc}
            masterDoc={masterDocument}
            byokConfig={byokConfig}
            activeTab={importModalTab}
            onActiveTabChange={setImportModalTab}
            byokReturnFocusTick={importByokReturnTick}
            onConfirmImport={handleConfirmOldResumeImport}
            onOpenByokModal={() => {
              setResumeImportAfterByok(true);
              setIsImportModalOpen(false);
              setIsByokModalOpen(true);
            }}
            onClose={() => {
              setResumeImportAfterByok(false);
              setIsImportModalOpen(false);
              setImportModalTab('upload');
              const restoreEl =
                (importReturnFocusElRef.current?.isConnected
                  ? importReturnFocusElRef.current
                  : null) || importTriggerRef.current;
              if (restoreEl) {
                if (typeof requestAnimationFrame === 'function') {
                  requestAnimationFrame(() => {
                    if (restoreEl.isConnected) restoreEl.focus();
                  });
                } else {
                  setTimeout(() => {
                    if (restoreEl.isConnected) restoreEl.focus();
                  }, 0);
                }
              }
            }}
          />
        ) : null}

        {isDocHubOpen ? (
          <DocumentHubDrawer
            isOpen={isDocHubOpen}
            activeDoc={resumeDoc}
            documents={docIndex}
            maxDocuments={capabilities.maxManagedDocuments}
            allowCrossVersionDiff={capabilities.allowCrossVersionDiff}
            onSwitchDocument={handleSwitchDocument}
            onCreateTailoredFromMaster={handleCreateTailoredFromMaster}
            onSetMasterRole={handleSetMasterRole}
            onDeleteDocument={handleDeleteDocument}
            onLoadDocumentById={loadResumeDocumentById}
            onAdoptMasterKeyword={handleAdoptMissingKeyword}
            onOpenUpgradeModal={() =>
              openEditionModal(
                {
                  trigger: 'doc-quota',
                  resumeDocId: resumeDoc.id,
                  resumeAction: 'derive-jd',
                },
                { continuation: { kind: 'doc-hub' } }
              )
            }
            onClose={() => setIsDocHubOpen(false)}
          />
        ) : null}

        {isEnglishModalOpen ? (
          <EnglishTranslationModal
            isOpen={isEnglishModalOpen}
            onClose={() => setIsEnglishModalOpen(false)}
            doc={resumeDoc}
            onChangeDoc={(nextDoc) => updateResumeDoc(nextDoc, false)}
            onSyncIncremental={(opts) => handleSyncIncrementalTranslation(opts)}
            onDeriveEnglishDoc={handleDeriveStandaloneEnglish}
            onOpenUpgradeModal={() =>
              openEditionModal({
                trigger: 'bilingual',
                resumeDocId: resumeDoc.id,
                resumeAction: 'bilingual',
              })
            }
            isTranslating={isTranslating}
            canUseAiTranslate={capabilities.allowAiBilingualTranslate}
          />
        ) : null}

        {isQuickApplyOpen ? (
          <QuickApplyCopyModal
            isOpen={isQuickApplyOpen}
            document={resumeDoc}
            onClose={() => setIsQuickApplyOpen(false)}
          />
        ) : null}

        {isBatchJdModalOpen ? (
          <BatchJdQueueModal
            isOpen={isBatchJdModalOpen}
            onOpenChange={(open) => {
              setIsBatchJdModalOpen(open);
              if (!open) {
                setBatchJdRestoredSelectedIds(null);
                setBatchJdAutoDeriveIds(null);
              }
            }}
            masterResume={masterDocument || resumeDoc}
            currentResume={resumeDoc}
            existingDocCount={docIndex.length}
            maxDocs={capabilities.maxManagedDocuments}
            isPro={effectiveTier === 'pro'}
            restoredSelectedIds={batchJdRestoredSelectedIds}
            autoDeriveItemIds={batchJdAutoDeriveIds}
            onConsumeRestoredQueueAction={() => {
              setBatchJdRestoredSelectedIds(null);
              setBatchJdAutoDeriveIds(null);
            }}
            onCreateTailoredDoc={handleCreateTailoredFromBatchQueue}
            onOpenDocument={(docId, previewTplId) => {
              setIsBatchJdModalOpen(false);
              handleSwitchDocument(docId, previewTplId);
            }}
            onOpenUpgrade={(ctx?: BatchJdQueueUpgradeContext) =>
              openEditionModal(
                {
                  trigger: 'doc-quota',
                  pendingJobCount: ctx?.selectedItemIds.length || undefined,
                  resumeDocId: resumeDoc.id,
                  resumeAction: 'derive-jd',
                },
                {
                  continuation: {
                    kind: 'batch-jd-queue',
                    masterDocId: ctx?.masterDocId || (masterDocument || resumeDoc).id,
                    selectedQueueItemIds: ctx?.selectedItemIds || [],
                  },
                }
              )
            }
          />
        ) : null}

        {pendingBatchReview ? (
          <BatchReviewModal
            proposal={pendingBatchReview.proposal}
            verifiedFacts={pendingBatchReview.verifiedFactAnswers}
            structuredVerifiedFacts={resumeDoc.verifiedFacts}
            doc={resumeDoc}
            staleKeys={batchReviewStaleKeys}
            onApplySelected={handleApplyBatchSelection}
            onClose={() => setPendingBatchReview(null)}
          />
        ) : null}

        {isSnapshotDrawerOpen ? (
          <SnapshotDrawer
            isOpen={isSnapshotDrawerOpen}
            snapshots={snapshots}
            maxSnapshots={capabilities.maxStoredSnapshots}
            currentRole={resumeDoc.targetRole}
            onSaveSnapshot={handleSaveSnapshot}
            onRestoreSnapshot={(snap) => {
              const current = latestResumeDocRef.current;
              const restored = snap.document;
              const isSameSourceDoc = current.id === restored.id;
              const importMeta = isSameSourceDoc && current.importMeta?.rawText && !restored.importMeta?.rawText
                ? { ...(restored.importMeta ?? current.importMeta), rawText: current.importMeta.rawText }
                : restored.importMeta;
              const restoredBasics = isSameSourceDoc
                ? restored.basics
                : { ...restored.basics, hasAvatar: false };
              resetTransientDocState();
              updateResumeDoc(
                {
                  ...restored,
                  id: current.id,
                  basics: restoredBasics,
                  importMeta,
                  updatedAt: new Date().toISOString(),
                },
                false
              );
              toast.success(t('studio.toast.snapshotRestored', { label: snap.label }));
            }}
            onDeleteSnapshot={(id) => {
              setSnapshots((prev) => prev.filter((s) => s.id !== id));
              toast.info(t('studio.toast.snapshotDeleted'));
            }}
            onOpenUpgradeModal={() =>
              openEditionModal({
                trigger: 'doc-quota',
                resumeDocId: resumeDoc.id,
              })
            }
            onClose={() => setIsSnapshotDrawerOpen(false)}
          />
        ) : null}
      </Suspense>

      {/* Peak-End Post-Export Card (4s, free zero-key interview follow-up hook) */}
      {showPeakEndCard ? (
        <div
          role="status"
          data-testid="peak-end-interview-card"
          onMouseEnter={() => {
            peakEndPausedRef.current = true;
            if (peakEndTimerRef.current !== null) {
              clearTimeout(peakEndTimerRef.current);
              peakEndTimerRef.current = null;
            }
          }}
          onMouseLeave={() => {
            peakEndPausedRef.current = false;
            peakEndTimerRef.current = setTimeout(() => {
              peakEndTimerRef.current = null;
              setShowPeakEndCard(false);
            }, 2500);
          }}
          className="no-print fixed end-4 bottom-4 z-40 flex max-w-sm items-start gap-2.5 rounded-3xl border border-accent-500/35 bg-background-primary-default p-3.5 shadow-lg"
        >
          <div className="flex size-8 shrink-0 items-center justify-center rounded-2xl bg-status-blue-background text-accent-600">
            <RiQuestionAnswerLine className="size-4" aria-hidden />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-body-2-semibold text-text-primary">
                  {t('studio.peakEnd.title')}
                </span>
                <Chip color="lime" variant="caption">
                  {t('studio.peakEnd.freeHint')}
                </Chip>
              </div>
              <IconButton
                size="small"
                icon={RiCloseLine}
                aria-label={t('common.close')}
                onClick={dismissPeakEndCard}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                dismissPeakEndCard();
                setDeliveryPackInitialTab('interview');
                setDeliveryPackInitialRedacted(undefined);
                setDeliveryPackAutoExportTask(null);
                setIsDeliveryPackOpen(true);
              }}
              className="group inline-flex cursor-pointer items-center gap-1 text-start text-caption-1-medium text-accent-600 transition-colors hover:text-accent-700 outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            >
              <span>{t('studio.peakEnd.cta')}</span>
              <RiArrowRightLine className="size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}

      {quotaConflictModal}
    </div>
  );
};
