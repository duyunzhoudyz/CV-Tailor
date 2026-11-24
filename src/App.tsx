import React, { Suspense, lazy, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { z } from 'zod';
import {
  CareerStage,
  InterviewPrepPack,
  ResumeDocument,
  ResumeLocale,
  RoleCategory,
  VerifiedFact,
  createStableId,
  getResumeContentFingerprint,
  normalizeResumeDocument,
} from './core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT, SAMPLE_PRESETS } from './core/sampleResumes';
import {
  LicenseState,
  getEffectiveCapabilities,
  getEffectiveEdition,
} from './core/editionManager';
import {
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
  getCareerStageProfile,
  getRoleCategoryProfile,
} from './methodology/careerProfiles';
import {
  BatchPolishResult,
  buildLocalBatchPolishProposal,
  optimizeFullResumeBatchWithByok,
} from './methodology/resumeOptimizer';
import {
  ByokClientError,
  ByokConfig,
  loadByokConfig,
  saveByokConfig,
} from './byok/byokClient';
import { ProviderLogo } from './byok/providerLogos';
import { BrandLogoMark, BRAND_NAME_ZH } from './components/BrandMark';
import {
  deriveStandaloneEnglishDocument,
  getEnglishTranslationStatus,
  hasEnglishTranslationCoverage,
  translateResumeIncrementalWithByok,
} from './core/bilingualTranslator';
import { verifyCurrentDeviceToken } from './core/licenseService';
import {
  CorruptBackupRecord,
  LoadActiveResumeResult,
  LoadSnapshotsResult,
  ResumeDocMeta,
  commitActiveResumeRecovery,
  commitSnapshotsRecovery,
  deleteAvatarBlob,
  deleteResumeDocumentById,
  ensureDefaultMasterIndex,
  listResumeDocuments,
  loadActiveResume,
  loadAvatarBlob,
  loadResumeDocumentById,
  loadSnapshotsSafe,
  saveActiveResume,
  saveAvatarBlob,
  saveResumeDocumentById,
  saveSnapshotsSafe,
} from './core/storageRepository';
import { RESUME_TEMPLATES, getTemplateById } from './templates/templateCatalog';
import { ResumeSheetRenderer } from './templates/ResumeSheetRenderer';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  DEFAULT_PX_PER_MM,
  applyDomPaginationPass,
  type PhysicalPageMetrics,
} from './templates/renderer/paginationEngine';
import { fitSheetToOnePageDom } from './templates/renderer/onePageFitter';
import {
  buildTemplateCssVars,
  getEffectiveDensityMetrics,
  getTemplateManifest,
} from './templates/renderer/templateManifest';
import { printResumeInIsolatedIframe } from './templates/renderer/printChannel';
import { ResumeEditorPanel } from './components/ResumeEditorPanel';
import type { StoredSnapshot } from './components/SnapshotDrawer';
import type { ParsedResumeImportPreview } from './core/documentParser';
import {
  RiArrowGoBackLine,
  RiArrowGoForwardLine,
  RiAwardLine,
  RiClipboardLine,
  RiContractUpDownLine,
  RiDownloadLine,
  RiEdit2Line,
  RiEyeLine,
  RiEyeOffLine,
  RiFileCodeLine,
  RiFileCopy2Line,
  RiFileSearchLine,
  RiFileTextLine,
  RiFileUploadLine,
  RiFileWord2Line,
  RiHistoryLine,
  RiLayoutGridLine,
  RiPrinterLine,
  RiRestartLine,
  RiSparkling2Line,
  RiStethoscopeLine,
  RiStopCircleLine,
  RiTranslate2,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Select, SelectItem } from '@/components/base/select/select';
import {
  Dropdown,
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
import { Skeleton } from '@/components/base/skeleton/skeleton';
import { toast } from '@/components/base/toast/toast';
import { cx } from '@/utils/cx';

const AtsXrayInspector = lazy(() =>
  import('./templates/AtsXrayInspector').then((m) => ({ default: m.AtsXrayInspector }))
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
const EnglishTranslationModal = lazy(() =>
  import('./components/EnglishTranslationModal').then((m) => ({
    default: m.EnglishTranslationModal,
  }))
);
const QuickApplyCopyModal = lazy(() =>
  import('./components/QuickApplyCopyModal').then((m) => ({
    default: m.QuickApplyCopyModal,
  }))
);

type LeftWorkspaceTab = 'editor' | 'clinic' | 'templates';
type RightPreviewMode = 'a4-paper' | 'ats-xray';

const STORAGE_LICENSE_KEY = 'rmp_license_state_v1';
const STORAGE_WORKBENCH_WIDTH_KEY = 'rmp_workbench_width_v1';
const MAX_UNDO_HISTORY = 40;
const A4_BASE_WIDTH_PX = 794;
const MIN_ZOOM_PERCENT = 50;
const MAX_ZOOM_PERCENT = 160;

function computeDefaultWorkbenchWidth(): number {
  if (typeof window === 'undefined') return 560;
  const avail = Math.max(960, window.innerWidth - 68);
  return Math.min(820, Math.max(480, Math.round(avail * 0.42)));
}

function clampWorkbenchWidth(raw: number): number {
  if (typeof window === 'undefined') return Math.min(820, Math.max(420, raw));
  const maxAllowed = Math.max(520, Math.round((window.innerWidth - 68) * 0.6));
  return Math.min(maxAllowed, Math.max(420, Math.round(raw)));
}

function computeAutoFitZoomPercent(stageWidth: number): number {
  if (!Number.isFinite(stageWidth) || stageWidth <= 0) return 90;
  // Leave comfortable horizontal breathing room (64px) and snap to 5% steps
  const usable = Math.max(320, stageWidth - 64);
  const rawPct = (usable / A4_BASE_WIDTH_PX) * 100;
  const snapped = Math.round(rawPct / 5) * 5;
  return Math.min(145, Math.max(60, snapped));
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
      lastEditAt: now,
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

function notifyWarningToast(message: string) {
  const maybeWarning = (toast as typeof toast & { warning?: typeof toast.error }).warning;
  if (typeof maybeWarning === 'function') {
    maybeWarning(message);
    return;
  }
  toast.error(message);
}

export const App: React.FC = () => {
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
  const resumeDoc = docHistory.present;
  const undoStackLength = docHistory.past.length;
  const redoStackLength = docHistory.future.length;

  const [activePresetId, setActivePresetId] = useState<string>(() => {
    const matched = SAMPLE_PRESETS.find((p) => p.document.id === resumeDoc.id);
    return matched ? matched.id : 'custom-imported';
  });

  const [licenseState, setLicenseState] = useState<LicenseState>(() => {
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
    const baseline = snapshots.find((s) => s.isBaseline);
    return baseline ? baseline.overallScore : null;
  });

  const [leftTab, setLeftTab] = useState<LeftWorkspaceTab>('editor');
  const [mobilePane, setMobilePane] = useState<'workbench' | 'preview'>('workbench');
  const [previewMode, setPreviewMode] = useState<RightPreviewMode>('a4-paper');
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
    if (window.innerWidth < 640) return 55;
    if (window.innerWidth < 1280) return 80;
    const estStage = window.innerWidth - 68 - computeDefaultWorkbenchWidth();
    return computeAutoFitZoomPercent(estStage);
  });
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const [focusTarget, setFocusTarget] = useState<AuditTargetRef | null>(null);
  const [previewTemplateId, setPreviewTemplateId] = useState<string | null>(null);
  const [previewAccentColor, setPreviewAccentColor] = useState<string | null>(null);
  const [privacyMask, setPrivacyMask] = useState(false);
  const [highlightMetrics, setHighlightMetrics] = useState(true);
  const [physicalMetrics, setPhysicalMetrics] = useState<PhysicalPageMetrics | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarReloadTick, setAvatarReloadTick] = useState(0);

  const [isByokModalOpen, setIsByokModalOpen] = useState(false);
  const [isEditionModalOpen, setIsEditionModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isSnapshotDrawerOpen, setIsSnapshotDrawerOpen] = useState(false);
  const [isDocHubOpen, setIsDocHubOpen] = useState(false);
  const [isEnglishModalOpen, setIsEnglishModalOpen] = useState(false);
  const [isQuickApplyOpen, setIsQuickApplyOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const [docIndex, setDocIndex] = useState<ResumeDocMeta[]>(() => listResumeDocuments());

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchStreamStatus, setBatchStreamStatus] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [pendingBatchProposal, setPendingBatchProposal] = useState<BatchPolishResult | null>(null);
  const batchAbortControllerRef = useRef<AbortController | null>(null);
  const translationAbortRef = useRef<AbortController | null>(null);

  // Heartbeat verify device token on startup so transferred/revoked licenses auto-revert
  useEffect(() => {
    if (!licenseState.deviceToken || licenseState.tier !== 'pro') return;
    void verifyCurrentDeviceToken(licenseState.deviceToken).then((res) => {
      if (!res.valid) {
        setLicenseState((prev) => ({
          ...prev,
          tier: 'community',
          deviceToken: undefined,
        }));
        toast.error(res.message || '授权已在其他设备迁移或已过期，当前已切回免费基础版');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const latestResumeDocRef = useRef(resumeDoc);
  latestResumeDocRef.current = resumeDoc;
  const snapshotsDidMountRef = useRef(false);
  const initialSnapshotsRef = useRef(snapshots);
  const snapshotsAlertedRef = useRef(false);

  // Commit deferred cold-backup/healing and register default master index once on mount (StrictMode-safe).
  useEffect(() => {
    const activeRecovery = commitActiveResumeRecovery(initialLoad);
    if (activeRecovery.corruptBackup) {
      setCorruptRecoveryBanner((prev) =>
        prev ? { ...prev, backup: activeRecovery.corruptBackup! } : prev
      );
    }
    const initializedIndex = ensureDefaultMasterIndex(initialLoad.doc);
    setDocIndex(initializedIndex);

    if (
      initialSnapshotsLoad.recoveredFromCorruption ||
      initialSnapshotsLoad.droppedCorruptItems > 0
    ) {
      commitSnapshotsRecovery(initialSnapshotsLoad);
      if (!snapshotsAlertedRef.current) {
        snapshotsAlertedRef.current = true;
        notifyWarningToast(
          initialSnapshotsLoad.droppedCorruptItems > 0
            ? `历史快照中检测到 ${initialSnapshotsLoad.droppedCorruptItems} 条损坏记录，已自动冷备原文并隔离坏项`
            : '检测到历史快照缓存损坏，已自动冷备原始数据并清空受损列表'
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateResumeDoc = useCallback((next: ResumeDocument, coalesce = true) => {
    dispatchDoc({ type: 'SET', next, coalesce });
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStackLength === 0) return;
    dispatchDoc({ type: 'UNDO' });
    toast.info('已撤销');
  }, [undoStackLength]);

  const handleRedo = useCallback(() => {
    if (redoStackLength === 0) return;
    dispatchDoc({ type: 'REDO' });
    toast.info('已重做');
  }, [redoStackLength]);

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
      batchAbortControllerRef.current?.abort();
      batchAbortControllerRef.current = null;
      translationAbortRef.current?.abort();
      translationAbortRef.current = null;
    };
  }, []);

  const resetTransientDocState = useCallback(() => {
    setPreviewTemplateId(null);
    setPreviewAccentColor(null);
    setFocusTarget(null);
    setPendingBatchProposal(null);
    setBatchStreamStatus(null);
    batchAbortControllerRef.current?.abort();
    batchAbortControllerRef.current = null;
    setIsBatchRunning(false);
    translationAbortRef.current?.abort();
    translationAbortRef.current = null;
    setIsTranslating(false);
  }, []);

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
            saveActiveResume(fixedDoc);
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
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      const res = saveActiveResume(resumeDoc);
      if (!res.ok) {
        toast.error(
          res.error === 'QUOTA_EXCEEDED'
            ? '本地存储空间已满，请先导出备份'
            : '本地自动保存失败，请及时导出 JSON 备份'
        );
      } else {
        setDocIndex(listResumeDocuments());
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [resumeDoc]);

  // Load persisted portrait avatar for the current document from IndexedDB (revoking Blob URLs on switch/unmount)
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setAvatarUrl(null);
    void loadAvatarBlob(resumeDoc.id).then((stored) => {
      if (cancelled) return;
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
  }, [resumeDoc.id, avatarReloadTick]);

  // Flush pending edits synchronously before tab closes so zero recent typing is lost
  useEffect(() => {
    const flushNow = () => {
      saveActiveResume(latestResumeDocRef.current);
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LICENSE_KEY, JSON.stringify(licenseState));
    } catch {
      // ignore
    }
  }, [licenseState]);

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
      toast.error('快照保存失败');
    }
  }, [snapshots]);

  const effectiveTier = getEffectiveEdition(licenseState);
  const capabilities = getEffectiveCapabilities(licenseState);
  const activePreviewTemplateId = capabilities.allowProTemplates ? null : previewTemplateId;

  const normalizedDoc = useMemo(() => normalizeResumeDocument(resumeDoc), [resumeDoc]);
  const auditReport = useMemo(() => auditResumeDocument(normalizedDoc), [normalizedDoc]);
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
  const contentFingerprint = useMemo(
    () => getResumeContentFingerprint(normalizedDoc),
    [normalizedDoc]
  );
  const currentTemplate = getTemplateById(activePreviewTemplateId || resumeDoc.layout.templateId);

  const handleSyncIncrementalTranslation = async (options?: {
    forceAll?: boolean;
    glossary?: Record<string, string>;
    targetLocale?: ResumeLocale;
  }) => {
    if (!capabilities.allowAiBilingualTranslate) {
      toast.info('AI 全篇英文/双语精译为 Pro 专属权益，升级后可一键精译全篇');
      setIsEditionModalOpen(true);
      return;
    }
    translationAbortRef.current?.abort();
    const controller = new AbortController();
    translationAbortRef.current = controller;
    const startDocId = resumeDoc.id;

    setIsTranslating(true);
    try {
      const res = await translateResumeIncrementalWithByok({
        config: byokConfig,
        doc: resumeDoc,
        forceAll: Boolean(options?.forceAll),
        glossary: options?.glossary,
        signal: controller.signal,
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
        toast.info('全部内容已是最新或已锁定，无需重复调用模型');
        return;
      }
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
      toast.success(`已完成英文精译，同步了 ${res.translatedBlockIds.length} 个区块`);
    } catch (err) {
      if (controller.signal.aborted || latestResumeDocRef.current.id !== startDocId) {
        return;
      }
      if (err instanceof ByokClientError) {
        toast.error(err.message, { description: err.actionableFix });
        if (err.code === 'MISSING_KEY') {
          setIsByokModalOpen(true);
        }
      } else {
        toast.error(err instanceof Error ? err.message : '英文同步翻译失败');
      }
    } finally {
      if (translationAbortRef.current === controller) {
        translationAbortRef.current = null;
        setIsTranslating(false);
      }
    }
  };

  const handleDeriveStandaloneEnglish = (derivedFromModal?: ResumeDocument) => {
    if (!translationStatus.hasOverlay || translationStatus.coveredBlockCount === 0) {
      notifyWarningToast('请先完成英文翻译后再派生独立英文简历');
      return;
    }
    if (docIndex.length >= capabilities.maxManagedDocuments) {
      toast.info(
        `当前版本最多管理 ${capabilities.maxManagedDocuments} 份简历，升级 Pro 解锁无限岗位派生版`
      );
      setIsEditionModalOpen(true);
      return;
    }
    const sourceDocId = resumeDoc.id;
    saveActiveResume(resumeDoc);
    const derived = derivedFromModal ?? deriveStandaloneEnglishDocument(resumeDoc);
    const saveRes = saveResumeDocumentById(derived.id, derived, {
      role: 'tailored',
      parentId: sourceDocId,
      title: derived.title,
      targetJobTitle: derived.targetRole || undefined,
    });
    if (!saveRes.ok) {
      toast.error('派生独立英文简历失败，请检查本地存储空间');
      return;
    }
    resetTransientDocState();
    saveActiveResume(derived);
    dispatchDoc({ type: 'RESET', next: derived });
    setActivePresetId('custom-imported');
    setBaselineScore(null);
    setDocIndex(listResumeDocuments());
    setIsEnglishModalOpen(false);
    cloneAvatarForDerivedDoc(sourceDocId, derived);
    toast.success(`已派生独立英文简历「${derived.title}」并切换过去`);
  };

  const handleSwitchDocument = (docId: string) => {
    if (docId === resumeDoc.id) {
      setIsDocHubOpen(false);
      return;
    }
    saveActiveResume(resumeDoc);
    const target = loadResumeDocumentById(docId);
    if (!target) {
      toast.error('未找到目标简历文档，已刷新文档列表');
      setDocIndex(listResumeDocuments());
      return;
    }
    resetTransientDocState();
    saveActiveResume(target);
    dispatchDoc({ type: 'RESET', next: target });
    const matchedPreset = SAMPLE_PRESETS.find((p) => p.document.id === target.id);
    setActivePresetId(matchedPreset ? matchedPreset.id : 'custom-imported');
    setBaselineScore(null);
    setDocIndex(listResumeDocuments());
    setIsDocHubOpen(false);
    toast.success(`已切换至「${target.title}」`);
  };

  const handleCreateTailoredFromMaster = (params: {
    parentId: string;
    title: string;
    targetRole: string;
    targetJd: string;
  }) => {
    if (docIndex.length >= capabilities.maxManagedDocuments) {
      toast.info(
        `免费基础版最多管理 ${capabilities.maxManagedDocuments} 份简历，升级 Pro 解锁无限岗位派生版`
      );
      setIsEditionModalOpen(true);
      return;
    }
    saveActiveResume(resumeDoc);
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
    const saveRes = saveResumeDocumentById(newDoc.id, newDoc, {
      role: 'tailored',
      parentId: sourceDoc.id,
      title: newDoc.title,
      targetJobTitle: newDoc.targetRole || undefined,
    });
    if (!saveRes.ok) {
      toast.error('派生岗位定制版失败，请检查本地存储空间');
      return;
    }
    resetTransientDocState();
    saveActiveResume(newDoc);
    dispatchDoc({ type: 'RESET', next: newDoc });
    setActivePresetId('custom-imported');
    setBaselineScore(null);
    setDocIndex(listResumeDocuments());
    setIsDocHubOpen(false);
    setLeftTab('clinic');
    setMobilePane('workbench');
    cloneAvatarForDerivedDoc(sourceDoc.id, newDoc);
    toast.success(`已派生岗位定制版「${newDoc.title}」，前往体检查看 JD 差距`);
  };

  const handleSetMasterRole = (docId: string) => {
    const currentList = listResumeDocuments();
    for (const meta of currentList) {
      if (meta.id !== docId && meta.role !== 'master') continue;
      const docToUpdate =
        meta.id === resumeDoc.id ? resumeDoc : loadResumeDocumentById(meta.id);
      if (!docToUpdate) continue;
      saveResumeDocumentById(meta.id, docToUpdate, {
        role: meta.id === docId ? 'master' : 'tailored',
      });
    }
    setDocIndex(listResumeDocuments());
    toast.success('已切换母版简历');
  };

  const handleDeleteDocument = (docId: string) => {
    if (docIndex.length <= 1) return;
    deleteResumeDocumentById(docId);
    void deleteAvatarBlob(docId);
    const remaining = listResumeDocuments();
    setDocIndex(remaining);
    if (docId === resumeDoc.id) {
      resetTransientDocState();
      const fallbackMeta = remaining[0];
      const nextActive =
        (fallbackMeta && loadResumeDocumentById(fallbackMeta.id)) || DEFAULT_RESUME_DOCUMENT;
      saveActiveResume(nextActive);
      dispatchDoc({ type: 'RESET', next: nextActive });
      const matchedPreset = SAMPLE_PRESETS.find((p) => p.document.id === nextActive.id);
      setActivePresetId(matchedPreset ? matchedPreset.id : 'custom-imported');
      setBaselineScore(null);
      setDocIndex(ensureDefaultMasterIndex(nextActive));
    }
    toast.info('已删除该简历版本');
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
      if (capabilities.allowAiBilingualTranslate && (byokConfig.apiKey.trim() || byokConfig.protocol === 'ollama')) {
        void handleSyncIncrementalTranslation({ forceAll: false, targetLocale: nextLocale });
      } else if (!capabilities.allowAiBilingualTranslate) {
        toast.info('已切换双语/英文版式，升级 Pro 可一键 AI 全篇精译自定义中文内容');
      } else {
        toast.info('已切换视图，配置 BYOK Key 后点击「英译/双语」即可一键同步英文内容');
      }
    }
  };

  const handleSaveByok = (next: ByokConfig) => {
    saveByokConfig(next);
    setByokConfig(next);
    toast.success(`已配置 ${next.model}`);
  };

  const handleLoadPresetSample = (presetId: string) => {
    const preset = SAMPLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    resetTransientDocState();
    const tpl = getTemplateById(preset.recommendedTemplate);
    const allowedTemplateId =
      tpl.tier === 'pro' && !capabilities.allowProTemplates ? 'ats-standard' : tpl.id;
    setActivePresetId(presetId);
    setBaselineScore(null);
    updateResumeDoc({
      ...preset.document,
      layout: {
        ...preset.document.layout,
        templateId: allowedTemplateId,
      },
    });
    toast.info(`已切换样例：${preset.label}`);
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
    toast.success(`已匹配「${stageProfile.shortLabel} × ${roleProfile.label}」模板`);
  };

  const handleConfirmOldResumeImport = (preview: ParsedResumeImportPreview) => {
    resetTransientDocState();
    const importedDoc = preview.document;
    const tpl = getTemplateById(importedDoc.layout.templateId);
    const safeTplId =
      tpl.tier === 'pro' && !capabilities.allowProTemplates ? 'ats-standard' : tpl.id;

    const finalDoc: ResumeDocument = {
      ...importedDoc,
      layout: {
        ...importedDoc.layout,
        templateId: safeTplId,
      },
    };

    const baselineSnap: StoredSnapshot = {
      id: createStableId('baseline'),
      label: `老简历基线 · ${preview.sourceFileName}`,
      savedAt: new Date().toISOString(),
      fingerprint: getResumeContentFingerprint(finalDoc),
      overallScore: preview.initialAudit.overallScore,
      isBaseline: true,
      document: stripHeavyImportTextForSnapshot(normalizeResumeDocument(finalDoc)),
    };
    setSnapshots((prev) => {
      const nonBaselines = prev.filter((s) => !s.isBaseline);
      return [baselineSnap, ...nonBaselines.slice(0, Math.max(0, capabilities.maxStoredSnapshots - 1))];
    });
    setBaselineScore(preview.initialAudit.overallScore);
    setActivePresetId('custom-imported');
    updateResumeDoc(finalDoc, false);
    setDocIndex(ensureDefaultMasterIndex(finalDoc));
    setLeftTab('clinic');
    toast.success(`老简历初诊 ${preview.initialAudit.overallScore} 分，已锁基线`);
  };

  const handleSaveSnapshot = (customLabel: string) => {
    if (snapshots.length >= capabilities.maxStoredSnapshots) {
      toast.error(`当前最多保存 ${capabilities.maxStoredSnapshots} 份快照`);
      setIsEditionModalOpen(true);
      return;
    }
    const snap: StoredSnapshot = {
      id: createStableId('snap'),
      label: customLabel,
      savedAt: new Date().toISOString(),
      fingerprint: contentFingerprint,
      overallScore: auditReport.overallScore,
      document: stripHeavyImportTextForSnapshot(normalizedDoc),
    };
    setSnapshots((prev) => [snap, ...prev]);
    toast.success(`已保存快照「${customLabel}」`);
  };

  const handleCancelBatchRewrite = useCallback(() => {
    batchAbortControllerRef.current?.abort();
    batchAbortControllerRef.current = null;
    setIsBatchRunning(false);
    setBatchStreamStatus(null);
    toast.info('已取消全篇精修请求');
  }, []);

  const handleRunBatchRewrite = async (mode: 'full' | 'low-score-trial') => {
    if (mode === 'full' && !capabilities.allowFullBatchRewrite) {
      setIsEditionModalOpen(true);
      return;
    }
    const hasByokReady =
      Boolean(byokConfig.apiKey.trim()) ||
      byokConfig.protocol === 'ollama' ||
      /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(byokConfig.baseUrl);
    if (!hasByokReady) {
      const localBatch = buildLocalBatchPolishProposal(
        resumeDoc,
        mode === 'low-score-trial' ? 3 : 8
      );
      setPendingBatchProposal(localBatch);
      toast.info('未配置模型 Key，已生成离线规则 Diff 预览；配置 BYOK 可解锁深度语义改写');
      return;
    }
    batchAbortControllerRef.current?.abort();
    const controller = new AbortController();
    batchAbortControllerRef.current = controller;
    const startDocId = resumeDoc.id;

    setIsBatchRunning(true);
    setBatchStreamStatus('正在连接模型并准备流式精修…');
    try {
      const batchRes = await optimizeFullResumeBatchWithByok({
        config: byokConfig,
        doc: resumeDoc,
        onlyLowScoreThreshold: mode === 'low-score-trial' ? 85 : undefined,
        maxBullets: mode === 'low-score-trial' ? 3 : undefined,
        verifiedFacts: resumeDoc.verifiedFacts,
        signal: controller.signal,
        onStreamProgress: (info) => {
          if (!controller.signal.aborted && latestResumeDocRef.current.id === startDocId) {
            setBatchStreamStatus(info.stageText);
          }
        },
      });
      if (!controller.signal.aborted && latestResumeDocRef.current.id === startDocId) {
        setPendingBatchProposal(batchRes);
      }
    } catch (err) {
      if (controller.signal.aborted || latestResumeDocRef.current.id !== startDocId) {
        return;
      }
      if (err instanceof ByokClientError) {
        toast.error(err.message, { description: err.actionableFix });
        if (err.code === 'MISSING_KEY') {
          setIsByokModalOpen(true);
        }
      } else {
        toast.error(err instanceof Error ? err.message : '精修调用失败');
      }
    } finally {
      if (batchAbortControllerRef.current === controller) {
        batchAbortControllerRef.current = null;
        setIsBatchRunning(false);
        setBatchStreamStatus(null);
      }
    }
  };

  const handleApplyBatchSelection = (selection: {
    applySummary: boolean;
    selectedBulletIds: string[];
  }) => {
    if (!pendingBatchProposal) return;
    const selectedSet = new Set(selection.selectedBulletIds);
    const updateMap = new Map(
      pendingBatchProposal.bulletUpdates
        .filter((u) => selectedSet.has(u.bulletId))
        .map((u) => [u.bulletId, u])
    );

    const nextDoc: ResumeDocument = normalizeResumeDocument({
      ...resumeDoc,
      updatedAt: new Date().toISOString(),
      basics: {
        ...resumeDoc.basics,
        summary: selection.applySummary
          ? pendingBatchProposal.polishedSummary
          : resumeDoc.basics.summary,
      },
      experience: resumeDoc.experience.map((exp) => ({
        ...exp,
        bullets: exp.bullets.map((b) => {
          const hit = updateMap.get(b.id);
          return hit
            ? { ...b, text: hit.rewrittenText, methodologyTag: hit.frameworkApplied }
            : b;
        }),
      })),
      projects: resumeDoc.projects.map((proj) => ({
        ...proj,
        bullets: proj.bullets.map((b) => {
          const hit = updateMap.get(b.id);
          return hit
            ? { ...b, text: hit.rewrittenText, methodologyTag: hit.frameworkApplied }
            : b;
        }),
      })),
    });

    updateResumeDoc(nextDoc);
    setPendingBatchProposal(null);
    toast.success(`已回填 ${(selection.applySummary ? 1 : 0) + selection.selectedBulletIds.length} 项`);
  };

  const handleLocateIssue = (ref: AuditTargetRef) => {
    if (ref.section === 'layout') {
      setLeftTab('templates');
      return;
    }
    setLeftTab('editor');
    setFocusTarget({ ...ref });
  };

  const handleAdoptMissingKeyword = (kw: string) => {
    if (resumeDoc.skills.length === 0) {
      updateResumeDoc({
        ...resumeDoc,
        updatedAt: new Date().toISOString(),
        skills: [{ id: createStableId('sk'), category: '核心技能', items: [kw] }],
      });
    } else {
      const first = resumeDoc.skills[0];
      if (!first.items.some((i) => i.toLowerCase() === kw.toLowerCase())) {
        const nextSkills = [...resumeDoc.skills];
        nextSkills[0] = { ...first, items: [...first.items, kw] };
        updateResumeDoc({
          ...resumeDoc,
          updatedAt: new Date().toISOString(),
          skills: nextSkills,
        });
      }
    }
    toast.success(`已加入「${kw}」`);
  };

  const a4Scale = zoomPercent / 100;
  const currentCompactLevel = resumeDoc.layout.compactLevel ?? 0;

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

  useEffect(() => {
    if (!isAutoFitZoom || previewMode !== 'a4-paper') return;
    const viewport = previewViewportRef.current;
    if (!viewport) return;

    const syncFit = () => {
      const width = viewport.clientWidth;
      if (width > 0) {
        setZoomPercent(computeAutoFitZoomPercent(width));
      }
    };

    syncFit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => syncFit());
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [isAutoFitZoom, previewMode, workbenchWidth]);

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
    const width = previewViewportRef.current?.clientWidth || 0;
    if (width > 0) {
      setZoomPercent(computeAutoFitZoomPercent(width));
    }
  }, []);

  const handleResetCompactLevel = useCallback(() => {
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
    toast.info('已重置一页纸压缩参数');
  }, [resumeDoc, updateResumeDoc]);

  const syncPaginationBeforePrint = useCallback(() => {
    const sheetEl = sheetRef.current;
    if (!sheetEl) return;

    const rulerEl = sheetEl.querySelector<HTMLElement>('.a4-mm-ruler');
    const rulerRect = rulerEl?.getBoundingClientRect();
    const sheetRect = sheetEl.getBoundingClientRect();

    let scale = a4Scale > 0 ? a4Scale : 1;
    let pageHeightPx = A4_HEIGHT_MM * DEFAULT_PX_PER_MM;

    if (rulerRect && rulerRect.height > 10 && rulerRect.width > 10) {
      const offsetH = rulerEl?.offsetHeight || 0;
      const offsetW = rulerEl?.offsetWidth || 0;
      if (offsetH > 10 && offsetW > 10) {
        scale = rulerRect.width / offsetW || 1;
        pageHeightPx = offsetH;
      } else {
        scale = sheetRect.width > 0 ? rulerRect.width / (A4_WIDTH_MM * DEFAULT_PX_PER_MM) : 1;
        pageHeightPx = rulerRect.height / (scale > 0 ? scale : 1);
      }
    }

    const nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
    setPhysicalMetrics(nextMetrics);
  }, [a4Scale]);

  const handleAutoFitOnePage = useCallback(() => {
    const sheetEl = sheetRef.current;
    if (!sheetEl) {
      toast.info('请先切换至「实景」视图后再执行一键压缩');
      return;
    }

    const activeTpl = getTemplateById(activePreviewTemplateId || resumeDoc.layout.templateId);
    const manifest = getTemplateManifest(activeTpl.id);
    const accentOverride = activePreviewTemplateId
      ? previewAccentColor || activeTpl.defaultAccent
      : resumeDoc.layout.accentColor;
    const pageHeightPx =
      physicalMetrics?.pageHeightPx && physicalMetrics.pageHeightPx > 0
        ? physicalMetrics.pageHeightPx
        : A4_HEIGHT_MM * DEFAULT_PX_PER_MM;

    // 求解前保存内联样式，避免压缩级别未变化未触发重渲染时残留临时样式
    const initialVars = buildTemplateCssVars(manifest, resumeDoc.layout, accentOverride);
    const savedInlineVars = new Map<string, string>();
    for (const prop of Object.keys(initialVars)) {
      savedInlineVars.set(prop, sheetEl.style.getPropertyValue(prop));
    }
    const prevLineHeight = sheetEl.style.lineHeight;
    const prevPadding = sheetEl.style.padding;

    const applyLevel = (level: number) => {
      const nextLayout = { ...resumeDoc.layout, compactLevel: level };
      const vars = buildTemplateCssVars(manifest, nextLayout, accentOverride);
      for (const [prop, val] of Object.entries(vars)) {
        if (!savedInlineVars.has(prop)) {
          savedInlineVars.set(prop, sheetEl.style.getPropertyValue(prop));
        }
        sheetEl.style.setProperty(prop, val);
      }
      const effDensity = getEffectiveDensityMetrics(resumeDoc.layout.density, level);
      sheetEl.style.lineHeight = String(effDensity.lineHeight);
      if (manifest.shell !== 'banner' && manifest.shell !== 'sidebar') {
        sheetEl.style.padding = effDensity.pagePadding;
      }
    };

    let res: ReturnType<typeof fitSheetToOnePageDom>;
    try {
      res = fitSheetToOnePageDom(sheetEl, pageHeightPx, applyLevel, { scale: a4Scale });
    } finally {
      sheetEl.style.lineHeight = prevLineHeight;
      sheetEl.style.padding = prevPadding;
      for (const [prop, prevVal] of savedInlineVars.entries()) {
        if (prevVal) {
          sheetEl.style.setProperty(prop, prevVal);
        } else {
          sheetEl.style.removeProperty(prop);
        }
      }
    }

    if (res.compactLevel !== (resumeDoc.layout.compactLevel ?? 0)) {
      updateResumeDoc(
        {
          ...resumeDoc,
          updatedAt: new Date().toISOString(),
          layout: {
            ...resumeDoc.layout,
            compactLevel: res.compactLevel,
          },
        },
        false
      );
    }

    // 下一帧重跑物理分页并刷新度量，让填充率标签与分页虚线立刻同步到压缩后高度
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => syncPaginationBeforePrint());
    } else {
      syncPaginationBeforePrint();
    }

    if (res.fitted && res.compactLevel === 0) {
      toast.info('当前内容已在一页以内，无需压缩');
    } else if (res.fitted) {
      toast.success(`已智能压缩至 1 页（紧凑度 ${res.compactLevel}%）`);
    } else {
      notifyWarningToast(
        `已达排版可读底线，仍超出约 ${Math.round(res.remainingOverflowPx / (physicalMetrics?.pxPerMm || DEFAULT_PX_PER_MM))}mm，建议精简部分文案或改为两页`
      );
    }
  }, [
    a4Scale,
    activePreviewTemplateId,
    physicalMetrics,
    previewAccentColor,
    resumeDoc,
    syncPaginationBeforePrint,
    updateResumeDoc,
  ]);

  return (
    <div className="app-studio-shell flex h-screen flex-col overflow-hidden bg-background-full text-text-primary">
      {/* Slim Minimalist Top Bar (52px, Icon-first, Zero Subtitle Clutter) */}
      <header className="no-print z-30 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-separator-border bg-background-primary-default px-3">
        {/* Left: Brand + Sample Switcher + Bilingual Quick Toggle */}
        <div className="flex min-w-0 items-center gap-2">
          <BrandLogoMark className="size-8 shrink-0" />
          <div className="hidden items-baseline gap-1.5 sm:flex">
            <span className="text-headline-medium font-bold tracking-tight text-text-primary">
              {BRAND_NAME_ZH}
            </span>
            <span className="text-caption-1-medium text-text-tertiary" translate="no">
              JianJiang
            </span>
          </div>
          <IconButton
            size="small"
            icon={RiAwardLine}
            aria-label={effectiveTier === 'pro' ? '商业版 Pro 授权' : '免费基础版 / 升级 Pro'}
            title={effectiveTier === 'pro' ? '商业增强版 Pro' : '免费基础版（¥8/月 或 ¥28 买断）'}
            onClick={() => setIsEditionModalOpen(true)}
            className={effectiveTier === 'pro' ? 'text-status-orange-text' : undefined}
          />

          <div className="hidden h-4 w-px bg-separator-border sm:block" />

          <div className="hidden min-w-0 sm:block sm:w-[196px]">
            <Select
              aria-label="切换场景示例"
              size="sm"
              selectedKey={
                SAMPLE_PRESETS.some((p) => p.id === activePresetId) ? activePresetId : null
              }
              placeholder="已导入简历"
              onSelectionChange={(k) => handleLoadPresetSample(String(k))}
            >
              {SAMPLE_PRESETS.map((p) => (
                <SelectItem key={p.id} id={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </Select>
          </div>

          <div className="hidden items-center gap-1 md:flex">
            <SegmentedControl
              aria-label="快速切换简历语言"
              selectedKeys={[resumeDoc.locale]}
              onSelectionChange={(keys) => {
                const first = Array.from(keys)[0];
                if (first) handleSwitchLocale(String(first) as ResumeLocale);
              }}
            >
              <SegmentedControlItem id="zh-CN" className="px-2 py-0.5 text-caption-1-medium">
                中
              </SegmentedControlItem>
              <SegmentedControlItem id="en-US" className="px-2 py-0.5 text-caption-1-medium">
                EN
              </SegmentedControlItem>
              <SegmentedControlItem id="bilingual" className="px-2 py-0.5 text-caption-1-medium">
                双语
              </SegmentedControlItem>
            </SegmentedControl>
          </div>

          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiFileCopy2Line}
            onClick={() => setIsDocHubOpen(true)}
            title="一母多投文档库（管理母版与岗位定制版）"
            className="gap-1.5"
          >
            <span>简历库</span>
            <Chip color="neutral" variant="caption">
              {docIndex.length}
            </Chip>
          </Button>

          <Button
            variant={
              resumeDoc.locale !== 'zh-CN' && pendingTranslationCount > 0 ? 'primary' : 'secondary'
            }
            size="small"
            leadingIcon={RiTranslate2}
            disabled={isTranslating}
            onClick={() => setIsEnglishModalOpen(true)}
            title={
              pendingTranslationCount > 0
                ? `英译/双语工作台（${pendingTranslationCount} 个区块待同步）`
                : '打开英译/双语对照精译工作台'
            }
            className="gap-1.5"
          >
            <span>{isTranslating ? '同步中…' : '英译/双语'}</span>
            {pendingTranslationCount > 0 ? (
              <Chip color="yellow" variant="caption">
                {pendingTranslationCount}
              </Chip>
            ) : null}
          </Button>
        </div>

        {/* Right: Icon-first Action Cluster + Primary Export CTA */}
        <div className="flex shrink-0 items-center gap-1.5">
          <IconButton
            size="small"
            icon={RiArrowGoBackLine}
            aria-label="撤销"
            title="撤销 (Ctrl+Z)"
            disabled={undoStackLength === 0}
            onClick={handleUndo}
          />
          <IconButton
            size="small"
            icon={RiArrowGoForwardLine}
            aria-label="重做"
            title="重做 (Ctrl+Shift+Z)"
            disabled={redoStackLength === 0}
            onClick={handleRedo}
          />

          <div className="mx-0.5 h-4 w-px bg-separator-border" />

          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiFileUploadLine}
            onClick={() => setIsImportModalOpen(true)}
            title="导入老简历 (PDF / Word / JSON)"
          >
            <span className="hidden sm:inline">导入</span>
          </Button>

          <Button
            variant="secondary"
            size="small"
            onClick={() => setIsByokModalOpen(true)}
            title={`模型配置：${byokConfig.model}`}
            className="gap-1.5"
          >
            <ProviderLogo providerId={byokConfig.presetId} className="size-4 shrink-0" />
            <span className="hidden max-w-[110px] truncate font-mono text-caption-1-medium md:inline">
              {byokConfig.model}
            </span>
          </Button>

          <IconButton
            size="small"
            icon={RiHistoryLine}
            aria-label={`版本快照（${snapshots.length}/${capabilities.maxStoredSnapshots}）`}
            title={`版本快照 (${snapshots.length}/${capabilities.maxStoredSnapshots})`}
            onClick={() => setIsSnapshotDrawerOpen(true)}
          />

          <Dropdown isOpen={exportMenuOpen} onOpenChange={setExportMenuOpen}>
            <DropdownTrigger
              aria-label="导出其他格式"
              className="inline-flex size-8 items-center justify-center rounded-2lg border border-border-button-default bg-background-primary-default text-foreground-icon-primary shadow-xs hover:border-border-button-hover hover:bg-background-primary-hover"
            >
              <RiDownloadLine className="size-4" />
            </DropdownTrigger>
            <DropdownPopover aria-label="导出其他格式" placement="bottom end" variant="compact">
              <DropdownGroup label="导出格式">
                <DropdownItem
                  onSelect={() => {
                    setExportMenuOpen(false);
                    const targetDoc = resumeDoc;
                    const isMasked = privacyMask;
                    const resolveAvatarDataUrl = async (): Promise<string | null> => {
                      if (isMasked) return null;
                      if (!targetDoc.basics.hasAvatar || targetDoc.layout.showAvatar === false) {
                        return null;
                      }
                      const stored = await loadAvatarBlob(targetDoc.id);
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
                        exportToDocxBlob(targetDoc, { avatarDataUrl, privacyMask: isMasked })
                      )
                      .then((blob) => {
                        const baseName = isMasked
                          ? `${maskDocumentForPrivacy(targetDoc).basics.fullName || 'resume'}-脱敏版`
                          : targetDoc.basics.fullName || 'resume';
                        triggerBrowserDownload(`${baseName}.docx`, blob);
                        toast.success(isMasked ? '已导出脱敏版 Word (.docx)' : '已导出 Word (.docx)');
                      })
                      .catch(() => {
                        toast.error('Word 导出失败，请重试');
                      });
                  }}
                >
                  <RiFileWord2Line className="size-4 text-accent-600" />
                  <span>Word 文档 (.docx)</span>
                </DropdownItem>
                <DropdownItem
                  onSelect={() => {
                    setExportMenuOpen(false);
                    setIsQuickApplyOpen(true);
                  }}
                >
                  <RiClipboardLine className="size-4 text-foreground-icon-secondary" />
                  <span>网申字段一键复制</span>
                </DropdownItem>
                <DropdownItem
                  onSelect={() => {
                    triggerBrowserDownload(
                      `${resumeDoc.basics.fullName || 'resume'}.resumemaker.json`,
                      JSON.stringify(normalizedDoc, null, 2),
                      'application/json;charset=utf-8'
                    );
                    setExportMenuOpen(false);
                    toast.success('已导出源码 JSON');
                  }}
                >
                  <RiFileCodeLine className="size-4 text-foreground-icon-secondary" />
                  <span>源码备份 (.json)</span>
                </DropdownItem>
                <DropdownItem
                  onSelect={() => {
                    triggerBrowserDownload(
                      `${resumeDoc.basics.fullName || 'resume'}.jsonresume.json`,
                      JSON.stringify(exportToJsonResume(resumeDoc), null, 2),
                      'application/json;charset=utf-8'
                    );
                    setExportMenuOpen(false);
                    toast.success('已导出 JSON Resume');
                  }}
                >
                  <RiFileCodeLine className="size-4 text-foreground-icon-secondary" />
                  <span>JSON Resume v1</span>
                </DropdownItem>
                <DropdownItem
                  onSelect={() => {
                    triggerBrowserDownload(
                      `${resumeDoc.basics.fullName || 'resume'}.md`,
                      exportToMarkdown(resumeDoc),
                      'text/markdown;charset=utf-8'
                    );
                    setExportMenuOpen(false);
                    toast.success('已导出 Markdown');
                  }}
                >
                  <RiFileTextLine className="size-4 text-foreground-icon-secondary" />
                  <span>Markdown (.md)</span>
                </DropdownItem>
              </DropdownGroup>
            </DropdownPopover>
          </Dropdown>

          <Button
            variant="primary"
            size="small"
            leadingIcon={RiPrinterLine}
            onClick={() => {
              const effectiveExportTemplate = activePreviewTemplateId
                ? getTemplateById(resumeDoc.layout.templateId)
                : currentTemplate;
              const runPrint = async () => {
                syncPaginationBeforePrint();
                const safeTitle = `${resumeDoc.basics.fullName || '简历'}-${effectiveExportTemplate.name}`;
                const result = await printResumeInIsolatedIframe({
                  documentTitle: safeTitle,
                });
                if (result.fontTimedOut) {
                  toast.info('部分字体加载较慢，已回退系统稳态字体以保证折行一致');
                }
              };
              if (activePreviewTemplateId) {
                setPreviewTemplateId(null);
                setPreviewAccentColor(null);
                toast.info(
                  `试穿模板为 Pro 专属，已自动按当前已选免费模板导出；升级后可导出全部 ${RESUME_TEMPLATES.length} 套`
                );
              }
              if (previewMode !== 'a4-paper') {
                setPreviewMode('a4-paper');
                requestAnimationFrame(() => requestAnimationFrame(() => void runPrint()));
              } else if (activePreviewTemplateId) {
                requestAnimationFrame(() => requestAnimationFrame(() => void runPrint()));
              } else {
                void runPrint();
              }
            }}
          >
            导出 PDF
          </Button>
        </div>
      </header>

      {corruptRecoveryBanner ? (
        <div
          role="alert"
          className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-status-orange-text/20 bg-status-orange-background/80 px-4 py-2 text-caption-1-medium text-status-orange-text"
        >
          <span>
            检测到上次本地缓存损坏，已自动冷备原始数据并
            {corruptRecoveryBanner.recoveredFromLastGood
              ? '从最近一次完好备份恢复。'
              : '回退至默认示例，可下载原始缓存排查。'}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                triggerBrowserDownload(
                  `jianjiang-corrupt-backup-${Date.now()}.txt`,
                  corruptRecoveryBanner.backup.rawText,
                  'text/plain;charset=utf-8'
                );
              }}
            >
              导出损坏原文
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setCorruptRecoveryBanner(null)}
            >
              知道了
            </Button>
          </div>
        </div>
      ) : null}

      {/* 3-Zone Independent-Scroll Studio Shell: Left Icon Rail | Center Focused Editor | Right Pinned A4 Canvas */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Zone 1: Slim Icon Navigation Rail */}
        <nav
          aria-label="工作台模式"
          className="no-print flex shrink-0 items-center justify-around gap-1 border-b border-separator-border bg-background-primary-default px-2 py-1.5 lg:w-[68px] lg:flex-col lg:justify-start lg:gap-2 lg:border-r lg:border-b-0 lg:py-3"
        >
          <div
            role="radiogroup"
            aria-label="工作台模式"
            className="flex flex-1 items-center gap-1 lg:flex-none lg:flex-col lg:gap-2"
          >
            {[
              { id: 'editor' as const, label: '编辑', icon: RiEdit2Line },
              {
                id: 'clinic' as const,
                label: '体检',
                icon: RiStethoscopeLine,
                badge: String(auditReport.overallScore),
              },
              {
                id: 'templates' as const,
                label: '模板',
                icon: RiLayoutGridLine,
                badge: String(RESUME_TEMPLATES.length),
              },
            ].map((item) => {
              const active = leftTab === item.id;
              const Icon = item.icon;
              return (
                <Button
                  key={item.id}
                  variant={active ? 'primary' : 'ghost'}
                  size="small"
                  role="radio"
                  aria-checked={active}
                  aria-label={
                    item.id === 'clinic'
                      ? `方法论体检 (${auditReport.overallScore})`
                      : item.id === 'templates'
                        ? `模板与精排 (${RESUME_TEMPLATES.length})`
                        : '内容与改写'
                  }
                  onClick={() => {
                    setLeftTab(item.id);
                    setMobilePane('workbench');
                  }}
                  className={cx(
                    'relative flex h-11 flex-1 flex-col gap-0.5 rounded-xl px-1 lg:h-14 lg:w-14 lg:flex-none',
                    !active &&
                      'bg-transparent text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary active:bg-background-secondary-active',
                    active &&
                      mobilePane === 'preview' &&
                      'max-lg:bg-none max-lg:before:hidden max-lg:bg-transparent max-lg:text-text-secondary max-lg:shadow-none max-lg:hover:bg-background-secondary-hover max-lg:hover:text-text-primary max-lg:active:bg-background-secondary-active'
                  )}
                >
                  <Icon className="size-[18px] shrink-0" aria-hidden />
                  <span className="text-[11px] leading-none font-medium">{item.label}</span>
                  {item.badge ? (
                    <span
                      className={cx(
                        'absolute top-1 end-1 rounded-full px-1 text-[9px] font-mono leading-tight',
                        active
                          ? cx(
                              'bg-white/25 text-text-white',
                              mobilePane === 'preview' &&
                                'max-lg:bg-background-tertiary-default max-lg:text-text-secondary'
                            )
                          : 'bg-background-tertiary-default text-text-secondary'
                      )}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </Button>
              );
            })}
          </div>
          {/* Narrow-screen (<1024px) Preview Canvas Toggle so A4 canvas gets full height */}
          <Button
            variant={mobilePane === 'preview' ? 'primary' : 'ghost'}
            size="small"
            aria-pressed={mobilePane === 'preview'}
            aria-label="切换至 A4 实时预览"
            onClick={() => setMobilePane('preview')}
            className={cx(
              'relative flex h-11 w-[72px] shrink-0 flex-col gap-0.5 rounded-xl px-1 lg:hidden',
              mobilePane !== 'preview' &&
                'bg-transparent text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary active:bg-background-secondary-active'
            )}
          >
            <RiEyeLine className="size-[18px] shrink-0" aria-hidden />
            <span className="text-[11px] leading-none font-medium">预览</span>
          </Button>
        </nav>

        {/* Zone 2: Independently Scrollable Focused Workbench Column (Adaptive + User Resizable) */}
        <aside
          style={{ '--workbench-w': `${workbenchWidth}px` } as React.CSSProperties}
          className={cx(
            'no-print min-h-0 flex-1 flex-col overflow-y-auto border-b border-separator-border bg-background-secondary-default/40 p-3.5 lg:flex lg:w-[var(--workbench-w)] lg:flex-none lg:border-r-0 lg:border-b-0',
            mobilePane === 'workbench' ? 'flex' : 'hidden'
          )}
        >
          {leftTab === 'editor' ? (
            <ResumeEditorPanel
              document={resumeDoc}
              audit={auditReport}
              byokConfig={byokConfig}
              avatarUrl={avatarUrl}
              onAvatarChange={setAvatarUrl}
              focusTarget={focusTarget}
              onChangeDocument={updateResumeDoc}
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
              <div className="space-y-3">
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
                      取消精修
                    </Button>
                  </div>
                ) : null}
                <MethodologyClinicPanel
                  document={resumeDoc}
                  audit={auditReport}
                  baselineScore={baselineScore}
                  canUseBatchRewrite={capabilities.allowFullBatchRewrite}
                  canExportAuditReport={capabilities.allowAtsXrayExportReport}
                  isBatchRunning={isBatchRunning}
                  onRunBatchRewrite={handleRunBatchRewrite}
                  onExportAuditReport={() => {
                    triggerBrowserDownload(
                      `${resumeDoc.basics.fullName || 'resume'}-audit-report.md`,
                      exportAuditReportToMarkdown(normalizedDoc, auditReport),
                      'text/markdown;charset=utf-8'
                    );
                    toast.success('已导出诊断审计单');
                  }}
                  onOpenUpgradeModal={() => setIsEditionModalOpen(true)}
                  onLocateIssue={handleLocateIssue}
                  onInsertCoachedBullet={(target, bulletText, tag) => {
                    const newBullet = {
                      id: createStableId('coached'),
                      text: bulletText,
                      methodologyTag: tag,
                    };
                    if (target.section === 'experience') {
                      updateResumeDoc({
                        ...resumeDoc,
                        updatedAt: new Date().toISOString(),
                        experience: resumeDoc.experience.map((e) =>
                          e.id === target.id ? { ...e, bullets: [...e.bullets, newBullet] } : e
                        ),
                      });
                    } else {
                      updateResumeDoc({
                        ...resumeDoc,
                        updatedAt: new Date().toISOString(),
                        projects: resumeDoc.projects.map((p) =>
                          p.id === target.id ? { ...p, bullets: [...p.bullets, newBullet] } : p
                        ),
                      });
                    }
                    toast.success('已写入草稿');
                  }}
                  masterDocument={masterDocument}
                  byokConfig={byokConfig}
                  canUseInterviewPrep={capabilities.allowInterviewPrep}
                  onUpdateVerifiedFacts={(facts: VerifiedFact[]) => {
                    updateResumeDoc(
                      {
                        ...resumeDoc,
                        verifiedFacts: facts,
                        updatedAt: new Date().toISOString(),
                      },
                      false
                    );
                  }}
                  onAdoptKeyword={handleAdoptMissingKeyword}
                  onUpdateInterviewPrep={(pack: InterviewPrepPack) => {
                    updateResumeDoc(
                      {
                        ...resumeDoc,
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
                document={resumeDoc}
                capabilities={capabilities}
                previewTemplateId={activePreviewTemplateId}
                previewAccentColor={previewAccentColor}
                physicalMetrics={physicalMetrics}
                onSelectTemplate={(tpl) => {
                  setPreviewTemplateId(null);
                  setPreviewAccentColor(null);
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
                  toast.success(`已切换「${tpl.name}」`);
                }}
                onPreviewProTemplate={(tpl) => {
                  setPreviewTemplateId((prev) => {
                    const next = prev === tpl.id ? null : tpl.id;
                    setPreviewAccentColor(next ? tpl.defaultAccent : null);
                    return next;
                  });
                  setPreviewMode('a4-paper');
                }}
                onChangeLayout={(patch) => {
                  if (activePreviewTemplateId && patch.accentColor) {
                    // During Pro live try-on, swatch changes stay isolated to preview so exiting restores the real free template accent.
                    setPreviewAccentColor(patch.accentColor);
                    const { accentColor: _ignoredAccent, ...restPatch } = patch;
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
                onAutoFitOnePage={handleAutoFitOnePage}
                onResetCompactLevel={handleResetCompactLevel}
                onOpenUpgradeModal={() => setIsEditionModalOpen(true)}
              />
            ) : null}
          </Suspense>
        </aside>

        {/* Interactive Split Resizer Handle (Desktop lg+) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整左侧工作区与右侧画布比例（双击重置）"
          aria-valuemin={420}
          aria-valuemax={1000}
          aria-valuenow={workbenchWidth}
          tabIndex={0}
          title="拖动调整左右分栏宽度 · 双击恢复默认比例"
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
          {/* Compact Stage Toolbar */}
          <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-separator-border bg-background-primary-default/90 px-4 py-2 backdrop-blur-xs">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-body-2-medium text-text-primary">
                {currentTemplate.name}
              </span>
              {activePreviewTemplateId ? (
                <Chip color="orange" variant="caption">
                  Pro 试穿中
                </Chip>
              ) : null}
              <Chip
                color={
                  (physicalMetrics && physicalMetrics.contentHeightPx > 0
                    ? physicalMetrics.actualFillPercent <= 100 && physicalMetrics.actualFillPercent >= 70
                    : auditReport.pageFitStatus === 'ideal-one-page')
                    ? 'lime'
                    : (physicalMetrics && physicalMetrics.contentHeightPx > 0
                          ? physicalMetrics.actualFillPercent < 70
                          : auditReport.pageFitStatus === 'underfilled')
                      ? 'neutral'
                      : 'orange'
                }
                variant="caption"
              >
                {physicalMetrics && physicalMetrics.contentHeightPx > 0
                  ? `${physicalMetrics.actualFillPercent}% · ${physicalMetrics.actualPageCount} 页`
                  : `${auditReport.estimatedPageFillPercent}%`}
              </Chip>
              {previewMode === 'a4-paper' &&
              ((physicalMetrics && physicalMetrics.actualPageCount > 1) || currentCompactLevel > 0) ? (
                <div className="flex items-center gap-1">
                  {physicalMetrics && physicalMetrics.actualPageCount > 1 ? (
                    <Button
                      variant="primary"
                      size="xs"
                      leadingIcon={RiContractUpDownLine}
                      onClick={handleAutoFitOnePage}
                    >
                      一键压至一页
                    </Button>
                  ) : null}
                  {currentCompactLevel > 0 ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      leadingIcon={RiRestartLine}
                      onClick={handleResetCompactLevel}
                    >
                      重置压缩
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {previewMode === 'a4-paper' ? (
                <>
                  <Button
                    variant={privacyMask ? 'primary' : 'secondary'}
                    size="xs"
                    leadingIcon={privacyMask ? RiEyeOffLine : RiEyeLine}
                    aria-pressed={privacyMask}
                    onClick={() => setPrivacyMask((v) => !v)}
                  >
                    {privacyMask ? '已脱敏' : '脱敏'}
                  </Button>
                  <Button
                    variant={highlightMetrics ? 'primary' : 'secondary'}
                    size="xs"
                    leadingIcon={RiSparkling2Line}
                    aria-pressed={highlightMetrics}
                    onClick={() => setHighlightMetrics((v) => !v)}
                  >
                    {highlightMetrics ? '指标高亮' : '纯文本'}
                  </Button>
                  <div className="flex items-center gap-1.5">
                    <div className="flex w-[112px] items-center gap-1.5">
                      <Slider
                        aria-label="A4 画布缩放比例"
                        thumbLabel="A4 画布缩放比例"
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
                      <span className="w-10 shrink-0 text-end font-mono text-caption-1-medium text-text-secondary tabular-nums">
                        {zoomPercent}%
                      </span>
                    </div>
                    <Button
                      variant={isAutoFitZoom ? 'primary' : 'secondary'}
                      size="xs"
                      aria-pressed={isAutoFitZoom}
                      onClick={handleFitPreviewToStage}
                      title="自动缩放 A4 纸张铺满当前预览区"
                    >
                      适屏
                    </Button>
                  </div>
                </>
              ) : null}

              <SegmentedControl
                aria-label="右侧预览视图切换"
                selectedKeys={[previewMode]}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0];
                  if (first) setPreviewMode(String(first) as RightPreviewMode);
                }}
              >
                <SegmentedControlItem id="a4-paper" className="gap-1 px-2">
                  <RiEyeLine className="size-3.5" />
                  <span>实景</span>
                </SegmentedControlItem>
                <SegmentedControlItem id="ats-xray" className="gap-1 px-2">
                  <RiFileSearchLine className="size-3.5" />
                  <span>ATS 解析透视</span>
                </SegmentedControlItem>
              </SegmentedControl>
            </div>
          </div>

          {activePreviewTemplateId && previewMode === 'a4-paper' ? (
            <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-status-orange-text/20 bg-status-orange-background/70 px-4 py-1.5 text-caption-1-medium text-status-orange-text">
              <span>
                正在试穿 Pro「{currentTemplate.name}」（导出按免费模板）
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  className="bg-transparent text-status-orange-text hover:bg-status-orange-text/10 active:bg-status-orange-text/15"
                  onClick={() => {
                    setPreviewTemplateId(null);
                    setPreviewAccentColor(null);
                  }}
                >
                  退出试穿
                </Button>
                <Button
                  variant="primary"
                  size="xs"
                  onClick={() => setIsEditionModalOpen(true)}
                >
                  解锁全部 {RESUME_TEMPLATES.length} 套 · ¥8 起
                </Button>
              </div>
            </div>
          ) : null}

          {/* Independently Scrollable Centered Paper Viewport */}
          <div
            ref={previewViewportRef}
            className="print-sheet-scroll-container flex min-h-0 flex-1 overflow-auto p-6"
          >
            {previewMode === 'a4-paper' ? (
              <div
                className="a4-preview-scale-outer"
                style={
                  {
                    '--a4-scale': String(a4Scale),
                    '--a4-content-h':
                      physicalMetrics && physicalMetrics.contentHeightPx > 0
                        ? `${Math.ceil(physicalMetrics.contentHeightPx)}px`
                        : '297mm',
                  } as React.CSSProperties
                }
              >
                <div className="a4-preview-scale-host relative">
                  <ResumeSheetRenderer
                    document={resumeDoc}
                    sheetRef={sheetRef}
                    privacyMask={privacyMask}
                    highlightMetrics={highlightMetrics}
                    previewTemplateId={activePreviewTemplateId}
                    previewAccentColor={previewAccentColor}
                    avatarUrl={avatarUrl}
                    onSelectCanvasBlock={(target) => {
                      setLeftTab('editor');
                      setMobilePane('workbench');
                      setFocusTarget({ section: target.section, itemId: target.itemId });
                    }}
                    onPhysicalMetricsChange={setPhysicalMetrics}
                  />
                </div>
              </div>
            ) : (
              <Suspense fallback={<Skeleton className="h-[600px] w-full max-w-[210mm] rounded-3xl" />}>
                <AtsXrayInspector
                  document={resumeDoc}
                  audit={auditReport}
                  onAdoptKeyword={handleAdoptMissingKeyword}
                  onOpenImportModal={() => setIsImportModalOpen(true)}
                  onOpenQuickApplyCopy={() => setIsQuickApplyOpen(true)}
                />
              </Suspense>
            )}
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
            onClose={() => setIsByokModalOpen(false)}
          />
        ) : null}

        {isEditionModalOpen ? (
          <EditionPricingModal
            isOpen={isEditionModalOpen}
            licenseState={licenseState}
            onUpdateLicense={setLicenseState}
            onClose={() => setIsEditionModalOpen(false)}
          />
        ) : null}

        {isImportModalOpen ? (
          <ResumeImportModal
            isOpen={isImportModalOpen}
            fallbackDoc={resumeDoc}
            masterDoc={masterDocument}
            byokConfig={byokConfig}
            onConfirmImport={handleConfirmOldResumeImport}
            onOpenByokModal={() => setIsByokModalOpen(true)}
            onClose={() => setIsImportModalOpen(false)}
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
            onOpenUpgradeModal={() => setIsEditionModalOpen(true)}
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
            onOpenUpgradeModal={() => setIsEditionModalOpen(true)}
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

        {pendingBatchProposal ? (
          <BatchReviewModal
            proposal={pendingBatchProposal}
            onApplySelected={handleApplyBatchSelection}
            onClose={() => setPendingBatchProposal(null)}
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
              updateResumeDoc(snap.document);
              toast.success(`已恢复「${snap.label}」`);
            }}
            onDeleteSnapshot={(id) => {
              setSnapshots((prev) => prev.filter((s) => s.id !== id));
              toast.info('已删除快照');
            }}
            onOpenUpgradeModal={() => setIsEditionModalOpen(true)}
            onClose={() => setIsSnapshotDrawerOpen(false)}
          />
        ) : null}
      </Suspense>
    </div>
  );
};
