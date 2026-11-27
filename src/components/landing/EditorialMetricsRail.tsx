import React from 'react';
import { type LandingCopy } from './landingCopy';
import { EditorialReveal, RegistrationCross } from './primitives/EditorialPrimitives';

export interface EditorialMetricsRailProps {
  copy: LandingCopy;
}

export const EditorialMetricsRail: React.FC<EditorialMetricsRailProps> = ({ copy }) => (
  <section
    aria-label={copy.metricsRailAriaLabel}
    data-testid="landing-metrics-rail"
    className="relative border-y border-separator-border bg-background-primary-default/70"
  >
    <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      {/* Architectural registration crosses at outer hairline corners */}
      <RegistrationCross className="absolute start-4 -top-[5.5px] hidden sm:start-6 lg:start-8 lg:block" />
      <RegistrationCross className="absolute end-4 -top-[5.5px] hidden sm:end-6 lg:end-8 lg:block" />
      <RegistrationCross className="absolute start-4 -bottom-[5.5px] hidden sm:start-6 lg:start-8 lg:block" />
      <RegistrationCross className="absolute end-4 -bottom-[5.5px] hidden sm:end-6 lg:end-8 lg:block" />

      <EditorialReveal yOffset={10}>
        <dl className="grid grid-cols-1 divide-y divide-separator-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x lg:border-x lg:border-separator-border">
          {copy.metricsItems.map((metric, idx) => (
            <div
              key={metric.value + metric.label}
              className="group relative flex flex-col px-5 py-7 transition-colors duration-200 hover:bg-background-secondary-default/55 sm:px-6 lg:py-8"
            >
              <dt className="text-body-semibold text-text-primary">{metric.label}</dt>
              <dd className="order-first mb-auto flex items-baseline justify-between gap-2 pb-2">
                <span className="font-mono text-display-4-semibold tracking-[-0.03em] text-text-primary tabular-nums sm:text-display-3-semibold">
                  {metric.value}
                </span>
                <span
                  aria-hidden="true"
                  className="font-mono text-caption-2-medium text-text-secondary tabular-nums"
                >
                  0{idx + 1}
                </span>
              </dd>
              <dd className="mt-1 text-caption-1-regular leading-relaxed text-text-secondary">
                {metric.detail}
              </dd>
            </div>
          ))}
        </dl>
      </EditorialReveal>
    </div>
  </section>
);
