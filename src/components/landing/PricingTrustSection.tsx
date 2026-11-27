import React, { useState } from 'react';
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiCheckLine,
  RiCodeSSlashLine,
  RiFileSearchLine,
  RiGitBranchLine,
  RiGithubLine,
  RiServerLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiVipCrownLine,
} from '@remixicon/react';
import { Accordion, AccordionItem } from '@/components/base/accordion/accordion';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { BRAND_REPO_URL } from '@/components/BrandMark';
import { ProviderLogo } from '@/byok/providerLogos';
import { type LandingCopy, VENDOR_PRESETS } from './landingCopy';

export interface PricingTrustSectionProps {
  copy: LandingCopy;
  freeActionLabel: string;
  proActionLabel: string;
  heroPrimaryLabel: string;
  onEnterStudio: () => void;
  onOpenAts: () => void;
}

export const PricingTrustSection: React.FC<PricingTrustSectionProps> = ({
  copy,
  freeActionLabel,
  proActionLabel,
  heroPrimaryLabel,
  onEnterStudio,
  onOpenAts,
}) => {
  const [showFullMatrix, setShowFullMatrix] = useState(false);

  return (
    <>
      {/* 4. Transparent Pricing Section (3-Tier Cards + Zero-Key vs BYOK Split + Optional Matrix) */}
      <section
        id="pricing"
        className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24"
      >
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 font-mono text-caption-1-semibold tracking-wider text-accent-600 uppercase">
            <span className="size-1.5 rounded-full bg-accent-600" aria-hidden="true" />
            {copy.pricingEyebrow}
          </span>
          <h2 className="mt-3 text-title-1-semibold tracking-tight text-text-primary [text-wrap:balance] sm:text-display-4-semibold">
            {copy.pricingTitle}
          </h2>
          <p className="mt-3 text-body-regular leading-relaxed text-text-secondary sm:text-headline-regular">
            {copy.pricingSubtitle}
          </p>
        </div>

        {/* 3 Clear SaaS Pricing Cards (Sans-serif tabular-nums, zero receipt-mono styling) */}
        <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Tier 1: Free Foundation (¥0) */}
          <div className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-title-3-semibold text-text-primary">{copy.pricingFreeTitle}</h3>
                <Chip color="lime" variant="caption">
                  {copy.pricingFreeBadge}
                </Chip>
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="text-display-3-semibold tracking-tight text-text-primary tabular-nums">
                  {copy.pricingFreePrice}
                </span>
                <span className="text-body-2-medium text-text-secondary">
                  {copy.pricingFreeUnit}
                </span>
              </div>
              <p className="mt-3 text-body-2-regular leading-relaxed text-text-secondary">
                {copy.pricingFreeDesc}
              </p>

              <ul className="mt-6 space-y-2.5 border-t border-separator-border pt-5">
                {copy.pricingFreePoints.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2 text-body-2-regular text-text-primary"
                  >
                    <RiCheckLine
                      className="mt-0.5 size-4 shrink-0 text-status-lime-text"
                      aria-hidden="true"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-7">
              <Button
                variant="secondary"
                size="medium"
                onClick={onEnterStudio}
                className="h-11 w-full"
              >
                {freeActionLabel}
              </Button>
            </div>
          </div>

          {/* Tier 2: Pro Monthly (¥8.8/月 · 约 ¥0.29/天) */}
          <div className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-title-3-semibold text-text-primary">
                  {copy.pricingMonthlyTitle}
                </h3>
                <Chip color="blue" variant="caption">
                  {copy.pricingMonthlyBadge}
                </Chip>
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="text-display-3-semibold tracking-tight text-text-primary tabular-nums">
                  {copy.pricingMonthlyPrice}
                </span>
                <span className="text-body-2-medium text-text-secondary">
                  {copy.pricingMonthlyUnit}
                </span>
              </div>
              <p className="mt-1.5 text-caption-1-medium text-accent-600">
                {copy.pricingMonthlySub}
              </p>
              <p className="mt-2.5 text-body-2-regular leading-relaxed text-text-secondary">
                {copy.pricingMonthlyDesc}
              </p>

              <ul className="mt-6 space-y-2.5 border-t border-separator-border pt-5">
                {copy.pricingMonthlyPoints.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2 text-body-2-regular text-text-primary"
                  >
                    <RiCheckLine
                      className="mt-0.5 size-4 shrink-0 text-accent-600"
                      aria-hidden="true"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-7">
              <Button
                variant="secondary"
                size="medium"
                trailingIcon={RiArrowRightLine}
                onClick={onEnterStudio}
                className="h-11 w-full"
              >
                {proActionLabel}
              </Button>
            </div>
          </div>

          {/* Tier 3: Pro Lifetime (¥28.8 永久买断 — Recommended Highlight) */}
          <div className="relative flex flex-col justify-between overflow-hidden rounded-3xl border-2 border-accent-600 bg-linear-to-b from-status-blue-background/40 via-background-primary-default to-background-primary-default p-6 shadow-md">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-1.5 text-title-3-semibold text-accent-600">
                  <RiVipCrownLine className="size-5 shrink-0" aria-hidden="true" />
                  <span>{copy.pricingLifetimeTitle}</span>
                </h3>
                <Chip color="orange" variant="caption">
                  {copy.pricingLifetimeBadge}
                </Chip>
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="text-display-3-semibold tracking-tight text-accent-600 tabular-nums">
                  {copy.pricingLifetimePrice}
                </span>
                <span className="text-body-2-medium text-text-secondary">
                  {copy.pricingLifetimeUnit}
                </span>
              </div>
              <p className="mt-1.5 text-caption-1-semibold text-accent-600">
                {copy.pricingLifetimeSub}
              </p>
              <p className="mt-2.5 text-body-2-regular leading-relaxed text-text-secondary">
                {copy.pricingLifetimeDesc}
              </p>

              <ul className="mt-6 space-y-2.5 border-t border-separator-border pt-5">
                {copy.pricingLifetimePoints.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2 text-body-2-medium text-text-primary"
                  >
                    <RiCheckLine
                      className="mt-0.5 size-4 shrink-0 text-accent-600"
                      aria-hidden="true"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-7">
              <Button
                variant="primary"
                size="medium"
                trailingIcon={RiArrowRightLine}
                onClick={onEnterStudio}
                className="h-11 w-full"
              >
                {proActionLabel}
              </Button>
            </div>
          </div>
        </div>

        {/* Crystal-Clear Split: Zero-Key Instant Pro Value vs Optional BYOK Enhancements */}
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-3xl border border-separator-border bg-background-secondary-default/70 p-5">
            <Chip color="lime" variant="caption">
              {copy.pricingZeroKeyTitle}
            </Chip>
            <ul className="mt-3.5 space-y-2">
              {copy.pricingZeroKeyItems.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-body-2-regular text-text-primary"
                >
                  <RiCheckLine
                    className="mt-0.5 size-4 shrink-0 text-status-lime-text"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-3xl border border-separator-border bg-background-secondary-default/50 p-5">
            <Chip color="blue" variant="caption">
              {copy.pricingByokTitle}
            </Chip>
            <ul className="mt-3.5 space-y-2">
              {copy.pricingByokItems.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-body-2-regular text-text-primary"
                >
                  <RiSparkling2Line
                    className="mt-0.5 size-4 shrink-0 text-accent-600"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Expandable Full Comparison Matrix */}
        <div className="mt-6">
          <Button
            variant="secondary"
            size="small"
            trailingIcon={showFullMatrix ? RiArrowUpSLine : RiArrowDownSLine}
            aria-expanded={showFullMatrix}
            onClick={() => setShowFullMatrix((prev) => !prev)}
          >
            {showFullMatrix ? copy.pricingTableToggleClose : copy.pricingTableToggleOpen}
          </Button>

          {showFullMatrix ? (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="pricing-comparison-caption"
              className="mt-4 overflow-x-auto rounded-3xl border border-border-table bg-background-primary-default shadow-card outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            >
              <table className="w-full min-w-[620px] border-collapse text-start">
                <caption id="pricing-comparison-caption" className="sr-only">
                  {copy.pricingCaption}
                </caption>
                <thead>
                  <tr className="border-b border-border-table bg-background-secondary-default">
                    <th
                      scope="col"
                      className="px-5 py-3.5 text-start text-body-2-semibold text-text-primary"
                    >
                      {copy.pricingColCapability}
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-3.5 text-start text-body-2-semibold text-text-primary"
                    >
                      {copy.pricingColFree}
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-3.5 text-start text-body-2-semibold text-accent-600"
                    >
                      {copy.pricingColPro}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {copy.pricingRows.map((row) => (
                    <tr
                      key={row.capability}
                      className="border-b border-border-table last:border-b-0"
                    >
                      <th
                        scope="row"
                        className="px-5 py-3.5 text-start text-body-2-medium text-text-primary"
                      >
                        {row.capability}
                      </th>
                      <td className="px-5 py-3.5 text-body-2-regular text-text-secondary">
                        {row.free}
                      </td>
                      <td className="px-5 py-3.5 text-body-2-medium text-text-primary">
                        {row.pro}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>

        {/* Honest MIT Open-Source Pledge */}
        <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-3xl border border-border-button-default bg-background-secondary-default/65 p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-status-lime-background text-status-lime-text">
              <RiGitBranchLine className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-body-semibold text-text-primary">{copy.mitPromiseTitle}</h3>
              <p className="mt-1 text-body-2-regular leading-relaxed text-text-secondary">
                {copy.mitPromiseBody}
              </p>
            </div>
          </div>
          <ButtonLink
            variant="secondary"
            size="small"
            leadingIcon={RiGithubLine}
            href={BRAND_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0"
          >
            GitHub · MIT
          </ButtonLink>
        </div>
      </section>

      {/* 5. Five Architectural Guardrails + Collapsible BYOK Developer Transparency */}
      <section
        id="privacy"
        className="scroll-mt-20 border-t border-separator-border bg-background-secondary-default/45"
      >
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 font-mono text-caption-1-semibold tracking-wider text-accent-600 uppercase">
              <span className="size-1.5 rounded-full bg-accent-600" aria-hidden="true" />
              {copy.guardrailsEyebrow}
            </span>
            <h2 className="mt-3 text-title-1-semibold tracking-tight text-text-primary [text-wrap:balance] sm:text-display-4-semibold">
              {copy.guardrailsTitle}
            </h2>
            <p className="mt-3 text-body-regular leading-relaxed text-text-secondary sm:text-headline-regular">
              {copy.guardrailsSubtitle}
            </p>
          </div>

          <ul className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {copy.guardrails.map((item) => (
              <li
                key={item.index}
                className="flex flex-col rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex size-8 items-center justify-center rounded-xl bg-background-secondary-default text-foreground-icon-primary">
                    <RiShieldCheckLine className="size-4" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-caption-1-semibold text-text-secondary tabular-nums">
                    {item.index}
                  </span>
                </div>
                <h3 className="mt-4 text-body-semibold text-text-primary">{item.title}</h3>
                <p className="mt-2 text-body-2-regular leading-relaxed text-text-secondary">
                  {item.body}
                </p>
              </li>
            ))}
          </ul>

          {/* Compact Collapsible BYOK & Edge Relay Developer Transparency Strip */}
          <div
            id="protocols"
            className="scroll-mt-20 mt-10 rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card sm:p-6"
          >
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <RiCodeSSlashLine className="size-4 text-accent-600" aria-hidden="true" />
                  <h3 className="text-headline-semibold text-text-primary">
                    {copy.devTransparencyTitle}
                  </h3>
                </div>
                <p className="mt-1 text-body-2-regular text-text-secondary">
                  {copy.devTransparencySubtitle}
                </p>
              </div>

              <ul className="flex flex-wrap gap-1.5">
                {VENDOR_PRESETS.map((vendor) => (
                  <li
                    key={vendor.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-separator-border bg-background-secondary-default px-2.5 py-1 text-caption-2-medium text-text-primary"
                  >
                    <ProviderLogo providerId={vendor.id} className="size-3.5 shrink-0" />
                    <span translate="no">{vendor.label}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-5">
              <Accordion variant="separated" allowsMultipleExpanded>
                <AccordionItem
                  id="byok-protocols"
                  icon={RiCodeSSlashLine}
                  title={copy.devAccordionByokTitle}
                  description={copy.devAccordionByokDesc}
                >
                  <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-5">
                    {copy.protocolsList.map((proto) => (
                      <li
                        key={proto.name}
                        className="flex flex-col justify-between rounded-2xl border border-separator-border bg-background-secondary-default/75 p-3.5"
                      >
                        <div>
                          <Chip color="neutral" variant="caption">
                            {proto.badge}
                          </Chip>
                          <div
                            translate="no"
                            className="mt-2 text-body-2-semibold text-text-primary"
                          >
                            {proto.name}
                          </div>
                          <code
                            dir="ltr"
                            className="mt-1 inline-block rounded-md bg-background-primary-default px-1.5 py-0.5 font-mono text-caption-2-medium text-accent-600"
                          >
                            {proto.endpoint}
                          </code>
                        </div>
                        <p className="mt-2.5 text-caption-2-regular text-text-secondary">
                          {proto.models}
                        </p>
                      </li>
                    ))}
                  </ul>
                </AccordionItem>

                <AccordionItem
                  id="proxy-security"
                  icon={RiServerLine}
                  title={copy.devAccordionProxyTitle}
                  description={copy.devAccordionProxyDesc}
                >
                  <p className="text-body-2-regular leading-relaxed text-text-secondary">
                    {copy.protocolsProxyBody}
                  </p>
                </AccordionItem>
              </Accordion>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Closing High-Contrast Pressroom CTA Band */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-border-button-default bg-background-secondary-default p-8 shadow-card md:flex-row md:items-center md:p-10">
          <div className="max-w-xl">
            <h2 className="text-title-1-semibold tracking-tight text-text-primary [text-wrap:balance]">
              {copy.closingTitle}
            </h2>
            <p className="mt-2 text-body-regular leading-relaxed text-text-secondary">
              {copy.closingSubtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="medium"
              trailingIcon={RiArrowRightLine}
              onClick={onEnterStudio}
              className="h-11 px-5"
            >
              {heroPrimaryLabel}
            </Button>
            <Button
              variant="secondary"
              size="medium"
              leadingIcon={RiFileSearchLine}
              onClick={onOpenAts}
              className="h-11 px-4"
            >
              {copy.heroSecondaryAts}
            </Button>
          </div>
        </div>
      </section>
    </>
  );
};
