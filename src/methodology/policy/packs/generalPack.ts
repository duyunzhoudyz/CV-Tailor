import type { DomainPack } from '../types';

export const generalPack: DomainPack = {
  id: 'general', version: '1', domainFamilies: ['general', 'hardware-manufacturing-eng', 'design-creative-media', 'skilled-trades-frontline'],
  metrics: [{ unit: '件 / 批 / 班次', scope: '标注统计对象与期间', example: '按月核对交接单中的验收批次' }],
  evidenceSlots: { quantity: '统计对象、周期、计数依据', outcome: '可核对的交付物与验收结果', credential: '证照正式名称与实际状态', 'public-proof': '可公开材料或作品链接' },
  strongVerbs: ['交付', '核验', '完善'], neutralVerbs: ['负责', '参与', '协助'],
  sectionPriority: ['core:experience', 'core:projects'],
  byok: { guideline: '保持职责原级；没有来源时不补数字、头衔或资质。', positive: '整理交接记录，提交班组复核。', negative: '主导闭环赋能，效率提升 200%。', bannedJargon: ['赋能', '抓手', '生态闭环'] },
  greeting: { intro: '您好，我对岗位机会感兴趣。', evidenceLabel: '相关经历' },
};
