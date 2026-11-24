import { useCallback, useId, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';

export const REORDER_MIME = 'application/x-jianjiang-reorder';

/**
 * Pure immutable array reorder helper.
 * Returns a shallow copy unchanged when indices are equal, non-integer, or out of bounds.
 */
export function reorderArray<T>(
  list: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  const len = list.length;
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    fromIndex >= len ||
    toIndex < 0 ||
    toIndex >= len ||
    fromIndex === toIndex
  ) {
    return list.slice();
  }

  const next = list.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Pure helper to shift an item up (-1) or down (+1) by one slot.
 */
export function moveArrayItem<T>(
  list: readonly T[],
  index: number,
  direction: -1 | 1
): T[] {
  return reorderArray(list, index, index + direction);
}

export interface DragReorderItemProps {
  draggable: true;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragEnter: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

export interface UseDragReorderResult {
  dragIndex: number | null;
  overIndex: number | null;
  getItemDragProps: (index: number) => DragReorderItemProps;
}

/**
 * Zero-dependency HTML5 drag-and-drop + keyboard (Alt+ArrowUp / Alt+ArrowDown) list reorder hook.
 * Guarantees no-op drops on the same index never call `onReorder` (protecting Undo history & autosave).
 */
export function useDragReorder<T>(
  items: readonly T[],
  onReorder: (next: T[]) => void
): UseDragReorderResult {
  const instanceId = useId();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const dragIndexRef = useRef<number | null>(null);

  const resetDragState = useCallback(() => {
    dragIndexRef.current = null;
    setDragIndex(null);
    setOverIndex(null);
  }, []);

  // Only treat an event as a reorder drag when this list owns it or the custom MIME is present.
  const isOwnReorderDrag = useCallback((event: DragEvent<HTMLElement>): boolean => {
    if (dragIndexRef.current !== null) return true;
    const types = event.dataTransfer?.types;
    return Boolean(types && Array.from(types).includes(REORDER_MIME));
  }, []);

  const getItemDragProps = useCallback(
    (index: number): DragReorderItemProps => ({
      draggable: true,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        dragIndexRef.current = index;
        setDragIndex(index);
        setOverIndex(index);
        if (event.dataTransfer) {
          try {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData(
              REORDER_MIME,
              JSON.stringify({ instanceId, index })
            );
          } catch {
            // Some synthetic drag environments expose a read-only dataTransfer
          }
        }
      },
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!isOwnReorderDrag(event)) return;
        event.preventDefault();
        if (event.dataTransfer) {
          try {
            event.dataTransfer.dropEffect = 'move';
          } catch {
            // Ignore read-only dataTransfer in synthetic events
          }
        }
        setOverIndex((prev) => (prev === index ? prev : index));
      },
      onDragEnter: (event: DragEvent<HTMLElement>) => {
        if (!isOwnReorderDrag(event)) return;
        event.preventDefault();
        setOverIndex((prev) => (prev === index ? prev : index));
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!isOwnReorderDrag(event)) return;
        event.preventDefault();
        let from = dragIndexRef.current;
        if (from === null && event.dataTransfer) {
          try {
            const raw = event.dataTransfer.getData(REORDER_MIME);
            if (raw) {
              const parsed = JSON.parse(raw) as {
                instanceId?: unknown;
                index?: unknown;
              };
              if (
                parsed &&
                parsed.instanceId === instanceId &&
                typeof parsed.index === 'number' &&
                Number.isInteger(parsed.index)
              ) {
                from = parsed.index;
              }
            }
          } catch {
            // Ignore malformed or unreadable dataTransfer payload
          }
        }

        resetDragState();

        if (
          from === null ||
          from === index ||
          from < 0 ||
          from >= items.length ||
          index < 0 ||
          index >= items.length
        ) {
          return;
        }

        onReorder(reorderArray(items, from, index));
      },
      onDragEnd: () => {
        resetDragState();
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (!event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'ArrowUp') {
          if (index <= 0 || index >= items.length) return;
          event.preventDefault();
          onReorder(moveArrayItem(items, index, -1));
        } else if (event.key === 'ArrowDown') {
          if (index < 0 || index >= items.length - 1) return;
          event.preventDefault();
          onReorder(moveArrayItem(items, index, 1));
        }
      },
    }),
    [instanceId, isOwnReorderDrag, items, onReorder, resetDragState]
  );

  return {
    dragIndex,
    overIndex,
    getItemDragProps,
  };
}
