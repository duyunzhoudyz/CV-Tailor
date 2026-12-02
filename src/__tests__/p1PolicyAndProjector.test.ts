import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResumeDocumentSchema } from '../core/resumeSchema';
import {
  buildChannelDraftCard, buildResumeView, evaluateHardGateReadiness, inferAudienceCoordinates, preloadDomainPack, resolvePolicySync,
  type DomainFamilyId, type ExtensionBlock, type HardGateCheck, type PolicyResumeDocument, type SubmissionTrackId,
} from '../methodology/policy';

function doc(overrides: Partial<PolicyResumeDocument> = {}): PolicyResumeDocument {
  const base = ResumeDocumentSchema.parse({ id: 'policy-test', title: '', updatedAt: '2025-09-01', layout: {},
    basics: { fullName: '', headline: '', email: '', phone: '', location: '', summary: '' } });
  return { ...base, ...overrides };
}

function job(input: Partial<PolicyResumeDocument['experience'][number]> = {}): PolicyResumeDocument['experience'][number] {
  return { id: 'job', company: '示例机构', role: '', department: '', location: '', employmentType: 'full-time', startDate: '2020.01', endDate: '2022.12', techStack: [], bullets: [], ...input };
}

function education(input: Partial<PolicyResumeDocument['education'][number]> = {}): PolicyResumeDocument['education'][number] {
  return { id: 'edu', school: '江南医科大学', degree: '本科', major: '临床医学', location: '', startDate: '2015.09', endDate: '2019.06', gpa: '', honors: '', ...input };
}

function block(kind: ExtensionBlock['kind'], fields: ExtensionBlock['entries'][number]['fields'], visibility?: ExtensionBlock['visibility'], id = kind as string): ExtensionBlock {
  return { id, kind, kindVersion: 1, title: kind, visibility, entries: [{ id: `${id}-entry`, fields }] };
}

function readiness(input: PolicyResumeDocument, track: SubmissionTrackId = 'cn-ats-resume') {
  const report = evaluateHardGateReadiness(input, resolvePolicySync({ submissionTrack: track }));
  return { ...report, check: (kind: HardGateCheck['kind']) => report.checks.find((value) => value.kind === kind)?.status };
}

afterEach(() => vi.useRealTimers());

describe('策略合成与按需分包', () => {
  it.each([
    ['cn-ats-resume', 'resume', true, true, 2],
    ['cn-platform-card', 'card', false, false, null],
    ['cn-institutional', 'resume', true, true, 2],
    ['academic-clinical-cv', 'cv', false, false, null],
    ['international-en', 'resume', true, true, 2],
  ] as const)('%s 按轨限制拟合与页数', (submissionTrack, mode, allowOnePageFitter, penalizeMultiPage, maxPages) => {
    const policy = resolvePolicySync({ submissionTrack, userOverrides: { preferredPageLimit: 'unlimited-cv' } });
    expect(policy.track).toMatchObject({ mode, allowOnePageFitter, penalizeMultiPage, maxPages, paywall: false });
    expect(policy.preferredPageLimit).toBe(mode === 'cv' ? 'unlimited-cv' : 'auto');
  });

  it('公告优先于用户展示选择，轨道红线优先于两者', () => {
    const policy = resolvePolicySync({ submissionTrack: 'international-en', careerStage: 'campus-grad',
      postingPolicy: { paper: 'Letter', preferredPageLimit: '2-page', showAvatar: true, sectionPriority: ['core:skills'] },
      userOverrides: { paper: 'A4', preferredPageLimit: '1-page', showAvatar: true, sectionPriority: ['core:certifications'], institutionalPdfFields: ['licenseNo'] },
    });
    expect(policy).toMatchObject({ paper: 'Letter', preferredPageLimit: '2-page', showAvatar: false, institutionalPdfFields: [] });
    expect(policy.sectionPriority.slice(0, 4)).toEqual(['core:skills', 'core:certifications', 'core:education', 'core:projects']);
    expect(policy.decisions).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'showAvatar', source: 'track' }), expect.objectContaining({ field: 'paper', source: 'posting' })]));
  });

  it('体制中性动词豁免不改变核心防伪约束，按用途开放白名单', () => {
    const policy = resolvePolicySync({ submissionTrack: 'cn-institutional', userOverrides: { institutionalPdfFields: ['politicalStatus'] } });
    expect(policy.track.anonymousPublicExam).toBe(true);
    expect(policy.track.exemptNeutralVerbs).toEqual(['负责', '配合', '参与']);
    expect(policy.invariants).toEqual({ preventFabrication: true, preventResponsibilityEscalation: true, privateByDefault: true });
    expect(policy.institutionalPdfFields).toEqual(['politicalStatus']);
  });

  it('学术默认优先采用轨道成果，并接受并存的阶段状态', () => {
    const policy = resolvePolicySync({ submissionTrack: 'academic-clinical-cv', careerStage: 'campus-grad', states: ['leading', 'returning', 'self-employed'] });
    expect(policy.sectionPriority.slice(0, 3)).toEqual(['block:publications', 'block:clinical-practice', 'block:credentials']);
    expect(policy.sectionPriority).toEqual(expect.arrayContaining(['core:education', 'block:leadership-scope', 'block:portfolio']));
    expect(policy.track.penalizeUnquantified).toBe(false);
  });

  it.each([
    ['software-ai', 'product-growth', 'software-ai'], ['finance-legal-consulting', 'sales-service-retail', 'finance-legal-sales'],
    ['healthcare-pharma', 'academic-research', 'healthcare-academic'], ['public-sector-education', 'public-sector-education', 'public-institutional'],
  ] as const)('独立预加载 %s 且共用 %s 缓存', async (domainFamily, alias, id) => {
    const before = resolvePolicySync({ domainFamily });
    expect(before).toMatchObject({ domainFamily, packLoaded: false, pack: { id: 'general' } });
    const pending = preloadDomainPack(domainFamily);
    expect(preloadDomainPack(alias)).toBe(pending);
    const pack = await pending;
    expect(pack.id).toBe(id);
    expect(pack.domainFamilies).toContain(alias);
    expect(resolvePolicySync({ domainFamily: alias }).pack).toBe(pack);
    expect(resolvePolicySync({ domainFamily })).toMatchObject({ packLoaded: true, pack });
    expect(resolvePolicySync({ domainFamily }).versionKey).not.toBe(before.versionKey);
  });

  it('同一策略的版本键不受状态数组去重和顺序影响，公告变更可失效', () => {
    const one = resolvePolicySync({ states: ['employed', 'leading', 'employed'], postingPolicy: { jd: '本科学历' } });
    const two = resolvePolicySync({ postingPolicy: { jd: ' 本科学历 ' }, states: ['leading', 'employed'] });
    expect(one.versionKey).toBe(two.versionKey);
    expect(one.versionKey).not.toBe(resolvePolicySync({ states: two.states, postingPolicy: { jd: '硕士学历' } }).versionKey);
  });
});

describe('多信号推断', () => {
  it.each<[string, string, string, DomainFamilyId, SubmissionTrackId]>([
    ['选调生党建岗', '市人民政府', '中共党员', 'public-sector-education', 'cn-institutional'],
    ['博士后', '材料研究所', '代表作 DOI', 'academic-research', 'academic-clinical-cv'],
    ['银行风险内审', '民生银行', 'CPA', 'finance-legal-consulting', 'cn-ats-resume'],
    ['平台后端开发', '橙子科技有限公司', '', 'software-ai', 'cn-ats-resume'],
    ['商业化产品经理', '橙子电商平台', '', 'product-growth', 'cn-ats-resume'],
    ['总建筑师', '江南建设集团', '一级建造师', 'hardware-manufacturing-eng', 'cn-ats-resume'],
    ['零售店长', '连锁门店', '回款台账', 'sales-service-retail', 'cn-ats-resume'],
    ['交互设计师', '流光设计工作室', '作品集', 'design-creative-media', 'cn-ats-resume'],
    ['数控焊工', '装备生产车间', '特种作业证', 'skilled-trades-frontline', 'cn-ats-resume'],
    ['公立医院护士', '县人民医院', '护士执业证', 'healthcare-pharma', 'cn-institutional'],
    ['BOSS 直聘大客户销售', '某商贸公司', '新签客户', 'sales-service-retail', 'cn-platform-card'],
    ['Frontend engineer', 'Example Software', '', 'software-ai', 'international-en'],
  ])('%s 路由到对应行业与渠道', (targetRole, company, credential, domainFamily, submissionTrack) => {
    const result = inferAudienceCoordinates(doc({ targetRole, experience: [job({ company })], certifications: [credential], locale: targetRole === 'Frontend engineer' ? 'en-US' : 'zh-CN' }));
    expect(result).toMatchObject({ domainFamily, submissionTrack });
    expect(result.capsule).toContain(' · ');
  });

  it('深度学习项目和 JD 信号不会夺走临床主专业', () => {
    const result = inferAudienceCoordinates(doc({ targetRole: '消化内科主治医师 + 胃镜影像深度学习课题', targetJd: '使用 PyTorch 和深度学习算法',
      experience: [job({ company: '某人民医院', role: '主治医师' }), job({ id: 'ai', company: '某科技有限公司' })],
      skills: [{ id: 's', category: '技术', items: ['PyTorch'] }] }));
    expect(result).toMatchObject({ domainFamily: 'healthcare-pharma', secondaryDomainFamily: 'software-ai', capsule: '医疗卫生 · 临床/学术长 CV' });
  });

  it('空白与仅有默认前端职类的母版低置信回退通用', () => {
    expect(inferAudienceCoordinates(doc())).toMatchObject({ domainFamily: 'general', confidence: 'low', states: [] });
  });

  it('结构化证书加上机构能识别没有岗位名的医疗文档', () => {
    expect(inferAudienceCoordinates(doc({ experience: [job({ company: '社区卫生院' })], extensionBlocks: [block('credentials', { name: '执业医师资格证', status: 'active' })] })).domainFamily).toBe('healthcare-pharma');
  });

  it('时间与用工性质可叠加空窗、回归、自雇、带队、求职和尽快到岗', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 8, 20));
    const base = doc();
    const result = inferAudienceCoordinates(doc({ targetRole: '自由职业设计总监，回归职场', experience: [job({ employmentType: 'freelance', endDate: '2025.01' })], targetProfile: { ...base.targetProfile, availabilityStatus: '立即到岗，保密' } }));
    expect(result.states).toEqual(['confidential', 'immediate', 'job-seeking', 'leading', 'on-break', 'returning', 'self-employed']);
  });

  it('合并后已有确认画像使用原始行业、渠道与状态', () => {
    const result = inferAudienceCoordinates(doc({ targetRole: '后端开发', audienceProfile: { userConfirmed: true, domainFamily: 'academic-research', submissionTrack: 'cn-platform-card', states: ['returning'] } }));
    expect(result).toMatchObject({ domainFamily: 'academic-research', submissionTrack: 'cn-platform-card', states: ['returning'], confidence: 'high' });
  });
});

describe('硬门槛可投性', () => {
  it('有匹配学历专业和全职年限，独立输出 ready', () => {
    const result = readiness(doc({ targetJd: '任职要求：本科及以上学历，临床医学专业\n3年以上工作经验', education: [education()], experience: [job()] }));
    expect(result).toMatchObject({ status: 'ready', effectiveFullTimeMonths: 36 });
    expect(['degree', 'major', 'years', 'education'].map((key) => result.check(key as HardGateCheck['kind']))).toEqual(['ready', 'ready', 'ready', 'ready']);
  });

  it('明确低于学历与专业不符各自拦截', () => {
    const result = readiness(doc({ targetJd: '硕士及以上学历\n专业：临床医学', education: [education({ major: '法学' })] }));
    expect(result.status).toBe('blocked');
    expect(result.check('degree')).toBe('blocked');
    expect(result.check('major')).toBe('blocked');
  });

  it('教育缺字段且没有历史记录时分别给出待核验', () => {
    const result = readiness(doc({ targetJd: '本科及以上学历\n3年以上工作经验', education: [education({ degree: '', endDate: '' })] }));
    expect(result.status).toBe('warning');
    expect(result.check('degree')).toBe('warning');
    expect(result.check('years')).toBe('warning');
    expect(result.check('education')).toBe('warning');
  });

  it('重叠月份只计一次，实习、兼职和自雇不计入全职', () => {
    const result = readiness(doc({ targetJd: '3年全职工作经验', education: [education()], experience: [
      job({ endDate: '2020.12' }), job({ id: 'overlap', startDate: '2020.07', endDate: '2021.12' }),
      job({ id: 'intern', employmentType: 'internship', startDate: '2016.01', endDate: '2019.12' }),
      job({ id: 'part', employmentType: 'part-time' }), job({ id: 'contract', employmentType: 'freelance' }),
    ] }));
    expect(result.effectiveFullTimeMonths).toBe(24);
    expect(result.check('years')).toBe('blocked');
    expect(result.check('internship')).toBe('ready');
  });

  it('日期完整的实习转正混记也不能计为全职', () => {
    const result = readiness(doc({ targetJd: '3年以上工作经验', experience: [job({ role: '实习生转正' })] }));
    expect(result.effectiveFullTimeMonths).toBeNull();
    expect(result.check('years')).toBe('warning');
    expect(result.check('internship')).toBe('warning');
  });

  it('仅有年份的全职经历不判定满足年限', () => {
    const result = readiness(doc({ targetJd: '3年以上工作经验', experience: [job({ startDate: '2020' })] }));
    expect(result.check('years')).toBe('warning');
  });

  it.each([
    ['active', 'ready'], ['claimed', 'warning'], ['in-progress', 'blocked'], ['expired', 'blocked'], ['revoked', 'blocked'],
  ] as const)('证照状态 %s 不被正文证书名覆盖', (status, expected) => {
    const result = readiness(doc({ targetJd: '必须持有执业医师资格证', education: [education()], certifications: ['已取得执业医师资格证'],
      extensionBlocks: [block('credentials', { name: '执业医师资格证', status })] }));
    expect(result.check('credential')).toBe(expected);
  });

  it('规培合格证不能代替执业医师执业资格', () => {
    const result = readiness(doc({ targetJd: '必须取得执业医师资格证', extensionBlocks: [block('credentials', { name: '住院医师规范化培训合格证', status: 'active' })] }));
    expect(result.check('credential')).toBe('blocked');
    expect(result.checks.find(({ kind }) => kind === 'credential')?.note).toContain('规培');
  });

  it('证书有效期已过，即便 active 也拦截', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 8, 20));
    const result = readiness(doc({ targetJd: '须持有注册会计师资格', extensionBlocks: [block('credentials', { name: 'CPA', status: 'active', validUntil: '2025-09-01' })] }));
    expect(result.check('credential')).toBe('blocked');
  });

  it('清除明确未持有的旧版证书文本', () => {
    expect(readiness(doc({ targetJd: '须持有教师资格证', certifications: ['教师资格证（尚未取得）'] })).check('credential')).toBe('blocked');
  });

  it('副主任医师不能充当主任医师资格', () => {
    expect(readiness(doc({ targetJd: '须具有主任医师职称', extensionBlocks: [block('credentials', { name: '副主任医师', status: 'active' })] })).check('credential')).toBe('warning');
  });

  it.each([['中共党员', 'ready'], ['群众', 'blocked'], ['中共预备党员', 'blocked'], ['', 'warning']] as const)('体制硬门槛核验政治面貌 %s', (politicalStatus, expected) => {
    const master = doc({ targetJd: '必须为中共党员', extensionBlocks: [block('channel-dossier', { politicalStatus }, 'private')] });
    expect(readiness(master, 'cn-institutional').check('political-status')).toBe(expected);
    expect(readiness(master).check('political-status')).toBeUndefined();
  });

  it('党员优先不作为体制投递门槛', () => {
    expect(readiness(doc({ targetJd: '优先条件：中共党员优先' }), 'cn-institutional').check('political-status')).toBeUndefined();
  });

  it('支持仅有正文的旧母版与明确允许预备党员的公告', () => {
    const base = doc();
    const input = doc({ targetJd: '须为中共党员（含预备党员）', basics: { ...base.basics, summary: '政治面貌：中共预备党员。' } });
    expect(readiness(input, 'cn-institutional').check('political-status')).toBe('ready');
  });

  it('海外 EEO 拦截照片，明确关闭展示后可投', () => {
    const base = doc();
    const input = doc({ basics: { ...base.basics, hasAvatar: true } });
    expect(readiness(input, 'international-en').check('eeo')).toBe('blocked');
    expect(readiness({ ...input, layout: { ...input.layout, showAvatar: false } }, 'international-en').status).toBe('ready');
  });

  it('海外 EEO 拦截公开的年龄或政治个人属性', () => {
    const input = doc({ customSections: [{ id: 'profile', title: 'Additional profile', items: ['Age: 29'] }] });
    expect(readiness(input, 'international-en').check('eeo')).toBe('blocked');
  });

  it.each([['submitted', 'warning'], ['published', 'ready']] as const)('学术成果 %s 正确评估取得状态', (status, expected) => {
    const input = doc({ education: [education()], extensionBlocks: [block('publications', { title: '文章 A', status })] });
    expect(readiness(input, 'academic-clinical-cv').check('representative-works')).toBe(expected);
  });
});

describe('一份母版按用途投影', () => {
  function sharedMaster() {
    const base = doc();
    return doc({ targetRole: '消化内科医师', education: [education()], experience: [job({ company: '示例医院', role: '消化内科医师', bullets: [{ id: 'b', text: '完成随访 1,245 人次' }] })],
      basics: { ...base.basics, hasAvatar: true, fullName: '李敏', email: 'li@example.test', headline: '消化内科医师', summary: '李敏毕业于江南医科大学。' },
      extensionBlocks: [
        block('channel-dossier', { politicalStatus: '中共党员', nativePlace: '江南', gender: '女', birthDate: '1992-07', ethnicity: '汉族', maritalStatus: '已婚已育', expectedSalary: '22–25k', currentSalary: '18k', earliestStartDate: '2026-02', workAuthorization: 'Work permit held', linkedinUrl: 'https://linkedin.com/in/example' }, 'private'),
        block('credentials', { name: '执业医师资格证', licenseNo: 'LIC-2025-6123', category: '执业资格', status: 'active' }),
        block('credentials', { name: '主治医师', category: '职称', status: 'active' }, undefined, 'title'),
        block('portfolio', { title: 'private-work' }, 'private'),
      ],
      evidenceRecords: [
        { id: 'proof', kind: 'quantity', label: '随访 1,245 人次', value: { count: 1245 }, visibility: 'shareable', state: 'user-confirmed' },
        { id: 'private', kind: 'text', label: 'internal only', value: { excerpt: '私人留档' }, visibility: 'private', state: 'document-checked' },
        { id: 'unverified', kind: 'text', label: '待核实自报', value: {}, visibility: 'shareable', state: 'imported' },
      ],
    });
  }

  it.each(['a4-pdf', 'byok'] as const)('%s 隔离私密资料并扫描旧正文、证据值', (purpose) => {
    const master = sharedMaster();
    master.customSections = [{ id: 'legacy', title: '附注', items: ['附原编号 LIC-2025-6123', '期望薪资 22–25k', '已婚已育', '门诊轮转'] }];
    const json = JSON.stringify(buildResumeView(master, resolvePolicySync(), purpose));
    expect(json).toContain('门诊轮转');
    for (const value of ['中共党员', '已婚已育', '22–25k', 'LIC-2025-6123', 'private-work', '私人留档', 'Work permit held']) expect(json).not.toContain(value);
  });

  it('编辑与本地审计保留原始受保护数据', () => {
    for (const purpose of ['editor', 'audit'] as const) {
      const view = buildResumeView(sharedMaster(), resolvePolicySync(), purpose);
      expect(JSON.stringify(view.extensionBlocks)).toContain('LIC-2025-6123');
      expect(JSON.stringify(view.extensionBlocks)).toContain('中共党员');
    }
  });

  it('尊重显式槽位排序和隐藏，补齐旧 core/custom/block 槽位', () => {
    const master = sharedMaster();
    master.customSections = [{ id: 'note', title: '补充', items: ['不公开这一节'] }];
    master.layout.sectionSlots = [{ ref: 'block:credentials', visible: true }, { ref: 'core:education', visible: true }, { ref: 'core:summary', visible: false }, { ref: 'custom:note', visible: false }];
    const view = buildResumeView(master, resolvePolicySync(), 'a4-pdf');
    expect(view.sectionSlots.slice(0, 2).map(({ ref }) => ref)).toEqual(['block:credentials', 'core:education']);
    expect(view.basics.summary).toBe('');
    expect(view.customSections).toEqual([]);
    expect(view.sectionSlots).toContainEqual({ ref: 'core:experience', visible: true });
  });

  it('学术 CV 旧布局优先展示论文和资格', () => {
    const master = sharedMaster();
    master.extensionBlocks?.push(block('publications', { title: '论文甲', status: 'published' }));
    const view = buildResumeView(master, resolvePolicySync({ submissionTrack: 'academic-clinical-cv' }), 'a4-pdf');
    expect(view.sectionSlots.slice(0, 3).map(({ ref }) => ref)).toEqual(['block:publications', 'block:credentials', 'block:title']);
  });

  it('体制 PDF 指定字段 opt-in 与 BYOK 隔离', () => {
    const policy = resolvePolicySync({ submissionTrack: 'cn-institutional', userOverrides: { institutionalPdfFields: ['licenseNo', 'politicalStatus'] } });
    const master = sharedMaster();
    const pdf = JSON.stringify(buildResumeView(master, policy, 'a4-pdf'));
    expect(pdf).toContain('LIC-2025-6123');
    expect(pdf).toContain('中共党员');
    expect(pdf).not.toContain('22–25k');
    const byok = JSON.stringify(buildResumeView(master, policy, 'byok'));
    expect(byok).not.toContain('LIC-2025-6123');
    expect(byok).not.toContain('中共党员');
  });

  it('公考匿名 PDF 强制隐藏本人姓名、学校、邮箱、头像与报名字段', () => {
    const master = { ...sharedMaster(), targetJd: '本次选调须提交公考匿名材料' };
    const policy = resolvePolicySync({ submissionTrack: 'cn-institutional', userOverrides: { institutionalPdfFields: ['licenseNo', 'politicalStatus'] } });
    const view = buildResumeView(master, policy, 'a4-pdf');
    expect(view.showAvatar).toBe(false);
    for (const value of ['李敏', '江南医科大学', 'li@example.test', '中共党员', 'LIC-2025-6123']) expect(JSON.stringify(view)).not.toContain(value);
  });

  it('平台字段卡用行业招呼语，保留完整证实数字并仅取 dossier 薪资与到岗', async () => {
    await preloadDomainPack('healthcare-pharma');
    const master = sharedMaster();
    master.extensionBlocks = master.extensionBlocks?.filter(({ kind }) => kind !== 'credentials');
    const policy = resolvePolicySync({ submissionTrack: 'cn-platform-card', domainFamily: 'healthcare-pharma' });
    const card = buildChannelDraftCard(master, policy);
    expect(card.fields).toMatchObject({ expectedSalary: '22–25k', earliestStartDate: '2026-02', fullTimeExperience: '36 个月全职经历' });
    expect(card.tags).toEqual(['随访 1,245 人次']);
    expect(card.greeting).toContain('临床或科研岗位');
    expect(card.greeting).toContain('1,245 人次');
    expect(card.greeting!.length).toBeLessThanOrEqual(120);
    expect(JSON.stringify(card)).not.toContain('currentSalary');
  });

  it('平台招呼语的信息片段超限时保留原文完整性', () => {
    const master = sharedMaster();
    master.targetRole = `${'长'.repeat(115)}1,234,567`;
    master.extensionBlocks = [];
    const card = buildChannelDraftCard(master, resolvePolicySync({ submissionTrack: 'cn-platform-card' }));
    expect(card.fields.targetRole).toBe(master.targetRole);
    expect(card.greeting!.length).toBeLessThanOrEqual(120);
    expect(card.greeting).not.toContain('1,234');
  });

  it('体制草稿实名填写，摘要匿名且给出时间空档、证件照提示', () => {
    const card = buildChannelDraftCard(sharedMaster(), resolvePolicySync({ submissionTrack: 'cn-institutional' }));
    expect(card.fields).toMatchObject({ fullName: '李敏', gender: '女', birthDate: '1992-07', ethnicity: '汉族', nativePlace: '江南', politicalStatus: '中共党员', degree: '本科', major: '临床医学', professionalTitles: '主治医师', practiceQualifications: '执业医师资格证' });
    expect(card.fields).not.toHaveProperty('expectedSalary');
    expect(card.summary).not.toMatch(/李敏|江南医科大学|LIC-2025-6123/);
    expect(card.summary!.length).toBeLessThanOrEqual(300);
    expect(card.hints.join(' ')).toMatch(/295×413.*空档/);
  });

  it('英文网申从英文稿取事实，仅允许 LinkedIn 和 Work Auth 资料', () => {
    const master = sharedMaster();
    master.enTranslation = { basics: { fullName: 'Min Li', headline: 'Physician', summary: 'Maintained clinical records.' }, education: { edu: { school: 'Medical University', degree: 'Bachelor', major: 'Medicine' } } };
    const policy = resolvePolicySync({ submissionTrack: 'international-en', userOverrides: { showAvatar: true, paper: 'Letter' } });
    const card = buildChannelDraftCard(master, policy);
    expect(card.fields).toMatchObject({ fullName: 'Min Li', targetRole: 'Physician', workAuthorization: 'Work permit held', linkedinUrl: 'https://linkedin.com/in/example' });
    expect(JSON.stringify(card)).not.toMatch(/\p{Script=Han}|22–25k|LIC-2025-6123/u);
    const pdf = buildResumeView(master, policy, 'a4-pdf');
    expect(pdf).toMatchObject({ locale: 'en-US', paper: 'Letter', showAvatar: false, basics: { hasAvatar: false } });
    expect(JSON.stringify(pdf)).not.toMatch(/中共党员|已婚已育|22–25k|LIC-2025-6123/);
  });

  it('学术摘要保持代表作署名和发表状态，不增加统计推断', () => {
    const master = sharedMaster();
    master.extensionBlocks?.push(block('publications', { title: '消化道研究', venue: '示例期刊', year: 2024, status: 'under-review', authorRole: '共同一作' }));
    const card = buildChannelDraftCard(master, resolvePolicySync({ submissionTrack: 'academic-clinical-cv' }));
    expect(card.fields.education).toContain('临床医学');
    expect(card.representativeWorks).toEqual([expect.objectContaining({ title: '消化道研究', status: 'under-review', year: '2024', authorRole: '共同一作' })]);
    expect(JSON.stringify(card)).not.toContain('影响因子');
  });
});
