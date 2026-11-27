import React, { useMemo, useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { RiArrowRightSLine, RiCheckLine, RiCloseLine, RiMapPinLine } from '@remixicon/react';
import { Label } from '@/components/base/input/label';
import { Input } from '@/components/base/input/input';
import { Popover, PopoverTrigger } from '@/components/base/popover/popover';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { ChevronDownSmall } from '@/components/foundations/icons/chevrons';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';
import { CHINA_REGION_TREE, type RegionNode } from '@/core/chinaRegions';

export interface RegionCascaderFieldProps {
  label?: React.ReactNode;
  labelClassName?: string;
  placeholder?: string;
  value: string;
  onChange: (nextLocation: string) => void;
  allowClear?: boolean;
  className?: string;
}

function formatLocationPath(province: string, city?: string, district?: string): string {
  if (province === '远程与海外') {
    return district || city || '远程办公';
  }
  const cleanProv = province.replace(/(省|市|壮族自治区|维吾尔自治区|回族自治区|自治区|特别行政区)$/, '');
  const cleanCity = (city || '').replace(/市$/, '');
  const parts: string[] = [];
  if (cleanProv) parts.push(cleanProv);
  if (cleanCity && cleanCity !== cleanProv) parts.push(cleanCity);
  if (district) parts.push(district);
  return parts.join(' · ');
}

function findRegionMatch(rawValue: string): { province: string; city: string } | null {
  const clean = (rawValue || '').trim();
  if (!clean) return null;
  for (const prov of CHINA_REGION_TREE) {
    const shortProv = prov.label.replace(/(省|市|壮族自治区|维吾尔自治区|回族自治区|自治区|特别行政区)$/, '');
    if (clean.includes(shortProv) || clean.includes(prov.value)) {
      const matchedCity = (prov.children || []).find((c) => {
        const shortCity = c.label.replace(/市$/, '');
        return (
          clean.includes(shortCity) ||
          (c.children || []).some((d) => clean.includes(d.label) || clean.includes(d.value))
        );
      });
      return {
        province: prov.value,
        city: matchedCity?.value || prov.children?.[0]?.value || '',
      };
    }
    for (const city of prov.children || []) {
      const shortCity = city.label.replace(/市$/, '');
      if (shortCity.length >= 2 && clean.includes(shortCity)) {
        return { province: prov.value, city: city.value };
      }
    }
  }
  return null;
}
export const RegionCascaderField: React.FC<RegionCascaderFieldProps> = ({
  label = '所在地区',
  labelClassName,
  placeholder = '全国 / 省 / 市 / 区县',
  value,
  onChange,
  allowClear = true,
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [activeProvince, setActiveProvince] = useState<string>(CHINA_REGION_TREE[0].value);
  const [activeCity, setActiveCity] = useState<string>(
    CHINA_REGION_TREE[0].children?.[0]?.value || ''
  );
  const provFade = useScrollFade();
  const cityFade = useScrollFade();
  const distFade = useScrollFade();

  const provinceObj: RegionNode = useMemo(
    () => CHINA_REGION_TREE.find((p) => p.value === activeProvince) || CHINA_REGION_TREE[0],
    [activeProvince]
  );

  const cities = provinceObj.children || [];
  const cityObj: RegionNode | undefined = useMemo(
    () => cities.find((c) => c.value === activeCity) || cities[0],
    [cities, activeCity]
  );
  const districts = cityObj?.children || [];

  const handleSelectProvince = (prov: RegionNode) => {
    setActiveProvince(prov.value);
    const firstCity = prov.children?.[0]?.value || '';
    setActiveCity(firstCity);
    cityFade.reset();
    distFade.reset();
  };

  const commitLocation = (loc: string) => {
    onChange(loc.trim());
    setIsOpen(false);
  };

  return (
    <div className={cx('flex w-full flex-col gap-1', className)}>
      {label ? <Label className={labelClassName}>{label}</Label> : null}
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <PopoverTrigger
            isOpen={isOpen}
            onOpenChange={(open) => {
              if (open) {
                setCustomInput(value || '');
                const matched = findRegionMatch(value);
                if (matched) {
                  setActiveProvince(matched.province);
                  setActiveCity(matched.city);
                }
              }
              provFade.reset();
              cityFade.reset();
              distFade.reset();
              setIsOpen(open);
            }}
          >
            <AriaButton
              aria-label={typeof label === 'string' ? label : '选择所在地区'}
              className={cx(
                'flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-2lg px-2.5',
                'border border-border-button-default bg-background-primary-default text-body-2-medium text-text-primary shadow-xs',
                'transition-colors duration-150 hover:border-border-button-hover hover:bg-background-primary-hover',
                'outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2'
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <RiMapPinLine className="size-3.5 shrink-0 text-foreground-icon-tertiary" aria-hidden />
                <span className={cx('truncate text-start', !value && 'text-text-tertiary')}>
                  {value || placeholder}
                </span>
              </span>
              <ChevronDownSmall
                className={cx(
                  'size-4 shrink-0 text-text-secondary transition-transform duration-150',
                  isOpen && 'rotate-180'
                )}
              />
            </AriaButton>

            <Popover
              aria-label="全国省市区县级联选择"
              placement="bottom start"
              className="w-[520px] max-w-[calc(100vw-24px)] p-2"
              dialogClassName="gap-2 p-1"
            >
              {/* Freeform custom location input */}
              <div className="flex items-center gap-1.5">
                <div className="min-w-0 flex-1">
                  <Input
                    size="small"
                    aria-label="自定义所在地点"
                    value={customInput}
                    onChange={setCustomInput}
                    placeholder="自由输入任意城市/海外地点，回车确定"
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === 'Enter' && customInput.trim()) {
                        e.preventDefault();
                        commitLocation(customInput);
                      }
                    }}
                  />
                </div>
                <Button
                  variant="secondary"
                  size="small"
                  disabled={!customInput.trim()}
                  onClick={() => commitLocation(customInput)}
                >
                  确定
                </Button>
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => commitLocation('全国')}
                >
                  全国
                </Button>
              </div>

              {/* 3-Column Province -> City -> District Cascader */}
              <div className="grid grid-cols-3 divide-x divide-separator-border rounded-xl border border-separator-border bg-background-secondary-default/40">
                {/* Col 1: Provinces */}
                <div className="flex min-w-0 flex-col">
                  <div className="shrink-0 border-b border-separator-border/60 px-2.5 py-1.5 text-caption-1-semibold text-text-tertiary">
                    省 / 直辖市
                  </div>
                  <div className="relative min-h-0 flex-1">
                    <div
                      onScroll={provFade.onScroll}
                      className="flex max-h-[212px] flex-col gap-0.5 overflow-y-auto overscroll-contain p-1"
                    >
                      {CHINA_REGION_TREE.map((prov) => {
                        const active = prov.value === provinceObj.value;
                        return (
                          <Button
                            key={prov.value}
                            variant="ghost"
                            size="xs"
                            aria-pressed={active}
                            contentClassName="min-w-0 flex-1 shrink justify-between gap-1.5"
                            className={cx(
                              'h-7 w-full shrink-0 justify-between px-2',
                              active
                                ? 'bg-background-primary-default text-accent-600 shadow-2xs hover:bg-background-primary-default active:bg-background-primary-default'
                                : 'bg-transparent text-text-primary hover:bg-background-primary-default/75 hover:text-text-primary active:bg-background-secondary-active'
                            )}
                            onClick={() => handleSelectProvince(prov)}
                          >
                            <span className="truncate">{prov.label}</span>
                            <RiArrowRightSLine className="size-3.5 shrink-0 text-foreground-icon-tertiary" />
                          </Button>
                        );
                      })}
                    </div>
                    <ScrollFade
                      progress={provFade.progress}
                      surfaceClassName="from-background-secondary-default"
                    />
                  </div>
                </div>

                {/* Col 2: Cities */}
                <div className="flex min-w-0 flex-col">
                  <div className="shrink-0 border-b border-separator-border/60 px-2.5 py-1.5 text-caption-1-semibold text-text-tertiary">
                    市
                  </div>
                  <div className="relative min-h-0 flex-1">
                    <div
                      onScroll={cityFade.onScroll}
                      className="flex max-h-[212px] flex-col gap-0.5 overflow-y-auto overscroll-contain p-1"
                    >
                      {cities.map((city) => {
                        const active = city.value === cityObj?.value;
                        return (
                          <Button
                            key={city.value}
                            variant="ghost"
                            size="xs"
                            aria-pressed={active}
                            contentClassName="min-w-0 flex-1 shrink justify-between gap-1.5"
                            className={cx(
                              'h-7 w-full shrink-0 justify-between px-2',
                              active
                                ? 'bg-background-primary-default text-accent-600 shadow-2xs hover:bg-background-primary-default active:bg-background-primary-default'
                                : 'bg-transparent text-text-primary hover:bg-background-primary-default/75 hover:text-text-primary active:bg-background-secondary-active'
                            )}
                            onClick={() => {
                              setActiveCity(city.value);
                              distFade.reset();
                            }}
                          >
                            <span className="truncate">{city.label}</span>
                            <RiArrowRightSLine className="size-3.5 shrink-0 text-foreground-icon-tertiary" />
                          </Button>
                        );
                      })}
                    </div>
                    <ScrollFade
                      progress={cityFade.progress}
                      surfaceClassName="from-background-secondary-default"
                    />
                  </div>
                </div>

                {/* Col 3: Districts + "Entire City" shortcut */}
                <div className="flex min-w-0 flex-col">
                  <div className="shrink-0 border-b border-separator-border/60 px-2.5 py-1.5 text-caption-1-semibold text-text-tertiary">
                    区 / 县
                  </div>
                  <div className="relative min-h-0 flex-1">
                    <div
                      onScroll={distFade.onScroll}
                      className="flex max-h-[212px] flex-col gap-0.5 overflow-y-auto overscroll-contain p-1"
                    >
                      {cityObj ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          contentClassName="min-w-0 flex-1 shrink justify-between gap-1.5"
                          className="h-7 w-full shrink-0 justify-between bg-transparent px-2 text-accent-600 hover:bg-background-primary-default/80 active:bg-background-secondary-active"
                          onClick={() =>
                            commitLocation(formatLocationPath(provinceObj.value, cityObj.value))
                          }
                        >
                          <span className="truncate">仅选「{cityObj.label}」</span>
                          <RiCheckLine className="size-3.5 shrink-0" />
                        </Button>
                      ) : null}
                      {districts.map((dist) => {
                        const formatted = formatLocationPath(
                          provinceObj.value,
                          cityObj?.value,
                          dist.value
                        );
                        const isSelected = value === formatted;
                        return (
                          <Button
                            key={dist.value}
                            variant="ghost"
                            size="xs"
                            aria-pressed={isSelected}
                            contentClassName="min-w-0 flex-1 shrink justify-between gap-1.5"
                            className={cx(
                              'h-7 w-full shrink-0 justify-between px-2',
                              isSelected
                                ? 'bg-background-primary-default text-accent-600 shadow-2xs hover:bg-background-primary-default active:bg-background-primary-default'
                                : 'bg-transparent text-text-primary hover:bg-background-primary-default/75 hover:text-text-primary active:bg-background-secondary-active'
                            )}
                            onClick={() => commitLocation(formatted)}
                          >
                            <span className="truncate">{dist.label}</span>
                            {isSelected ? (
                              <RiCheckLine className="size-3.5 shrink-0 text-accent-600" />
                            ) : null}
                          </Button>
                        );
                      })}
                    </div>
                    <ScrollFade
                      progress={distFade.progress}
                      surfaceClassName="from-background-secondary-default"
                    />
                  </div>
                </div>
              </div>
            </Popover>
          </PopoverTrigger>
        </div>

        {allowClear && value ? (
          <IconButton
            size="small"
            icon={RiCloseLine}
            aria-label="清空所在地区"
            onClick={() => onChange('')}
          />
        ) : null}
      </div>
    </div>
  );
};
