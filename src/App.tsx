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
  isSandboxPreviewAllowed,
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
  normalizeByokProtocol,
  saveByokConfig,
} from './byok/byokClient';
import { ProviderLogo } from './byok/providerLogos';
import { BrandWordmark } from './components/BrandMark';
import {
  deriveStandaloneEnglishDocument,
  getEnglishTranslationStatus,
  hasEnglishTranslationCoverage,
  translateResumeIncrementalWithByok,
} from './core/bilingualTranslator';
import { verifyBootLicenseState, verifyCurrentDeviceToken } from './core/licenseService';
import { navigateToRoute, useAppRoute } from './core/appRouter';
import { I18nProvider, useI18n, useOptionalI18n } from './core/i18n';
import {
  ACTIVE_RESUME_KEY,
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
  RiAddLine,
  RiArrowGoBackLine,
  RiArrowGoForwardLine,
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
  RiFileWord2Line,
  RiHistoryLine,
  RiLayoutGridLine,
  RiMoonLine,
  RiMore2Line,
  RiPrinterLine,
  RiRestartLine,
  RiSparkling2Line,
  RiStackLine,
  RiStethoscopeLine,
  RiStopCircleLine,
  RiSubtractLine,
  RiSunLine,
  RiTranslate2,
  RiUploadCloud2Line,
  RiVipCrownLine,
} from '@remixicon/react';
import { Button, buttonStyles } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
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
import { Skeleton } from '@/components/base/skeleton/skeleton';
import { toast } from '@/components/base/toast/toast';
import { DirectionProvider } from '@/components/foundations/direction/direction';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';

const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const StandaloneAtsPage = lazy(() =>
  import('./pages/StandaloneAtsPage').then((m) => ({ default: m.StandaloneAtsPage }))
);
const BatchJdQueueModal = lazy(() =>
  import('./components/BatchJdQueueModal').then((m) => ({ default: m.BatchJdQueueModal }))
);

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
const STORAGE_THEME_KEY = 'rmp_ui_theme_v1';
const MAX_UNDO_HISTORY = 40;
const A4_BASE_WIDTH_PX = 794;
const MIN_ZOOM_PERCENT = 35;
const MAX_ZOOM_PERCENT = 160;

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

function computeAutoFitZoomPercent(stageWidth: number): number {
  if (!Number.isFinite(stageWidth) || stageWidth <= 0) return 90;
  const paddingAllowance = stageWidth < 520 ? 24 : 56;
  const usable = Math.max(240, stageWidth - paddingAllowance);
  const rawPct = (usable / A4_BASE_WIDTH_PX) * 100;
  const snapped = Math.floor(rawPct / 5) * 5;
  return Math.min(145, Math.max(MIN_ZOOM_PERCENT, snapped));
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
    try {
      localStorage.setItem(STORAGE_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  const [hasStoredLocalData, setHasStoredLocalData] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(ACTIVE_RESUME_KEY)) || listResumeDocuments().length > 0;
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
    if (window.innerWidth < 640) return computeAutoFitZoomPercent(window.innerWidth);
    const estStage = window.innerWidth - 68 - computeDefaultWorkbenchWidth();
    return computeAutoFitZoomPercent(estStage);
  });
  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const workbenchScrollRef = useRef<HTMLDivElement | null>(null);
  const workbenchScrollFade = useScrollFade();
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
  const [isBatchJdModalOpen, setIsBatchJdModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const [docIndex, setDocIndex] = useState<ResumeDocMeta[]>(() => listResumeDocuments());

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [batchStreamStatus, setBatchStreamStatus] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [pendingBatchProposal, setPendingBatchProposal] = useState<BatchPolishResult | null>(null);
  const batchAbortControllerRef = useRef<AbortController | null>(null);
  const translationAbortRef = useRef<AbortController | null>(null);
  const bootLicenseToastSentRef = useRef(false);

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
    Boolean(pendingBatchProposal);

  useEffect(() => {
    if (hasAnyModalOrDrawerOpen) {
      setExportMenuOpen(false);
      setMoreMenuOpen(false);
    }
  }, [hasAnyModalOrDrawerOpen]);

  // Reset left scroll fade when switching tabs or documents
  useEffect(() => {
    if (workbenchScrollRef.current) {
      workbenchScrollRef.current.scrollTop = 0;
    }
    workbenchScrollFade.reset();
  }, [leftTab, resumeDoc.id, workbenchScrollFade.reset]);

  // Verify boot license state & heartbeat device token on startup; close missing-deviceToken Pro bypass
  useEffect(() => {
    const isDevSandbox = isSandboxPreviewAllowed() && licenseState.sandboxPreviewEnabled;
    if (licenseState.tier !== 'pro' || isDevSandbox) return;

    const verified = verifyBootLicenseState(licenseState);
    if (verified.tier !== 'pro' || !verified.deviceToken) {
      setLicenseState(verified);
      try {
        localStorage.setItem(STORAGE_LICENSE_KEY, JSON.stringify(verified));
      } catch {
        // ignore storage errors
      }
      if (!bootLicenseToastSentRef.current) {
        bootLicenseToastSentRef.current = true;
        toast.error('本地 Pro 授权凭证缺失或离线验签未通过，已自动切回免费基础版');
      }
      return;
    }

    let cancelled = false;
    void verifyCurrentDeviceToken(verified.deviceToken).then((res) => {
      if (cancelled) return;
      if (!res.valid) {
        const downgraded: LicenseState = {
          ...verified,
          tier: 'community',
          deviceToken: undefined,
        };
        setLicenseState(downgraded);
        try {
          localStorage.setItem(STORAGE_LICENSE_KEY, JSON.stringify(downgraded));
        } catch {
          // ignore
        }
        if (!bootLicenseToastSentRef.current) {
          bootLicenseToastSentRef.current = true;
          toast.error(res.message || '授权已在其他设备迁移或已过期，当前已切回免费基础版');
        }
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const latestResumeDocRef = useRef(resumeDoc);
  latestResumeDocRef.current = resumeDoc;
  const snapshotsDidMountRef = useRef(false);
  const initialSnapshotsRef = useRef(snapshots);
  const snapshotsAlertedRef = useRef(false);
  const studioBootCommittedRef = useRef(false);

  // Commit deferred cold-backup/healing and register default master index once Studio is entered (StrictMode-safe).
  useEffect(() => {
    if (appRoute !== 'studio' || studioBootCommittedRef.current) return;
    studioBootCommittedRef.current = true;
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
  }, [appRoute]);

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
    setPhysicalMetrics(null);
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
    if (appRoute !== 'studio') return;
    const timer = setTimeout(() => {
      const res = saveActiveResume(resumeDoc);
      if (!res.ok) {
        toast.error(
          res.error === 'QUOTA_EXCEEDED'
            ? '本地存储空间已满，请先导出备份'
            : '本地自动保存失败，请及时导出 JSON 备份'
        );
      } else {
        setHasStoredLocalData(true);
        setDocIndex(listResumeDocuments());
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [appRoute, resumeDoc]);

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
    if (appRoute !== 'studio') return;
    const flushNow = () => {
      saveActiveResume(latestResumeDocRef.current);
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
    };
  }, [appRoute]);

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
      if (
        capabilities.allowAiBilingualTranslate &&
        (byokConfig.apiKey.trim() || normalizeByokProtocol(byokConfig.protocol) === 'ollama-chat')
      ) {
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
      normalizeByokProtocol(byokConfig.protocol) === 'ollama-chat' ||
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
    if (appRoute !== 'studio' || !isAutoFitZoom || previewMode !== 'a4-paper') return;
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
  }, [appRoute, isAutoFitZoom, mobilePane, previewMode, workbenchWidth]);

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

  const handlePhysicalMetricsChange = useCallback((next: PhysicalPageMetrics | null) => {
    if (!next || next.contentHeightPx <= 0 || next.pageHeightPx <= 0) {
      return;
    }
    setPhysicalMetrics(next);
  }, []);

  const handleEnterStudioFromLanding = useCallback(
    (options?: { sampleId?: string }) => {
      if (options?.sampleId) {
        const preset = SAMPLE_PRESETS.find((p) => p.id === options.sampleId);
        if (preset) {
          resetTransientDocState();
          const tpl = getTemplateById(preset.recommendedTemplate);
          const allowedTemplateId =
            tpl.tier === 'pro' && !capabilities.allowProTemplates ? 'ats-standard' : tpl.id;
          const nextDoc: ResumeDocument = {
            ...preset.document,
            layout: {
              ...preset.document.layout,
              templateId: allowedTemplateId,
            },
          };
          setActivePresetId(preset.id);
          setBaselineScore(null);
          dispatchDoc({ type: 'RESET', next: nextDoc });
          saveActiveResume(nextDoc);
          setHasStoredLocalData(true);
          setDocIndex(ensureDefaultMasterIndex(nextDoc));
        }
      }
      navigateToRoute('studio');
    },
    [capabilities.allowProTemplates, resetTransientDocState]
  );

  const handleImportFromStandaloneAts = useCallback(
    (payload: { resume: ResumeDocument; jdText?: string }) => {
      resetTransientDocState();
      const tpl = getTemplateById(payload.resume.layout.templateId);
      const safeTplId =
        tpl.tier === 'pro' && !capabilities.allowProTemplates ? 'ats-standard' : tpl.id;
      const mergedJd = payload.jdText?.trim() || payload.resume.targetJd || '';
      const finalDoc: ResumeDocument = normalizeResumeDocument({
        ...payload.resume,
        targetJd: mergedJd,
        updatedAt: new Date().toISOString(),
        layout: {
          ...payload.resume.layout,
          templateId: safeTplId,
        },
      });
      const initialAudit = auditResumeDocument(finalDoc);
      setActivePresetId('custom-imported');
      setBaselineScore(initialAudit.overallScore);
      dispatchDoc({ type: 'RESET', next: finalDoc });
      saveActiveResume(finalDoc);
      setHasStoredLocalData(true);
      setDocIndex(ensureDefaultMasterIndex(finalDoc));
      setLeftTab('editor');
      setMobilePane('workbench');
      navigateToRoute('studio');
      toast.success(
        mergedJd
          ? `已导入解析简历与目标 JD（初诊 ${initialAudit.overallScore} 分）`
          : `已导入解析简历至工作台（初诊 ${initialAudit.overallScore} 分）`
      );
    },
    [capabilities.allowProTemplates, resetTransientDocState]
  );

  const handleCreateTailoredFromBatchQueue = useCallback(
    (
      tailoredDoc: ResumeDocument,
      meta: { company: string; roleTitle: string; jdText: string }
    ): string | null => {
      const currentDocs = listResumeDocuments();
      if (currentDocs.length >= capabilities.maxManagedDocuments) {
        return null;
      }
      const sourceMaster = masterDocument || resumeDoc;
      saveActiveResume(resumeDoc);
      const tpl = getTemplateById(tailoredDoc.layout.templateId);
      const safeTplId =
        tpl.tier === 'pro' && !capabilities.allowProTemplates ? 'ats-standard' : tpl.id;
      const finalDoc: ResumeDocument = normalizeResumeDocument({
        ...tailoredDoc,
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
        toast.error('派生岗位定制版失败，请检查本地存储空间');
        return null;
      }
      setHasStoredLocalData(true);
      setDocIndex(listResumeDocuments());
      cloneAvatarForDerivedDoc(sourceMaster.id, finalDoc);
      return finalDoc.id;
    },
    [
      capabilities.allowProTemplates,
      capabilities.maxManagedDocuments,
      cloneAvatarForDerivedDoc,
      masterDocument,
      resumeDoc,
    ]
  );

  const handleExportDocx = useCallback(() => {
    setExportMenuOpen(false);
    setMoreMenuOpen(false);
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
  }, [privacyMask, resumeDoc]);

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
    handlePhysicalMetricsChange(nextMetrics);
  }, [a4Scale, handlePhysicalMetricsChange]);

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

  if (appRoute === 'landing') {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-background-full p-6">
            <Skeleton className="h-[480px] w-full max-w-5xl rounded-3xl" />
          </div>
        }
      >
        <LandingPage
          onEnterStudio={handleEnterStudioFromLanding}
          onOpenAts={() => navigateToRoute('ats')}
          hasExistingLocalData={hasStoredLocalData || docIndex.length > 1}
          isDark={isDark}
          onToggleDark={toggleDark}
        />
      </Suspense>
    );
  }

  if (appRoute === 'ats') {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-background-full p-6">
            <Skeleton className="h-[480px] w-full max-w-5xl rounded-3xl" />
          </div>
        }
      >
        <StandaloneAtsPage
          onBackLanding={() => navigateToRoute('landing')}
          onImportToStudio={handleImportFromStandaloneAts}
          isDark={isDark}
          onToggleDark={toggleDark}
        />
      </Suspense>
    );
  }

  return (
    <div className="app-studio-shell flex h-screen flex-col overflow-hidden bg-background-full text-text-primary">
      {/* Slim Minimalist Top Bar (52px, Aligned 32px Controls, Zero Overlap on 390px / 1024px / 1280px+) */}
      <header className="no-print z-30 flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-separator-border bg-background-primary-default px-3">
        {/* Left: Brand (back to Landing) + Pro + Sample Switcher + Locale + Library / Batch JD / Bilingual */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden sm:gap-2">
          <button
            type="button"
            onClick={() => navigateToRoute('landing')}
            title={t('studio.header.backLanding')}
            aria-label={t('studio.header.backLanding')}
            className="inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap rounded-lg px-1 py-0.5 transition-colors hover:bg-background-secondary-hover outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
          >
            <BrandWordmark size="sm" showChineseBadge />
          </button>

          <IconButton
            size="small"
            icon={RiVipCrownLine}
            aria-label={effectiveTier === 'pro' ? '商业版 Pro 授权' : '免费基础版 / 升级 Pro'}
            title={effectiveTier === 'pro' ? '商业增强版 Pro' : '免费基础版（¥8/月 或 ¥28 买断）'}
            onClick={() => setIsEditionModalOpen(true)}
            className={cx('shrink-0', effectiveTier === 'pro' && 'text-status-orange-text')}
          />

          <div className="hidden h-4 w-px shrink-0 bg-separator-border xl:block" />

          <div className="hidden min-w-0 shrink-0 xl:block xl:w-[144px] 2xl:w-[184px]">
            <Select
              aria-label="切换场景示例"
              size="sm"
              triggerClassName="h-8"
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

          <div className="hidden shrink-0 items-center xl:flex">
            <SegmentedControl
              aria-label="快速切换简历语言"
              className="h-8 items-center p-0.5"
              selectedKeys={[resumeDoc.locale]}
              onSelectionChange={(keys) => {
                const first = Array.from(keys)[0];
                if (first) handleSwitchLocale(String(first) as ResumeLocale);
              }}
            >
              <SegmentedControlItem id="zh-CN" className="h-7 px-2 py-0 text-caption-1-medium">
                中
              </SegmentedControlItem>
              <SegmentedControlItem id="en-US" className="h-7 px-2 py-0 text-caption-1-medium">
                EN
              </SegmentedControlItem>
              <SegmentedControlItem id="bilingual" className="h-7 px-2 py-0 text-caption-1-medium">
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
            className="hidden shrink-0 md:inline-flex"
            contentClassName="inline-flex items-center gap-1.5"
          >
            <span>简历库</span>
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-background-tertiary-default px-1.5 text-caption-2-semibold text-text-secondary tabular-nums">
              {docIndex.length}
            </span>
          </Button>

          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiStackLine}
            onClick={() => setIsBatchJdModalOpen(true)}
            title="多岗位 JD 批量队列初诊与定向派生"
            className="hidden shrink-0 lg:inline-flex"
            contentClassName="inline-flex items-center gap-1"
          >
            <span>{t('studio.header.batchJd')}</span>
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
            className="hidden shrink-0 md:inline-flex"
            contentClassName="inline-flex items-center gap-1.5"
          >
            <span>{isTranslating ? '同步中…' : '英译/双语'}</span>
            {pendingTranslationCount > 0 ? (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-status-yellow-background px-1.5 text-caption-2-semibold text-status-yellow-text tabular-nums">
                {pendingTranslationCount}
              </span>
            ) : null}
          </Button>
        </div>

        {/* Right: Icon-first Action Cluster + Overflow Menu (<xl) + Primary Export CTA */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <IconButton
            size="small"
            icon={RiArrowGoBackLine}
            aria-label="撤销"
            title="撤销 (Ctrl+Z)"
            disabled={undoStackLength === 0}
            onClick={handleUndo}
            className="hidden shrink-0 xl:inline-flex"
          />
          <IconButton
            size="small"
            icon={RiArrowGoForwardLine}
            aria-label="重做"
            title="重做 (Ctrl+Shift+Z)"
            disabled={redoStackLength === 0}
            onClick={handleRedo}
            className="hidden shrink-0 xl:inline-flex"
          />

          <div className="mx-0.5 hidden h-4 w-px shrink-0 bg-separator-border xl:block" />

          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiUploadCloud2Line}
            aria-label="导入"
            onClick={() => setIsImportModalOpen(true)}
            title="导入老简历 (PDF / Word / JSON)"
            className="shrink-0 max-sm:size-8 max-sm:gap-0 max-sm:p-0"
            contentClassName="max-sm:hidden"
          >
            导入
          </Button>

          <Button
            variant="secondary"
            size="small"
            aria-label={`模型配置：${byokConfig.model}`}
            onClick={() => setIsByokModalOpen(true)}
            title={`模型配置：${byokConfig.model}`}
            className="hidden shrink-0 sm:inline-flex max-[1399px]:size-8 max-[1399px]:p-0"
            contentClassName="inline-flex items-center gap-1.5 max-[1399px]:px-0"
          >
            <ProviderLogo providerId={byokConfig.presetId} className="size-4 shrink-0" />
            <span className="hidden max-w-[100px] truncate font-mono text-caption-1-medium min-[1400px]:inline">
              {byokConfig.model}
            </span>
          </Button>

          <IconButton
            size="small"
            icon={RiHistoryLine}
            aria-label={`版本快照（${snapshots.length}/${capabilities.maxStoredSnapshots}）`}
            title={`版本快照 (${snapshots.length}/${capabilities.maxStoredSnapshots})`}
            onClick={() => setIsSnapshotDrawerOpen(true)}
            className="hidden shrink-0 lg:inline-flex"
          />

          <IconButton
            size="small"
            icon={RiFileSearchLine}
            aria-label={t('studio.header.atsCheck')}
            title={t('studio.header.atsCheck')}
            onClick={() => navigateToRoute('ats')}
            className="hidden shrink-0 xl:inline-flex"
          />

          <Button
            variant="secondary"
            size="small"
            onClick={toggleUiLocale}
            aria-label={t('studio.header.uiLanguage')}
            title={t('common.switchLanguage')}
            className="hidden shrink-0 px-2 lg:inline-flex"
            contentClassName="px-0 text-caption-1-semibold"
          >
            {uiLocale === 'en-US' ? 'EN/中' : '中/EN'}
          </Button>

          <IconButton
            size="small"
            icon={isDark ? RiSunLine : RiMoonLine}
            aria-label={isDark ? t('studio.header.toggleLight') : t('studio.header.toggleDark')}
            title={isDark ? t('studio.header.toggleLight') : t('studio.header.toggleDark')}
            onClick={toggleDark}
            className="hidden shrink-0 lg:inline-flex"
          />

          {/* Compact Overflow Menu for Mobile / Tablet / Narrow Desktop (<1280px) */}
          <div className="inline-flex shrink-0 xl:hidden">
            <Dropdown isOpen={moreMenuOpen} onOpenChange={setMoreMenuOpen}>
              <DropdownTrigger
                aria-label={t('studio.header.moreActions')}
                className={cx(
                  buttonStyles.base,
                  buttonStyles.size.small,
                  buttonStyles.variant.secondary,
                  buttonStyles.iconOnlySize.small,
                  'shrink-0 rounded-2lg'
                )}
              >
                <RiMore2Line className="size-4" aria-hidden />
              </DropdownTrigger>
              <DropdownPopover
                aria-label={t('studio.header.moreActions')}
                placement="bottom end"
                variant="compact"
              >
                <DropdownGroup label="工作台工具">
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      setIsDocHubOpen(true);
                    }}
                  >
                    <RiFileCopy2Line className="size-4 text-foreground-icon-secondary" />
                    <span>简历库（{docIndex.length}）</span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      setIsBatchJdModalOpen(true);
                    }}
                  >
                    <RiStackLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.batchJd')}</span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      setIsEnglishModalOpen(true);
                    }}
                  >
                    <RiTranslate2 className="size-4 text-foreground-icon-secondary" />
                    <span>
                      英译/双语{pendingTranslationCount > 0 ? `（${pendingTranslationCount}）` : ''}
                    </span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      setIsByokModalOpen(true);
                    }}
                  >
                    <ProviderLogo providerId={byokConfig.presetId} className="size-4 shrink-0" />
                    <span className="truncate">模型配置 · {byokConfig.model}</span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      setIsSnapshotDrawerOpen(true);
                    }}
                  >
                    <RiHistoryLine className="size-4 text-foreground-icon-secondary" />
                    <span>
                      版本快照（{snapshots.length}/{capabilities.maxStoredSnapshots}）
                    </span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      handleUndo();
                    }}
                  >
                    <RiArrowGoBackLine className="size-4 text-foreground-icon-secondary" />
                    <span>撤销{undoStackLength === 0 ? '（无可撤销）' : ''}</span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      handleRedo();
                    }}
                  >
                    <RiArrowGoForwardLine className="size-4 text-foreground-icon-secondary" />
                    <span>重做{redoStackLength === 0 ? '（无可重做）' : ''}</span>
                  </DropdownItem>
                </DropdownGroup>

                <DropdownDivider />

                <DropdownGroup label="导航与外观">
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      navigateToRoute('ats');
                    }}
                  >
                    <RiFileSearchLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.atsCheck')}</span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      toggleUiLocale();
                    }}
                  >
                    <RiTranslate2 className="size-4 text-foreground-icon-secondary" />
                    <span>{t('common.switchLanguage')}</span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      toggleDark();
                    }}
                  >
                    {isDark ? (
                      <RiSunLine className="size-4 text-foreground-icon-secondary" />
                    ) : (
                      <RiMoonLine className="size-4 text-foreground-icon-secondary" />
                    )}
                    <span>{isDark ? t('studio.header.toggleLight') : t('studio.header.toggleDark')}</span>
                  </DropdownItem>
                  <DropdownItem
                    onSelect={() => {
                      setMoreMenuOpen(false);
                      navigateToRoute('landing');
                    }}
                  >
                    <RiLayoutGridLine className="size-4 text-foreground-icon-secondary" />
                    <span>{t('studio.header.backLanding')}</span>
                  </DropdownItem>
                </DropdownGroup>

                <div className="sm:hidden">
                  <DropdownDivider />
                  <DropdownGroup label="其他导出格式">
                    <DropdownItem onSelect={handleExportDocx}>
                      <RiFileWord2Line className="size-4 text-accent-600" />
                      <span>Word 文档 (.docx)</span>
                    </DropdownItem>
                    <DropdownItem
                      onSelect={() => {
                        setMoreMenuOpen(false);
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
                        setMoreMenuOpen(false);
                        toast.success('已导出源码 JSON');
                      }}
                    >
                      <RiFileCodeLine className="size-4 text-foreground-icon-secondary" />
                      <span>源码备份 (.json)</span>
                    </DropdownItem>
                  </DropdownGroup>
                </div>
              </DropdownPopover>
            </Dropdown>
          </div>

          <div className="hidden shrink-0 sm:inline-flex">
            <Dropdown isOpen={exportMenuOpen} onOpenChange={setExportMenuOpen}>
              <DropdownTrigger
                aria-label="导出其他格式"
                className={cx(
                  buttonStyles.base,
                  buttonStyles.size.small,
                  buttonStyles.variant.secondary,
                  buttonStyles.iconOnlySize.small,
                  'shrink-0 rounded-2lg'
                )}
              >
                <RiDownloadLine className="size-4" aria-hidden />
              </DropdownTrigger>
              <DropdownPopover aria-label="导出其他格式" placement="bottom end" variant="compact">
                <DropdownGroup label="导出格式">
                  <DropdownItem onSelect={handleExportDocx}>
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
          </div>

          <Button
            variant="primary"
            size="small"
            leadingIcon={RiPrinterLine}
            className="shrink-0"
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
          className="no-print flex shrink-0 items-center justify-around gap-1 border-b border-separator-border bg-background-primary-default px-2 py-1.5 lg:w-[68px] lg:flex-col lg:justify-start lg:gap-2 lg:border-e lg:border-b-0 lg:py-3"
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
                  contentClassName="flex flex-col items-center justify-center gap-0.5 px-0"
                >
                  <Icon className="size-[18px] shrink-0" aria-hidden />
                  <span className="text-caption-2-medium leading-none">{item.label}</span>
                  {item.badge ? (
                    <span
                      className={cx(
                        'absolute top-1 end-1 rounded-full px-1 font-mono text-caption-2-semibold leading-none tabular-nums',
                        active
                          ? cx(
                              'bg-background-primary-default/20 text-text-white',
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
            contentClassName="flex flex-col items-center justify-center gap-0.5 px-0"
          >
            <RiEyeLine className="size-[18px] shrink-0" aria-hidden />
            <span className="text-caption-2-medium leading-none">预览</span>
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
          {/* Compact Stage Toolbar (Single-row on 1280px+ even with One-Page Fit CTA) */}
          <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-separator-border bg-background-primary-default/90 px-2.5 py-1.5 backdrop-blur-xs sm:px-3.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                title={currentTemplate.name}
                className="max-w-[96px] truncate text-body-2-medium text-text-primary xl:max-w-[144px]"
              >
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
                className="shrink-0"
              >
                {physicalMetrics && physicalMetrics.contentHeightPx > 0
                  ? `${physicalMetrics.actualFillPercent}% · ${physicalMetrics.actualPageCount} 页`
                  : `${auditReport.estimatedPageFillPercent}%`}
              </Chip>
              {previewMode === 'a4-paper' &&
              ((physicalMetrics && physicalMetrics.actualPageCount > 1) || currentCompactLevel > 0) ? (
                <div className="flex shrink-0 items-center gap-1">
                  {physicalMetrics && physicalMetrics.actualPageCount > 1 ? (
                    <Button
                      variant="primary"
                      size="xs"
                      leadingIcon={RiContractUpDownLine}
                      onClick={handleAutoFitOnePage}
                      className="shrink-0"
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
                      className="shrink-0"
                    >
                      重置压缩
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {previewMode === 'a4-paper' ? (
                <>
                  <Button
                    variant={privacyMask ? 'primary' : 'secondary'}
                    size="xs"
                    leadingIcon={privacyMask ? RiEyeOffLine : RiEyeLine}
                    aria-pressed={privacyMask}
                    onClick={() => setPrivacyMask((v) => !v)}
                    className="shrink-0"
                  >
                    {privacyMask ? '已脱敏' : '脱敏'}
                  </Button>
                  <Button
                    variant={highlightMetrics ? 'primary' : 'secondary'}
                    size="xs"
                    leadingIcon={RiSparkling2Line}
                    aria-pressed={highlightMetrics}
                    onClick={() => setHighlightMetrics((v) => !v)}
                    className="shrink-0"
                  >
                    {highlightMetrics ? '指标高亮' : '纯文本'}
                  </Button>
                  <div className="flex shrink-0 items-center gap-1">
                    <div className="hidden w-[72px] items-center min-[1360px]:flex 2xl:w-[96px]">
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
                    </div>
                    <Button
                      variant="secondary"
                      size="xs"
                      iconOnly
                      leadingIcon={RiSubtractLine}
                      aria-label="缩小画布"
                      disabled={zoomPercent <= MIN_ZOOM_PERCENT}
                      onClick={() => {
                        setIsAutoFitZoom(false);
                        setZoomPercent((prev) => Math.max(MIN_ZOOM_PERCENT, prev - 5));
                      }}
                      className="hidden shrink-0 sm:inline-flex min-[1360px]:hidden"
                    />
                    <span className="w-9 shrink-0 text-center font-mono text-caption-1-medium text-text-secondary tabular-nums">
                      {zoomPercent}%
                    </span>
                    <Button
                      variant="secondary"
                      size="xs"
                      iconOnly
                      leadingIcon={RiAddLine}
                      aria-label="放大画布"
                      disabled={zoomPercent >= MAX_ZOOM_PERCENT}
                      onClick={() => {
                        setIsAutoFitZoom(false);
                        setZoomPercent((prev) => Math.min(MAX_ZOOM_PERCENT, prev + 5));
                      }}
                      className="hidden shrink-0 sm:inline-flex min-[1360px]:hidden"
                    />
                    <Button
                      variant={isAutoFitZoom ? 'primary' : 'secondary'}
                      size="xs"
                      aria-pressed={isAutoFitZoom}
                      onClick={handleFitPreviewToStage}
                      title="自动缩放 A4 纸张铺满当前预览区"
                      className="shrink-0"
                    >
                      适屏
                    </Button>
                  </div>
                </>
              ) : null}

              <SegmentedControl
                aria-label="右侧预览视图切换"
                className="shrink-0"
                selectedKeys={[previewMode]}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0];
                  if (first) setPreviewMode(String(first) as RightPreviewMode);
                }}
              >
                <SegmentedControlItem id="a4-paper" className="gap-1 px-2 py-0.5 text-caption-1-medium">
                  <RiEyeLine className="size-3.5" />
                  <span>实景</span>
                </SegmentedControlItem>
                <SegmentedControlItem id="ats-xray" className="gap-1 px-2 py-0.5 text-caption-1-medium">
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
            className="print-sheet-scroll-container flex min-h-0 flex-1 overflow-auto p-2.5 sm:p-6"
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
                    onPhysicalMetricsChange={handlePhysicalMetricsChange}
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

        {isBatchJdModalOpen ? (
          <BatchJdQueueModal
            isOpen={isBatchJdModalOpen}
            onOpenChange={setIsBatchJdModalOpen}
            masterResume={masterDocument || resumeDoc}
            existingDocCount={docIndex.length}
            maxDocs={capabilities.maxManagedDocuments}
            isPro={effectiveTier === 'pro'}
            onCreateTailoredDoc={handleCreateTailoredFromBatchQueue}
            onOpenDocument={(docId) => {
              setIsBatchJdModalOpen(false);
              handleSwitchDocument(docId);
            }}
            onOpenUpgrade={() => {
              setIsBatchJdModalOpen(false);
              setIsEditionModalOpen(true);
            }}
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
