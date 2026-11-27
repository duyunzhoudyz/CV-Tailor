import React from 'react';
import { RiCalendarLine } from '@remixicon/react';
import { Label } from '@/components/base/input/label';
import { HintText } from '@/components/base/input/hint-text';
import { Select, SelectItem } from '@/components/base/select/select';
import { Switch } from '@/components/base/switch/switch';
import { cx } from '@/utils/cx';
import { normalizeDateToken, parseDateToMonthIndex } from '@/core/resumeSchema';

export interface MonthRangeFieldProps {
  label?: React.ReactNode;
  startDate: string;
  endDate: string;
  onChange: (nextStart: string, nextEnd: string) => void;
  presentLabel?: string;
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
  label = '起止年月',
  startDate,
  endDate,
  onChange,
  presentLabel = '至今',
  className,
}) => {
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
        <Label>{label}</Label>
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
          <span className="text-caption-1-medium text-text-tertiary">开始</span>
          <Select
            aria-label="开始年份"
            size="sm"
            triggerClassName="h-8"
            placeholder="年份"
            selectedKey={start.year || null}
            onSelectionChange={(k) => updateStart(String(k), start.month || '01')}
          >
            {YEARS.map((y) => (
              <SelectItem key={y} id={y}>
                {y} 年
              </SelectItem>
            ))}
          </Select>
          <Select
            aria-label="开始月份"
            size="sm"
            triggerClassName="h-8"
            placeholder="月份"
            selectedKey={start.month || null}
            onSelectionChange={(k) => updateStart(start.year || String(CURRENT_YEAR), String(k))}
          >
            {MONTHS.map((m) => (
              <SelectItem key={m} id={m}>
                {m} 月
              </SelectItem>
            ))}
          </Select>
        </div>

        <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-1.5">
          <span className="text-caption-1-medium text-text-tertiary">结束</span>
          {isPresent ? (
            <div
              aria-label={`结束时间：${presentLabel}（由右上角开关控制）`}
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
                aria-label="结束年份"
                size="sm"
                triggerClassName="h-8"
                placeholder="年份"
                selectedKey={end.year || null}
                onSelectionChange={(k) => updateEnd(String(k), end.month || '06')}
              >
                {YEARS.map((y) => (
                  <SelectItem key={y} id={y}>
                    {y} 年
                  </SelectItem>
                ))}
              </Select>
              <Select
                aria-label="结束月份"
                size="sm"
                triggerClassName="h-8"
                placeholder="月份"
                selectedKey={end.month || null}
                onSelectionChange={(k) => updateEnd(end.year || String(CURRENT_YEAR), String(k))}
              >
                {MONTHS.map((m) => (
                  <SelectItem key={m} id={m}>
                    {m} 月
                  </SelectItem>
                ))}
              </Select>
            </div>
          )}
        </div>
      </div>

      {isInverted ? (
        <HintText isInvalid>开始时间晚于结束时间（{startDate} &gt; {endDate}），请核对。</HintText>
      ) : null}
    </div>
  );
};
