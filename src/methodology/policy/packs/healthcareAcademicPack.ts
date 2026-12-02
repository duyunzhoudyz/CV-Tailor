import type { DomainPack } from '../types';

export default {
  id: 'healthcare-academic', version: '1', domainFamilies: ['healthcare-pharma', 'academic-research'],
  metrics: [
    { unit: '例 / 人次', scope: '周期、临床场景和本人承担角色', example: '按科室记录统计协助完成的随访人次' },
    { unit: '项 / 篇', scope: '立项或发表状态与本人署名位次', example: '区分已发表论文与正在审稿的稿件' },
  ],
  evidenceSlots: { quantity: '脱敏统计窗口、临床服务或研究样本口径', outcome: '规范验收、病例讨论记录或研究交付物', credential: '已获证/在培/过期、执业范围与机构授权', 'public-proof': 'DOI、会议摘要、基金公示或可核对研究产出' },
  strongVerbs: ['评估', '随访', '实施', '复核'], neutralVerbs: ['负责', '参与', '协助'],
  sectionPriority: ['block:credentials', 'block:clinical-practice', 'block:publications', 'core:education'],
  byok: { guideline: '不补影响因子、患者身份或疗效结论；区分独立操作、上级指导、作者位次与发表状态。', positive: '在带教医师指导下完成病例随访并记录。', negative: '主导诊疗全链路赋能，实现治愈率跃升。', bannedJargon: ['全链路赋能', '打法', '颗粒度'] },
  greeting: { intro: '您好，想了解贵单位的临床或科研岗位。', evidenceLabel: '专业经历' },
} satisfies DomainPack;
