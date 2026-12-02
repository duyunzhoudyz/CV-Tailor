import type { DomainPack } from '../types';

export default {
  id: 'public-institutional', version: '1', domainFamilies: ['public-sector-education'],
  metrics: [
    { unit: '件 / 次', scope: '办理时段、台账范围与本人职责', example: '按办结台账统计本人经办件数' },
    { unit: '课时 / 班', scope: '学期、学段与授课安排', example: '按教务课表核对本学期授课课时' },
  ],
  evidenceSlots: { quantity: '台账或课表口径及统计期', outcome: '审议通过、归档验收或教研采纳凭证', credential: '正式资格/职称与取得状态', 'public-proof': '可公开制度、教案或荣誉公示' },
  strongVerbs: ['起草', '核对', '组织', '归档'], neutralVerbs: ['负责', '配合', '参与'],
  sectionPriority: ['core:education', 'block:credentials', 'core:experience'],
  byok: { guideline: '保留审签层级与分工，不推断政治身份，公考匿名材料不包含可识别信息。', positive: '配合整理会议纪要，按流程提交归档。', negative: '牵头组织变革，以增长抓手赋能治理。', bannedJargon: ['赋能', '增长抓手', '生态位'] },
  greeting: { intro: '您好，想咨询贵单位岗位的报名与材料要求。', evidenceLabel: '相关实践' },
} satisfies DomainPack;
