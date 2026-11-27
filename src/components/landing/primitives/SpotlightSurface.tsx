import React, { useEffect, useRef, type CSSProperties, type HTMLAttributes } from 'react';
import { cx } from '@/utils/cx';

/**
 * Adapted from 21st.dev `kevingirelli/spotlight` (id: 35180) and `my/bento-grid` (id: 47373).
 * Refactored to 100% BoardUI semantic tokens (`--color-accent-500`), zero React re-renders on
 * pointer move via rAF CSS custom properties, and `in oklab` color-mix to avoid Chromium's
 * low-chroma oklch hue shift.
 */

const RING_MASK = 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)';

const LIGHT_LAYER_CLASS = cx(
  'pointer-events-none absolute inset-0 rounded-[inherit] opacity-0',
  'transition-opacity duration-300 motion-reduce:transition-none',
  'group-focus-within/spotlight:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover/spotlight:opacity-100',
);

export interface SpotlightSurfaceProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'article' | 'section';
  /** Diameter radius of the radial light in px. Default 360. */
  size?: number;
  /** Semantic CSS variable color for the light. Defaults to BoardUI accent-500. */
  color?: string;
  /** Light up the 1px perimeter edge nearest the pointer. Default true. */
  ring?: boolean;
}

export const SpotlightSurface: React.FC<SpotlightSurfaceProps> = ({
  as: Tag = 'div',
  size = 360,
  color = 'var(--color-accent-500)',
  ring = true,
  className,
  children,
  onPointerMove,
  ...props
}) => {
  const frameRef = useRef<number>(0);

  useEffect(
    () => () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const circle = `${size}px circle at var(--spotlight-x, 50%) var(--spotlight-y, 50%)`;

  const ringStyle: CSSProperties = {
    background: `radial-gradient(${circle}, color-mix(in oklab, ${color} 42%, transparent), transparent 62%)`,
    mask: RING_MASK,
    maskComposite: 'exclude',
    WebkitMask: RING_MASK,
    WebkitMaskComposite: 'xor',
  };

  return (
    <Tag
      data-slot="spotlight"
      className={cx('group/spotlight relative isolate', className)}
      onPointerMove={(event: React.PointerEvent<HTMLElement>) => {
        onPointerMove?.(event);
        if (event.pointerType === 'touch') return;
        const target = event.currentTarget;
        const { clientX, clientY } = event;
        if (frameRef.current) cancelAnimationFrame(frameRef.current);
        frameRef.current = requestAnimationFrame(() => {
          const bounds = target.getBoundingClientRect();
          target.style.setProperty('--spotlight-x', `${clientX - bounds.left}px`);
          target.style.setProperty('--spotlight-y', `${clientY - bounds.top}px`);
        });
      }}
      {...props}
    >
      <span
        aria-hidden="true"
        data-slot="spotlight-light"
        className={cx(LIGHT_LAYER_CLASS, '-z-10')}
        style={{
          background: `radial-gradient(${circle}, color-mix(in oklab, ${color} 8%, transparent), transparent 70%)`,
        }}
      />
      {ring ? (
        <span
          aria-hidden="true"
          data-slot="spotlight-ring"
          className={cx(LIGHT_LAYER_CLASS, 'z-20 -inset-px p-px')}
          style={ringStyle}
        />
      ) : null}
      {children}
    </Tag>
  );
};
