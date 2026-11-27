import type { ResumeDocument } from '../core/resumeSchema';

export function isPredominantlyChinese(text: string): boolean {
  return /[\u4e00-\u9fa5]{4,}/.test(text);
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
