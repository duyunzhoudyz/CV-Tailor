import React from 'react';

export type ProviderLogoId =
  | 'deepseek'
  | 'qwen'
  | 'moonshot'
  | 'zhipu'
  | 'minimax'
  | 'siliconflow'
  | 'openai-gateway'
  | 'ollama';

const PROVIDER_ICON_FILES: Record<ProviderLogoId, string> = {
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
  const fileName =
    PROVIDER_ICON_FILES[providerId as ProviderLogoId] || PROVIDER_ICON_FILES['openai-gateway'];
  const baseUrl = (import.meta.env?.BASE_URL || './').replace(/\/?$/, '/');

  return (
    <img
      src={`${baseUrl}icons/providers/${fileName}`}
      alt=""
      aria-hidden="true"
      className={`${className} rounded-[3px] object-contain`}
      loading="eager"
      decoding="async"
    />
  );
};
