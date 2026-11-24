import React, { useMemo, useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { RiArrowRightSLine, RiCheckLine, RiCloseLine } from '@remixicon/react';
import { Label } from '@/components/base/input/label';
import { HintText } from '@/components/base/input/hint-text';
import { Popover, PopoverTrigger } from '@/components/base/popover/popover';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { ChevronDownSmall } from '@/components/foundations/icons/chevrons';
import { useDirection } from '@/components/foundations/direction/direction';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';
import type { CascaderOption } from '@/methodology/careerProfiles';

export interface CascaderFieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  placeholder?: string;
  options: CascaderOption[];
  /** Two-level path [parentValue, childValue] or single leaf value when mode='leaf' */
  value: [string, string] | string;
  mode?: 'pair' | 'leaf';
  onChange: (next: [string, string], labels: [string, string]) => void;
  allowClear?: boolean;
  className?: string;
  isRequired?: boolean;
}

/**
 * BoardUI-native two-level Cascader built on React Aria Button + Popover + BoardUI Button.
 * Uses a sibling IconButton for clearing so interactive controls are never nested inside <button>.
 */
export const CascaderField: React.FC<CascaderFieldProps> = ({
  label,
  hint,
  placeholder = '请选择',
  options,
  value,
  mode = 'pair',
  onChange,
  allowClear = false,
  className,
  isRequired,
}) => {
  const direction = useDirection();
  const [isOpen, setIsOpen] = useState(false);
  const parentFade = useScrollFade();
  const childFade = useScrollFade();

  const resolvedPair = useMemo<[string, string]>(() => {
    if (Array.isArray(value)) {
      return [value[0] || '', value[1] || ''];
    }
    for (const parent of options) {
      const child = parent.children?.find((c) => c.value === value || c.label === value);
      if (child) return [parent.value, child.value];
    }
    return ['', value || ''];
  }, [value, options]);

  const [activeParent, setActiveParent] = useState<string>(
    () => resolvedPair[0] || options[0]?.value || ''
  );

  const currentParentObj =
    options.find((o) => o.value === activeParent) || options[0];

  const displayText = useMemo(() => {
    if (mode === 'leaf') {
      const raw = Array.isArray(value) ? value[1] : value;
      return raw || '';
    }
    const p = options.find((o) => o.value === resolvedPair[0]);
    const c = p?.children?.find((ch) => ch.value === resolvedPair[1]);
    if (p && c) return `${p.label} / ${c.label}`;
    if (p) return p.label;
    return '';
  }, [mode, value, options, resolvedPair]);

  return (
    <div className={cx('flex w-full flex-col gap-1', className)}>
      {label ? <Label isRequired={isRequired}>{label}</Label> : null}
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <PopoverTrigger
            isOpen={isOpen}
            onOpenChange={(open) => {
              if (open && resolvedPair[0]) {
                setActiveParent(resolvedPair[0]);
              }
              parentFade.reset();
              childFade.reset();
              setIsOpen(open);
            }}
          >
            <AriaButton
              aria-label={typeof label === 'string' ? label : placeholder}
              className={cx(
                'flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-2lg px-2.5',
                'border border-border-button-default bg-background-primary-default text-body-2-medium text-text-primary shadow-xs',
                'transition-colors duration-150 hover:border-border-button-hover hover:bg-background-primary-hover',
                'outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2'
              )}
            >
              <span className={cx('truncate text-start', !displayText && 'text-text-tertiary')}>
                {displayText || placeholder}
              </span>
              <ChevronDownSmall
                className={cx(
                  'size-4 shrink-0 text-text-secondary transition-transform duration-150',
                  isOpen && 'rotate-180'
                )}
              />
            </AriaButton>

            <Popover
              aria-label={typeof label === 'string' ? label : '级联选择'}
              placement="bottom start"
              className="w-[420px] max-w-[calc(100vw-32px)] p-1.5"
              dialogClassName="p-1"
            >
              <div className="grid grid-cols-2 divide-x divide-separator-border">
                <div className="relative min-w-0">
                  <div
                    onScroll={parentFade.onScroll}
                    className="flex max-h-[260px] flex-col gap-0.5 overflow-y-auto overscroll-contain pe-1.5"
                  >
                    {options.map((parent) => {
                      const isActive = parent.value === currentParentObj?.value;
                      return (
                        <Button
                          key={parent.value}
                          variant="ghost"
                          size="small"
                          aria-pressed={isActive}
                          contentClassName="min-w-0 flex-1 shrink justify-between gap-1.5"
                          className={cx(
                            'w-full shrink-0 justify-between',
                            isActive
                              ? 'bg-background-secondary-hover text-accent-600 hover:bg-background-secondary-hover active:bg-background-secondary-active'
                              : 'bg-transparent text-text-primary hover:bg-background-secondary-default hover:text-text-primary active:bg-background-secondary-active'
                          )}
                          onClick={() => {
                            setActiveParent(parent.value);
                            childFade.reset();
                          }}
                        >
                          <span className="truncate">{parent.label}</span>
                          <RiArrowRightSLine
                            aria-hidden="true"
                            className={cx(
                              'size-4 shrink-0 text-foreground-icon-tertiary',
                              direction === 'rtl' && 'rotate-180'
                            )}
                          />
                        </Button>
                      );
                    })}
                  </div>
                  <ScrollFade
                    progress={parentFade.progress}
                    surfaceClassName="from-background-primary-default"
                  />
                </div>

                <div className="relative min-w-0">
                  <div
                    onScroll={childFade.onScroll}
                    className="flex max-h-[260px] flex-col gap-0.5 overflow-y-auto overscroll-contain ps-1.5"
                  >
                    {(currentParentObj?.children || []).map((child) => {
                      const isSelected =
                        resolvedPair[1] === child.value &&
                        (!resolvedPair[0] || resolvedPair[0] === currentParentObj?.value);
                      return (
                        <Button
                          key={child.value}
                          variant="ghost"
                          size="small"
                          aria-pressed={isSelected}
                          contentClassName="min-w-0 flex-1 shrink justify-between gap-1.5"
                          className={cx(
                            'w-full shrink-0 justify-between',
                            isSelected
                              ? 'bg-background-secondary-hover text-accent-600 hover:bg-background-secondary-hover active:bg-background-secondary-active'
                              : 'bg-transparent text-text-primary hover:bg-background-secondary-default hover:text-text-primary active:bg-background-secondary-active'
                          )}
                          onClick={() => {
                            onChange(
                              [currentParentObj.value, child.value],
                              [currentParentObj.label, child.label]
                            );
                            setIsOpen(false);
                          }}
                        >
                          <span className="truncate">{child.label}</span>
                          {isSelected ? (
                            <RiCheckLine className="size-4 shrink-0 text-accent-600" />
                          ) : null}
                        </Button>
                      );
                    })}
                  </div>
                  <ScrollFade
                    progress={childFade.progress}
                    surfaceClassName="from-background-primary-default"
                  />
                </div>
              </div>
            </Popover>
          </PopoverTrigger>
        </div>

        {allowClear && displayText ? (
          <IconButton
            size="small"
            icon={RiCloseLine}
            aria-label={`清空${typeof label === 'string' ? label : '选择'}`}
            onClick={() => onChange(['', ''], ['', ''])}
          />
        ) : null}
      </div>
      {hint ? <HintText>{hint}</HintText> : null}
    </div>
  );
};
