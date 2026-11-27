import React, { useId } from 'react';
import { cx } from '@/utils/cx';

/**
 * Adapted from 21st.dev `designali-in/grid-pattern` (id: 680).
 * Rebuilt exclusively on BoardUI semantic tokens (`separator-border` & `accent-500`)
 * with radial mask falloff for crisp light & dark architectural pressroom depth.
 */

export interface EditorialGridPatternProps {
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  strokeDasharray?: string;
  squares?: ReadonlyArray<readonly [number, number]>;
  className?: string;
}

export const EditorialGridPattern: React.FC<EditorialGridPatternProps> = ({
  width = 48,
  height = 48,
  x = -1,
  y = -1,
  strokeDasharray = '0',
  squares,
  className,
}) => {
  const patternId = useId();

  return (
    <svg
      aria-hidden="true"
      className={cx(
        'pointer-events-none absolute inset-0 h-full w-full stroke-separator-border/80 fill-accent-500/[0.045]',
        className,
      )}
    >
      <defs>
        <pattern
          id={patternId}
          width={width}
          height={height}
          patternUnits="userSpaceOnUse"
          x={x}
          y={y}
        >
          <path
            d={`M.5 ${height}V.5H${width}`}
            fill="none"
            strokeWidth={1}
            strokeDasharray={strokeDasharray}
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" strokeWidth={0} fill={`url(#${patternId})`} />
      {squares && squares.length > 0 ? (
        <svg x={x} y={y} className="overflow-visible">
          {squares.map(([sx, sy]) => (
            <rect
              key={`${sx}-${sy}`}
              strokeWidth={0}
              width={width - 1}
              height={height - 1}
              x={sx * width + 1}
              y={sy * height + 1}
            />
          ))}
        </svg>
      ) : null}
    </svg>
  );
};
