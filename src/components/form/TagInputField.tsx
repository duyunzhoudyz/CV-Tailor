import React, { useState } from 'react';
import { RiAddLine } from '@remixicon/react';
import { Label } from '@/components/base/input/label';
import { HintText } from '@/components/base/input/hint-text';
import { Input } from '@/components/base/input/input';
import { Button } from '@/components/base/buttons/button';
import { Tag, TagGroup } from '@/components/base/tag-group/tag-group';
import { cx } from '@/utils/cx';
import { useOptionalI18n } from '@/core/i18n';

export interface TagInputFieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  placeholder?: string;
  values: string[];
  onChange: (nextValues: string[]) => void;
  presets?: string[];
  className?: string;
}

/**
 * BoardUI TagInput built on Input + Button + TagGroup.
 * Eliminates the Enter-eating textarea bug for certifications and honors.
 */
export const TagInputField: React.FC<TagInputFieldProps> = ({
  label,
  hint,
  placeholder,
  values,
  onChange,
  presets = [],
  className,
}) => {
  const isEn = useOptionalI18n()?.locale === 'en-US';
  const [draft, setDraft] = useState('');

  const addValue = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    if (values.some((v) => v.toLowerCase() === cleaned.toLowerCase())) return;
    onChange([...values, cleaned]);
  };

  const commitDraft = () => {
    if (!draft.trim()) return;
    addValue(draft);
    setDraft('');
  };

  const remainingPresets = presets.filter(
    (p) => !values.some((v) => v.toLowerCase() === p.toLowerCase())
  );

  return (
    <div className={cx('flex w-full flex-col gap-1.5', className)}>
      {label ? <Label>{label}</Label> : null}
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <Input
            size="small"
            value={draft}
            onChange={setDraft}
            placeholder={placeholder ?? (isEn ? 'Type and press Enter…' : '输入内容后按回车或点击添加')}
            aria-label={typeof label === 'string' ? label : isEn ? 'Add an item' : '输入条目'}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitDraft();
              }
            }}
          />
        </div>
        <Button
          variant="secondary"
          size="small"
          leadingIcon={RiAddLine}
          onClick={commitDraft}
          disabled={!draft.trim()}
        >
          {isEn ? 'Add' : '添加'}
        </Button>
      </div>

      {values.length > 0 ? (
        <TagGroup
          aria-label={isEn ? (typeof label === 'string' ? `${label} list` : 'Items') : (typeof label === 'string' ? `${label}列表` : '条目列表')}
          size="small"
          items={values.map((v) => ({ id: v, name: v }))}
          onRemove={(keys) => {
            const removeSet = new Set(Array.from(keys).map(String));
            onChange(values.filter((v) => !removeSet.has(v)));
          }}
        >
          {(item) => (
            <Tag
              id={item.id}
              color="gray"
              className="border border-border-button-default bg-background-primary-default text-text-primary"
            >
              {item.name}
            </Tag>
          )}
        </TagGroup>
      ) : null}

      {remainingPresets.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-caption-1-medium text-text-tertiary">{isEn ? 'Suggestions:' : '常用快捷添加：'}</span>
          {remainingPresets.slice(0, 5).map((preset) => (
            <Button
              key={preset}
              variant="secondary"
              size="xs"
              leadingIcon={RiAddLine}
              onClick={() => addValue(preset)}
            >
              {preset}
            </Button>
          ))}
        </div>
      ) : null}

      {hint ? <HintText>{hint}</HintText> : null}
    </div>
  );
};
