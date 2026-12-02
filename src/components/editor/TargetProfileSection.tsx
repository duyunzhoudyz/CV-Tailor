import React from 'react';
import {
  RiAlertLine,
  RiCheckboxCircleLine,
  RiDeleteBack2Line,
  RiInformationLine,
  RiSparkling2Line,
} from '@remixicon/react';
import {
  CareerStage,
  DEFAULT_TARGET_PROFILE,
  PreferredPageLimit,
  ResumeDocument,
  RoleCategory,
  RoleLevel,
  StrategyFocus,
} from '@/core/resumeSchema';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import {
  CAREER_STAGE_PROFILES,
  ROLE_CASCADER_TREE,
  ROLE_LEVEL_OPTIONS,
  STRATEGY_FOCUS_OPTIONS,
  getCareerStageProfile,
  getRoleCategoryProfile,
} from '@/methodology/careerProfiles';
import type { ResumeAuditReport } from '@/methodology/resumeAuditEngine';
import { Select, SelectItem } from '@/components/base/select/select';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Tag, TagGroup } from '@/components/base/tag-group/tag-group';
import { Input } from '@/components/base/input/input';
import { Textarea } from '@/components/base/textarea/textarea';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Chip } from '@/components/base/badges/chip';
import { Label } from '@/components/base/input/label';
import { CascaderField } from '@/components/form/CascaderField';

export interface TargetProfileSectionProps {
  doc: ResumeDocument;
  audit: ResumeAuditReport;
  onChangeDocument: (next: ResumeDocument, options?: { coalesce?: boolean }) => void;
  onApplyStageStrategy: (stage: CareerStage, roleCategory: RoleCategory) => void;
  onJumpToClinic?: () => void;
  uiLanguage?: UiLocale;
}

const STAGE_LIST: CareerStage[] = [
  'campus-intern',
  'campus-grad',
  'employed-passive',
  'employed-active',
  'unemployed-immediate',
  'career-gap',
  'career-switch',
  'management-upgrade',
];

export const TargetProfileSection: React.FC<TargetProfileSectionProps> = ({
  doc,
  audit,
  onChangeDocument,
  onApplyStageStrategy,
  onJumpToClinic,
  uiLanguage,
}) => {
  const i18n = useOptionalI18n();
  const effectiveUiLanguage: UiLocale = uiLanguage ?? i18n?.locale ?? 'zh-CN';
  const isEn = effectiveUiLanguage === 'en-US';
  const profile = doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const stageProfile = getCareerStageProfile(profile.careerStage);
  const effectivePageLimit: PreferredPageLimit =
    profile.preferredPageLimit && profile.preferredPageLimit !== 'auto'
      ? profile.preferredPageLimit
      : doc.layout.preferredPageLimit ?? 'auto';

  const patchProfile = (
    patch: Partial<ResumeDocument['targetProfile']>,
    options?: { coalesce?: boolean }
  ) => {
    onChangeDocument(
      {
        ...doc,
        updatedAt: new Date().toISOString(),
        targetProfile: {
          ...profile,
          ...patch,
        },
      },
      options
    );
  };

  return (
    <div className="space-y-4">
      {/* 1st Priority: Target JD & Live Keyword Evidence Chips */}
      <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Label>目标 JD</Label>
            {audit.jdMatch.hasTargetJd ? (
              <Chip color="blue" variant="caption" className="tabular-nums">
                命中 {audit.jdMatch.coverageRate}%
              </Chip>
            ) : null}
          </div>
          {doc.targetJd ? (
            <IconButton
              size="small"
              icon={RiDeleteBack2Line}
              aria-label="清空 JD"
              onClick={() =>
                onChangeDocument(
                  {
                    ...doc,
                    updatedAt: new Date().toISOString(),
                    targetJd: '',
                  },
                  { coalesce: false }
                )
              }
            />
          ) : null}
        </div>

        <Textarea
          aria-label="目标岗位 JD"
          rows={4}
          autoResize
          maxRows={9}
          value={doc.targetJd}
          onChange={(val) =>
            onChangeDocument({
              ...doc,
              updatedAt: new Date().toISOString(),
              targetJd: val,
            })
          }
          placeholder="粘贴目标岗位职责与任职要求，实时分析关键词缺口与正文实证…"
        />

        {audit.jdMatch.hasTargetJd ? (
          <div className="space-y-2 rounded-xl border border-separator-border bg-background-primary-default p-2.5">
            <div className="flex flex-wrap items-center gap-1">
              {audit.jdMatch.evidenceDetails.slice(0, 14).map((d) => (
                <Chip
                  key={d.keyword}
                  color={
                    d.evidenceLevel === 'experience-proven'
                      ? 'lime'
                      : d.evidenceLevel === 'skills-only'
                        ? 'cyan'
                        : d.tier === 'must-have'
                          ? 'orange'
                          : 'yellow'
                  }
                  variant="caption"
                  className="gap-1"
                >
                  {d.evidenceLevel === 'experience-proven' ? (
                    <RiCheckboxCircleLine className="size-3 shrink-0" aria-hidden />
                  ) : d.evidenceLevel === 'skills-only' ? (
                    <RiInformationLine className="size-3 shrink-0" aria-hidden />
                  ) : (
                    <RiAlertLine className="size-3 shrink-0" aria-hidden />
                  )}
                  <span>{d.keyword}</span>
                </Chip>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator-border/70 pt-2">
              <div
                aria-label="关键词实证状态图例"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption-2-medium text-text-secondary"
              >
                <span className="inline-flex items-center gap-1">
                  <RiCheckboxCircleLine className="size-3.5 text-status-lime-text" aria-hidden />
                  <span>正文实证</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <RiInformationLine className="size-3.5 text-status-cyan-text" aria-hidden />
                  <span>仅技能提及</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <RiAlertLine className="size-3.5 text-status-orange-text" aria-hidden />
                  <span>缺失</span>
                </span>
              </div>

              {onJumpToClinic ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={onJumpToClinic}
                >
                  查看双向高亮体检 →
                </Button>
              ) : null}
            </div>
          </div>
        ) : onJumpToClinic ? (
          <div className="flex items-center justify-between gap-2 text-caption-2-regular text-text-tertiary">
            <span>贴入 JD 后自动对照正文实证与缺失词</span>
            <Button
              size="xs"
              variant="ghost"
              onClick={onJumpToClinic}
            >
              查看双向高亮体检 →
            </Button>
          </div>
        ) : null}
      </div>

      {/* Compact Career Stage Picker (TagGroup single-select eliminates 8-card text wall) */}
      <div className="space-y-2 border-t border-separator-border pt-3">
        <div className="flex items-center justify-between gap-2">
          <Label>求职状态</Label>
          <Button
            variant="secondary"
            size="xs"
            leadingIcon={RiSparkling2Line}
            onClick={() => onApplyStageStrategy(profile.careerStage, profile.roleCategory)}
          >
            匹配模板
          </Button>
        </div>

        <TagGroup
          aria-label="当前求职状态"
          selectionMode="single"
          disallowEmptySelection
          size="medium"
          selectedKeys={new Set([profile.careerStage])}
          onSelectionChange={(keys) => {
            if (keys === 'all') return;
            const first = Array.from(keys)[0];
            if (!first) return;
            const nextStage = String(first) as CareerStage;
            const nextProf = getCareerStageProfile(nextStage);
            patchProfile(
              {
                careerStage: nextStage,
                strategyFocus: nextProf.defaultFocuses,
              },
              { coalesce: false }
            );
          }}
        >
          {STAGE_LIST.map((stageKey) => (
            <Tag key={stageKey} id={stageKey} color="neutral">
              {CAREER_STAGE_PROFILES[stageKey].shortLabel}
            </Tag>
          ))}
        </TagGroup>
      </div>

      {/* Role Cascader + Level */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <CascaderField
          label="目标岗位"
          placeholder="选择岗位大类与方向"
          options={ROLE_CASCADER_TREE}
          value={[profile.roleCategory, profile.roleSubcategory || '']}
          onChange={([cat, sub], [, subLabel]) => {
            const nextCat = (cat || 'frontend') as RoleCategory;
            const prevCatProf = getRoleCategoryProfile(profile.roleCategory);
            const catProf = getRoleCategoryProfile(nextCat);
            const currentRole = doc.targetRole.trim();
            const isAutoOrEmpty =
              !currentRole ||
              currentRole === prevCatProf.label ||
              ROLE_CASCADER_TREE.some(
                (n) => n.label === currentRole || n.children?.some((c) => c.label === currentRole)
              );
            onChangeDocument(
              {
                ...doc,
                updatedAt: new Date().toISOString(),
                targetRole: isAutoOrEmpty ? subLabel || catProf.label : doc.targetRole,
                targetProfile: {
                  ...profile,
                  roleCategory: nextCat,
                  roleSubcategory: sub || '',
                },
              },
              { coalesce: false }
            );
          }}
        />

        <Select
          label="目标职级"
          size="sm"
          triggerClassName="h-8"
          selectedKey={profile.roleLevel}
          onSelectionChange={(k) =>
            patchProfile({ roleLevel: String(k) as RoleLevel }, { coalesce: false })
          }
        >
          {ROLE_LEVEL_OPTIONS.map((opt) => (
            <SelectItem key={opt.value} id={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </Select>
      </div>

      <div className="space-y-3">
        <Input
          label="岗位名称"
          size="small"
          value={doc.targetRole}
          onChange={(val) =>
            onChangeDocument({
              ...doc,
              updatedAt: new Date().toISOString(),
              targetRole: val,
            })
          }
          placeholder="如：高级前端架构师…"
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="目标行业"
            size="small"
            value={profile.targetIndustry || ''}
            onChange={(val) => patchProfile({ targetIndustry: val })}
            placeholder="如：AI / 出海 SaaS…"
          />

          <Input
            label="到岗时间"
            size="small"
            value={profile.availabilityStatus || ''}
            onChange={(val) => patchProfile({ availabilityStatus: val })}
            placeholder="如：随时到岗 / 月内…"
          />
        </div>
      </div>

      {/* Methodology & Page Limit (stacked so 4-item SegmentedControl never clips in narrow column) */}
      <div className="space-y-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label>优化方法论</Label>
            <span className="text-caption-1-medium text-text-tertiary">
              推荐 {audit.recommendedMethodology}
            </span>
          </div>
          <SegmentedControl
            aria-label="首选优化方法论"
            selectedKeys={[profile.preferredMethodology]}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0];
              if (first) {
                patchProfile(
                  {
                    preferredMethodology: String(first) as ResumeDocument['targetProfile']['preferredMethodology'],
                  },
                  { coalesce: false }
                );
              }
            }}
            className="w-full"
          >
            <SegmentedControlItem id="auto" className="flex-1 px-1.5">
              自动
            </SegmentedControlItem>
            <SegmentedControlItem id="XYZ" className="flex-1 px-1.5">
              XYZ
            </SegmentedControlItem>
            <SegmentedControlItem id="STAR" className="flex-1 px-1.5">
              STAR
            </SegmentedControlItem>
            <SegmentedControlItem id="CAR" className="flex-1 px-1.5">
              CAR
            </SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <Label>{isEn ? 'Page limit preference' : '篇幅上限'}</Label>
            {effectivePageLimit === 'unlimited-cv' ? (
              <Chip color="lime" variant="caption" className="py-0">
                {isEn ? 'Free · Multi-page' : '多页免费开放'}
              </Chip>
            ) : null}
          </div>
          <SegmentedControl
            aria-label={isEn ? 'Target page limit' : '目标篇幅上限'}
            selectedKeys={[effectivePageLimit]}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0];
              if (first) {
                const nextLimit = String(first) as PreferredPageLimit;
                onChangeDocument(
                  {
                    ...doc,
                    updatedAt: new Date().toISOString(),
                    targetProfile: {
                      ...profile,
                      preferredPageLimit: nextLimit,
                    },
                    layout: {
                      ...doc.layout,
                      preferredPageLimit: nextLimit,
                      ...(nextLimit === 'unlimited-cv' ? { compactLevel: 0 } : {}),
                    },
                  },
                  { coalesce: false }
                );
              }
            }}
            className="grid w-full grid-cols-3 gap-1"
          >
            <SegmentedControlItem id="auto" className="w-full px-1.5">
              {isEn
                ? `Auto (${stageProfile.maxRecommendedPageFill > 130 ? '2p' : '1p'})`
                : `自动（${stageProfile.maxRecommendedPageFill > 130 ? '2 页' : '1 页'}）`}
            </SegmentedControlItem>
            <SegmentedControlItem id="1-page" className="w-full px-1.5">
              {isEn ? '1 page' : '1 页'}
            </SegmentedControlItem>
            <SegmentedControlItem id="2-page" className="w-full px-1.5">
              {isEn ? '2 pages' : '2 页'}
            </SegmentedControlItem>
            <SegmentedControlItem id="unlimited-cv" className="col-span-3 w-full px-2">
              {isEn
                ? 'Academic/Clinical CV (Unlimited · Free)'
                : '学术/临床长 CV（不限页·免费）'}
            </SegmentedControlItem>
          </SegmentedControl>
          {effectivePageLimit === 'unlimited-cv' ? (
            <p className="text-caption-2-regular text-text-secondary">
              {isEn
                ? 'Free unlimited-page CV mode is enabled — forced 1-page compression is turned off (no Pro paywall).'
                : '已开启学术/临床长 CV 不限页模式（免费开放，无付费墙），预览工具栏将关闭强制压至一页。'}
            </p>
          ) : null}
        </div>
      </div>

      {/* Strategy Focus Multi-Select */}
      <TagGroup
        label="侧重点"
        selectionMode="multiple"
        size="small"
        selectedKeys={new Set(profile.strategyFocus)}
        onSelectionChange={(keys) => {
          if (keys === 'all') return;
          patchProfile(
            {
              strategyFocus: Array.from(keys).map(String) as StrategyFocus[],
            },
            { coalesce: false }
          );
        }}
      >
        {STRATEGY_FOCUS_OPTIONS.map((opt) => (
          <Tag key={opt.id} id={opt.id} color="neutral">
            {opt.label}
          </Tag>
        ))}
      </TagGroup>
    </div>
  );
};
