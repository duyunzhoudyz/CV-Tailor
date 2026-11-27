import React, { useState } from 'react';
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowUpSLine,
  RiCheckLine,
  RiCodeSSlashLine,
  RiGitBranchLine,
  RiGithubLine,
  RiQuestionLine,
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
import {
  EditorialReveal,
  EditorialSectionHeader,
  RegistrationCross,
} from './primitives/EditorialPrimitives';
import { SpotlightSurface } from './primitives/SpotlightSurface';

export interface PricingTrustSectionProps {
  copy: LandingCopy;
  freeActionLabel: string;
  proActionLabel: string;
  onEnterStudio: () => void;
}

export const PricingTrustSection: React.FC<PricingTrustSectionProps> = ({
  copy,
  freeActionLabel,
  proActionLabel,
  onEnterStudio,
}) => {
  const [showFullMatrix, setShowFullMatrix] = useState(false);

  return (
    <>
      {/* 5. Transparent 3-Tier Conversion Pricing Matrix */}
      <section
        id="pricing"
        className="scroll-mt-20 mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28"
      >
        <EditorialReveal>
          <EditorialSectionHeader
            indexLabel="03"
            eyebrow={copy.pricingEyebrow}
            title={copy.pricingTitle}
            subtitle={copy.pricingSubtitle}
          />
        </EditorialReveal>

        {/* 3 Clear Editorial Pricing Cards */}
        <EditorialReveal delay={0.08} className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Tier 1: Free Open Source (¥0) */}
          <SpotlightSurface
            as="article"
            className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card sm:p-7"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-title-3-semibold text-text-primary">{copy.pricingFreeTitle}</h3>
                <Chip color="lime" variant="caption" className="rounded-full px-2.5">
                  {copy.pricingFreeBadge}
                </Chip>
              </div>

              <div className="mt-5 flex items-baseline gap-1.5">
                <span className="text-display-2-semibold tracking-[-0.03em] text-text-primary tabular-nums">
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
                    className="flex items-start gap-2.5 text-body-2-regular text-text-primary"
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

            <div className="mt-8">
              <Button
                variant="secondary"
                size="medium"
                onClick={onEnterStudio}
                className="h-11 w-full rounded-xl"
              >
                {freeActionLabel}
              </Button>
            </div>
          </SpotlightSurface>

          {/* Tier 2: Pro Monthly (¥8.8/月 · 约 ¥0.29/天 · 单次核销无自动续费) */}
          <SpotlightSurface
            as="article"
            className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card sm:p-7"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-title-3-semibold text-text-primary">
                  {copy.pricingMonthlyTitle}
                </h3>
                <Chip color="blue" variant="caption" className="rounded-full px-2.5">
                  {copy.pricingMonthlyBadge}
                </Chip>
              </div>

              <div className="mt-5 flex items-baseline gap-1.5">
                <span className="text-display-2-semibold tracking-[-0.03em] text-text-primary tabular-nums">
                  {copy.pricingMonthlyPrice}
                </span>
                <span className="text-body-2-medium text-text-secondary">
                  {copy.pricingMonthlyUnit}
                </span>
              </div>
              <p className="mt-1.5 text-caption-1-semibold text-status-blue-text">
                {copy.pricingMonthlySub}
              </p>

              <p className="mt-2.5 text-body-2-regular leading-relaxed text-text-secondary">
                {copy.pricingMonthlyDesc}
              </p>

              <ul className="mt-6 space-y-2.5 border-t border-separator-border pt-5">
                {copy.pricingMonthlyPoints.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2.5 text-body-2-regular text-text-primary"
                  >
                    <RiCheckLine
                      className="mt-0.5 size-4 shrink-0 text-status-blue-text"
                      aria-hidden="true"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-8">
              <Button
                variant="secondary"
                size="medium"
                trailingIcon={RiArrowRightLine}
                onClick={onEnterStudio}
                className="h-11 w-full rounded-xl"
              >
                {proActionLabel}
              </Button>
            </div>
          </SpotlightSurface>

          {/* Tier 3: Pro Lifetime (¥28.8 — Flagship Featured Card with Top Accent Luminous Bar) */}
          <SpotlightSurface
            as="article"
            className="relative flex flex-col justify-between overflow-hidden rounded-3xl border-2 border-accent-600 bg-background-primary-default p-6 shadow-lg sm:p-7"
          >
            {/* Top Accent Light Beam */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-linear-to-r from-accent-400 via-accent-600 to-accent-400"
            />
            <div
              aria-hidden="true"
              className="editorial-closing-glow pointer-events-none absolute inset-x-0 top-0 h-32"
            />

            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="inline-flex items-center gap-1.5 text-title-3-semibold text-text-primary">
                  <RiVipCrownLine
                    className="size-5 shrink-0 text-status-blue-text"
                    aria-hidden="true"
                  />
                  <span>{copy.pricingLifetimeTitle}</span>
                </h3>
                <Chip color="orange" variant="caption" className="rounded-full px-2.5">
                  {copy.pricingLifetimeBadge}
                </Chip>
              </div>

              <div className="mt-5 flex items-baseline gap-1.5">
                <span className="text-display-2-semibold tracking-[-0.03em] text-status-blue-text tabular-nums">
                  {copy.pricingLifetimePrice}
                </span>
                <span className="text-body-2-medium text-text-secondary">
                  {copy.pricingLifetimeUnit}
                </span>
              </div>
              <p className="mt-1.5 text-caption-1-semibold text-status-blue-text">
                {copy.pricingLifetimeSub}
              </p>

              <p className="mt-2.5 text-body-2-regular leading-relaxed text-text-secondary">
                {copy.pricingLifetimeDesc}
              </p>

              <ul className="mt-6 space-y-2.5 border-t border-separator-border pt-5">
                {copy.pricingLifetimePoints.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2.5 text-body-2-medium text-text-primary"
                  >
                    <RiCheckLine
                      className="mt-0.5 size-4 shrink-0 text-status-blue-text"
                      aria-hidden="true"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative mt-8">
              <Button
                variant="primary"
                size="medium"
                trailingIcon={RiArrowRightLine}
                onClick={onEnterStudio}
                className="h-11 w-full rounded-xl shadow-sm"
              >
                {proActionLabel}
              </Button>
            </div>
          </SpotlightSurface>
        </EditorialReveal>

        {/* Zero-Key vs BYOK Clear Entitlement Split */}
        <div className="mt-6 grid grid-cols-1 gap-px overflow-hidden rounded-3xl border border-separator-border bg-separator-border md:grid-cols-2">
          <div className="bg-background-primary-default p-6">
            <Chip color="lime" variant="caption" className="rounded-full px-2.5">
              {copy.pricingZeroKeyTitle}
            </Chip>
            <ul className="mt-4 space-y-2">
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

          <div className="bg-background-secondary-default/55 p-6">
            <Chip color="blue" variant="caption" className="rounded-full px-2.5">
              {copy.pricingByokTitle}
            </Chip>
            <ul className="mt-4 space-y-2">
              {copy.pricingByokItems.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-body-2-regular text-text-primary"
                >
                  <RiSparkling2Line
                    className="mt-0.5 size-4 shrink-0 text-status-blue-text"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Expandable Comparison Matrix & Honest MIT Pledge */}
        <div className="mt-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="secondary"
              size="small"
              trailingIcon={showFullMatrix ? RiArrowUpSLine : RiArrowDownSLine}
              aria-expanded={showFullMatrix}
              onClick={() => setShowFullMatrix((prev) => !prev)}
            >
              {showFullMatrix ? copy.pricingTableToggleClose : copy.pricingTableToggleOpen}
            </Button>
          </div>

          {showFullMatrix ? (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="pricing-comparison-caption"
              className="overflow-x-auto rounded-3xl border border-border-table bg-background-primary-default shadow-card outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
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
                      className="px-5 py-3.5 text-start text-body-2-semibold text-status-blue-text"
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

          <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-separator-border bg-background-secondary-default/65 p-5 sm:flex-row sm:items-center">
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
        </div>
      </section>

      {/* 6. Privacy & BYOK Architecture (3 Architectural Pillars + Interactive FAQ Accordion) */}
      <section
        id="privacy"
        className="scroll-mt-20 border-t border-separator-border bg-background-secondary-default/40"
      >
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <EditorialReveal>
            <EditorialSectionHeader
              indexLabel="04"
              eyebrow={copy.privacyEyebrow}
              title={copy.privacyTitle}
              subtitle={copy.privacySubtitle}
            />
          </EditorialReveal>

          {/* 3-Column Architectural Privacy & BYOK Pillars */}
          <EditorialReveal delay={0.08} className="relative mt-12">
            <RegistrationCross className="absolute -start-[5.5px] -top-[5.5px] z-30 hidden sm:block" />
            <RegistrationCross className="absolute -end-[5.5px] -top-[5.5px] z-30 hidden sm:block" />
            <RegistrationCross className="absolute -start-[5.5px] -bottom-[5.5px] z-30 hidden sm:block" />
            <RegistrationCross className="absolute -end-[5.5px] -bottom-[5.5px] z-30 hidden sm:block" />

            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-3xl border border-separator-border bg-separator-border shadow-sm md:grid-cols-3">
              {copy.privacyPillars.map((pillar) => (
                <SpotlightSurface
                  key={pillar.index}
                  as="article"
                  className="flex flex-col justify-between bg-background-primary-default p-6 sm:p-7"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-separator-border bg-background-secondary-default px-2.5 py-0.5 font-mono text-caption-2-semibold text-status-blue-text">
                        <RiShieldCheckLine className="size-3.5" aria-hidden="true" />
                        <span>{pillar.badge}</span>
                      </span>
                      <span className="font-mono text-caption-1-semibold text-text-secondary tabular-nums">
                        {pillar.index}
                      </span>
                    </div>
                    <h3 className="mt-5 text-title-3-semibold text-text-primary">{pillar.title}</h3>
                    <p className="mt-2.5 text-body-2-regular leading-relaxed text-text-secondary">
                      {pillar.body}
                    </p>
                  </div>
                </SpotlightSurface>
              ))}
            </div>
          </EditorialReveal>

          {/* Developer Protocol Transparency + Vendor Logo Strip */}
          <div
            id="protocols"
            className="scroll-mt-20 mt-8 rounded-3xl border border-separator-border bg-background-primary-default p-6 shadow-card"
          >
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <RiCodeSSlashLine className="size-4 text-status-blue-text" aria-hidden="true" />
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
                            className="mt-1 inline-block rounded-md bg-background-primary-default px-1.5 py-0.5 font-mono text-caption-2-medium text-status-blue-text"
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

          {/* Interactive FAQ Accordion (BoardUI Contained Tray) */}
          <div className="mx-auto mt-14 max-w-4xl" data-testid="landing-faq-section">
            <div className="text-center">
              <h3 className="text-title-2-semibold text-text-primary sm:text-title-1-semibold">
                {copy.faqTitle}
              </h3>
              <p className="mt-2 text-body-2-regular text-text-secondary">{copy.faqSubtitle}</p>
            </div>

            <div className="mt-6">
              <Accordion
                variant="contained"
                indicator="plus"
                defaultExpandedKeys={['faq-local-storage']}
              >
                {copy.faqItems.map((faq) => (
                  <AccordionItem
                    key={faq.id}
                    id={faq.id}
                    icon={RiQuestionLine}
                    title={faq.question}
                  >
                    <p className="text-body-2-regular leading-relaxed text-text-secondary">
                      {faq.answer}
                    </p>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          </div>
        </div>
      </section>
    </>
  );
};
