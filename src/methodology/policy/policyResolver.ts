import { computeDeterministicHash, parseDateToMonthIndex, PRESENT_END_DATE_REGEX, type CareerStage } from '../../core/resumeSchema';
import { generalPack } from './packs/generalPack';
import { submissionTracks } from './tracks';
import type { AudienceInferenceResult, CareerStateFlag, DomainFamilyId, DomainPack, PolicyResumeDocument, ResolvePolicyInput, ResolvedPolicy, SectionPriority, SubmissionTrackId } from './types';

const loadSoftware = () => import('./packs/softwareAiPack');
const loadFinance = () => import('./packs/financeLegalSalesPack');
const loadHealthcare = () => import('./packs/healthcareAcademicPack');
const loadPublic = () => import('./packs/publicInstitutionalPack');
const loaders: Partial<Record<DomainFamilyId, () => Promise<{ default: DomainPack }>>> = {
  'software-ai': loadSoftware, 'product-growth': loadSoftware,
  'finance-legal-consulting': loadFinance, 'sales-service-retail': loadFinance,
  'healthcare-pharma': loadHealthcare, 'academic-research': loadHealthcare,
  'public-sector-education': loadPublic,
};
const packs = new Map(generalPack.domainFamilies.map((family) => [family, generalPack]));
const pending = new Map<NonNullable<(typeof loaders)[DomainFamilyId]>, Promise<DomainPack>>();

export function preloadDomainPack(domainFamily: DomainFamilyId): Promise<DomainPack> {
  const loaded = packs.get(domainFamily);
  const load = loaders[domainFamily];
  if (loaded || !load) return Promise.resolve(loaded ?? generalPack);
  const existing = pending.get(load);
  if (existing) return existing;
  const request = load().then(({ default: pack }) => {
    for (const family of pack.domainFamilies) packs.set(family, pack);
    return pack;
  }).finally(() => pending.delete(load));
  pending.set(load, request);
  return request;
}

const invariants = Object.freeze({ preventFabrication: true, preventResponsibilityEscalation: true, privateByDefault: true } as const);
const stageStates: Record<CareerStage, readonly CareerStateFlag[]> = {
  'campus-intern': ['student', 'job-seeking'], 'campus-grad': ['job-seeking'],
  'employed-passive': ['employed', 'confidential'], 'employed-active': ['employed', 'job-seeking'],
  'unemployed-immediate': ['job-seeking', 'immediate'], 'career-gap': ['on-break', 'job-seeking'],
  'career-switch': ['switching', 'job-seeking'], 'management-upgrade': ['leading', 'job-seeking'],
};
const stagePriority: Partial<Record<CareerStage, readonly SectionPriority[]>> = {
  'campus-intern': ['core:education', 'core:projects'], 'campus-grad': ['core:education', 'core:projects'],
};
const statePriority: Partial<Record<CareerStateFlag, SectionPriority>> = {
  leading: 'block:leadership-scope', student: 'core:education', switching: 'core:projects',
  'self-employed': 'block:portfolio', returning: 'core:skills',
};

export function resolvePolicySync(input: ResolvePolicyInput = {}): ResolvedPolicy {
  const { domainFamily = 'general', careerStage = 'employed-active', submissionTrack = 'cn-ats-resume', postingPolicy, userOverrides } = input;
  const secondaryDomainFamily = input.secondaryDomainFamily === domainFamily || input.secondaryDomainFamily === 'general'
    ? undefined : input.secondaryDomainFamily;
  const states = [...new Set(input.states ?? stageStates[careerStage])].sort();
  const track = Object.hasOwn(submissionTracks, submissionTrack) ? submissionTracks[submissionTrack] : submissionTracks['cn-ats-resume'];
  const loaded = packs.get(domainFamily);
  const pack = loaded ?? generalPack;
  const secondary = secondaryDomainFamily && packs.get(secondaryDomainFamily);
  const secondaryPack = secondary && secondary !== generalPack && secondary !== pack ? secondary : undefined;
  const packIds = secondaryPack ? [pack.id, secondaryPack.id] : [pack.id];
  const decisions: ResolvedPolicy['decisions'][number][] = [
    { field: 'invariants', source: 'core', reason: '禁止编造、职责越级和默认披露私密字段。' },
    { field: 'track', source: 'track', reason: track.id === submissionTrack ? track.label : '投递轨道无法识别，已回退至企业附件轨。' },
    { field: 'careerStage', source: 'stage', reason: careerStage },
    { field: 'states', source: 'state', reason: states.join('、') || '无确认状态' },
    { field: 'pack', source: 'pack', reason: loaded ? pack.id : `${domainFamily} 未加载，使用通用策略。` },
  ];
  if (secondaryPack) decisions.push({ field: 'secondaryPack', source: 'pack', reason: `${secondaryPack.id} 仅补充证据与提示。` });
  const sectionPriority = [...new Set([
    ...(postingPolicy?.sectionPriority ?? []), ...(userOverrides?.sectionPriority ?? []), ...track.sectionPriority,
    ...(stagePriority[careerStage] ?? []), ...states.flatMap((state) => statePriority[state] ?? []), ...pack.sectionPriority,
  ])];
  decisions.push({ field: 'sectionPriority', source: postingPolicy?.sectionPriority?.length ? 'posting' : userOverrides?.sectionPriority?.length ? 'user' : track.sectionPriority.length ? 'track' : stagePriority[careerStage] ? 'stage' : states.some((state) => statePriority[state]) ? 'state' : 'pack', reason: sectionPriority.join(' → ') });

  const pageOptions = [postingPolicy?.preferredPageLimit, userOverrides?.preferredPageLimit];
  const allowedPages = pageOptions.findIndex((option) => option && option !== 'auto' && option !== 'unlimited-cv' && track.mode === 'resume');
  const preferredPageLimit = track.mode === 'cv' ? 'unlimited-cv' : pageOptions[allowedPages] ?? 'auto';
  decisions.push({ field: 'preferredPageLimit', source: allowedPages === 0 ? 'posting' : allowedPages === 1 ? 'user' : 'track', reason: preferredPageLimit });
  const paperOptions = [postingPolicy?.paper, userOverrides?.paper];
  const allowedPaper = paperOptions.findIndex((option) => option && track.papers.includes(option));
  const paper = paperOptions[allowedPaper] ?? track.papers[0];
  decisions.push({ field: 'paper', source: allowedPaper === 0 ? 'posting' : allowedPaper === 1 ? 'user' : 'track', reason: paper });
  const showAvatar = track.allowAvatar && (postingPolicy?.showAvatar ?? userOverrides?.showAvatar ?? true);
  decisions.push({ field: 'showAvatar', source: !track.allowAvatar ? 'track' : postingPolicy?.showAvatar !== undefined ? 'posting' : userOverrides?.showAvatar !== undefined ? 'user' : 'track', reason: showAvatar ? '按母版显示设置' : '隐藏照片' });
  const jd = postingPolicy?.jd?.trim() || undefined;
  if (jd) decisions.push({ field: 'jd', source: 'posting', reason: '使用本次投递公告。' });
  const fingerprint = JSON.stringify([domainFamily, secondaryDomainFamily, careerStage, states, track.id, track.version,
    loaded?.id, pack.id, pack.version, secondaryPack?.id, secondaryPack?.version, sectionPriority, preferredPageLimit,
    paper, showAvatar, jd, decisions.map(({ field, source }) => [field, source])]);
  return {
    domainFamily, secondaryDomainFamily, careerStage, states, track, pack, packLoaded: !!loaded, secondaryPack,
    packIds, sectionPriority, preferredPageLimit, paper, showAvatar, jd, invariants, decisions,
    versionKey: `p1.1-${computeDeterministicHash(fingerprint).toString(16).padStart(8, '0')}`,
  };
}

type DomainSignals = readonly [domain: DomainFamilyId, label: string, role: RegExp, entity: RegExp, evidence: RegExp];
const domainSignals: readonly DomainSignals[] = [
  ['healthcare-pharma', '医疗卫生', /(?:医师|医生|护士|护理|药师|药学|临床|消化内科|医技|医药|医疗器械|药企|\b(?:CRA|CRC|CRO|pharmacist|physician|nurse)\b)/i, /医院|卫生院|社区卫生服务中心|药业|医药|医疗器械/, /执业医师|护士执业|规培|住院医师规范化培训|药师资格|临床实践/],
  ['public-sector-education', '体制国央企', /党建|党务|选调|公务员|纪检|事业编|中小学教师|公办教师|在编教师|辅导员|教研员/, /党委|党支部|街道办|(?:教育|公安|人社|财政)局|国企|央企|国有企业|中学$|小学$|教育厅|人民政府|机关$|组织部|宣传部|纪委|发改委|卫健委|税务局|法院|检察院|事业单位|电网|烟草|铁路/, /教师资格证|党务|政治面貌|中共(?:预备)?党员/],
  ['academic-research', '学术科研', /博士后|博后|高校教职|副教授|教授|讲师|研究员|科研岗|\b(?:post[ -]?doc\w*|professor|faculty)\b/i, /大学$|学院$|研究院$|研究所$|\b(?:university|institute)$/i, /论文|论著|发表|基金项目|\b(?:SCI|NSFC|DOI)\b/i],
  ['software-ai', '软件与 AI', /前端|后端|全栈|软件|数据工程师|算法|深度学习|机器学习|开发工程师|云原生|\b(?:devops|frontend|backend|software|machine learning|AI engineer)\b/i, /软件公司|信息技术|云计算|科技有限公司/, /\b(?:QPS|React|TypeScript|Kubernetes|PyTorch)\b|深度学习|开源项目/i],
  ['product-growth', '产品与增长', /产品经理|增长运营|增长产品|商业化运营|电商运营|\bproduct manager\b/i, /电商(?:平台|公司)$/, /转化漏斗|A\/B 实验|用户留存|增长实验/],
  ['finance-legal-consulting', '金融法务咨询', /投行|投研|审计|内审|会计|财务|律师|法务|风控|战略咨询|\b(?:auditor|lawyer|accountant)\b/i, /律师事务所|会计师事务所|(?:律所|会所|银行|证券)(?:$|分行|公司)|咨询公司|投资基金/, /\b(?:CPA|CFA|ACCA|FRM)\b|法考|执业律师|法律职业资格/i],
  ['hardware-manufacturing-eng', '制造与工程', /硬件|嵌入式|芯片|机械|电气|精益制造|质量工程师|土木|建筑工程|总建筑师|工程项目经理|项目总工/, /制造|建设|机械|工业集团|车间|工厂$/, /首件检验|一次合格率|\b(?:OEE|FPY|PCB)\b|一级建造师/i],
  ['sales-service-retail', '销售与服务', /销售|客户成功|店长|零售|客服|渠道经理|外贸业务|\b(?:account executive|retail)\b/i, /零售|连锁门店|商贸|客户服务中心/, /回款|新签客户|销售配额|客诉工单/],
  ['design-creative-media', '设计与创意', /视觉设计|平面设计|交互设计|品牌设计|编导|新媒体|摄影师|插画|\b(?:UX|UI)[ /-]?(?:designer|design)\b/i, /广告公司|设计工作室|传媒|出版社/, /作品集|视觉稿|分镜|\b(?:Figma|Behance)\b/i],
  ['skilled-trades-frontline', '技工与一线', /焊工|电工|钳工|数控|机修|操作工|仓储|叉车|司机|班组长/, /车间|仓库|物流中心|生产班组/, /特种作业证|低压电工证|焊工证|叉车证/],
];
const publicTarget = /公务员|选调|国考|省考|事业编|事业单位|体制内|国央企|央企|国企|国有企业|公立(?:医院|学校)|(?:公办|在编)教师|党委|党务|党建|纪检/;
const clinicalCvContext = /附属医院|临床教研|规培|住院医师规范化培训|论著|论文|基金项目|\b(?:SCI|NSFC|DOI|CV)\b/i;
const hospitalEntity = /医院|卫生院|社区卫生服务中心/;
const trackSignals: readonly [SubmissionTrackId, RegExp, RegExp][] = [
  ['cn-institutional', publicTarget, /政治面貌|中共(?:预备)?党员|实名报名登记表/],
  ['academic-clinical-cv', /博士后|博后|高校教职|副教授|教授|研究员|科研岗|(?:临床|学术)\s*CV|\b(?:post[ -]?doc\w*|faculty)\b/i, /代表作|论文清单|基金申请|学术履历/],
  ['cn-platform-card', /BOSS\s*(?:直聘)?|猎聘|在线简历字段/i, /打招呼语|直聘卡片/],
  ['international-en', /海外网申|英文简历|海外投递|外企英文|\b(?:Workday|Greenhouse)\b/i, /\b(?:work authorization|visa sponsorship|EEO)\b|工作签证/i],
];
const clinicalTitle = /(?:医师|医生|护士(?!执业证)|护理师|护士长|药师|\b(?:physician|nurse|pharmacist)\b)/i;
const leadingRole = /(?:总监|护士长|主任医师|科室主任|项目总工|校长|班组长|部门负责人|\b(?:director|vice president|VP|head of)\b)/i;

function inferCareer(doc: PolicyResumeDocument, heads: string, target: string): Pick<AudienceInferenceResult, 'states' | 'careerStage'> {
  const stage = doc.targetProfile.careerStage;
  const states = new Set(stage === 'employed-active' ? [] : stageStates[stage]);
  const availability = doc.targetProfile.availabilityStatus;
  const now = new Date();
  const currentMonth = now.getFullYear() * 12 + now.getMonth() + 1;
  let lastEnd = 0;
  let hasCurrentWork = false;
  let currentStart = Infinity;
  const workEnds: number[] = [];
  for (const item of doc.experience) {
    if (item.employmentType === 'internship') continue;
    if (PRESENT_END_DATE_REGEX.test(item.endDate.trim())) {
      hasCurrentWork = true;
      currentStart = Math.min(currentStart, parseDateToMonthIndex(item.startDate) ?? Infinity);
      states.add(item.employmentType === 'freelance' ? 'self-employed' : 'employed');
    } else {
      const end = parseDateToMonthIndex(item.endDate);
      if (end !== null && end <= currentMonth) {
        lastEnd = Math.max(lastEnd, end);
        workEnds.push(end);
      }
    }
  }
  if (doc.education.some((item) => PRESENT_END_DATE_REGEX.test(item.endDate.trim()))) states.add('student');
  if (!hasCurrentWork && lastEnd && currentMonth - lastEnd > 3) states.add('on-break');
  if (Number.isFinite(currentStart) && currentMonth - currentStart <= 3) {
    const previousEnd = Math.max(0, ...workEnds.filter((end) => end <= currentStart));
    if (previousEnd && currentStart - previousEnd > 4) states.add('returning');
  }
  if (/回归职场|重返职场|复出|returning to work/i.test(`${heads}\n${availability}`)) states.add('returning');
  if (/自由职业|独立执业|自雇|\b(?:self-employed|freelancer)\b/i.test(heads)) states.add('self-employed');
  if (leadingRole.test(heads)) states.add('leading');
  if (/转行|跨行|跨行业|career switch/i.test(heads)) states.add('switching');
  if (/保密|confidential/i.test(availability)) states.add('confidential');
  if (/随时到岗|立即到岗|即刻到岗|immediately available/i.test(availability)) states.add('immediate');
  if (target || states.has('returning') || states.has('immediate')) states.add('job-seeking');

  let careerStage = stage;
  if (stage === 'employed-active') {
    if (states.has('student') && !lastEnd && !hasCurrentWork) careerStage = 'campus-intern';
    else if (states.has('switching')) careerStage = 'career-switch';
    else if (states.has('on-break') || states.has('returning')) careerStage = 'career-gap';
    else if (states.has('immediate') && !hasCurrentWork) careerStage = 'unemployed-immediate';
    else if (states.has('leading')) careerStage = 'management-upgrade';
  }
  return { careerStage, states: [...states].sort() };
}

export function inferAudienceCoordinates(doc: PolicyResumeDocument): AudienceInferenceResult {
  const target = doc.targetRole.trim();
  const heads = [target, doc.basics.headline, doc.title, doc.targetProfile.roleSubcategory, doc.targetProfile.targetIndustry, ...doc.experience.map((entry) => entry.role)].join('\n');
  const entities = doc.experience.flatMap(({ company, department }) => [company.trim(), department.trim()]);
  const evidence = [
    ...doc.certifications, ...(doc.customSections ?? []).map((section) => section.title),
    ...doc.projects.map((entry) => `${entry.name}\n${entry.role}\n${entry.summary}\n${entry.techStack.join(' ')}`),
    ...doc.skills.flatMap((group) => [group.category, ...group.items]),
    ...(doc.extensionBlocks ?? []).flatMap((block) => [block.title, ...block.entries.flatMap(({ fields }) =>
      [fields.name, fields.politicalStatus, fields.title, fields.venue, fields.category].filter((value) => typeof value === 'string'))]),
  ].join('\n');
  const jd = doc.targetJd;
  const scored = domainSignals.map(([domainFamily, , role, entity, proof], priority) => ({
    domainFamily, priority, target: role.test(target),
    score: (role.test(heads) ? 4 : 0) + (entities.some((name) => entity.test(name)) ? 2.5 : 0)
      + (proof.test(evidence) ? 2.5 : 0) + (role.test(jd) || entity.test(jd) || proof.test(jd) ? 2 : 0),
  })).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score || Number(b.target) - Number(a.target) || a.priority - b.priority);
  const clinicalRole = clinicalTitle.test(target + '\n' + doc.basics.headline);
  // A clinical occupation remains primary when its JD or projects also describe AI methods.
  const first = (clinicalRole && scored.find(({ domainFamily }) => domainFamily === 'healthcare-pharma')) || scored[0];
  const second = scored.find((entry) => entry !== first);
  const inferredDomain = first && first.score >= 4 ? first.domainFamily : 'general';
  const inferredSecondary = inferredDomain !== 'general' && second && second.score >= 2.5 ? second.domainFamily : undefined;
  const trackContext = `${target}\n${doc.basics.headline}\n${doc.title}`;
  const publishedWork = doc.extensionBlocks?.some(({ kind, entries }) => kind === 'publications' && entries.some(({ fields }) => fields.title || fields.venue));
  const clinicalCv = inferredDomain === 'healthcare-pharma' && (clinicalCvContext.test(trackContext + '\n' + jd + '\n' + evidence)
    || entities.some((name) => /附属医院/.test(name)) || (clinicalRole && entities.some((name) => hospitalEntity.test(name))));
  const rankedTracks = trackSignals.map(([id, direct, proof]) => ({ id,
    score: (direct.test(trackContext) ? 4 : 0) + (direct.test(jd) ? 4 : 0) + (proof.test(jd) ? 2 : 0)
      + (id === 'international-en' && doc.locale === 'en-US' ? 4 : 0)
      + (id === 'academic-clinical-cv' && (inferredDomain === 'academic-research' || clinicalCv || publishedWork) ? 3 : 0)
      + (id === 'cn-institutional' && (inferredDomain === 'public-sector-education' || entities.some((name) => publicTarget.test(name))) ? 3 : 0),
  })).sort((a, b) => b.score - a.score);
  const inferredTrack = rankedTracks[0].score >= 3 ? rankedTracks[0].id : 'cn-ats-resume';
  const career = inferCareer(doc, heads, target);
  const confirmed = doc.audienceProfile?.userConfirmed ? doc.audienceProfile : undefined;
  const domainFamily = confirmed?.domainFamily ?? inferredDomain;
  const secondaryDomainFamily = confirmed ? confirmed.secondaryDomainFamily : inferredSecondary;
  const submissionTrack = confirmed && Object.hasOwn(submissionTracks, confirmed.submissionTrack) ? confirmed.submissionTrack : inferredTrack;
  const label = domainSignals.find(([id]) => id === domainFamily)?.[1] ?? '通用';
  const confidence = confirmed || (first && first.score >= 6.5 && first.score - (second?.score ?? 0) >= 2)
    ? 'high' : domainFamily !== 'general' ? 'medium' : 'low';
  return {
    ...career, domainFamily, secondaryDomainFamily, submissionTrack, confidence,
    ...(confirmed ? { states: [...new Set(confirmed.states)].sort(), userConfirmed: true } : {}),
    capsule: `${label} · ${submissionTracks[submissionTrack].label}`,
    signals: scored.map(({ domainFamily, score }) => ({ domainFamily, score })),
  };
}
