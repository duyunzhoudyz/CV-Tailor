import {
  DEFAULT_TARGET_PROFILE,
  normalizeBulletText,
  type ResumeDocument,
} from '../core/resumeSchema';
import { getTemplateManifest } from '../templates/renderer/templateManifest';
import { verifyEditedCandidate } from './aiRiskGuard';
import { isPredominantlyChinese, resolveLocalizedResumeView } from './localizedView';
import {
  simulateBulletScoreDelta,
  type BulletScoreSimulationContext,
} from './methodologyContract';
import { findRepeatedOpeningVerbs, readOpeningVerb, type OpeningVerb, type OwnershipTier } from './resumeAuditEngine';
import { computeReadableDiff, type DiffToken } from './resumeOptimizer';

type BulletSection = 'experience' | 'projects';

export interface VerbClusterItem {
  verb: string;
  count: number;
  ratio: number;
  ownershipTier: OwnershipTier;
  occurrences: Array<{
    bulletId: string;
    section: BulletSection;
    parentTitle: string;
    recommendedAlternatives: string[];
    estimatedScoreDelta?: number;
  }>;
}

export interface WidowLineCandidate {
  bulletId: string;
  section: BulletSection;
  parentTitle: string;
  originalText: string;
  estimatedLines: number;
  lastLineFillRatio: number;
  excessCharsOnLastLine: number;
  tightenedText: string;
  tightenedLines: number;
  linesSaved: number;
  diffTokens: DiffToken[];
  riskClean: boolean;
  estimatedScoreDelta?: number;
}

export interface ProseTightenerReport {
  repeatedVerbClusters: VerbClusterItem[];
  widowCandidates: WidowLineCandidate[];
  skillPrefixPollutions: Array<{
    groupId: string;
    category: string;
    rawItem: string;
    cleanedItem: string;
  }>;
  totalLinesSaveable: number;
}

interface ProseBullet {
  id: string;
  section: BulletSection;
  parentTitle: string;
  text: string;
}

const preservedLiterals = /`[^`\r\n]+`|「[^」\r\n]+」|《[^》\r\n]+》|“[^”\r\n]+”|"[^"\r\n]+"|\p{N}+(?:[.,:/-]\p{N}+)*[%％]?/gu;

// The risk guard rejects new claims. Keep the original literals and every original claim too.
function isVerifiedProseEdit(original: string, candidate: string): boolean {
  if ((original.match(preservedLiterals) ?? []).join('\0') !== (candidate.match(preservedLiterals) ?? []).join('\0')) {
    return false;
  }
  const review = verifyEditedCandidate(original, candidate);
  return review.passed && review.originalNumbers.every((claim) => review.rewrittenNumbers.includes(claim));
}

function matchInitialCase(source: string, replacement: string): string {
  if (/[A-Z]/.test(source) && source === source.toUpperCase()) return replacement.toUpperCase();
  return /^[A-Z]/.test(source) ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
}

const openingVerbSynonyms: Partial<Record<string, string>> = {
  负责: '推进',
  设计: '构建',
  构建: '搭建',
  搭建: '构建',
  重构: '改造',
  开发: '研发',
  实现: '落地',
  推动: '推进',
  推进: '推动',
  落地: '实施',
  交付: '完成交付',
  治理: '优化',
  维护: '保障',
  自研: '自主研发',
  攻克: '突破',
  architected: 'designed',
  engineered: 'developed',
  designed: 'devised',
  implemented: 'put in place',
  refactored: 'restructured',
  delivered: 'provided',
  deployed: 'rolled out',
  launched: 'rolled out',
  migrated: 'transitioned',
  drove: 'advanced',
  reduced: 'decreased',
};

function verbReplacements(
  text: string,
  opening: OpeningVerb,
  simContext?: BulletScoreSimulationContext,
) {
  const { verb, ownershipTier, start, end } = opening;
  const tail = text.slice(end);
  const zhObject = tail.trimStart().replace(/^了\s*/, '').split(/[，,；;。！？\r\n]/, 1)[0].trimEnd();
  const enObject = tail.trimStart().split(/[,;.!?]|\s+(?:by|using|with|to|through|via)\s+/i, 1)[0].trimEnd();
  let alternatives: string[] = [];
  let replacementTail = tail;

  switch (verb) {
    case '优化':
      if (/(?:成本|时延|延迟|耗时|体积|开销|损耗|故障率)$/.test(zhObject) && !/[、与及和]/.test(zhObject)) {
        alternatives = ['压降'];
      } else if (/(?:交互|流程|结构)$/.test(zhObject) && /重构|重新设计|改造/.test(tail)) {
        alternatives = ['重塑'];
      } else if (/(?:构建|交付|加载|部署|发布)(?:链路|流程|流水线)?$/.test(zhObject) && /提速|加速|缩短|耗时降低/.test(tail)) {
        alternatives = ['提速'];
      } else {
        alternatives = [/SQL|JVM|查询|接口|渲染|加载|缓存|服务|性能/i.test(zhObject) ? '调优' : '改进'];
      }
      break;
    case '调优':
    case '改进':
      alternatives = ['优化'];
      break;
    case '压降':
      if (/(?:成本|时延|延迟|耗时|体积|开销|损耗|故障率)$/.test(zhObject)) alternatives = ['降低'];
      break;
    case '提速':
      if (/(?:构建|交付|加载|部署|发布)(?:链路|流程|流水线)?$/.test(zhObject)) alternatives = ['加快'];
      break;
    case '重塑':
      if (/(?:交互|流程|结构)$/.test(zhObject)) alternatives = ['重构'];
      break;
    case 'optimized':
      alternatives = [/(?:\blatency|\bcosts?|\bbundle size|\boverhead)$/i.test(enObject) && !/\band\b/i.test(enObject)
        ? 'reduced'
        : /\b(?:SQL|JVM|queries|caching|performance)\b/i.test(enObject) ? 'tuned' : 'improved'];
      break;
    case 'tuned':
    case 'improved':
      alternatives = ['optimized'];
      break;
    case 'built':
      alternatives = ['developed', 'created'];
      break;
    case 'developed':
    case 'created':
      alternatives = ['built'];
      break;
    case '主导':
    case '牵头':
    case '统筹':
      alternatives = [/跨(?:部门|团队|产线|业务)|多(?:团队|产线)/.test(zhObject)
        ? '统筹' : /转型/.test(zhObject) ? '推进' : '牵头', verb === '主导' ? '牵头' : '主导'];
      break;
    case 'led':
    case 'headed':
    case 'spearheaded':
      alternatives = [/(?:cross[- ]functional|multiple teams)/i.test(tail) ? 'coordinated' : 'headed', 'led'];
      break;
    case '独立负责':
      alternatives = ['独立承担'];
      break;
    case '独立承担':
      alternatives = ['独立推进'];
      break;
    case 'scaled': {
      const direction = tail.match(/^\s+(up|down|back)\b/i);
      alternatives = direction
        ? [direction[1].toLowerCase() === 'up' ? 'expanded' : 'downsized']
        : ['adjusted the scale of'];
      if (direction) replacementTail = tail.slice(direction[0].length);
      break;
    }
    case '参与':
    case '协助':
    case '配合': {
      const action = tail.match(/^\s*(了\s*)?(构建(?!器)|落地(?!页)|攻坚)/);
      if (!action) break;
      const [, aspect, name] = action;
      if (name === '落地') alternatives = ['协同落地'];
      if (verb === '参与' && name === '构建') alternatives = ['协同构建'];
      if (verb === '参与' && name === '攻坚') alternatives = ['联合攻坚'];
      replacementTail = tail.slice(action[0].length);
      if (aspect && !replacementTail.startsWith('了')) replacementTail = aspect + replacementTail;
      break;
    }
    case 'participated in':
      alternatives = ['contributed to'];
      break;
    case 'contributed to':
      alternatives = ['collaborated on'];
      break;
    case 'assisted':
    case 'helped': {
      const withPrefix = tail.match(/^\s+with\s+/i);
      if (withPrefix) {
        alternatives = ['collaborated on'];
        replacementTail = ` ${tail.slice(withPrefix[0].length)}`;
      }
      break;
    }
    default: {
      const synonym = openingVerbSynonyms[verb];
      if (synonym) alternatives = [synonym];
    }
  }

  if (!zhObject && !enObject) return [];
  return [...new Set(alternatives)].flatMap((alternative) => {
    const tier = readOpeningVerb(alternative)?.ownershipTier;
    if (alternative === verb || tier === undefined || tier > ownershipTier) return [];
    const replacement = matchInitialCase(text.slice(start, end), alternative);
    const candidate = text.slice(0, start) + replacement + replacementTail;
    if (!isVerifiedProseEdit(text, candidate)) return [];
    const estimatedScoreDelta = simulateBulletScoreDelta(text, candidate, simContext);
    if (estimatedScoreDelta < 0) return [];
    return [{ alternative, candidate, estimatedScoreDelta }];
  });
}

export function replaceResumeOpeningVerb(
  text: string,
  alternative: string,
  simContext?: BulletScoreSimulationContext,
): string | undefined {
  const opening = readOpeningVerb(text);
  return opening && verbReplacements(text, opening, simContext).find((item) => item.alternative === alternative)?.candidate;
}

const zhActions = '重构|优化|改造|升级|治理|封装|开发|设计|测试|维护|修复|排查|部署|调研|验证';
const zhActionEnd = '(?=\\s*(?:$|[，,。；;！!？?]|并且|并将|并使|同时))';
const zhObjectShell = new RegExp(
  `(^|[，,；;。！？]\\s*)((?:主要\\s*)?负责(?:了)?\\s*)?(对\\s*)([^，,；;。！？\\r\\n]+?)\\s*((?:进行|开展|实施)(?:了)?\\s*(?:(?:相关|深入)的?\\s*)?)(${zhActions})(处理|工作)?${zhActionEnd}`,
  'g',
);
const zhActionShell = new RegExp(
  `((?:进行|开展|实施)(?:了)?\\s*(?:(?:相关|深入)的?\\s*)?)(${zhActions})(处理|工作)?${zhActionEnd}`, 'g',
);
const enActivityActions: Record<string, string> = {
  development: 'developing', implementation: 'implementing', design: 'designing', migration: 'migrating',
  refactoring: 'refactoring', maintenance: 'maintaining', optimization: 'optimizing', testing: 'testing',
  deployment: 'deploying', creation: 'creating', integration: 'integrating',
};
const enActivityShell = new RegExp(
  `^(responsible for working on|responsible for|worked on|assisted (?:in|with)|helped with|participated in|collaborated on|contributed to)\\s+((?:the\\s+)?(?:${Object.keys(enActivityActions).join('|')})\\s+of\\s+)(?=\\S)`,
  'i',
);
const enReviewActions: Record<string, string> = {
  analysis: 'analyzed', assessment: 'assessed', evaluation: 'evaluated',
  inspection: 'inspected', investigation: 'investigated', review: 'reviewed',
};
const enReviewShell = new RegExp(
  `^(?:conducted|performed|carried out)\\s+an?\\s+(${Object.keys(enReviewActions).join('|')})\\s+of\\s+(?=\\S)`, 'i',
);
const enPhrases: ReadonlyArray<readonly [RegExp, string]> = [
  [/^in the process of\s+/i, 'while '],
  [/\bduring the course of\b/gi, 'during'],
  [/\bin order to\b/gi, 'to'],
  [/\bin an effort to\b/gi, 'to'],
  [/\bfor the purpose of\b/gi, 'for'],
  [/\bby means of\b/gi, 'using'],
  [/\bwith the use of\b/gi, 'using'],
  [/\bthrough the use of\b/gi, 'using'],
  [/\bmade use of\b/gi, 'used'],
  [/\bmaking use of\b/gi, 'using'],
  [/\bin conjunction with\b/gi, 'together with'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\bin the event that\b/gi, 'if'],
  [/\bin cases where\b/gi, 'when'],
  [/\bat the present time\b/gi, 'currently'],
];

export function tightenSingleBulletProse(
  text: string,
  locale?: ResumeDocument['locale'],
): { tightenedText: string; removedFluffTokens: string[] } {
  const removedFluffTokens: string[] = [];
  const remove = (shell: string, replacement = '') => {
    if (shell.trim()) removedFluffTokens.push(shell.trim());
    return replacement;
  };
  let tightenedText = text.trim();

  const isZhBullet = isPredominantlyChinese(tightenedText) ||
    (locale !== 'en-US' && /^[^\p{L}]*\p{Script=Han}/u.test(tightenedText));
  if (isZhBullet) {
    tightenedText = tightenedText
      .replace(/^在(?:(?:日常)?(?:项目)?开发|项目实施|项目执行|日常工作|工作)(?:的)?(?:过程中|期间)[，,]?\s*(?=\S)/, (shell) => remove(shell))
      .replace(/^在([^，,。；;\r\n]+?)(?:的)?过程中([，,])/, (_, context: string, comma: string) =>
        `在${context}${remove('过程中', '时')}${comma}`)
      .replace(zhObjectShell, (_, boundary: string, responsibility: string | undefined, preposition: string, object: string, wrapper: string, action: string, suffix: string | undefined) =>
        boundary + remove(`${responsibility ?? ''}${preposition}`) + action + object + remove(wrapper) + remove(suffix ?? ''))
      .replace(zhActionShell, (_, wrapper: string, action: string, suffix: string | undefined) =>
        remove(wrapper, action) + remove(suffix ?? ''))
      .replace(/^(?:具体来说|需要指出的是|值得一提的是)[，,]\s*/, (shell) => remove(shell))
      .replace(/(?:从而|进而)(?=使)|有效(?=(?:提升|提高|降低|减少|缩短|改善)了)|成功地?(?=(?:实现|完成|上线|交付|部署))/g, (shell) => remove(shell))
      .replace(/通过(?:使用|采用)(?=\s*\S)/g, (shell) => remove('通过', shell.slice(2)))
      .replace(/以便能够/g, () => remove('能够', '以便'));
  } else {
    tightenedText = tightenedText
      .replace(enActivityShell, (shell, lead: string, wrapper: string) => {
        const noun = wrapper.trim().toLowerCase().replace(/^(?:the\s+)|\s+of$/g, '');
        const shorterLead = /^responsible for working on$/i.test(lead) ? lead.replace(/\s+working on$/i, (fluff) => remove(fluff)) : lead;
        return `${matchInitialCase(shell, shorterLead)} ${remove(wrapper, matchInitialCase(wrapper, enActivityActions[noun]))} `;
      })
      .replace(enReviewShell, (shell, noun: string) => remove(shell, matchInitialCase(shell, enReviewActions[noun.toLowerCase()]) + ' '))
      .replace(/\bon a (daily|weekly|monthly|quarterly|yearly) basis\b/gi, (shell, interval: string) => remove(shell, matchInitialCase(shell, interval)))
      .replace(/\bsuccessfully\s+(?=(?:deployed|delivered|implemented|released|migrated|completed)\b)/gi, (shell) => remove(shell));
    for (const [pattern, replacement] of enPhrases) {
      tightenedText = tightenedText.replace(pattern, (shell) => remove(shell, matchInitialCase(shell, replacement)));
    }
  }

  if (
    !removedFluffTokens.length ||
    !tightenedText ||
    tightenedText.length >= text.length ||
    !isVerifiedProseEdit(text, tightenedText) ||
    simulateBulletScoreDelta(text, tightenedText, { locale }) < 0
  ) {
    return { tightenedText: text, removedFluffTokens: [] };
  }
  return { tightenedText, removedFluffTokens };
}

interface LineMeasurement {
  lines: number;
  lastLineRatio: number;
}

const fontWidthMultiplier = { sm: 1.08, md: 1, lg: 0.91 };

function visualWidth(text: string): number {
  let hundredths = 0;
  for (const char of normalizeBulletText(text)) {
    hundredths += char === ' ' ? 30 : /[A-Z]/.test(char) ? 65 : /[\p{ASCII}\p{Script=Latin}]/u.test(char) ? 52 : 100;
  }
  return hundredths / 100;
}

function estimateLines(width: number, columns: number): LineMeasurement {
  const lines = Math.max(1, Math.ceil(width / columns - 1e-9));
  return { lines, lastLineRatio: Math.min(1, width / columns - lines + 1) };
}

const skillPrefix = /^\s*(?:(?:精通|熟练(?:掌握|使用|运用|应用)|熟悉(?!度)|了解(?!度))\s*|(?:proficient in|skilled (?:in|with)|familiar with|experienced (?:in|with)|(?:working |basic )?knowledge of|expert in)\s+)(?:[：:]\s*)?/i;

export function analyzeResumeProseTightening(
  rawDoc: ResumeDocument,
  options?: {
    isMultiColumn?: boolean;
    measuredBulletLineMap?: ReadonlyMap<string, { lines: number; lastLineRatio: number }>;
  },
): ProseTightenerReport {
  const doc = resolveLocalizedResumeView(rawDoc);
  const bullets: ProseBullet[] = [
    ...doc.experience.flatMap(({ company, role, bullets: items }) => items.map((bullet) => ({
      ...bullet, section: 'experience' as const, parentTitle: [company, role].filter(Boolean).join(' · '),
    }))),
    ...doc.projects.flatMap(({ name, bullets: items }) => items.map((bullet) => ({
      ...bullet, section: 'projects' as const, parentTitle: name,
    }))),
  ].filter(({ text }) => normalizeBulletText(text));
  const manifest = getTemplateManifest(doc.layout.templateId);
  const isMultiColumn = options?.isMultiColumn ?? (manifest.shell === 'sidebar' || manifest.shell === 'split');
  const simContext: BulletScoreSimulationContext = {
    roleCategory: (doc.targetProfile || DEFAULT_TARGET_PROFILE).roleCategory,
    locale: doc.locale,
    templateId: doc.layout.templateId,
    isMultiColumn,
  };
  const repeatedVerbClusters = findRepeatedOpeningVerbs(bullets).map((group): VerbClusterItem => ({
    verb: group[0].opening.verb,
    count: group.length,
    ratio: group.length / bullets.length,
    ownershipTier: group[0].opening.ownershipTier,
    occurrences: group.map(({ bullet, opening }) => {
      const verified = verbReplacements(bullet.text, opening, simContext);
      return {
        bulletId: bullet.id,
        section: bullet.section,
        parentTitle: bullet.parentTitle,
        recommendedAlternatives: verified.map(({ alternative }) => alternative),
        estimatedScoreDelta: verified.length > 0
          ? Math.max(...verified.map(({ estimatedScoreDelta }) => estimatedScoreDelta))
          : 0,
      };
    }),
  }));

  const hasNarrowSectionRail = manifest.layoutVariant === 'editorial-monograph' ||
    manifest.layoutVariant === 'atelier-swiss' || manifest.layoutVariant === 'swiss-grid';
  const baseColumns = (isMultiColumn ? 29 : hasNarrowSectionRail ? 31 : 43) * (fontWidthMultiplier[doc.layout.fontScale] ?? 1);
  const widowCandidates: WidowLineCandidate[] = [];
  for (const bullet of bullets) {
    const width = visualWidth(bullet.text);
    if (!width) continue;
    const measured = options?.measuredBulletLineMap?.get(bullet.id);
    const originalLines = measured && Number.isInteger(measured.lines) && measured.lines >= 1 &&
        measured.lastLineRatio > 0 && measured.lastLineRatio <= 1
      ? measured : estimateLines(width, baseColumns);
    const { lines: estimatedLines, lastLineRatio: lastLineFillRatio } = originalLines;
    if (estimatedLines < 2 || lastLineFillRatio >= 0.18) continue;
    const { tightenedText } = tightenSingleBulletProse(bullet.text, doc.locale);
    if (tightenedText === bullet.text) continue;
    const estimatedScoreDelta = simulateBulletScoreDelta(bullet.text, tightenedText, simContext);
    if (estimatedScoreDelta < 0) continue;

    // Calibrate the estimate to the measured original wrap when screen metrics are supplied.
    const columns = originalLines === measured ? width / (estimatedLines - 1 + lastLineFillRatio) : baseColumns;
    const tightenedLines = estimateLines(visualWidth(tightenedText), columns).lines;
    const linesSaved = estimatedLines - tightenedLines;
    if (linesSaved < 1) continue;
    widowCandidates.push({
      bulletId: bullet.id,
      section: bullet.section,
      parentTitle: bullet.parentTitle,
      originalText: bullet.text,
      estimatedLines,
      lastLineFillRatio,
      excessCharsOnLastLine: Math.ceil(columns * lastLineFillRatio - 1e-9),
      tightenedText,
      tightenedLines,
      linesSaved,
      diffTokens: computeReadableDiff(bullet.text, tightenedText),
      riskClean: true,
      estimatedScoreDelta,
    });
  }
  widowCandidates.sort((a, b) => b.linesSaved - a.linesSaved || a.lastLineFillRatio - b.lastLineFillRatio);

  const skillPrefixPollutions = doc.skills.flatMap((group) => group.items.flatMap((rawItem) => {
    const cleanedItem = rawItem.replace(skillPrefix, '').trim();
    return skillPrefix.test(rawItem) && cleanedItem && isVerifiedProseEdit(rawItem, cleanedItem)
      ? [{ groupId: group.id, category: group.category, rawItem, cleanedItem }]
      : [];
  }));

  return {
    repeatedVerbClusters,
    widowCandidates,
    skillPrefixPollutions,
    totalLinesSaveable: widowCandidates.reduce((total, item) => total + item.linesSaved, 0),
  };
}
