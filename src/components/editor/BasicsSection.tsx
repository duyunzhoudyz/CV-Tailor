import React, { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { RiArrowDownSLine, RiArrowUpSLine, RiUser3Line } from '@remixicon/react';
import { AvatarShape, ResumeDocument } from '@/core/resumeSchema';
import { Input } from '@/components/base/input/input';
import { Textarea } from '@/components/base/textarea/textarea';
import { NumberField } from '@/components/base/number-field/number-field';
import { Select, SelectItem } from '@/components/base/select/select';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Label } from '@/components/base/input/label';
import { RegionCascaderField } from '@/components/form/RegionCascaderField';
import { AvatarUploadCard } from './AvatarUploadCard';

interface BasicsSectionProps {
  doc: ResumeDocument;
  avatarUrl?: string | null;
  onAvatarChange?: (nextUrl: string | null) => void;
  onChangeDocument: (next: ResumeDocument) => void;
}

const EmailSchema = z.string().email();
const GRAD_YEARS = [
  '2025 届应届本科',
  '2026 届应届本科',
  '2026 届应届硕士',
  '2027 届应届本科',
  '2027 届应届硕士',
  '2027 届应届博士',
  '2028 届在读实习',
  '2029 届在读实习',
];

function parseYearsNumber(raw: string): number {
  if (!raw.trim() || /(届|应届|实习|在读|20\d{2})/.test(raw)) return Number.NaN;
  const m = raw.match(/(\d+(?:\.\d+)?)/);
  return m ? Math.min(40, Math.max(0, Number(m[1]))) : Number.NaN;
}

export const BasicsSection: React.FC<BasicsSectionProps> = ({
  doc,
  avatarUrl,
  onAvatarChange,
  onChangeDocument,
}) => {
  const inferCampusMode = (d: ResumeDocument): boolean =>
    /(届|实习|应届|在读)/.test(d.basics.yearsOfExperience || '') ||
    d.targetProfile?.careerStage === 'campus-grad' ||
    d.targetProfile?.careerStage === 'campus-intern';

  const [expMode, setExpMode] = useState<'social' | 'campus'>(() =>
    inferCampusMode(doc) ? 'campus' : 'social'
  );
  const [avatarPanelExpanded, setAvatarPanelExpanded] = useState(false);

  // Only resync expMode when switching documents or changing careerStage,
  // preserving the user's explicit manual toggle on the SegmentedControl.
  useEffect(() => {
    setExpMode(inferCampusMode(doc) ? 'campus' : 'social');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, doc.targetProfile?.careerStage]);

  useEffect(() => {
    if (!avatarUrl) {
      setAvatarPanelExpanded(false);
    }
  }, [doc.id, avatarUrl]);

  const campusYearOptions = useMemo(() => {
    const cur = (doc.basics.yearsOfExperience || '').trim();
    if (cur && /(届|应届|实习|在读)/.test(cur) && !GRAD_YEARS.includes(cur)) {
      return [cur, ...GRAD_YEARS];
    }
    return GRAD_YEARS;
  }, [doc.basics.yearsOfExperience]);

  const patchBasics = (patch: Partial<ResumeDocument['basics']>) => {
    onChangeDocument({
      ...doc,
      updatedAt: new Date().toISOString(),
      basics: {
        ...doc.basics,
        ...patch,
      },
    });
  };

  const patchLayout = (patch: Partial<ResumeDocument['layout']>) => {
    onChangeDocument({
      ...doc,
      updatedAt: new Date().toISOString(),
      layout: {
        ...doc.layout,
        ...patch,
      },
    });
  };

  const emailInvalid =
    doc.basics.email.trim().length > 0 && !EmailSchema.safeParse(doc.basics.email.trim()).success;
  const phoneInvalid =
    doc.basics.phone.trim().length > 0 && doc.basics.phone.replace(/\D/g, '').length < 7;

  const summaryLength = doc.basics.summary.trim().length;
  const summaryHealth = useMemo(() => {
    if (summaryLength < 40) return { label: '偏短（建议 60–140 字）', color: 'orange' as const };
    if (summaryLength <= 155) return { label: '黄金阅读密度', color: 'lime' as const };
    return { label: '偏长（建议精简至 150 字内）', color: 'yellow' as const };
  }, [summaryLength]);

  const showFullAvatarCard = Boolean(avatarUrl) || avatarPanelExpanded;

  return (
    <div className="space-y-4">
      {showFullAvatarCard ? (
        <div className="space-y-1.5">
          {!avatarUrl ? (
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-caption-1-medium text-text-secondary">
                证件照设置（可选，外企 / 研发岗可省略）
              </span>
              <Button
                variant="ghost"
                size="xs"
                trailingIcon={RiArrowUpSLine}
                onClick={() => setAvatarPanelExpanded(false)}
              >
                收起
              </Button>
            </div>
          ) : null}
          <AvatarUploadCard
            docId={doc.id}
            avatarUrl={avatarUrl ?? null}
            showAvatar={doc.layout.showAvatar !== false}
            avatarShape={doc.layout.avatarShape || 'rounded'}
            onAvatarChange={(nextUrl) => {
              patchBasics({ hasAvatar: Boolean(nextUrl) });
              onAvatarChange?.(nextUrl);
            }}
            onShowAvatarChange={(show) => patchLayout({ showAvatar: show })}
            onAvatarShapeChange={(shape: AvatarShape) => patchLayout({ avatarShape: shape })}
          />
        </div>
      ) : (
        <Button
          variant="ghost"
          size="small"
          aria-expanded={false}
          contentClassName="min-w-0 flex-1 shrink justify-between gap-2"
          className="h-auto w-full justify-between rounded-2xl border border-dashed border-border-button-default bg-background-secondary-default/65 px-3 py-2.5 text-start text-text-secondary hover:border-border-button-hover hover:bg-background-secondary-hover hover:text-text-primary active:bg-background-secondary-hover"
          onClick={() => setAvatarPanelExpanded(true)}
        >
          <span className="flex min-w-0 items-center gap-2">
            <RiUser3Line className="size-4 shrink-0 text-foreground-icon-tertiary" aria-hidden />
            <span className="truncate text-body-2-medium text-text-primary">
              添加证件照（可选，外企/研发岗可省略）
            </span>
          </span>
          <RiArrowDownSLine className="size-4 shrink-0 text-foreground-icon-tertiary" aria-hidden />
        </Button>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="姓名"
          size="small"
          isRequired
          value={doc.basics.fullName}
          onChange={(val) => patchBasics({ fullName: val })}
          placeholder="真实姓名"
        />

        <Input
          label="职业头衔"
          size="small"
          value={doc.basics.headline}
          onChange={(val) => patchBasics({ headline: val })}
          placeholder="如：高级前端架构师"
        />

        <Input
          label="联系电话"
          size="small"
          type="tel"
          isRequired
          isInvalid={phoneInvalid}
          errorMessage="请输入有效联系电话"
          value={doc.basics.phone}
          onChange={(val) => patchBasics({ phone: val })}
          placeholder="138-0013-8000"
        />

        <Input
          label="电子邮箱"
          size="small"
          type="email"
          isRequired
          isInvalid={emailInvalid}
          errorMessage="邮箱格式无效"
          value={doc.basics.email}
          onChange={(val) => patchBasics({ email: val })}
          placeholder="name@example.com"
        />

        <RegionCascaderField
          label="所在地区"
          labelClassName="flex min-h-7 items-center"
          value={doc.basics.location}
          onChange={(loc) => patchBasics({ location: loc })}
        />

        {/* Social years NumberField vs Campus graduation year Select */}
        <div className="flex flex-col gap-1">
          <div className="flex min-h-7 items-center justify-between gap-2">
            <Label>年限 / 届别</Label>
            <SegmentedControl
              aria-label="切换社招年限或校招届别"
              selectedKeys={[expMode]}
              onSelectionChange={(keys) => {
                const first = Array.from(keys)[0];
                if (first === 'social' || first === 'campus') {
                  setExpMode(first);
                  patchBasics({
                    yearsOfExperience: first === 'campus' ? '2027 届应届本科' : '5 年经验',
                  });
                }
              }}
            >
              <SegmentedControlItem id="social" className="px-2 py-0.5 text-caption-1-medium">
                社招
              </SegmentedControlItem>
              <SegmentedControlItem id="campus" className="px-2 py-0.5 text-caption-1-medium">
                校招
              </SegmentedControlItem>
            </SegmentedControl>
          </div>

          {expMode === 'social' ? (
            <NumberField
              aria-label="工作年限（年）"
              size="small"
              placeholder="如 5"
              minValue={0}
              maxValue={40}
              step={0.5}
              value={parseYearsNumber(doc.basics.yearsOfExperience || '')}
              onChange={(num) => {
                if (Number.isNaN(num)) {
                  patchBasics({ yearsOfExperience: '' });
                } else {
                  const display = Number.isInteger(num) ? String(num) : num.toFixed(1);
                  patchBasics({ yearsOfExperience: `${display} 年经验` });
                }
              }}
            />
          ) : (
            <Select
              aria-label="校招届别"
              size="sm"
              triggerClassName="h-8"
              selectedKey={
                campusYearOptions.includes(doc.basics.yearsOfExperience || '')
                  ? doc.basics.yearsOfExperience
                  : campusYearOptions[0]
              }
              onSelectionChange={(k) => patchBasics({ yearsOfExperience: String(k) })}
            >
              {campusYearOptions.map((g) => (
                <SelectItem key={g} id={g}>
                  {g}
                </SelectItem>
              ))}
            </Select>
          )}
        </div>

        <Input
          label="GitHub"
          size="small"
          type="url"
          value={doc.basics.github || ''}
          onChange={(val) => patchBasics({ github: val })}
          placeholder="github.com/username"
        />

        <Input
          label="主页 / 作品集"
          size="small"
          type="url"
          value={doc.basics.website || ''}
          onChange={(val) => patchBasics({ website: val })}
          placeholder="https://portfolio.dev"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>个人优势</Label>
          <div className="flex items-center gap-1.5">
            <Chip color={summaryHealth.color} variant="caption">
              {summaryHealth.label}
            </Chip>
            <Chip color="soft" variant="caption" className="tabular-nums">
              {summaryLength} 字
            </Chip>
          </div>
        </div>
        <Textarea
          aria-label="个人优势与职业总结"
          rows={3}
          autoResize
          maxRows={6}
          value={doc.basics.summary}
          onChange={(val) => patchBasics({ summary: val })}
          placeholder="2–3 句概括年限、核心专长与代表性量化成果…"
        />
      </div>
    </div>
  );
};
