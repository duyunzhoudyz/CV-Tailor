import type { DomainPack } from '../types';

export default {
  id: 'finance-legal-sales', version: '1', domainFamilies: ['finance-legal-consulting', 'sales-service-retail'],
  metrics: [
    { unit: '元（含税或未税）', scope: '结算期间及签约、开票、回款口径', example: '按台账统计已到账回款，区分合同额' },
    { unit: '件 / 份', scope: '流程阶段与归属', example: '按已复核底稿清点独立经办的合同' },
  ],
  evidenceSlots: { quantity: '项目期间、币种、金额性质和个人归属', outcome: '交割确认、审阅意见采纳或结案材料', credential: '执业类型、适用范围及签发/有效状态', 'public-proof': '脱敏获批材料、公告或公开案例' },
  strongVerbs: ['复核', '核销', '撰拟', '签约'], neutralVerbs: ['经办', '协办', '跟进'],
  sectionPriority: ['core:experience', 'block:credentials', 'core:certifications'],
  byok: { guideline: '区分签约、回款与履约；保留代理权限和审签层级，不外泄客户底稿。', positive: '复核合同付款条款，提交法务负责人审签。', negative: '打通流量闭环，主导未获授权的交易。', bannedJargon: ['流量闭环', '破圈增长', '组合拳'] },
  greeting: { intro: '您好，想了解岗位的业务范围与工作要求。', evidenceLabel: '业务经历' },
} satisfies DomainPack;
