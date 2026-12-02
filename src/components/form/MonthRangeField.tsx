import React from 'react';
import { RiCalendarLine } from '@remixicon/react';
import { Label } from '@/components/base/input/label';
import { HintText } from '@/components/base/input/hint-text';
import { Select, SelectItem } from '@/components/base/select/select';
import { Switch } from '@/components/base/switch/switch';
import { cx } from '@/utils/cx';
import { normalizeDateToken, parseDateToMonthIndex } from '@/core/resumeSchema';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';

export interface MonthRangeFieldProps {
  label?: React.ReactNode;
  startDate: string;
  endDate: string;
  onChange: (nextStart: string, nextEnd: string) => void;
  presentLabel?: string;
  uiLanguage?: UiLocale;
  className?: string;
}

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 45 }, (_, i) => String(CURRENT_YEAR + 4 - i));
const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

function splitYm(raw: string): { year: string; month: string } {
  const norm = normalizeDateToken(raw);
  const m = norm.match(/^(\d{4})\.(\d{2})$/);
  if (m) return { year: m[1], month: m[2] };
  const y = norm.match(/^(\d{4})$/);
  if (y) return { year: y[1], month: '01' };
  return { year: '', month: '' };
}

/**
 * BoardUI Month-Range Picker built on Select (Year/Month) + Switch ("至今/在读").
 * Outputs canonical YYYY.MM tokens and flags inverted ranges immediately.
 */
export const MonthRangeField: React.FC<MonthRangeFieldProps> = ({
  label,
  startDate,
  endDate,
  onChange,
  presentLabel: customPresentLabel,
  uiLanguage,
  className,
}) => {
  const i18nLocale = useOptionalI18n()?.locale;
  const isEn = (uiLanguage ?? i18nLocale) === 'en-US';
  const presentLabel = isEn
    ? customPresentLabel === '在读' ? 'Currently enrolled' : customPresentLabel && customPresentLabel !== '至今' ? customPresentLabel : 'Present'
    : customPresentLabel ?? '至今';
  const year = isEn ? 'Year' : '年份';
  const month = isEn ? 'Month' : '月份';
  const isPresent = normalizeDateToken(endDate) === '至今';
  const start = splitYm(startDate);
  const end = isPresent ? { year: '', month: '' } : splitYm(endDate);

  const startIdx = parseDateToMonthIndex(startDate);
  const endIdx = parseDateToMonthIndex(endDate);
  const isInverted = startIdx !== null && endIdx !== null && startIdx > endIdx;

  const updateStart = (y: string, m: string) => {
    if (!y) {
      onChange('', endDate);
      return;
    }
    onChange(`${y}.${m || '01'}`, endDate);
  };

  const updateEnd = (y: string, m: string) => {
    if (!y) {
      onChange(startDate, '');
      return;
    }
    onChange(startDate, `${y}.${m || '06'}`);
  };

  return (
    <div className={cx('flex w-full flex-col gap-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <Label>{label ?? (isEn ? 'Date range' : '起止年月')}</Label>
        <Switch
          size="sm"
          isSelected={isPresent}
          onChange={(checked) => {
            onChange(startDate, checked ? '至今' : `${CURRENT_YEAR}.06`);
          }}
        >
          <span className="text-caption-1-medium text-text-secondary">{presentLabel}</span>
        </Switch>
      </div>

      <div className="grid grid-cols-1 gap-2">
        <div className="grid grid-cols-[44px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5">
          <span className="text-caption-1-medium text-text-tertiary">{isEn ? 'Start' : '开始'}</span>
          <Select
            aria-label={isEn ? 'Start year' : '开始年份'}
            size="sm"
            triggerClassName="h-8"
            placeholder={year}
            selectedKey={start.year || null}
            onSelectionChange={(k) => updateStart(String(k), start.month || '01')}
          >
            {YEARS.map((y) => (
              <SelectItem key={y} id={y}>
                {isEn ? y : `${y} 年`}
              </SelectItem>
            ))}
          </Select>
          <Select
            aria-label={isEn ? 'Start month' : '开始月份'}
            size="sm"
            triggerClassName="h-8"
            placeholder={month}
            selectedKey={start.month || null}
            onSelectionChange={(k) => updateStart(start.year || String(CURRENT_YEAR), String(k))}
          >
            {MONTHS.map((m) => (
              <SelectItem key={m} id={m}>
                {isEn ? m : `${m} 月`}
              </SelectItem>
            ))}
          </Select>
        </div>

        <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-1.5">
          <span className="text-caption-1-medium text-text-tertiary">{isEn ? 'End' : '结束'}</span>
          {isPresent ? (
            <div
              aria-label={isEn ? `End date: ${presentLabel} (set by the switch)` : `结束时间：${presentLabel}（由右上角开关控制）`}
              className="flex h-8 cursor-default items-center justify-center gap-1.5 rounded-2lg border border-dashed border-separator-border bg-background-secondary-default px-2 text-body-2-regular text-text-secondary select-none"
            >
              <RiCalendarLine
                className="size-3.5 shrink-0 text-foreground-icon-tertiary"
                aria-hidden
              />
              <span>{presentLabel}</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              <Select
                aria-label={isEn ? 'End year' : '结束年份'}
                size="sm"
                triggerClassName="h-8"
                placeholder={year}
                selectedKey={end.year || null}
                onSelectionChange={(k) => updateEnd(String(k), end.month || '06')}
              >
                {YEARS.map((y) => (
                  <SelectItem key={y} id={y}>
                    {isEn ? y : `${y} 年`}
                  </SelectItem>
                ))}
              </Select>
              <Select
                aria-label={isEn ? 'End month' : '结束月份'}
                size="sm"
                triggerClassName="h-8"
                placeholder={month}
                selectedKey={end.month || null}
                onSelectionChange={(k) => updateEnd(end.year || String(CURRENT_YEAR), String(k))}
              >
                {MONTHS.map((m) => (
                  <SelectItem key={m} id={m}>
                    {isEn ? m : `${m} 月`}
                  </SelectItem>
                ))}
              </Select>
            </div>
          )}
        </div>
      </div>

      {isInverted ? (
        <HintText isInvalid>
          {isEn
            ? `Start date is after the end date (${startDate} > ${endDate}).`
            : `开始时间晚于结束时间（${startDate} > ${endDate}），请核对。`}
        </HintText>
      ) : null}
    </div>
  );
};
