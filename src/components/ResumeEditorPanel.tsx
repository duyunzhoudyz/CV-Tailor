import React, { useEffect, useState } from 'react';
import {
  RiBriefcase4Line,
  RiCodeBoxLine,
  RiCrosshair2Line,
  RiFolder3Line,
  RiGraduationCapLine,
  RiUser3Line,
} from '@remixicon/react';
import type { CareerStage, ResumeDocument, RoleCategory } from '@/core/resumeSchema';
import type { AuditTargetRef, ResumeAuditReport } from '@/methodology/resumeAuditEngine';
import type { ByokConfig } from '@/byok/byokClient';
import { Button } from '@/components/base/buttons/button';
import { cx } from '@/utils/cx';
import { TargetProfileSection } from './editor/TargetProfileSection';
import { BasicsSection } from './editor/BasicsSection';
import { ExperienceAndProjectsSection } from './editor/ExperienceAndProjectsSection';
import { SkillsEducationSection } from './editor/SkillsEducationSection';

export interface ResumeEditorPanelProps {
  document: ResumeDocument;
  audit: ResumeAuditReport;
  byokConfig: ByokConfig;
  avatarUrl?: string | null;
  onAvatarChange?: (nextUrl: string | null) => void;
  focusTarget?: AuditTargetRef | null;
  onChangeDocument: (next: ResumeDocument) => void;
  onApplyStageStrategy: (stage: CareerStage, roleCategory: RoleCategory) => void;
  onRequestOpenByok: () => void;
}

type EditorSectionId = 'target' | 'basics' | 'experience' | 'projects' | 'skills' | 'education';

/**
 * Single-focus section switcher: shows ONE focused editing card at a time instead of stacking
 * 6 expanded accordions, keeping visual density low and eliminating endless scroll walls.
 */
export const ResumeEditorPanel: React.FC<ResumeEditorPanelProps> = ({
  document: doc,
  audit,
  byokConfig,
  avatarUrl,
  onAvatarChange,
  focusTarget,
  onChangeDocument,
  onApplyStageStrategy,
  onRequestOpenByok,
}) => {
  const [activeSection, setActiveSection] = useState<EditorSectionId>('basics');

  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.section !== 'layout') {
      const sec = focusTarget.section as EditorSectionId;
      setActiveSection(sec);
      const timer = setTimeout(() => {
        const elId = focusTarget.bulletId
          ? `bullet-row-${focusTarget.bulletId}`
          : focusTarget.itemId
            ? `item-card-${focusTarget.itemId}`
            : `editor-sec-${sec}`;
        const el = document.getElementById(elId);
        el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      }, 140);
      return () => clearTimeout(timer);
    }
  }, [focusTarget]);

  const sections: Array<{
    id: EditorSectionId;
    label: string;
    icon: typeof RiUser3Line;
    count?: number;
  }> = [
    { id: 'basics', label: '基础', icon: RiUser3Line },
    { id: 'target', label: '定位·JD', icon: RiCrosshair2Line },
    { id: 'experience', label: '经历', icon: RiBriefcase4Line, count: doc.experience.length },
    { id: 'projects', label: '项目', icon: RiFolder3Line, count: doc.projects.length },
    { id: 'skills', label: '技能', icon: RiCodeBoxLine, count: doc.skills.length },
    { id: 'education', label: '教育', icon: RiGraduationCapLine, count: doc.education.length },
  ];

  const flatContainer = activeSection === 'experience' || activeSection === 'projects';

  return (
    <div className="space-y-3">
      {/* Subtle Elevated Pill Switcher (avoids double-blue clash with left navigation rail) */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-separator-border bg-background-tertiary-default/65 p-1">
        {sections.map((sec) => {
          const active = activeSection === sec.id;
          return (
            <Button
              key={sec.id}
              variant="ghost"
              size="xs"
              aria-pressed={active}
              leadingIcon={sec.icon}
              onClick={() => setActiveSection(sec.id)}
              className={cx(
                'h-8 w-full justify-center rounded-xl px-1.5 transition-[background-color,color,box-shadow]',
                active
                  ? 'bg-background-primary-default text-text-primary shadow-xs ring-1 ring-border-button-default hover:bg-background-primary-default active:bg-background-primary-default'
                  : 'bg-transparent text-text-secondary hover:bg-background-primary-default/60 hover:text-text-primary active:bg-background-primary-default/80'
              )}
            >
              <span className="truncate">
                {sec.label}
                {typeof sec.count === 'number' && sec.count > 0 ? ` ${sec.count}` : ''}
              </span>
            </Button>
          );
        })}
      </div>

      {/* Focused Active Module */}
      <section
        id={`editor-sec-${activeSection}`}
        className={
          flatContainer
            ? 'space-y-3'
            : 'rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs'
        }
      >
        {activeSection === 'target' ? (
          <TargetProfileSection
            doc={doc}
            audit={audit}
            onChangeDocument={onChangeDocument}
            onApplyStageStrategy={onApplyStageStrategy}
          />
        ) : null}

        {activeSection === 'basics' ? (
          <BasicsSection
            doc={doc}
            avatarUrl={avatarUrl}
            onAvatarChange={onAvatarChange}
            onChangeDocument={onChangeDocument}
          />
        ) : null}

        {activeSection === 'experience' ? (
          <ExperienceAndProjectsSection
            mode="experience"
            doc={doc}
            audit={audit}
            byokConfig={byokConfig}
            highlightedBulletId={focusTarget?.bulletId}
            highlightedItemId={focusTarget?.itemId}
            onChangeDocument={onChangeDocument}
            onOpenByokModal={onRequestOpenByok}
          />
        ) : null}

        {activeSection === 'projects' ? (
          <ExperienceAndProjectsSection
            mode="projects"
            doc={doc}
            audit={audit}
            byokConfig={byokConfig}
            highlightedBulletId={focusTarget?.bulletId}
            highlightedItemId={focusTarget?.itemId}
            onChangeDocument={onChangeDocument}
            onOpenByokModal={onRequestOpenByok}
          />
        ) : null}

        {activeSection === 'skills' ? (
          <SkillsEducationSection
            mode="skills"
            doc={doc}
            audit={audit}
            onChangeDocument={onChangeDocument}
          />
        ) : null}

        {activeSection === 'education' ? (
          <SkillsEducationSection
            mode="education"
            doc={doc}
            audit={audit}
            onChangeDocument={onChangeDocument}
          />
        ) : null}
      </section>
    </div>
  );
};
