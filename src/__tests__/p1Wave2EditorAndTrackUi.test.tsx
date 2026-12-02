import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { ResumeEditorPanel } from '../components/ResumeEditorPanel';
import { AudienceTrackBar } from '../components/editor/AudienceTrackBar';
import { ExtensionBlocksSection } from '../components/editor/ExtensionBlocksSection';
import { TargetProfileSection } from '../components/editor/TargetProfileSection';
import { DEFAULT_BYOK_CONFIG } from '../byok/byokClient';
import { ResumeDocumentSchema, type ResumeDocument } from '../core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import * as policyResolver from '../methodology/policy/policyResolver';
import * as importExport from '../core/importExport';
import * as storageRepository from '../core/storageRepository';
import * as onePageFitter from '../templates/renderer/onePageFitter';
import * as a4PageCanvas from '../templates/renderer/A4PageCanvas';
import * as printChannel from '../templates/renderer/printChannel';
import * as editionManager from '../core/editionManager';

function makeBlankDoc(overrides: Partial<ResumeDocument> = {}): ResumeDocument {
  const base = ResumeDocumentSchema.parse({
    id: 'p1-w2b-blank',
    title: '测试简历',
    updatedAt: '2026-12-01T00:00:00.000Z',
    basics: {
      fullName: '王示例',
      headline: '',
      email: 'wang@example.test',
      phone: '13800000000',
      location: '上海',
      summary: '',
    },
    layout: {},
  });
  return { ...base, ...overrides };
}

function mockOverflowingSheet() {
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.id === 'resume-a4-sheet') return new DOMRect(0, 0, 794, 1360);
    if (this.classList.contains('a4-mm-ruler')) return new DOMRect(0, 0, 794, 1122);
    return original.call(this);
  });
}

describe('P1-Wave 2B: AudienceTrackBar, ExtensionBlocksSection & Academic CV Studio Guard', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/#/studio');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('renders inferred audience capsule, switches 5 tracks & domains, preloads domain pack, resets compactLevel, and syncs unlimited-cv with coalesce:false', async () => {
    const user = userEvent.setup();
    const preloadSpy = vi.spyOn(policyResolver, 'preloadDomainPack');
    let latestDoc = makeBlankDoc({
      layout: { ...makeBlankDoc().layout, compactLevel: 45 },
    });
    const coalesceLog: Array<boolean | undefined> = [];

    function TrackBarHarness() {
      const [doc, setDoc] = useState<ResumeDocument>(latestDoc);
      return (
        <AudienceTrackBar
          doc={doc}
          onChangeDocument={(next, opts) => {
            latestDoc = next;
            coalesceLog.push(opts?.coalesce);
            setDoc(next);
          }}
        />
      );
    }

    const { rerender } = render(<TrackBarHarness />);

    // Low-confidence blank document displays gentle auto-inferred hint
    expect(screen.getByTestId('audience-track-summary')).toHaveTextContent('通用 · 企业附件');
    expect(screen.getByText('智能推断 · 点击微调')).toBeInTheDocument();

    // Expand inline panel
    await user.click(screen.getByRole('button', { name: /切换/ }));
    const panel = screen.getByTestId('audience-track-panel');

    // All 5 submission tracks are available
    expect(within(panel).getByRole('button', { name: /企业附件（北森\/Moka\/民企大厂）/ })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /BOSS・猎聘平台卡片/ })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /体制・国央企・医院报名表/ })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /学术・临床长 CV（多页免费）/ })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /海外・外企英文/ })).toBeInTheDocument();

    // Switch domain to 医疗卫生 -> preloads healthcare-pharma and marks userConfirmed with coalesce:false
    await user.click(within(panel).getByRole('button', { name: '医疗卫生' }));
    expect(preloadSpy).toHaveBeenCalledWith('healthcare-pharma');
    expect(latestDoc.audienceProfile).toMatchObject({
      domainFamily: 'healthcare-pharma',
      submissionTrack: 'cn-ats-resume',
      userConfirmed: true,
    });
    expect(coalesceLog.at(-1)).toBe(false);
    expect(screen.queryByText('智能推断 · 点击微调')).not.toBeInTheDocument();

    // Switch track to 学术・临床长 CV（多页免费）-> clears stale compactLevel to 0 and uses coalesce:false
    await user.click(within(panel).getByRole('button', { name: /学术・临床长 CV（多页免费）/ }));
    expect(latestDoc.audienceProfile).toMatchObject({
      domainFamily: 'healthcare-pharma',
      submissionTrack: 'academic-clinical-cv',
      userConfirmed: true,
    });
    expect(latestDoc.layout.compactLevel).toBe(0);
    expect(coalesceLog.at(-1)).toBe(false);
    expect(screen.getByTestId('audience-track-summary')).toHaveTextContent('医疗卫生 · 学术/临床长 CV');

    // Prompt offers free one-click sync to unlimited-cv (also resets compactLevel and passes coalesce:false)
    const cvPrompt = screen.getByTestId('academic-cv-page-limit-prompt');
    await user.click(within(cvPrompt).getByRole('button', { name: '同步为不限页长 CV（免费）' }));
    expect(latestDoc.targetProfile.preferredPageLimit).toBe('unlimited-cv');
    expect(latestDoc.layout.preferredPageLimit).toBe('unlimited-cv');
    expect(latestDoc.layout.compactLevel).toBe(0);
    expect(coalesceLog.at(-1)).toBe(false);

    // Also switch to BOSS card
    await user.click(within(panel).getByRole('button', { name: /BOSS・猎聘平台卡片/ }));
    expect(latestDoc.audienceProfile?.submissionTrack).toBe('cn-platform-card');
    expect(coalesceLog.at(-1)).toBe(false);

    // Single-field unlimited-cv (only layout OR only targetProfile) is recognized as already configured
    const singleFieldDoc = makeBlankDoc({
      audienceProfile: {
        domainFamily: 'healthcare-pharma',
        submissionTrack: 'academic-clinical-cv',
        states: [],
        userConfirmed: true,
      },
      layout: { ...makeBlankDoc().layout, preferredPageLimit: 'unlimited-cv' },
    });
    rerender(<AudienceTrackBar doc={singleFieldDoc} onChangeDocument={() => {}} />);
    await user.click(screen.getByRole('button', { name: /切换/ }));
    expect(
      within(screen.getByTestId('academic-cv-page-limit-prompt')).queryByRole('button', {
        name: '同步为不限页长 CV（免费）',
      })
    ).not.toBeInTheDocument();
  });

  it('edits typed cross-industry extension blocks (publications, credentials, portfolio, channel-dossier) and reorders sectionSlots', async () => {
    const user = userEvent.setup();
    let latestDoc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);

    function BlocksHarness() {
      const [doc, setDoc] = useState<ResumeDocument>(latestDoc);
      return (
        <ExtensionBlocksSection
          doc={doc}
          onChangeDocument={(next) => {
            latestDoc = next;
            setDoc(next);
          }}
        />
      );
    }

    render(<BlocksHarness />);

    // Untouched legacy document keeps sectionSlots undefined
    expect(latestDoc.layout.sectionSlots).toBeUndefined();

    // 1. Add Publications block, verify anti-fabrication notice & edit entry
    await user.click(screen.getByRole('button', { name: /学术发表\/基金\/专利/ }));
    const pubBlock = screen.getByTestId('extension-block-publications');
    expect(within(pubBlock).getByText(/绝不编造影响因子/)).toBeInTheDocument();

    fireEvent.change(within(pubBlock).getByLabelText('标题'), {
      target: { value: '多中心早期胃镜队列研究' },
    });
    fireEvent.change(within(pubBlock).getByLabelText('期刊 / 会议 / 资助方'), {
      target: { value: '中华消化杂志' },
    });
    fireEvent.change(within(pubBlock).getByLabelText('年份'), {
      target: { value: '2025' },
    });
    fireEvent.change(within(pubBlock).getByLabelText('作者位次'), {
      target: { value: '第一作者' },
    });
    fireEvent.change(within(pubBlock).getByLabelText('链接 / DOI'), {
      target: { value: 'https://doi.org/10.1000/test-paper' },
    });

    const savedPub = latestDoc.extensionBlocks?.find((b) => b.kind === 'publications');
    expect(savedPub?.entries[0].fields).toMatchObject({
      title: '多中心早期胃镜队列研究',
      venue: '中华消化杂志',
      year: '2025',
      authorRole: '第一作者',
      link: 'https://doi.org/10.1000/test-paper',
    });

    // 2. Add Credentials block & verify private license number notice
    await user.click(screen.getByRole('button', { name: /执业资格\/职称/ }));
    const credBlock = screen.getByTestId('extension-block-credentials');
    expect(
      within(credBlock).getByText('证照编号仅本地留存，默认不进入 A4 简历与 AI 请求')
    ).toBeInTheDocument();
    fireEvent.change(within(credBlock).getByLabelText('正式名称'), {
      target: { value: '执业医师资格证' },
    });
    fireEvent.change(within(credBlock).getByLabelText('证照编号（仅本地留存）'), {
      target: { value: 'LIC-2025-998877' },
    });
    const savedCred = latestDoc.extensionBlocks?.find((b) => b.kind === 'credentials');
    expect(savedCred?.entries[0].fields).toMatchObject({
      name: '执业医师资格证',
      licenseNo: 'LIC-2025-998877',
    });

    // 3. Add Portfolio block & verify accessPassword lock notice and review-before-share marking
    await user.click(screen.getByRole('button', { name: /作品集\/代表作/ }));
    const portfolioBlock = screen.getByTestId('extension-block-portfolio');
    expect(
      within(portfolioBlock).getByText('访问密码仅本地留存，公开展示作品时自动隐去密码')
    ).toBeInTheDocument();
    fireEvent.change(within(portfolioBlock).getByLabelText('作品名'), {
      target: { value: '隐私设计系统案例' },
    });
    fireEvent.change(
      within(portfolioBlock).getByLabelText('访问密码（仅本地留存）'),
      { target: { value: 'secret-2026' } }
    );
    expect(within(portfolioBlock).getByText('review-before-share')).toBeInTheDocument();
    const savedPortfolio = latestDoc.extensionBlocks?.find((b) => b.kind === 'portfolio');
    expect(savedPortfolio?.entries[0].visibility).toBe('review-before-share');

    // 4. Add Clinical-Practice & Leadership-Scope blocks and verify typed fields
    await user.click(screen.getByRole('button', { name: /临床实践\/规培/ }));
    const clinicalBlock = screen.getByTestId('extension-block-clinical-practice');
    fireEvent.change(within(clinicalBlock).getByLabelText('医院 / 规培基地'), {
      target: { value: '复旦大学附属中山医院' },
    });
    fireEvent.change(within(clinicalBlock).getByLabelText('科室'), {
      target: { value: '消化内科' },
    });
    fireEvent.change(within(clinicalBlock).getByLabelText('脱敏病例汇总'), {
      target: { value: '完成胃肠镜检查 1,200 例（已脱敏）' },
    });
    expect(
      latestDoc.extensionBlocks?.find((b) => b.kind === 'clinical-practice')?.entries[0].fields
    ).toMatchObject({
      title: '复旦大学附属中山医院',
      department: '消化内科',
      note: '完成胃肠镜检查 1,200 例（已脱敏）',
    });

    await user.click(screen.getByRole('button', { name: /管理幅度\/P&L/ }));
    const leadBlock = screen.getByTestId('extension-block-leadership-scope');
    fireEvent.change(within(leadBlock).getByLabelText('团队人数'), {
      target: { value: '32 人' },
    });
    fireEvent.change(within(leadBlock).getByLabelText('预算 / 产值口径'), {
      target: { value: '年度研发预算 1,500 万' },
    });
    expect(
      latestDoc.extensionBlocks?.find((b) => b.kind === 'leadership-scope')?.entries[0].fields
    ).toMatchObject({
      teamSize: '32 人',
      budget: '年度研发预算 1,500 万',
    });

    // 5. Add Channel-Dossier block & verify prominent lock banner
    await user.click(screen.getByRole('button', { name: /渠道私密档案/ }));
    const dossierBlock = screen.getByTestId('extension-block-channel-dossier');
    expect(within(dossierBlock).getByTestId('channel-dossier-lock-badge')).toHaveTextContent(
      '仅用于体制报名表或 BOSS/猎聘平台草稿，绝不写入默认 A4 PDF 与 AI 请求'
    );
    fireEvent.change(within(dossierBlock).getByLabelText('政治面貌'), {
      target: { value: '中共党员' },
    });
    fireEvent.change(within(dossierBlock).getByLabelText('期望薪资'), {
      target: { value: '28-32k' },
    });
    const savedDossier = latestDoc.extensionBlocks?.find((b) => b.kind === 'channel-dossier');
    expect(savedDossier?.visibility).toBe('review-before-share');
    expect(savedDossier?.entries[0].fields).toMatchObject({
      politicalStatus: '中共党员',
      expectedSalary: '28-32k',
    });

    // Still untouched sectionSlots until user explicitly reorders
    expect(latestDoc.layout.sectionSlots).toBeUndefined();

    // 6. Reorder publications after core:education and before core:experience via sectionSlots
    const organizer = screen.getByTestId('section-slots-organizer');
    const placeAfterEduBtn = within(organizer).getByRole('button', {
      name: /将 学术发表 \/ 基金 \/ 专利 移至教育背景之后、工作经历之前/,
    });
    await user.click(placeAfterEduBtn);

    const refs = (latestDoc.layout.sectionSlots ?? []).map((slot) => slot.ref);
    const eduIdx = refs.indexOf('core:education');
    const pubIdx = refs.indexOf(`block:${savedPub!.id}`);
    const expIdx = refs.indexOf('core:experience');
    expect(eduIdx).toBeGreaterThanOrEqual(0);
    expect(pubIdx).toBeGreaterThan(eduIdx);
    expect(pubIdx).toBeLessThan(expIdx);
    expect(within(organizer).getByTestId('custom-slot-order-hint')).toHaveTextContent('单栏阅读顺序');

    // Hide a slot and verify visibility toggles in sectionSlots
    await user.click(within(organizer).getByRole('button', { name: '隐藏 证书与荣誉' }));
    expect(
      latestDoc.layout.sectionSlots?.find((slot) => slot.ref === 'core:certifications')?.visible
    ).toBe(false);

    // Reset order restores undefined sectionSlots
    await user.click(within(organizer).getByRole('button', { name: '恢复默认' }));
    expect(latestDoc.layout.sectionSlots).toBeUndefined();
  }, 15000);

  it('auto-appends newly added non-dossier extension blocks to active sectionSlots and marks discrete actions with { coalesce: false }', async () => {
    const user = userEvent.setup();
    let latestDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      layout: {
        ...DEFAULT_RESUME_DOCUMENT.layout,
        sectionSlots: [
          { ref: 'core:education', visible: true },
          { ref: 'core:experience', visible: true },
        ],
      },
    };
    const changeCalls: Array<{ coalesce?: boolean }> = [];

    function SlotsSyncHarness() {
      const [doc, setDoc] = useState<ResumeDocument>(latestDoc);
      return (
        <ExtensionBlocksSection
          doc={doc}
          onChangeDocument={(next, options) => {
            latestDoc = next;
            changeCalls.push({ coalesce: options?.coalesce });
            setDoc(next);
          }}
        />
      );
    }

    render(<SlotsSyncHarness />);

    // 1. Add a new clinical-practice block while sectionSlots is active -> appended automatically & coalesce:false
    await user.click(screen.getByRole('button', { name: /临床实践\/规培/ }));
    const clinicalBlock = latestDoc.extensionBlocks?.find((b) => b.kind === 'clinical-practice');
    expect(clinicalBlock).toBeDefined();
    expect(latestDoc.layout.sectionSlots).toContainEqual({
      ref: `block:${clinicalBlock!.id}`,
      visible: true,
    });
    expect(changeCalls.at(-1)?.coalesce).toBe(false);

    // 2. Typing inside an entry keeps default coalescing (coalesce !== false)
    const clinicalCard = screen.getByTestId('extension-block-clinical-practice');
    fireEvent.change(within(clinicalCard).getByLabelText('医院 / 规培基地'), {
      target: { value: '北京协和医院' },
    });
    expect(changeCalls.at(-1)?.coalesce).not.toBe(false);

    // 3. Adding channel-dossier does NOT pollute sectionSlots, and passes coalesce:false
    await user.click(screen.getByRole('button', { name: /渠道私密档案/ }));
    const dossierBlock = latestDoc.extensionBlocks?.find((b) => b.kind === 'channel-dossier');
    expect(dossierBlock).toBeDefined();
    expect(
      latestDoc.layout.sectionSlots?.some((slot) => slot.ref === `block:${dossierBlock!.id}`)
    ).toBe(false);
    expect(changeCalls.at(-1)?.coalesce).toBe(false);

    // 4. Discrete structural actions (add entry, remove entry, move/toggle/reset slot, delete block) all pass coalesce:false
    await user.click(within(clinicalCard).getByRole('button', { name: '新增条目' }));
    expect(changeCalls.at(-1)?.coalesce).toBe(false);

    await user.click(within(clinicalCard).getByRole('button', { name: '删除临床记录 #2' }));
    expect(changeCalls.at(-1)?.coalesce).toBe(false);

    const organizer = screen.getByTestId('section-slots-organizer');
    await user.click(within(organizer).getByRole('button', { name: '上移 临床实践与规培' }));
    expect(changeCalls.at(-1)?.coalesce).toBe(false);

    await user.click(within(organizer).getByRole('button', { name: '隐藏 临床实践与规培' }));
    expect(changeCalls.at(-1)?.coalesce).toBe(false);

    await user.click(within(clinicalCard).getByRole('button', { name: /删除模块 临床实践与规培/ }));
    expect(changeCalls.at(-1)?.coalesce).toBe(false);
    expect(
      latestDoc.layout.sectionSlots?.some((slot) => slot.ref === `block:${clinicalBlock!.id}`)
    ).toBe(false);

    await user.click(within(organizer).getByRole('button', { name: '恢复默认' }));
    expect(changeCalls.at(-1)?.coalesce).toBe(false);
    expect(latestDoc.layout.sectionSlots).toBeUndefined();
  }, 15000);

  it('auto-expands ExtensionBlocksSection on extension:* focusTarget even after user manually collapsed it', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const audit = auditResumeDocument(doc);

    const { rerender } = render(
      <ResumeEditorPanel
        document={doc}
        audit={audit}
        byokConfig={DEFAULT_BYOK_CONFIG}
        onChangeDocument={() => {}}
        onApplyStageStrategy={() => {}}
        onRequestOpenByok={() => {}}
      />
    );

    // Explicitly expand then collapse the extension blocks disclosure so override is false
    const disclosureBtn = within(
      screen.getByTestId('editor-extension-blocks-disclosure')
    ).getByRole('button', { name: /跨行业扩展块与自由排序/ });
    await user.click(disclosureBtn);
    expect(screen.getByTestId('extension-blocks-section')).toBeInTheDocument();
    await user.click(disclosureBtn);
    expect(screen.queryByTestId('extension-blocks-section')).not.toBeInTheDocument();

    // Locate political-status -> routes to extension:channel-dossier and auto-expands ExtensionBlocksSection
    rerender(
      <ResumeEditorPanel
        document={doc}
        audit={audit}
        byokConfig={DEFAULT_BYOK_CONFIG}
        focusTarget={{ section: 'education', itemId: 'extension:channel-dossier', seq: 1 }}
        onChangeDocument={() => {}}
        onApplyStageStrategy={() => {}}
        onRequestOpenByok={() => {}}
      />
    );

    expect(await screen.findByTestId('extension-blocks-section')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /渠道私密档案/ })
    ).toHaveAttribute('data-add-block-kind', 'channel-dossier');
  });

  it('embeds AudienceTrackBar cleanly at top of ResumeEditorPanel and progressively discloses ExtensionBlocksSection', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const audit = auditResumeDocument(doc);

    render(
      <ResumeEditorPanel
        document={doc}
        audit={audit}
        byokConfig={DEFAULT_BYOK_CONFIG}
        onChangeDocument={() => {}}
        onApplyStageStrategy={() => {}}
        onRequestOpenByok={() => {}}
        uiLanguage="en-US"
      />
    );

    // Top bar renders in English without interfering with the 6 editor section buttons
    expect(screen.getByTestId('audience-track-bar')).toHaveTextContent('Standard:');
    const nav = within(screen.getByRole('group', { name: 'Editor section navigation' }));
    expect(nav.getAllByRole('button')).toHaveLength(6);

    // Default basics view keeps extension blocks collapsed for low visual noise
    expect(screen.queryByTestId('extension-blocks-section')).not.toBeInTheDocument();

    // Switching to Education automatically reveals ExtensionBlocksSection
    await user.click(nav.getByRole('button', { name: /^Education/ }));
    expect(screen.getByTestId('extension-blocks-section')).toBeInTheDocument();
  });

  it('adds free unlimited-cv option to TargetProfileSection without paywall, clears compactLevel, and passes coalesce:false', async () => {
    const user = userEvent.setup();
    let latestDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 55 },
    };
    let lastCoalesce: boolean | undefined;

    function TargetHarness() {
      const [doc, setDoc] = useState<ResumeDocument>(latestDoc);
      const audit = auditResumeDocument(doc);
      return (
        <TargetProfileSection
          doc={doc}
          audit={audit}
          onChangeDocument={(next, opts) => {
            latestDoc = next;
            lastCoalesce = opts?.coalesce;
            setDoc(next);
          }}
          onApplyStageStrategy={() => {}}
        />
      );
    }

    render(<TargetHarness />);
    const unlimitedBtn = screen.getByRole('radio', { name: '学术/临床长 CV（不限页·免费）' });
    expect(unlimitedBtn).toBeEnabled();
    await user.click(unlimitedBtn);

    await waitFor(() => {
      expect(screen.getByText(/多页免费开放/)).toBeInTheDocument();
    });
    expect(latestDoc.targetProfile.preferredPageLimit).toBe('unlimited-cv');
    expect(latestDoc.layout.preferredPageLimit).toBe('unlimited-cv');
    expect(latestDoc.layout.compactLevel).toBe(0);
    expect(lastCoalesce).toBe(false);
  });

  it('disables forced 1-page fitter in Studio preview for academic-clinical-cv / unlimited-cv on Free edition', async () => {
    const user = userEvent.setup();
    mockOverflowingSheet();
    const fitSpy = vi.spyOn(onePageFitter, 'fitSheetToOnePageDom');

    render(<App />);

    // Default SWE resume still has enabled 1-page fit button when overflowing
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    const initialFitBtn = await toolbar.findByRole('button', { name: '一键压至一页' });
    expect(initialFitBtn).toBeEnabled();

    // Switch to academic-clinical-cv via AudienceTrackBar in Free edition (no Pro license!)
    const trackBar = within(screen.getByTestId('audience-track-bar'));
    await user.click(trackBar.getByRole('button', { name: /切换/ }));
    await user.click(trackBar.getByRole('button', { name: /学术・临床长 CV（多页免费）/ }));

    // Preview toolbar disables 1-page fit button and shows multi-page CV protection badge & tooltip
    const disabledFitBtn = toolbar.getByRole('button', { name: '一键压至一页' });
    expect(disabledFitBtn).toBeDisabled();
    expect(disabledFitBtn).toHaveAttribute(
      'title',
      '当前为学术/临床长 CV 多页模式，已关闭强制压一页'
    );
    expect(toolbar.getByTestId('cv-multipage-guard-badge')).toHaveTextContent('长 CV 多页保护 · 免费');

    // No Pro upgrade modal was triggered and fitter was never invoked
    expect(screen.queryByText(/升级 CV-Tailor 简小匠 Pro/)).not.toBeInTheDocument();
    expect(fitSpy).not.toHaveBeenCalled();

    // Switch back to 企业附件, then enable unlimited-cv via TargetProfileSection -> still protects multi-page CV
    await user.click(trackBar.getByRole('button', { name: /企业附件（北森\/Moka\/民企大厂）/ }));
    await waitFor(() => {
      expect(toolbar.getByRole('button', { name: '一键压至一页' })).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: /定位·JD/ }));
    await user.click(screen.getByRole('radio', { name: '学术/临床长 CV（不限页·免费）' }));
    expect(toolbar.getByRole('button', { name: '一键压至一页' })).toBeDisabled();
    expect(toolbar.getByTestId('cv-multipage-guard-badge')).toBeInTheDocument();
  }, 15000);

  it('enforces international-en policy showAvatar gate end-to-end on DOCX export and canvas preview', async () => {
    const user = userEvent.setup();
    const fakeAvatar =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const docWithAvatar: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, hasAvatar: true },
      layout: { ...DEFAULT_RESUME_DOCUMENT.layout, showAvatar: true },
    };
    storageRepository.ensureDefaultMasterIndex(docWithAvatar);
    storageRepository.saveActiveResume(docWithAvatar);

    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(storageRepository, 'loadAvatarBlob').mockResolvedValue(fakeAvatar);
    const docxSpy = vi
      .spyOn(importExport, 'exportToDocxBlob')
      .mockResolvedValue(new Blob(['ok'], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:mock') });
    } else {
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    } else {
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    }

    render(<App />);

    // Initially on domestic track, avatar is rendered on the sheet
    await waitFor(() => {
      expect(document.getElementById('resume-a4-sheet')?.querySelector('img')).not.toBeNull();
    });

    // Switch submission track to international-en
    const trackBar = within(screen.getByTestId('audience-track-bar'));
    await user.click(trackBar.getByRole('button', { name: /切换/ }));
    await user.click(trackBar.getByRole('button', { name: /海外・外企英文/ }));

    // Canvas preview immediately hides avatar under international-en policy
    await waitFor(() => {
      expect(document.getElementById('resume-a4-sheet')?.querySelector('img')).toBeNull();
    });

    // Trigger DOCX export via export menu -> policy.showAvatar=false blocks avatarDataUrl and sets layout.showAvatar=false
    await user.click(screen.getByRole('button', { name: '导出其他格式' }));
    await user.click(screen.getByRole('button', { name: /Word 文档/ }));

    await waitFor(() => expect(docxSpy).toHaveBeenCalledTimes(1));
    const [exportedDoc, exportOpts] = docxSpy.mock.calls[0];
    expect(exportedDoc.layout.showAvatar).toBe(false);
    expect(exportOpts?.avatarDataUrl).toBeNull();
    expect(exportOpts?.showAvatar).toBe(false);
  }, 15000);

  it('syncs PDF print rebalance with single-column manifest for visible sectionSlots and disables autoBalanceOnePage/compactLevel in unlimited-cv', async () => {
    const user = userEvent.setup();
    const cvDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'p1-w2-pdf-sync',
      audienceProfile: {
        domainFamily: 'healthcare-pharma',
        submissionTrack: 'academic-clinical-cv',
        states: [],
        userConfirmed: true,
      },
      layout: {
        ...DEFAULT_RESUME_DOCUMENT.layout,
        templateId: 'geek-pm-classic',
        autoBalanceOnePage: true,
        compactLevel: 60,
        preferredPageLimit: 'unlimited-cv',
        sectionSlots: [
          { ref: 'core:education', visible: true },
          { ref: 'core:experience', visible: true },
        ],
      },
    };
    storageRepository.ensureDefaultMasterIndex(cvDoc);
    storageRepository.saveActiveResume(cvDoc);

    const origCaps = editionManager.getEffectiveCapabilities;
    vi.spyOn(editionManager, 'getEffectiveCapabilities').mockImplementation((state) => ({
      ...origCaps(state),
      allowProTemplates: true,
    }));
    const convergeSpy = vi.spyOn(a4PageCanvas, 'convergeSheetElasticAndPagination');
    const printSpy = vi
      .spyOn(printChannel, 'printResumeInIsolatedIframe')
      .mockImplementation(async (opts) => {
        if (opts?.sheetElement) {
          const clone = opts.sheetElement.cloneNode(true) as HTMLElement;
          opts.rebalanceClonedSheet?.(clone);
        }
        return { usedIframe: true, fontTimedOut: false };
      });

    render(<App />);

    await user.click(await screen.findByRole('button', { name: '导出 PDF' }));
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));

    const printConvergeCall = convergeSpy.mock.calls.at(-1);
    expect(printConvergeCall).toBeDefined();
    expect(printConvergeCall![1].manifest.shell).toBe('single');
    expect(printConvergeCall![1].layout.autoBalanceOnePage).toBe(false);
    expect(printConvergeCall![1].layout.compactLevel).toBe(0);
  }, 15000);

  it('hides avatar inside ProExportDecisionSheet when international-en policy blocks avatars', async () => {
    const user = userEvent.setup();
    const fakeAvatar =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const overseasProDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'p1-w2-pro-avatar-gate',
      audienceProfile: {
        domainFamily: 'software-ai',
        submissionTrack: 'international-en',
        states: [],
        userConfirmed: true,
      },
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, hasAvatar: true },
      layout: {
        ...DEFAULT_RESUME_DOCUMENT.layout,
        templateId: 'deedy-modern-pro',
        showAvatar: true,
      },
    };
    storageRepository.ensureDefaultMasterIndex(overseasProDoc);
    storageRepository.saveActiveResume(overseasProDoc);
    vi.spyOn(storageRepository, 'loadAvatarBlob').mockResolvedValue(fakeAvatar);

    render(<App />);

    await user.click(await screen.findByRole('button', { name: '导出 PDF' }));
    const decisionDialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(within(decisionDialog).getByRole('button', { name: /解锁 Pro 并立即导出/ })).toBeInTheDocument();
    });
    // Neither the Pro try-on card nor the free fallback card inside ProExportDecisionSheet may leak the avatar
    expect(decisionDialog.querySelectorAll('img')).toHaveLength(0);
  }, 15000);
});
