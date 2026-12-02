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
import * as policyModule from '../methodology/policy';
import * as importExport from '../core/importExport';
import * as storageRepository from '../core/storageRepository';
import * as onePageFitter from '../templates/renderer/onePageFitter';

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

  it('renders inferred audience capsule, switches 5 tracks & domains, preloads domain pack, and syncs unlimited-cv', async () => {
    const user = userEvent.setup();
    const preloadSpy = vi.spyOn(policyModule, 'preloadDomainPack');
    let latestDoc = makeBlankDoc();

    function TrackBarHarness() {
      const [doc, setDoc] = useState<ResumeDocument>(latestDoc);
      return (
        <AudienceTrackBar
          doc={doc}
          onChangeDocument={(next) => {
            latestDoc = next;
            setDoc(next);
          }}
        />
      );
    }

    render(<TrackBarHarness />);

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

    // Switch domain to 医疗卫生 -> preloads healthcare-pharma and marks userConfirmed
    await user.click(within(panel).getByRole('button', { name: '医疗卫生' }));
    expect(preloadSpy).toHaveBeenCalledWith('healthcare-pharma');
    expect(latestDoc.audienceProfile).toMatchObject({
      domainFamily: 'healthcare-pharma',
      submissionTrack: 'cn-ats-resume',
      userConfirmed: true,
    });
    expect(screen.queryByText('智能推断 · 点击微调')).not.toBeInTheDocument();

    // Switch track to 学术・临床长 CV（多页免费）
    await user.click(within(panel).getByRole('button', { name: /学术・临床长 CV（多页免费）/ }));
    expect(latestDoc.audienceProfile).toMatchObject({
      domainFamily: 'healthcare-pharma',
      submissionTrack: 'academic-clinical-cv',
      userConfirmed: true,
    });
    expect(screen.getByTestId('audience-track-summary')).toHaveTextContent('医疗卫生 · 学术/临床长 CV');

    // Prompt offers free one-click sync to unlimited-cv
    const cvPrompt = screen.getByTestId('academic-cv-page-limit-prompt');
    await user.click(within(cvPrompt).getByRole('button', { name: '同步为不限页长 CV（免费）' }));
    expect(latestDoc.targetProfile.preferredPageLimit).toBe('unlimited-cv');
    expect(latestDoc.layout.preferredPageLimit).toBe('unlimited-cv');

    // Also switch to BOSS card & English UI check
    await user.click(within(panel).getByRole('button', { name: /BOSS・猎聘平台卡片/ }));
    expect(latestDoc.audienceProfile?.submissionTrack).toBe('cn-platform-card');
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

    // 3. Add Portfolio block & verify accessPassword marks review-before-share
    await user.click(screen.getByRole('button', { name: /作品集\/代表作/ }));
    const portfolioBlock = screen.getByTestId('extension-block-portfolio');
    fireEvent.change(within(portfolioBlock).getByLabelText('作品名'), {
      target: { value: '隐私设计系统案例' },
    });
    fireEvent.change(
      within(portfolioBlock).getByLabelText('访问密码（标为 review-before-share）'),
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

    // Hide a slot and verify visibility toggles in sectionSlots
    await user.click(within(organizer).getByRole('button', { name: '隐藏 证书与荣誉' }));
    expect(
      latestDoc.layout.sectionSlots?.find((slot) => slot.ref === 'core:certifications')?.visible
    ).toBe(false);

    // Reset order restores undefined sectionSlots
    await user.click(within(organizer).getByRole('button', { name: '恢复默认' }));
    expect(latestDoc.layout.sectionSlots).toBeUndefined();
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

  it('adds free unlimited-cv option to TargetProfileSection without paywall', async () => {
    const user = userEvent.setup();
    let latestDoc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);

    function TargetHarness() {
      const [doc, setDoc] = useState<ResumeDocument>(latestDoc);
      const audit = auditResumeDocument(doc);
      return (
        <TargetProfileSection
          doc={doc}
          audit={audit}
          onChangeDocument={(next) => {
            latestDoc = next;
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

    expect(latestDoc.targetProfile.preferredPageLimit).toBe('unlimited-cv');
    expect(latestDoc.layout.preferredPageLimit).toBe('unlimited-cv');
    expect(screen.getByText(/多页免费开放/)).toBeInTheDocument();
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
  }, 15000);
});
