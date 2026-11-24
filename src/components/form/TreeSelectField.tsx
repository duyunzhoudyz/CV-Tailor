import React, { useMemo, useState } from 'react';
import {
  RiAddLine,
  RiCheckboxBlankLine,
  RiCheckboxFill,
  RiNodeTree,
} from '@remixicon/react';
import { Label } from '@/components/base/input/label';
import { HintText } from '@/components/base/input/hint-text';
import { Input } from '@/components/base/input/input';
import { Button } from '@/components/base/buttons/button';
import { Tag, TagGroup } from '@/components/base/tag-group/tag-group';
import { Popover, PopoverTrigger } from '@/components/base/popover/popover';
import { TreeView, TreeViewItem } from '@/components/base/tree-view/tree-view';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';
import type { TreeOption } from '@/methodology/careerProfiles';

export interface TreeSelectFieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  placeholder?: string;
  treeOptions: TreeOption[];
  values: string[];
  onChange: (nextValues: string[]) => void;
  quickSuggestions?: string[];
  className?: string;
}

/**
 * BoardUI TreeSelect + TagGroup + Custom Input.
 * Eliminates the legacy comma-eating bug while letting users pick standard ATS skills
 * from a hierarchical TreeView or add custom tags via Enter.
 */
export const TreeSelectField: React.FC<TreeSelectFieldProps> = ({
  label,
  hint,
  placeholder = '输入技能名按回车添加，或右侧从技能树勾选',
  treeOptions,
  values,
  onChange,
  quickSuggestions = [],
  className,
}) => {
  const [draft, setDraft] = useState('');
  const [treeOpen, setTreeOpen] = useState(false);
  const treeFade = useScrollFade();

  const selectedSet = useMemo(
    () => new Set(values.map((v) => v.trim().toLowerCase())),
    [values]
  );

  const addTags = (raw: string) => {
    const pieces = raw
      .split(/[,，、;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (pieces.length === 0) return;
    const merged = [...values];
    for (const p of pieces) {
      if (!merged.some((existing) => existing.toLowerCase() === p.toLowerCase())) {
        merged.push(p);
      }
    }
    onChange(merged);
  };

  const toggleItem = (itemLabel: string) => {
    const exists = values.some((v) => v.toLowerCase() === itemLabel.toLowerCase());
    if (exists) {
      onChange(values.filter((v) => v.toLowerCase() !== itemLabel.toLowerCase()));
    } else {
      onChange([...values, itemLabel]);
    }
  };

  const handleCommitDraft = () => {
    if (!draft.trim()) return;
    addTags(draft);
    setDraft('');
  };

  const unusedSuggestions = quickSuggestions.filter(
    (s) => !selectedSet.has(s.toLowerCase())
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
            placeholder={placeholder}
            aria-label={typeof label === 'string' ? label : '添加技能标签'}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCommitDraft();
              }
            }}
            onBlur={handleCommitDraft}
          />
        </div>
        <Button
          variant="secondary"
          size="small"
          leadingIcon={RiAddLine}
          onClick={handleCommitDraft}
          disabled={!draft.trim()}
        >
          添加
        </Button>
        <PopoverTrigger
          isOpen={treeOpen}
          onOpenChange={(open) => {
            setTreeOpen(open);
            if (!open) treeFade.reset();
          }}
        >
          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiNodeTree}
            aria-label="打开技能树选择器"
            className="shrink-0"
          >
            技能树
          </Button>
          <Popover
            aria-label="技能分类树选择器"
            placement="bottom end"
            className="w-[360px] max-w-[calc(100vw-32px)] p-2"
            dialogClassName="p-1"
          >
            <div className="mb-1 flex items-center justify-between px-1">
              <span className="text-body-2-medium text-text-primary">按领域分类勾选标准 ATS 技能</span>
              <span className="text-caption-1-medium text-text-tertiary">已选 {values.length} 项</span>
            </div>
            <div className="relative">
              <div
                onScroll={treeFade.onScroll}
                className="max-h-[280px] overflow-y-auto overscroll-contain"
              >
                <TreeView
                  aria-label="技能树"
                  size="sm"
                  selectionMode="none"
                  defaultExpandedKeys={[treeOptions[0]?.id || 'cat-frontend']}
                  className="rounded-xl border-0 p-1"
                >
                  {treeOptions.map((cat) => (
                    <TreeViewItem key={cat.id} id={cat.id} label={cat.label}>
                      {(cat.children || []).map((leaf) => {
                        const checked = selectedSet.has(leaf.label.toLowerCase());
                        return (
                          <TreeViewItem
                            key={leaf.id}
                            id={leaf.id}
                            label={leaf.label}
                            icon={null}
                            className={
                              checked
                                ? 'bg-status-blue-background/35 text-accent-600'
                                : undefined
                            }
                            trailingContent={
                              <span className="inline-flex items-center">
                                {checked ? (
                                  <RiCheckboxFill
                                    className="size-4 text-accent-600"
                                    aria-hidden
                                  />
                                ) : (
                                  <RiCheckboxBlankLine
                                    className="size-4 text-foreground-icon-tertiary"
                                    aria-hidden
                                  />
                                )}
                                <span className="sr-only">
                                  {checked ? '已选' : '未选'}
                                </span>
                              </span>
                            }
                            onAction={() => toggleItem(leaf.label)}
                          />
                        );
                      })}
                    </TreeViewItem>
                  ))}
                </TreeView>
              </div>
              <ScrollFade
                progress={treeFade.progress}
                surfaceClassName="from-background-primary-default"
              />
            </div>
          </Popover>
        </PopoverTrigger>
      </div>

      {values.length > 0 ? (
        <TagGroup
          aria-label={typeof label === 'string' ? `${label}已选列表` : '已选标签'}
          size="small"
          items={values.map((v) => ({ id: v, name: v }))}
          onRemove={(keys) => {
            const removeSet = new Set(Array.from(keys).map(String));
            onChange(values.filter((v) => !removeSet.has(v)));
          }}
        >
          {(item) => (
            <Tag id={item.id} color="blue">
              {item.name}
            </Tag>
          )}
        </TagGroup>
      ) : null}

      {unusedSuggestions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-caption-1-medium text-text-tertiary">缺失 JD 词快捷采纳：</span>
          {unusedSuggestions.slice(0, 5).map((kw) => (
            <Button
              key={kw}
              variant="secondary"
              size="xs"
              leadingIcon={RiAddLine}
              onClick={() => toggleItem(kw)}
            >
              {kw}
            </Button>
          ))}
        </div>
      ) : null}

      {hint ? <HintText>{hint}</HintText> : null}
    </div>
  );
};
