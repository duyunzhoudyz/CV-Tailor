import { z } from 'zod';
import {
  EnglishTranslationBlockMeta,
  EnglishTranslationOverlay,
  EnglishTranslationOverlaySchema,
  ResumeDocument,
  computeDeterministicHash,
  createStableId,
  getResumeContentFingerprint,
} from './resumeSchema';
import { ByokConfig, invokeByokModel } from '../byok/byokClient';
import {
  buildUntrustedDataGuard,
  sanitizeUntrustedText,
  wrapUntrustedData,
} from '../byok/promptSecurity';
import { extractJsonObjectFromText } from '../methodology/resumeOptimizer';

export interface EnglishTranslationStatus {
  hasOverlay: boolean;
  isComplete: boolean;
  isStale: boolean;
  staleBlockIds: string[];
  lockedBlockIds: string[];
  totalBlockCount: number;
  coveredBlockCount: number;
}

export interface IncrementalTranslationResult {
  overlay: EnglishTranslationOverlay;
  translatedBlockIds: string[];
  skippedLockedBlockIds: string[];
  reusedBlockIds: string[];
  didInvokeModel: boolean;
}

function normalizeHashText(value: string | undefined): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function hashBlockPayload(blockId: string, payload: unknown): string {
  const canonical = JSON.stringify(payload);
  return `${blockId}:${computeDeterministicHash(canonical).toString(16).padStart(8, '0')}`;
}

/**
 * Computes deterministic per-block content hashes so incremental translation can detect
 * localized edits without re-translating untouched or user-locked blocks.
 */
export function computeTranslationBlockHashes(doc: ResumeDocument): Record<string, string> {
  const hashes: Record<string, string> = {};

  hashes.basics = hashBlockPayload('basics', {
    fullName: normalizeHashText(doc.basics.fullName),
    headline: normalizeHashText(doc.basics.headline),
    location: normalizeHashText(doc.basics.location),
    yearsOfExperience: normalizeHashText(doc.basics.yearsOfExperience),
    summary: normalizeHashText(doc.basics.summary),
  });

  for (const exp of doc.experience) {
    const blockId = `exp:${exp.id}`;
    hashes[blockId] = hashBlockPayload(blockId, {
      company: normalizeHashText(exp.company),
      role: normalizeHashText(exp.role),
      department: normalizeHashText(exp.department),
      location: normalizeHashText(exp.location),
      techStack: exp.techStack.map((item) => normalizeHashText(item)).filter(Boolean),
      bullets: exp.bullets
        .map((b) => ({ id: b.id, text: normalizeHashText(b.text) }))
        .filter((b) => b.text.length > 0),
    });
  }

  for (const proj of doc.projects) {
    const blockId = `proj:${proj.id}`;
    hashes[blockId] = hashBlockPayload(blockId, {
      name: normalizeHashText(proj.name),
      role: normalizeHashText(proj.role),
      summary: normalizeHashText(proj.summary),
      techStack: proj.techStack.map((item) => normalizeHashText(item)).filter(Boolean),
      bullets: proj.bullets
        .map((b) => ({ id: b.id, text: normalizeHashText(b.text) }))
        .filter((b) => b.text.length > 0),
    });
  }

  for (const group of doc.skills) {
    const blockId = `skill:${group.id}`;
    hashes[blockId] = hashBlockPayload(blockId, {
      category: normalizeHashText(group.category),
      items: group.items.map((item) => normalizeHashText(item)).filter(Boolean),
    });
  }

  for (const edu of doc.education) {
    const blockId = `edu:${edu.id}`;
    hashes[blockId] = hashBlockPayload(blockId, {
      school: normalizeHashText(edu.school),
      degree: normalizeHashText(edu.degree),
      major: normalizeHashText(edu.major),
      location: normalizeHashText(edu.location),
      gpa: normalizeHashText(edu.gpa),
      honors: normalizeHashText(edu.honors),
    });
  }

  const normalizedCerts = doc.certifications.map((item) => normalizeHashText(item)).filter(Boolean);
  if (normalizedCerts.length > 0) {
    hashes.certifications = hashBlockPayload('certifications', normalizedCerts);
  }

  for (const section of doc.customSections || []) {
    const blockId = `custom:${section.id}`;
    hashes[blockId] = hashBlockPayload(blockId, {
      title: normalizeHashText(section.title),
      items: section.items.map((item) => normalizeHashText(item)).filter(Boolean),
    });
  }

  return hashes;
}

function isBlockCovered(
  doc: ResumeDocument,
  en: EnglishTranslationOverlay,
  blockId: string
): boolean {
  if (blockId === 'basics') {
    return (
      (!doc.basics.fullName.trim() || Boolean(en.basics?.fullName?.trim())) &&
      (!doc.basics.headline.trim() || Boolean(en.basics?.headline?.trim())) &&
      (!doc.basics.summary.trim() || Boolean(en.basics?.summary?.trim()))
    );
  }
  if (blockId.startsWith('exp:')) {
    const id = blockId.slice(4);
    const exp = doc.experience.find((item) => item.id === id);
    if (!exp) return true;
    const enExp = en.experience?.[id];
    if (!enExp?.role?.trim() || (exp.company.trim() && !enExp?.company?.trim())) return false;
    return exp.bullets.every((b) => !b.text.trim() || Boolean(enExp.bullets?.[b.id]?.trim()));
  }
  if (blockId.startsWith('proj:')) {
    const id = blockId.slice(5);
    const proj = doc.projects.find((item) => item.id === id);
    if (!proj) return true;
    const enProj = en.projects?.[id];
    if (!enProj?.name?.trim()) return false;
    return proj.bullets.every((b) => !b.text.trim() || Boolean(enProj.bullets?.[b.id]?.trim()));
  }
  if (blockId.startsWith('skill:')) {
    const id = blockId.slice(6);
    const group = doc.skills.find((item) => item.id === id);
    if (!group) return true;
    if (!group.category.trim() && group.items.every((item) => !item.trim())) return true;
    const enSkill = en.skills?.[id];
    return Boolean(enSkill?.category?.trim()) && (enSkill?.items?.length ?? 0) > 0;
  }
  if (blockId.startsWith('edu:')) {
    const id = blockId.slice(4);
    const edu = doc.education.find((item) => item.id === id);
    if (!edu) return true;
    const enEdu = en.education?.[id];
    return (
      Boolean(enEdu?.school?.trim()) &&
      Boolean(enEdu?.degree?.trim()) &&
      (!edu.major.trim() || Boolean(enEdu?.major?.trim()))
    );
  }
  if (blockId === 'certifications') {
    const nonEmpty = doc.certifications.filter((item) => item.trim());
    return nonEmpty.length === 0 || (en.certifications?.filter((item) => item.trim()).length ?? 0) > 0;
  }
  if (blockId.startsWith('custom:')) {
    const id = blockId.slice(7);
    const section = (doc.customSections || []).find((item) => item.id === id);
    if (!section) return true;
    if (!section.title.trim() && section.items.every((item) => !item.trim())) return true;
    const enSection = en.customSections?.[id];
    return Boolean(enSection?.title?.trim()) && (enSection?.items?.length ?? 0) > 0;
  }
  return true;
}

/**
 * Inspects whether the English translation overlay covers all current entries
 * and whether the underlying Chinese content changed since the last translation.
 * Uses block-level hashes when blockMeta exists, and falls back to legacy sourceFingerprint otherwise.
 */
export function getEnglishTranslationStatus(doc: ResumeDocument): EnglishTranslationStatus {
  const hashes = computeTranslationBlockHashes(doc);
  const allBlockIds = Object.keys(hashes);
  const totalBlockCount = allBlockIds.length;
  const en = doc.enTranslation;

  if (!en) {
    return {
      hasOverlay: false,
      isComplete: false,
      isStale: false,
      staleBlockIds: allBlockIds,
      lockedBlockIds: [],
      totalBlockCount,
      coveredBlockCount: 0,
    };
  }

  let coveredBlockCount = 0;
  const uncoveredBlockIds = new Set<string>();
  for (const blockId of allBlockIds) {
    if (isBlockCovered(doc, en, blockId)) {
      coveredBlockCount += 1;
    } else {
      uncoveredBlockIds.add(blockId);
    }
  }

  const isComplete = coveredBlockCount === totalBlockCount;
  const blockMeta = en.blockMeta;
  const hasBlockMeta = Boolean(blockMeta && Object.keys(blockMeta).length > 0);

  const lockedBlockIds = allBlockIds.filter((blockId) => Boolean(blockMeta?.[blockId]?.editedByUser));

  if (hasBlockMeta && blockMeta) {
    const staleBlockIds = allBlockIds.filter((blockId) => {
      if (uncoveredBlockIds.has(blockId)) return true;
      const meta = blockMeta[blockId];
      if (!meta) return true;
      return meta.sourceHash !== hashes[blockId];
    });
    const isStale = staleBlockIds.length > 0;
    return {
      hasOverlay: true,
      isComplete,
      isStale,
      staleBlockIds,
      lockedBlockIds,
      totalBlockCount,
      coveredBlockCount,
    };
  }

  // Legacy fallback when overlay predates blockMeta
  const currentFp = getResumeContentFingerprint({ ...doc, locale: 'zh-CN' });
  const fpStale = Boolean(en.sourceFingerprint && en.sourceFingerprint !== currentFp);
  const staleBlockIds = fpStale
    ? allBlockIds
    : allBlockIds.filter((blockId) => uncoveredBlockIds.has(blockId));

  return {
    hasOverlay: true,
    isComplete,
    isStale: fpStale,
    staleBlockIds,
    lockedBlockIds,
    totalBlockCount,
    coveredBlockCount,
  };
}

/**
 * Checks whether the current resume document already has an up-to-date English translation overlay.
 */
export function hasEnglishTranslationCoverage(doc: ResumeDocument): boolean {
  const status = getEnglishTranslationStatus(doc);
  return status.isComplete && !status.isStale;
}

/**
 * Builds a bounded, field-trimmed JSON payload before wrapping so serialized JSON
 * is never truncated mid-string and remains syntactically complete for the LLM.
 */
export function buildBilingualTranslationPayloadJson(
  doc: ResumeDocument,
  maxJsonChars = 28000
): string {
  const serialize = (summaryCap: number, bulletCap: number, itemCap: number): string =>
    JSON.stringify(
      {
        basics: {
          fullName: sanitizeUntrustedText(doc.basics.fullName, 120),
          headline: sanitizeUntrustedText(doc.basics.headline, 240),
          location: sanitizeUntrustedText(doc.basics.location, 120),
          yearsOfExperience: sanitizeUntrustedText(doc.basics.yearsOfExperience, 80),
          summary: sanitizeUntrustedText(doc.basics.summary, summaryCap),
        },
        experience: doc.experience.map((e) => ({
          id: e.id,
          company: sanitizeUntrustedText(e.company, 160),
          role: sanitizeUntrustedText(e.role, 160),
          department: sanitizeUntrustedText(e.department, 120),
          location: sanitizeUntrustedText(e.location, 120),
          techStack: e.techStack.slice(0, 20).map((t) => sanitizeUntrustedText(t, 60)),
          bullets: e.bullets.map((b) => ({
            id: b.id,
            text: sanitizeUntrustedText(b.text, bulletCap),
          })),
        })),
        projects: doc.projects.map((p) => ({
          id: p.id,
          name: sanitizeUntrustedText(p.name, 160),
          role: sanitizeUntrustedText(p.role, 160),
          summary: sanitizeUntrustedText(p.summary, Math.min(summaryCap, 600)),
          techStack: p.techStack.slice(0, 20).map((t) => sanitizeUntrustedText(t, 60)),
          bullets: p.bullets.map((b) => ({
            id: b.id,
            text: sanitizeUntrustedText(b.text, bulletCap),
          })),
        })),
        skills: doc.skills.map((s) => ({
          id: s.id,
          category: sanitizeUntrustedText(s.category, 100),
          items: s.items.map((item) => sanitizeUntrustedText(item, itemCap)),
        })),
        education: doc.education.map((ed) => ({
          id: ed.id,
          school: sanitizeUntrustedText(ed.school, 160),
          degree: sanitizeUntrustedText(ed.degree, 100),
          major: sanitizeUntrustedText(ed.major, 140),
          location: sanitizeUntrustedText(ed.location, 120),
          gpa: sanitizeUntrustedText(ed.gpa, 60),
          honors: sanitizeUntrustedText(ed.honors, 240),
        })),
        certifications: doc.certifications.map((c) => sanitizeUntrustedText(c, itemCap)),
        customSections: (doc.customSections || []).map((cs) => ({
          id: cs.id,
          title: sanitizeUntrustedText(cs.title, 140),
          items: cs.items.map((item) => sanitizeUntrustedText(item, bulletCap)),
        })),
      },
      null,
      2
    );

  const tiers: Array<[number, number, number]> = [
    [2000, 1000, 200],
    [1000, 480, 120],
    [600, 240, 80],
    [320, 120, 60],
  ];

  let out = serialize(tiers[0][0], tiers[0][1], tiers[0][2]);
  for (let i = 1; i < tiers.length && out.length > maxJsonChars; i++) {
    out = serialize(tiers[i][0], tiers[i][1], tiers[i][2]);
  }
  return out;
}

const PartialTranslationResponseSchema = z.object({
  basics: z
    .object({
      fullName: z.string().default(''),
      headline: z.string().default(''),
      location: z.string().default(''),
      yearsOfExperience: z.string().default(''),
      summary: z.string().default(''),
    })
    .optional(),
  experience: z
    .array(
      z.object({
        id: z.string(),
        company: z.string().default(''),
        role: z.string().default(''),
        department: z.string().optional().default(''),
        location: z.string().optional().default(''),
        techStack: z.array(z.string()).optional().default([]),
        bullets: z.array(z.object({ id: z.string(), text: z.string() })).default([]),
      })
    )
    .optional()
    .default([]),
  projects: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().default(''),
        role: z.string().default(''),
        summary: z.string().optional().default(''),
        techStack: z.array(z.string()).optional().default([]),
        bullets: z.array(z.object({ id: z.string(), text: z.string() })).default([]),
      })
    )
    .optional()
    .default([]),
  skills: z
    .array(
      z.object({
        id: z.string(),
        category: z.string().default(''),
        items: z.array(z.string()).default([]),
      })
    )
    .optional()
    .default([]),
  education: z
    .array(
      z.object({
        id: z.string(),
        school: z.string().default(''),
        degree: z.string().default(''),
        major: z.string().default(''),
        location: z.string().optional().default(''),
        gpa: z.string().optional().default(''),
        honors: z.string().optional().default(''),
      })
    )
    .optional()
    .default([]),
  certifications: z.array(z.string()).optional(),
  customSections: z
    .array(
      z.object({
        id: z.string(),
        title: z.string().default(''),
        items: z.array(z.string()).default([]),
      })
    )
    .optional()
    .default([]),
});

function sanitizeGlossary(glossary?: Record<string, string>): Record<string, string> {
  const cleaned: Record<string, string> = {};
  if (!glossary) return cleaned;
  for (const [rawKey, rawVal] of Object.entries(glossary)) {
    const key = sanitizeUntrustedText(rawKey, 80).trim();
    const val = sanitizeUntrustedText(rawVal, 120).trim();
    if (key && val) {
      cleaned[key] = val;
    }
  }
  return cleaned;
}

function buildPartialBilingualPayloadJson(
  doc: ResumeDocument,
  targetBlockIds: Set<string>,
  maxJsonChars = 28000
): string {
  const serialize = (summaryCap: number, bulletCap: number, itemCap: number): string => {
    const payload: Record<string, unknown> = {};
    if (targetBlockIds.has('basics')) {
      payload.basics = {
        fullName: sanitizeUntrustedText(doc.basics.fullName, 120),
        headline: sanitizeUntrustedText(doc.basics.headline, 240),
        location: sanitizeUntrustedText(doc.basics.location, 120),
        yearsOfExperience: sanitizeUntrustedText(doc.basics.yearsOfExperience, 80),
        summary: sanitizeUntrustedText(doc.basics.summary, summaryCap),
      };
    }

    const expTargets = doc.experience.filter((e) => targetBlockIds.has(`exp:${e.id}`));
    if (expTargets.length > 0) {
      payload.experience = expTargets.map((e) => ({
        id: e.id,
        company: sanitizeUntrustedText(e.company, 160),
        role: sanitizeUntrustedText(e.role, 160),
        department: sanitizeUntrustedText(e.department, 120),
        location: sanitizeUntrustedText(e.location, 120),
        techStack: e.techStack.slice(0, 20).map((t) => sanitizeUntrustedText(t, 60)),
        bullets: e.bullets.map((b) => ({
          id: b.id,
          text: sanitizeUntrustedText(b.text, bulletCap),
        })),
      }));
    }

    const projTargets = doc.projects.filter((p) => targetBlockIds.has(`proj:${p.id}`));
    if (projTargets.length > 0) {
      payload.projects = projTargets.map((p) => ({
        id: p.id,
        name: sanitizeUntrustedText(p.name, 160),
        role: sanitizeUntrustedText(p.role, 160),
        summary: sanitizeUntrustedText(p.summary, Math.min(summaryCap, 600)),
        techStack: p.techStack.slice(0, 20).map((t) => sanitizeUntrustedText(t, 60)),
        bullets: p.bullets.map((b) => ({
          id: b.id,
          text: sanitizeUntrustedText(b.text, bulletCap),
        })),
      }));
    }

    const skillTargets = doc.skills.filter((s) => targetBlockIds.has(`skill:${s.id}`));
    if (skillTargets.length > 0) {
      payload.skills = skillTargets.map((s) => ({
        id: s.id,
        category: sanitizeUntrustedText(s.category, 100),
        items: s.items.map((item) => sanitizeUntrustedText(item, itemCap)),
      }));
    }

    const eduTargets = doc.education.filter((ed) => targetBlockIds.has(`edu:${ed.id}`));
    if (eduTargets.length > 0) {
      payload.education = eduTargets.map((ed) => ({
        id: ed.id,
        school: sanitizeUntrustedText(ed.school, 160),
        degree: sanitizeUntrustedText(ed.degree, 100),
        major: sanitizeUntrustedText(ed.major, 140),
        location: sanitizeUntrustedText(ed.location, 120),
        gpa: sanitizeUntrustedText(ed.gpa, 60),
        honors: sanitizeUntrustedText(ed.honors, 240),
      }));
    }

    if (targetBlockIds.has('certifications')) {
      payload.certifications = doc.certifications.map((c) => sanitizeUntrustedText(c, itemCap));
    }

    const customTargets = (doc.customSections || []).filter((cs) =>
      targetBlockIds.has(`custom:${cs.id}`)
    );
    if (customTargets.length > 0) {
      payload.customSections = customTargets.map((cs) => ({
        id: cs.id,
        title: sanitizeUntrustedText(cs.title, 140),
        items: cs.items.map((item) => sanitizeUntrustedText(item, bulletCap)),
      }));
    }

    return JSON.stringify(payload, null, 2);
  };

  const tiers: Array<[number, number, number]> = [
    [2000, 1000, 200],
    [1000, 480, 120],
    [600, 240, 80],
    [320, 120, 60],
  ];

  let out = serialize(tiers[0][0], tiers[0][1], tiers[0][2]);
  for (let i = 1; i < tiers.length && out.length > maxJsonChars; i++) {
    out = serialize(tiers[i][0], tiers[i][1], tiers[i][2]);
  }
  return out;
}

/**
 * Incrementally translates only stale and non-locked resume blocks (or all blocks when forceAll is true),
 * passing any configured glossary terms inside untrusted data fences and preserving untouched and
 * manually locked blocks verbatim. Returns immediately with zero network requests when nothing needs sync.
 */
export async function translateResumeIncrementalWithByok(params: {
  config: ByokConfig;
  doc: ResumeDocument;
  forceAll?: boolean;
  glossary?: Record<string, string>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<IncrementalTranslationResult> {
  const { doc, forceAll = false } = params;
  const fingerprint = getResumeContentFingerprint({ ...doc, locale: 'zh-CN' });
  const hashes = computeTranslationBlockHashes(doc);
  const allBlockIds = Object.keys(hashes);
  const status = getEnglishTranslationStatus(doc);
  const prevOverlay = doc.enTranslation;
  const prevBlockMeta = prevOverlay?.blockMeta ?? {};
  const effectiveGlossary = sanitizeGlossary({
    ...(prevOverlay?.glossary ?? {}),
    ...(params.glossary ?? {}),
  });

  const lockedSet = new Set(status.lockedBlockIds);
  const staleSet = new Set(status.staleBlockIds);

  const targetBlockIds = forceAll
    ? allBlockIds
    : allBlockIds.filter((blockId) => staleSet.has(blockId) && !lockedSet.has(blockId));
  const skippedLockedBlockIds = forceAll
    ? []
    : allBlockIds.filter((blockId) => lockedSet.has(blockId));
  const reusedBlockIds = allBlockIds.filter(
    (blockId) => !targetBlockIds.includes(blockId) && !skippedLockedBlockIds.includes(blockId)
  );

  const nowIso = new Date().toISOString();

  // Zero-request fast path: nothing needs model translation
  if (targetBlockIds.length === 0) {
    const nextBlockMeta: Record<string, EnglishTranslationBlockMeta> = {};
    for (const blockId of allBlockIds) {
      const existing = prevBlockMeta[blockId];
      if (existing?.editedByUser) {
        nextBlockMeta[blockId] = { ...existing, editedByUser: true };
      } else {
        nextBlockMeta[blockId] = {
          sourceHash: existing?.sourceHash ?? hashes[blockId],
          editedByUser: false,
          updatedAt: existing?.updatedAt ?? prevOverlay?.translatedAt ?? nowIso,
        };
      }
    }

    const stabilizedOverlay = EnglishTranslationOverlaySchema.parse({
      ...(prevOverlay ?? {}),
      blockMeta: nextBlockMeta,
      glossary: Object.keys(effectiveGlossary).length > 0 ? effectiveGlossary : undefined,
      translatedAt: prevOverlay?.translatedAt ?? nowIso,
      sourceFingerprint: prevOverlay?.sourceFingerprint ?? fingerprint,
    });

    return {
      overlay: stabilizedOverlay,
      translatedBlockIds: [],
      skippedLockedBlockIds,
      reusedBlockIds,
      didInvokeModel: false,
    };
  }

  const targetSet = new Set(targetBlockIds);
  const partialJson = buildPartialBilingualPayloadJson(doc, targetSet, 28000);
  const wrappedResume = wrapUntrustedData('resume_blocks', partialJson);
  const guardTags = [wrappedResume.tagName];

  let glossarySection = '';
  if (Object.keys(effectiveGlossary).length > 0) {
    const wrappedGlossary = wrapUntrustedData(
      'translation_glossary',
      JSON.stringify(effectiveGlossary, null, 2)
    );
    guardTags.push(wrappedGlossary.tagName);
    glossarySection = `\nPreferred terminology glossary (always use these exact English translations when the corresponding Chinese term appears):\n${wrappedGlossary.wrapped}\n`;
  }

  const systemPrompt = `You are a native English career editor and senior technical recruiter.
Translate ONLY the provided Chinese resume blocks inside the untrusted fence into crisp, idiomatic international English suitable for top global tech/business hiring managers.

Strict rules:
1. Preserve EVERY single \`id\` field verbatim (experience id, bullet id, project id, skill id, education id, customSection id).
2. Translate Chinese names into standard Pinyin (e.g., "林知远" -> "Zhiyuan Lin").
3. Preserve all exact numbers, percentages, currencies, latency metrics, and technical acronyms (TypeScript, React, QPS, LCP, P99, ARR, GPA) 100% faithfully — NEVER fabricate or alter metrics. Translate Chinese terms inside techStack into idiomatic English.
4. Use strong English resume action verbs (Spearheaded, Architected, Engineered, Optimized, Delivered, Reduced, Scaled).
5. If a terminology glossary is provided, strictly apply its exact English mappings.
6. Output ONLY a valid JSON object containing the translated fields for the provided sections (no markdown commentary):
{
  "basics": { "fullName": "", "headline": "", "location": "", "yearsOfExperience": "", "summary": "" },
  "experience": [{ "id": "", "company": "", "role": "", "department": "", "location": "", "techStack": [], "bullets": [{ "id": "", "text": "" }] }],
  "projects": [{ "id": "", "name": "", "role": "", "summary": "", "techStack": [], "bullets": [{ "id": "", "text": "" }] }],
  "skills": [{ "id": "", "category": "", "items": [] }],
  "education": [{ "id": "", "school": "", "degree": "", "major": "", "location": "", "gpa": "", "honors": "" }],
  "certifications": [],
  "customSections": [{ "id": "", "title": "", "items": [] }]
}

${buildUntrustedDataGuard(guardTags)}`;

  const userPrompt = `Translate the untrusted Chinese resume blocks inside the fence below into English while strictly preserving all IDs and metrics:${glossarySection}\n${wrappedResume.wrapped}`;

  const blockSeed = targetBlockIds.map((id) => hashes[id]).join('|');
  const res = await invokeByokModel(
    params.config,
    {
      systemPrompt,
      userPrompt,
      deterministicSeedInput: `en-translate-v2:${fingerprint}:${blockSeed}`,
      maxTokens: 8192,
      jsonMode: true,
      timeoutMs: 90000,
      signal: params.signal,
    },
    params.fetchImpl
  );

  const parsed = PartialTranslationResponseSchema.parse(extractJsonObjectFromText(res.rawText));

  const canOverwrite = (blockId: string): boolean =>
    targetSet.has(blockId) && (forceAll || !prevBlockMeta[blockId]?.editedByUser);
  const hasNonEmptyText = (...values: Array<string | undefined>): boolean =>
    values.some((v) => Boolean(v && v.trim().length > 0));
  const appliedBlockIds = new Set<string>();

  let nextBasics = prevOverlay?.basics;
  if (
    canOverwrite('basics') &&
    parsed.basics &&
    hasNonEmptyText(
      parsed.basics.fullName,
      parsed.basics.headline,
      parsed.basics.location,
      parsed.basics.yearsOfExperience,
      parsed.basics.summary
    )
  ) {
    nextBasics = {
      fullName: parsed.basics.fullName.trim(),
      headline: parsed.basics.headline.trim(),
      location: parsed.basics.location.trim(),
      yearsOfExperience: parsed.basics.yearsOfExperience.trim(),
      summary: parsed.basics.summary.trim(),
    };
    appliedBlockIds.add('basics');
  }

  const validExpIds = new Set(doc.experience.map((e) => e.id));
  const nextExpMap: NonNullable<EnglishTranslationOverlay['experience']> = {};
  for (const [id, entry] of Object.entries(prevOverlay?.experience ?? {})) {
    if (validExpIds.has(id)) nextExpMap[id] = entry;
  }
  for (const e of parsed.experience) {
    const blockId = `exp:${e.id}`;
    if (!validExpIds.has(e.id) || !canOverwrite(blockId)) continue;
    const bulletMap: Record<string, string> = {};
    for (const b of e.bullets) {
      if (b.id && b.text.trim()) bulletMap[b.id] = b.text.trim();
    }
    const cleanedTechStack = (e.techStack || []).map((t) => t.trim()).filter(Boolean);
    if (
      !hasNonEmptyText(e.company, e.role, e.department, e.location) &&
      cleanedTechStack.length === 0 &&
      Object.keys(bulletMap).length === 0
    ) {
      continue;
    }
    nextExpMap[e.id] = {
      company: e.company.trim(),
      role: e.role.trim(),
      department: e.department.trim(),
      location: e.location.trim(),
      techStack: cleanedTechStack,
      bullets: bulletMap,
    };
    appliedBlockIds.add(blockId);
  }

  const validProjIds = new Set(doc.projects.map((p) => p.id));
  const nextProjMap: NonNullable<EnglishTranslationOverlay['projects']> = {};
  for (const [id, entry] of Object.entries(prevOverlay?.projects ?? {})) {
    if (validProjIds.has(id)) nextProjMap[id] = entry;
  }
  for (const p of parsed.projects) {
    const blockId = `proj:${p.id}`;
    if (!validProjIds.has(p.id) || !canOverwrite(blockId)) continue;
    const bulletMap: Record<string, string> = {};
    for (const b of p.bullets) {
      if (b.id && b.text.trim()) bulletMap[b.id] = b.text.trim();
    }
    const cleanedTechStack = (p.techStack || []).map((t) => t.trim()).filter(Boolean);
    if (
      !hasNonEmptyText(p.name, p.role, p.summary) &&
      cleanedTechStack.length === 0 &&
      Object.keys(bulletMap).length === 0
    ) {
      continue;
    }
    nextProjMap[p.id] = {
      name: p.name.trim(),
      role: p.role.trim(),
      summary: p.summary.trim(),
      techStack: cleanedTechStack,
      bullets: bulletMap,
    };
    appliedBlockIds.add(blockId);
  }

  const validSkillIds = new Set(doc.skills.map((s) => s.id));
  const nextSkillMap: NonNullable<EnglishTranslationOverlay['skills']> = {};
  for (const [id, entry] of Object.entries(prevOverlay?.skills ?? {})) {
    if (validSkillIds.has(id)) nextSkillMap[id] = entry;
  }
  for (const s of parsed.skills) {
    const blockId = `skill:${s.id}`;
    if (!validSkillIds.has(s.id) || !canOverwrite(blockId)) continue;
    const cleanedItems = s.items.map((i) => i.trim()).filter(Boolean);
    if (!hasNonEmptyText(s.category) && cleanedItems.length === 0) continue;
    nextSkillMap[s.id] = {
      category: s.category.trim(),
      items: cleanedItems,
    };
    appliedBlockIds.add(blockId);
  }

  const validEduIds = new Set(doc.education.map((ed) => ed.id));
  const nextEduMap: NonNullable<EnglishTranslationOverlay['education']> = {};
  for (const [id, entry] of Object.entries(prevOverlay?.education ?? {})) {
    if (validEduIds.has(id)) nextEduMap[id] = entry;
  }
  for (const ed of parsed.education) {
    const blockId = `edu:${ed.id}`;
    if (!validEduIds.has(ed.id) || !canOverwrite(blockId)) continue;
    if (!hasNonEmptyText(ed.school, ed.degree, ed.major, ed.location, ed.gpa, ed.honors)) {
      continue;
    }
    nextEduMap[ed.id] = {
      school: ed.school.trim(),
      degree: ed.degree.trim(),
      major: ed.major.trim(),
      location: ed.location.trim(),
      gpa: ed.gpa.trim(),
      honors: ed.honors.trim(),
    };
    appliedBlockIds.add(blockId);
  }

  const cleanedCerts = parsed.certifications
    ? parsed.certifications.map((c) => c.trim()).filter(Boolean)
    : [];
  let nextCertifications: string[] | undefined = doc.certifications.some((c) => c.trim())
    ? prevOverlay?.certifications
    : [];
  if (canOverwrite('certifications') && cleanedCerts.length > 0) {
    nextCertifications = cleanedCerts;
    appliedBlockIds.add('certifications');
  }

  const validCustomIds = new Set((doc.customSections || []).map((cs) => cs.id));
  const nextCustomMap: NonNullable<EnglishTranslationOverlay['customSections']> = {};
  for (const [id, entry] of Object.entries(prevOverlay?.customSections ?? {})) {
    if (validCustomIds.has(id)) nextCustomMap[id] = entry;
  }
  for (const cs of parsed.customSections || []) {
    const blockId = `custom:${cs.id}`;
    if (!validCustomIds.has(cs.id) || !canOverwrite(blockId)) continue;
    const cleanedItems = cs.items.map((i) => i.trim()).filter(Boolean);
    if (!hasNonEmptyText(cs.title) && cleanedItems.length === 0) continue;
    nextCustomMap[cs.id] = {
      title: cs.title.trim(),
      items: cleanedItems,
    };
    appliedBlockIds.add(blockId);
  }

  // Only blocks actually returned and applied get their sourceHash refreshed; omitted blocks keep prior hash so they stay stale.
  const nextBlockMeta: Record<string, EnglishTranslationBlockMeta> = {};
  for (const blockId of allBlockIds) {
    if (appliedBlockIds.has(blockId)) {
      nextBlockMeta[blockId] = {
        sourceHash: hashes[blockId],
        editedByUser: false,
        updatedAt: nowIso,
      };
    } else if (prevBlockMeta[blockId]?.editedByUser) {
      nextBlockMeta[blockId] = {
        ...prevBlockMeta[blockId],
        editedByUser: true,
      };
    } else if (prevBlockMeta[blockId]) {
      nextBlockMeta[blockId] = {
        ...prevBlockMeta[blockId],
        editedByUser: false,
      };
    } else if (!targetSet.has(blockId)) {
      nextBlockMeta[blockId] = {
        sourceHash: hashes[blockId],
        editedByUser: false,
        updatedAt: prevOverlay?.translatedAt ?? nowIso,
      };
    }
  }

  const overlay = EnglishTranslationOverlaySchema.parse({
    basics: nextBasics,
    experience: nextExpMap,
    projects: nextProjMap,
    skills: nextSkillMap,
    education: nextEduMap,
    certifications: nextCertifications,
    customSections: nextCustomMap,
    translatedAt: nowIso,
    sourceFingerprint: fingerprint,
    blockMeta: nextBlockMeta,
    glossary: Object.keys(effectiveGlossary).length > 0 ? effectiveGlossary : undefined,
  });

  return {
    overlay,
    translatedBlockIds: targetBlockIds.filter((id) => appliedBlockIds.has(id)),
    skippedLockedBlockIds,
    reusedBlockIds,
    didInvokeModel: true,
  };
}

/**
 * Applies a manual edit to the English translation overlay and locks the touched block
 * (`editedByUser: true`) so future incremental syncs never overwrite the user's phrasing.
 */
export function applyManualEnglishOverlayEdit(
  doc: ResumeDocument,
  blockId: string,
  updater: (overlay: EnglishTranslationOverlay) => EnglishTranslationOverlay
): ResumeDocument {
  const baseOverlay: EnglishTranslationOverlay = structuredClone(doc.enTranslation ?? {});
  const updatedOverlay = updater(baseOverlay);
  const hashes = computeTranslationBlockHashes(doc);
  const nowIso = new Date().toISOString();
  const prevMeta = updatedOverlay.blockMeta ?? {};

  const nextOverlay = EnglishTranslationOverlaySchema.parse({
    ...updatedOverlay,
    translatedAt: updatedOverlay.translatedAt ?? nowIso,
    sourceFingerprint:
      updatedOverlay.sourceFingerprint ?? getResumeContentFingerprint({ ...doc, locale: 'zh-CN' }),
    blockMeta: {
      ...prevMeta,
      [blockId]: {
        sourceHash: hashes[blockId] ?? prevMeta[blockId]?.sourceHash ?? '',
        editedByUser: true,
        updatedAt: nowIso,
      },
    },
  });

  return {
    ...doc,
    enTranslation: nextOverlay,
    updatedAt: nowIso,
  };
}

/**
 * Unlocks a manually edited English translation block so the next incremental sync
 * can update it if its Chinese source changes (or immediately on full re-translation).
 */
export function unlockEnglishBlock(doc: ResumeDocument, blockId: string): ResumeDocument {
  if (!doc.enTranslation) return doc;
  const nowIso = new Date().toISOString();
  const prevMeta = doc.enTranslation.blockMeta ?? {};
  const existing = prevMeta[blockId];
  const hashes = computeTranslationBlockHashes(doc);

  const nextOverlay = EnglishTranslationOverlaySchema.parse({
    ...doc.enTranslation,
    blockMeta: {
      ...prevMeta,
      [blockId]: {
        sourceHash: existing?.sourceHash ?? hashes[blockId] ?? '',
        editedByUser: false,
        updatedAt: nowIso,
      },
    },
  });

  return {
    ...doc,
    enTranslation: nextOverlay,
    updatedAt: nowIso,
  };
}

/**
 * Materializes the current resume + English translation overlay into a standalone `en-US`
 * ResumeDocument copy while preserving phone, email, dates, numeric metrics, and layout styling.
 */
export function deriveStandaloneEnglishDocument(doc: ResumeDocument): ResumeDocument {
  const en = doc.enTranslation;
  const nowIso = new Date().toISOString();
  const pick = (translated: string | undefined, fallback: string): string => {
    const cleaned = translated?.trim();
    return cleaned ? cleaned : fallback;
  };
  const pickList = (translated: string[] | undefined, fallback: string[]): string[] => {
    const cleaned = (translated ?? []).map((item) => item.trim()).filter(Boolean);
    return cleaned.length > 0 ? cleaned : [...fallback];
  };

  const baseTitle = doc.title.trim() || 'Resume';
  const englishTitle = /(\(EN\)|\(English\)|English)$/i.test(baseTitle)
    ? baseTitle
    : `${baseTitle} (English)`;

  return {
    ...structuredClone(doc),
    id: createStableId('resume-en'),
    title: englishTitle,
    locale: 'en-US',
    updatedAt: nowIso,
    enTranslation: undefined,
    basics: {
      ...doc.basics,
      fullName: pick(en?.basics?.fullName, doc.basics.fullName),
      headline: pick(en?.basics?.headline, doc.basics.headline),
      location: pick(en?.basics?.location, doc.basics.location),
      yearsOfExperience: pick(en?.basics?.yearsOfExperience, doc.basics.yearsOfExperience),
      summary: pick(en?.basics?.summary, doc.basics.summary),
      // Keep contact identifiers and avatar flag verbatim
      email: doc.basics.email,
      phone: doc.basics.phone,
      website: doc.basics.website,
      github: doc.basics.github,
      hasAvatar: doc.basics.hasAvatar,
    },
    experience: doc.experience.map((exp) => {
      const enExp = en?.experience?.[exp.id];
      return {
        ...exp,
        company: pick(enExp?.company, exp.company),
        role: pick(enExp?.role, exp.role),
        department: pick(enExp?.department, exp.department),
        location: pick(enExp?.location, exp.location),
        startDate: exp.startDate,
        endDate: exp.endDate,
        techStack: pickList(enExp?.techStack, exp.techStack),
        bullets: exp.bullets.map((b) => ({
          ...b,
          text: pick(enExp?.bullets?.[b.id], b.text),
        })),
      };
    }),
    projects: doc.projects.map((proj) => {
      const enProj = en?.projects?.[proj.id];
      return {
        ...proj,
        name: pick(enProj?.name, proj.name),
        role: pick(enProj?.role, proj.role),
        summary: pick(enProj?.summary, proj.summary),
        link: proj.link,
        startDate: proj.startDate,
        endDate: proj.endDate,
        techStack: pickList(enProj?.techStack, proj.techStack),
        bullets: proj.bullets.map((b) => ({
          ...b,
          text: pick(enProj?.bullets?.[b.id], b.text),
        })),
      };
    }),
    skills: doc.skills.map((group) => {
      const enSkill = en?.skills?.[group.id];
      return {
        ...group,
        category: pick(enSkill?.category, group.category),
        items: pickList(enSkill?.items, group.items),
      };
    }),
    education: doc.education.map((edu) => {
      const enEdu = en?.education?.[edu.id];
      return {
        ...edu,
        school: pick(enEdu?.school, edu.school),
        degree: pick(enEdu?.degree, edu.degree),
        major: pick(enEdu?.major, edu.major),
        location: pick(enEdu?.location, edu.location),
        startDate: edu.startDate,
        endDate: edu.endDate,
        gpa: pick(enEdu?.gpa, edu.gpa),
        honors: pick(enEdu?.honors, edu.honors),
      };
    }),
    certifications: pickList(en?.certifications, doc.certifications),
    customSections: (doc.customSections || []).map((section) => {
      const enSection = en?.customSections?.[section.id];
      return {
        ...section,
        title: pick(enSection?.title, section.title),
        items: pickList(enSection?.items, section.items),
      };
    }),
    layout: structuredClone(doc.layout),
  };
}

/**
 * Uses the configured BYOK model (with automatic overseas CORS proxy relay) to translate
 * the entire resume document into idiomatic US/Global hiring-manager English while preserving
 * all IDs, technical acronyms, and exact numerical metrics.
 */
export async function translateResumeToEnglishWithByok(params: {
  config: ByokConfig;
  doc: ResumeDocument;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<EnglishTranslationOverlay> {
  const result = await translateResumeIncrementalWithByok({
    config: params.config,
    doc: params.doc,
    forceAll: true,
    fetchImpl: params.fetchImpl,
    signal: params.signal,
  });
  return result.overlay;
}
