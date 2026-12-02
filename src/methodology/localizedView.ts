import {
  createStableId,
  type BulletItem,
  type ResumeDocument,
} from '../core/resumeSchema';
import { applyManualEnglishOverlayEdit } from '../core/bilingualTranslator';

export function isPredominantlyChinese(text: string): boolean {
  const cjkCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  if (cjkCount === 0) return false;
  const latinCount = (text.match(/[A-Za-z]/g) || []).length;
  if (cjkCount >= 6) {
    return latinCount <= cjkCount * 12;
  }
  if (/[\u4e00-\u9fff]{4,}/.test(text)) {
    return latinCount <= cjkCount * 8;
  }
  return cjkCount >= 2 && cjkCount * 3 >= latinCount;
}

export function hasActiveEnglishOverlay(doc: ResumeDocument): boolean {
  return doc.locale === 'en-US' && Boolean(doc.enTranslation);
}

export function resolveLocalizedBulletText(
  doc: ResumeDocument,
  section: 'experience' | 'projects',
  itemId: string,
  bulletId: string,
  fallbackText = ''
): string {
  if (doc.locale === 'en-US' && doc.enTranslation) {
    const translated = doc.enTranslation[section]?.[itemId]?.bullets?.[bulletId];
    if (typeof translated === 'string' && translated.trim().length > 0) {
      return translated;
    }
  }
  if (fallbackText) return fallbackText;
  const parent = doc[section].find((item) => item.id === itemId);
  return parent?.bullets.find((b) => b.id === bulletId)?.text ?? fallbackText;
}

export function resolveLocalizedResumeView(doc: ResumeDocument): ResumeDocument {
  const en = doc.enTranslation;
  if (doc.locale !== 'en-US' || !en) return doc;

  const pick = (translated: string | undefined, fallback: string) => translated?.trim() ? translated : fallback;
  const pickList = (translated: string[] | undefined, fallback: string[]) => {
    const nonempty = translated?.filter((item) => item.trim());
    return nonempty?.length ? nonempty : fallback;
  };

  return {
    ...doc,
    basics: {
      ...doc.basics,
      fullName: pick(en.basics?.fullName, doc.basics.fullName),
      headline: pick(en.basics?.headline, doc.basics.headline),
      location: pick(en.basics?.location, doc.basics.location),
      yearsOfExperience: pick(en.basics?.yearsOfExperience, doc.basics.yearsOfExperience),
      summary: pick(en.basics?.summary, doc.basics.summary),
    },
    experience: doc.experience.map((entry) => {
      const translated = en.experience?.[entry.id];
      if (!translated) return entry;
      return {
        ...entry,
        company: pick(translated.company, entry.company),
        role: pick(translated.role, entry.role),
        department: pick(translated.department, entry.department),
        location: pick(translated.location, entry.location),
        techStack: pickList(translated.techStack, entry.techStack),
        bullets: entry.bullets.map((bullet) => ({
          ...bullet,
          text: pick(translated.bullets?.[bullet.id], bullet.text),
        })),
      };
    }),
    projects: doc.projects.map((entry) => {
      const translated = en.projects?.[entry.id];
      if (!translated) return entry;
      return {
        ...entry,
        name: pick(translated.name, entry.name),
        role: pick(translated.role, entry.role),
        summary: pick(translated.summary, entry.summary),
        techStack: pickList(translated.techStack, entry.techStack),
        bullets: entry.bullets.map((bullet) => ({
          ...bullet,
          text: pick(translated.bullets?.[bullet.id], bullet.text),
        })),
      };
    }),
    skills: doc.skills.map((group) => {
      const translated = en.skills?.[group.id];
      return translated ? {
        ...group,
        category: pick(translated.category, group.category),
        items: pickList(translated.items, group.items),
      } : group;
    }),
    education: doc.education.map((entry) => {
      const translated = en.education?.[entry.id];
      if (!translated) return entry;
      return {
        ...entry,
        school: pick(translated.school, entry.school),
        degree: pick(translated.degree, entry.degree),
        major: pick(translated.major, entry.major),
        location: pick(translated.location, entry.location),
        gpa: pick(translated.gpa, entry.gpa),
        honors: pick(translated.honors, entry.honors),
      };
    }),
    certifications: pickList(en.certifications, doc.certifications),
    customSections: (doc.customSections ?? []).map((section) => {
      const translated = en.customSections?.[section.id];
      return translated ? {
        ...section,
        title: pick(translated.title, section.title),
        items: pickList(translated.items, section.items),
      } : section;
    }),
  };
}

export function applyLocalizedBulletEdit(
  doc: ResumeDocument,
  section: 'experience' | 'projects',
  itemId: string,
  bulletId: string,
  nextText: string,
  methodologyTag?: BulletItem['methodologyTag']
): ResumeDocument {
  const parent = doc[section].find((item) => item.id === itemId);
  const targetBullet = parent?.bullets.find((b) => b.id === bulletId);
  if (!parent || !targetBullet) return doc;

  if (doc.locale === 'en-US' && doc.enTranslation) {
    const docWithTag =
      methodologyTag && methodologyTag !== targetBullet.methodologyTag
        ? {
            ...doc,
            [section]: doc[section].map((item) =>
              item.id === itemId
                ? {
                    ...item,
                    bullets: item.bullets.map((b) =>
                      b.id === bulletId ? { ...b, methodologyTag } : b
                    ),
                  }
                : item
            ),
          }
        : doc;
    const blockPrefix = section === 'experience' ? 'exp' : 'proj';
    return applyManualEnglishOverlayEdit(
      docWithTag,
      `${blockPrefix}:${itemId}`,
      (overlay) => {
        const existingSection = overlay[section] ?? {};
        const existingItem = existingSection[itemId] ?? {};
        const existingBullets = existingItem.bullets ?? {};
        return {
          ...overlay,
          [section]: {
            ...existingSection,
            [itemId]: {
              ...existingItem,
              bullets: {
                ...existingBullets,
                [bulletId]: nextText,
              },
            },
          },
        };
      }
    );
  }

  const nowIso = new Date().toISOString();
  return {
    ...doc,
    updatedAt: nowIso,
    [section]: doc[section].map((item) =>
      item.id === itemId
        ? {
            ...item,
            bullets: item.bullets.map((b) =>
              b.id === bulletId
                ? {
                    ...b,
                    text: nextText,
                    methodologyTag: methodologyTag ?? b.methodologyTag,
                  }
                : b
            ),
          }
        : item
    ),
  };
}

export function applyLocalizedSummaryEdit(
  doc: ResumeDocument,
  nextSummary: string
): ResumeDocument {
  if (doc.locale === 'en-US' && doc.enTranslation) {
    return applyManualEnglishOverlayEdit(doc, 'basics', (overlay) => ({
      ...overlay,
      basics: {
        ...overlay.basics,
        summary: nextSummary,
      },
    }));
  }

  return {
    ...doc,
    updatedAt: new Date().toISOString(),
    basics: {
      ...doc.basics,
      summary: nextSummary,
    },
  };
}

export function applyLocalizedSkillKeywordAdopt(
  doc: ResumeDocument,
  keyword: string
): ResumeDocument {
  const cleanKw = keyword.trim();
  if (!cleanKw) return doc;
  const lowerKw = cleanKw.toLowerCase();

  if (doc.locale === 'en-US' && doc.enTranslation) {
    const viewDoc = resolveLocalizedResumeView(doc);
    if (
      viewDoc.skills.some((group) =>
        group.items.some((item) => item.trim().toLowerCase() === lowerKw)
      )
    ) {
      return doc;
    }

    if (doc.skills.length === 0) {
      const groupId = createStableId('sk');
      const seededDoc: ResumeDocument = {
        ...doc,
        skills: [{ id: groupId, category: '核心技能', items: [] }],
      };
      return applyManualEnglishOverlayEdit(seededDoc, `skill:${groupId}`, (overlay) => ({
        ...overlay,
        skills: {
          ...overlay.skills,
          [groupId]: {
            category: 'Skills',
            items: [cleanKw],
          },
        },
      }));
    }

    const firstGroup = doc.skills[0];
    return applyManualEnglishOverlayEdit(doc, `skill:${firstGroup.id}`, (overlay) => {
      const existingGroup = overlay.skills?.[firstGroup.id];
      const existingNonEmpty = existingGroup?.items?.filter((item) => item.trim()) ?? [];
      const baseItems =
        existingNonEmpty.length > 0
          ? existingNonEmpty
          : firstGroup.items.filter((item) => item.trim());
      const nextItems = baseItems.some((item) => item.trim().toLowerCase() === lowerKw)
        ? baseItems
        : [...baseItems, cleanKw];
      return {
        ...overlay,
        skills: {
          ...overlay.skills,
          [firstGroup.id]: {
            ...existingGroup,
            category: existingGroup?.category?.trim()
              ? existingGroup.category
              : firstGroup.category,
            items: nextItems,
          },
        },
      };
    });
  }

  const nowIso = new Date().toISOString();
  if (doc.skills.length === 0) {
    return {
      ...doc,
      updatedAt: nowIso,
      skills: [
        {
          id: createStableId('sk'),
          category: doc.locale === 'en-US' ? 'Skills' : '核心技能',
          items: [cleanKw],
        },
      ],
    };
  }

  if (
    doc.skills.some((group) =>
      group.items.some((item) => item.trim().toLowerCase() === lowerKw)
    )
  ) {
    return doc;
  }

  const first = doc.skills[0];
  const nextSkills = [...doc.skills];
  nextSkills[0] = { ...first, items: [...first.items, cleanKw] };
  return {
    ...doc,
    updatedAt: nowIso,
    skills: nextSkills,
  };
}
