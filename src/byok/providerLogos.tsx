import React from 'react';
import { cx } from '@/utils/cx';

export { BYOK_PROTOCOL_METADATA } from './byokClient';

const INLINE_LOGOS: Readonly<Record<string, string>> = {
  openai: 'M22.28 9.82a6 6 0 0 0-.51-4.91 6.05 6.05 0 0 0-6.51-2.9A6.06 6.06 0 0 0 4.98 4.18a6 6 0 0 0-4 2.9 6.05 6.05 0 0 0 .75 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.51 2.9A6 6 0 0 0 13.26 24a6.06 6.06 0 0 0 5.77-4.21 6 6 0 0 0 4-2.9 6.06 6.06 0 0 0-.75-7.07ZM13.26 22.43a4.48 4.48 0 0 1-2.88-1.04l4.92-2.84a.8.8 0 0 0 .39-.68v-6.74l2.06 1.22v5.59a4.5 4.5 0 0 1-4.49 4.49ZM3.6 18.3a4.47 4.47 0 0 1-.54-3.01l4.93 2.84a.77.77 0 0 0 .78 0l5.84-3.37-.02 2.37-4.83 2.79A4.5 4.5 0 0 1 3.6 18.3ZM2.34 7.9a4.5 4.5 0 0 1 2.36-1.98v5.67a.8.8 0 0 0 .39.68l5.84 3.37-2.06 1.17-4.83-2.79A4.5 4.5 0 0 1 2.34 7.9Zm16.6 3.85L13.1 8.38l2.06-1.18 4.83 2.79a4.5 4.5 0 0 1-.41 8.1v-5.67a.8.8 0 0 0-.4-.68Zm1.84-2.52-4.92-2.84a.78.78 0 0 0-.79 0L9.23 9.76l.03-2.4 4.83-2.79a4.5 4.5 0 0 1 6.69 4.66ZM7.97 12.92 5.91 11.7V6.08a4.5 4.5 0 0 1 7.37-3.46L8.35 5.46a.8.8 0 0 0-.38.68Zm1.1-1.99 2.6-1.5 2.61 1.5v3l-2.6 1.5-2.61-1.5Z',
  anthropic: 'M1 20 7.2 4h3.9l6.2 16h-3.7l-1.4-3.8H6.1L4.7 20Zm6.1-6.8h4.1L9.2 7.5ZM14.5 4h3.7L24 20h-3.7Z',
  gemini: 'M12 0c.94 6.8 5.2 11.06 12 12-6.8.94-11.06 5.2-12 12C11.06 17.2 6.8 12.94 0 12 6.8 11.06 11.06 6.8 12 0Z',
};

export type ProviderLogoId =
  | 'deepseek'
  | 'qwen'
  | 'moonshot'
  | 'zhipu'
  | 'minimax'
  | 'siliconflow'
  | 'openai'
  | 'openai-responses'
  | 'anthropic'
  | 'gemini'
  | 'openai-gateway'
  | 'ollama';

const PROVIDER_ICON_FILES: Partial<Record<ProviderLogoId, string>> = {
  deepseek: 'deepseek.svg',
  qwen: 'qwen.svg',
  moonshot: 'moonshot.svg',
  zhipu: 'zhipu.svg',
  minimax: 'minimax.svg',
  siliconflow: 'siliconflow.svg',
  'openai-gateway': 'openai-gateway.svg',
  ollama: 'ollama.svg',
};

/**
 * Renders genuine official vendor SVG logos downloaded from dashboardicons / lobehub static SVG packs.
 * OpenAI-compatible gateway uses the official OpenAI logo as requested.
 */
export const ProviderLogo: React.FC<{ providerId: string; className?: string }> = ({
  providerId,
  className = 'size-4 shrink-0',
}) => {
  const inlineId = providerId === 'openai-responses' ? 'openai' : providerId;
  if (Object.hasOwn(INLINE_LOGOS, inlineId)) {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className={cx('text-foreground-icon-primary', className)}>
        <path fill="currentColor" d={INLINE_LOGOS[inlineId]} />
      </svg>
    );
  }
  const fileName =
    (Object.hasOwn(PROVIDER_ICON_FILES, providerId) && PROVIDER_ICON_FILES[providerId as ProviderLogoId]) || 'openai-gateway.svg';
  const baseUrl = (import.meta.env?.BASE_URL || './').replace(/\/?$/, '/');

  return (
    <img
      src={`${baseUrl}icons/providers/${fileName}`}
      alt=""
      aria-hidden="true"
      className={cx('rounded-[3px] object-contain', className)}
      loading="eager"
      decoding="async"
    />
  );
};
