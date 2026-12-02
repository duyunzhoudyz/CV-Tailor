import type { DomainPack } from '../types';

export default {
  id: 'software-ai', version: '1', domainFamilies: ['software-ai', 'product-growth'],
  metrics: [
    { unit: 'ms（P95）', scope: '同版本、负载与采样窗口', example: '按同一压测口径比较 P95 响应时间' },
    { unit: '百分点', scope: '漏斗步骤、实验窗口、分流与样本', example: '记录实验组与对照组的注册转化率差值' },
  ],
  evidenceSlots: { quantity: '实验平台或监控面板的基线、样本和观测窗口', outcome: '上线记录、回滚验证或实验复盘', credential: '认证名称、颁发方和当前有效状态', 'public-proof': '代码仓库、发布页面或公开技术报告' },
  strongVerbs: ['实现', '构建', '验证', '排查'], neutralVerbs: ['维护', '参与', '协作'],
  sectionPriority: ['core:projects', 'core:experience', 'core:skills', 'block:portfolio'],
  byok: { guideline: '保留性能统计口径、个人贡献与上线状态。', positive: '实现请求缓存，并用固定负载复测响应延迟。', negative: '构建 AI 中台赋能生态，千万级高并发。', bannedJargon: ['赋能', '闭环抓手', '高并发基建'] },
  greeting: { intro: '您好，想和您交流岗位的技术与产品需求。', evidenceLabel: '相关项目' },
} satisfies DomainPack;
