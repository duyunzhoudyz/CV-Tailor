import type { CanonicalByokProtocol, StructuredLlmRequest } from './byokClient';

const OPENAI_REASONING = /^(?:o[134](?:\b|[-_])|gpt-5(?:\b|[-_]))/i;

export function buildModelPayload(
  protocol: CanonicalByokProtocol, model: string, req: StructuredLlmRequest, seed: number, stream: boolean,
): Record<string, unknown> {
  const maxTokens = req.maxTokens ?? 4096;
  const images = req.images ?? [];
  const system = req.systemPrompt;
  const user = req.userPrompt;
  const reasoning = OPENAI_REASONING.test(model) || /deepseek-reasoner/i.test(model);
  const systemMessages = system ? [{ role: 'system', content: system }] : [];
  const streamFlag = stream ? { stream: true } : {};
  const dataUrl = (image: (typeof images)[number]) => `data:${image.mimeType};base64,${image.base64}`;

  switch (protocol) {
    case 'openai-responses':
      return {
        model, store: false, ...streamFlag, max_output_tokens: Math.max(16, maxTokens),
        ...(system ? { instructions: system } : {}),
        input: images.length ? [{ role: 'user', content: [
          { type: 'input_text', text: user },
          ...images.map((image) => ({ type: 'input_image', image_url: dataUrl(image), detail: 'auto' })),
        ] }] : user,
        ...(!reasoning ? { temperature: 0, top_p: 1 } : {}),
        ...(req.jsonMode ? { text: { format: { type: 'json_object' } } } : {}),
      };
    case 'anthropic-messages':
      return {
        model, max_tokens: maxTokens, ...streamFlag, ...(system ? { system } : {}),
        messages: [{ role: 'user', content: images.length ? [
          { type: 'text', text: user },
          ...images.map(({ mimeType, base64 }) => ({
            type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 },
          })),
        ] : user }],
      };
    case 'ollama-chat':
      return {
        model, stream,
        messages: [...systemMessages, { role: 'user', content: user, ...(images.length ? { images: images.map((image) => image.base64) } : {}) }],
        ...(req.jsonMode ? { format: 'json' } : {}),
        options: { num_predict: maxTokens, temperature: 0, top_p: 1, seed },
      };
    case 'gemini-generate-content':
      return {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: 'user', parts: [
          { text: user },
          ...images.map(({ mimeType, base64 }) => ({ inlineData: { mimeType, data: base64 } })),
        ] }],
        generationConfig: {
          maxOutputTokens: maxTokens, temperature: 0, topP: 1,
          ...(req.jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      };
    case 'openai-chat-completions':
      return {
        model, ...streamFlag, [OPENAI_REASONING.test(model) ? 'max_completion_tokens' : 'max_tokens']: maxTokens,
        messages: [...systemMessages, { role: 'user', content: images.length ? [
          { type: 'text', text: user },
          ...images.map((image) => ({ type: 'image_url', image_url: { url: dataUrl(image) } })),
        ] : user }],
        ...(!reasoning ? { temperature: 0, top_p: 1, seed } : {}),
        ...(!reasoning && req.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      };
  }
}

interface TextPart { type?: string; text?: string; thought?: boolean }
interface TextMessage { content?: string; reasoning_content?: string; thinking?: string }

export interface ProviderReply {
  type?: string;
  model?: string;
  modelVersion?: string;
  output_text?: string;
  output?: Array<{ content?: TextPart[] }>;
  choices?: Array<{ delta?: TextMessage; message?: TextMessage }>;
  content?: TextPart[];
  message?: TextMessage & { model?: string };
  delta?: string | TextPart;
  response?: ProviderReply;
  candidates?: Array<{ content?: { parts?: TextPart[] } }>;
  error?: unknown;
  done?: boolean;
}

function partsText(parts?: TextPart[]): string {
  return Array.isArray(parts) ? parts.map((part) =>
    !part?.thought && (!part?.type || part.type === 'text' || part.type === 'output_text') && typeof part.text === 'string'
      ? part.text : '',
  ).join('') : '';
}

export function getModelReply(protocol: CanonicalByokProtocol, data: ProviderReply, event = '') {
  const type = data.type || event;
  const model = data.model || data.modelVersion || data.message?.model || data.response?.model;
  const failed = Boolean(data.error) || ['error', 'response.failed', 'response.incomplete'].includes(type);
  let text = '';
  let reasoning: string | undefined;
  let done = false;
  switch (protocol) {
    case 'openai-chat-completions': {
      const choice = data.choices?.[0];
      const message = choice?.delta ?? choice?.message;
      text = message?.content ?? '';
      reasoning = message?.reasoning_content;
      break;
    }
    case 'openai-responses': {
      done = type === 'response.completed';
      const response = done ? data.response ?? data : data;
      if (type === 'response.output_text.delta') text = typeof data.delta === 'string' ? data.delta : '';
      else text = response.output_text || response.output?.map((item) => partsText(item.content)).join('') || '';
      break;
    }
    case 'anthropic-messages':
      text = type === 'content_block_delta' && typeof data.delta === 'object' && data.delta?.type === 'text_delta'
        ? data.delta.text ?? '' : partsText(data.content);
      done = type === 'message_stop';
      break;
    case 'ollama-chat':
      text = data.message?.content ?? '';
      reasoning = data.message?.thinking;
      done = data.done === true;
      break;
    case 'gemini-generate-content':
      text = partsText(data.candidates?.[0]?.content?.parts);
      break;
  }
  return { text: typeof text === 'string' ? text : '', reasoning, model, done, failed };
}
