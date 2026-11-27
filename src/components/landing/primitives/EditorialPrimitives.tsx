import React, { type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cx } from '@/utils/cx';

/**
 * Architectural & motion primitives adapted from 21st.dev `my/bento-grid` (id: 47373)
 * and Emil Kowalski's design-engineering easing curves.
 */

export const EDITORIAL_EASE_OUT = [0.23, 1, 0.32, 1] as const;

export const EDITORIAL_SPRING_PILL = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.75,
};

/**
 * Restrained architectural `+` pressroom registration mark placed at grid intersections.
 */
export const RegistrationCross: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 11 11"
    fill="none"
    className={cx('pointer-events-none size-2.75 text-border-button-hover select-none', className)}
  >
    <path
      d="M5.5 0V11M0 5.5H11"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="square"
    />
  </svg>
);

export interface EditorialRevealProps {
  children: ReactNode;
  delay?: number;
  yOffset?: number;
  className?: string;
}

/**
 * Subtle viewport reveal that respects `prefers-reduced-motion` and keeps compositor-only
 * opacity + transform without ever scaling from 0.
 */
export const EditorialReveal: React.FC<EditorialRevealProps> = ({
  children,
  delay = 0,
  yOffset = 14,
  className,
}) => {
  const prefersReduced = useReducedMotion();
  const supportsIntersectionObserver = typeof IntersectionObserver !== 'undefined';

  if (prefersReduced || !supportsIntersectionObserver) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: yOffset }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.42, delay, ease: EDITORIAL_EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export interface EditorialSectionHeaderProps {
  indexLabel: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  align?: 'center' | 'start';
  className?: string;
}

export const EditorialSectionHeader: React.FC<EditorialSectionHeaderProps> = ({
  indexLabel,
  eyebrow,
  title,
  subtitle,
  align = 'center',
  className,
}) => (
  <div
    className={cx(
      align === 'center' ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl text-start',
      className,
    )}
  >
    <div
      className={cx(
        'inline-flex items-center gap-2 rounded-full border border-separator-border bg-background-primary-default px-3 py-1 shadow-2xs',
      )}
    >
      <span className="font-mono text-caption-2-semibold text-accent-600 tabular-nums">
        {indexLabel}
      </span>
      <span className="h-3 w-px bg-separator-border" aria-hidden="true" />
      <span className="text-caption-1-semibold text-text-secondary">{eyebrow}</span>
    </div>
    <h2 className="mt-4 text-title-1-semibold tracking-[-0.025em] text-text-primary [text-wrap:balance] sm:text-display-3-semibold">
      {title}
    </h2>
    <p
      className={cx(
        'mt-3.5 text-body-regular leading-relaxed text-text-secondary sm:text-headline-regular',
        align === 'center' ? 'mx-auto max-w-2xl' : 'max-w-xl',
      )}
    >
      {subtitle}
    </p>
  </div>
);
