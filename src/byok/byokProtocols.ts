import type { CanonicalByokProtocol, StructuredLlmRequest } from './byokClient';

const OPENAI_REASONING = /^(?:o[134](?:\b|[-_])|gpt-5(?:\b|[-_]))/i;
const FIXED_SAMPLING = /(?:^|\/)(?:kimi-k2\.[56]|deepseek-r1|qwq)(?:$|[-_:])/i;

export function buildModelPayload(
  protocol: CanonicalByokProtocol, model: string, req: StructuredLlmRequest, seed: number, stream: boolean,
  officialDeepSeek = false,
): Record<string, unknown> {
  const maxTokens = req.maxTokens ?? 4096;
  const images = req.images ?? [];
  const system = req.systemPrompt;
  const user = req.userPrompt;
  const reasoning = OPENAI_REASONING.test(model) || /deepseek-reasoner/i.test(model);
  const omitSampling = reasoning || FIXED_SAMPLING.test(model);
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
        ...(!omitSampling ? { temperature: 0, top_p: 1 } : {}),
        ...(req.jsonMode ? { text: { format: { type: 'json_object' } } } : {}),
      };
    case 'anthropic-messages':
      return {
        model, max_tokens: maxTokens, ...streamFlag, ...(system ? { system } : {}),
        ...(req.disableThinking !== false ? { temperature: 0 } : {}),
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
        ...(!omitSampling ? { temperature: 0, top_p: 1, seed } : {}),
        ...(!reasoning && req.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        ...(officialDeepSeek && (model === 'deepseek-flash' || model === 'deepseek-v4-pro')
          ? { thinking: { type: req.disableThinking === false ? 'enabled' : 'disabled' } } : {}),
      };
  }
}

interface TextPart { type?: string; text?: string; thought?: boolean; stop_reason?: string; thinking?: string }
interface TextMessage { content?: string; reasoning_content?: string; thinking?: string; refusal?: string | null }

export interface ProviderReply {
  type?: string;
  model?: string;
  modelVersion?: string;
  output_text?: string;
  output?: Array<{ content?: TextPart[] }>;
  choices?: Array<{ delta?: TextMessage; message?: TextMessage; finish_reason?: string | null }>;
  content?: TextPart[];
  message?: TextMessage & { model?: string };
  delta?: string | TextPart;
  response?: ProviderReply;
  candidates?: Array<{ content?: { parts?: TextPart[] }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  status?: string;
  incomplete_details?: { reason?: string } | null;
  stop_reason?: string | null;
  error?: unknown;
  done?: boolean;
  done_reason?: string;
}

function partsText(parts?: TextPart[]): string {
  return Array.isArray(parts) ? parts.map((part) =>
    !part?.thought && (!part?.type || part.type === 'text' || part.type === 'output_text') && typeof part.text === 'string'
      ? part.text : '',
  ).join('') : '';
}

const GEMINI_BLOCKED = new Set([
  'SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII',
  'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT', 'IMAGE_RECITATION', 'MODEL_ARMOR',
]);

export function getModelReply(protocol: CanonicalByokProtocol, data: ProviderReply, event = '', streaming = false) {
  const type = data.type || event;
  const model = data.model || data.modelVersion || data.message?.model || data.response?.model;
  let text = '';
  let reasoning: string | undefined;
  let done = false;
  let incompleteReason: string | undefined;
  let blockedReason: string | undefined;
  switch (protocol) {
    case 'openai-chat-completions': {
      const choice = data.choices?.[0];
      const message = choice?.delta ?? choice?.message;
      text = message?.content ?? '';
      reasoning = message?.reasoning_content;
      const reason = choice?.finish_reason;
      done = reason === 'stop' || reason === 'tool_calls' || reason === 'function_call';
      if (reason === 'content_filter' || message?.refusal) blockedReason = reason === 'content_filter' ? reason : 'refusal';
      else if (reason && !done) incompleteReason = reason;
      break;
    }
    case 'openai-responses': {
      const response = streaming ? data.response ?? data : data;
      const status = response.status;
      done = streaming ? type === 'response.completed' : status === 'completed';
      if (type === 'response.incomplete' || status === 'incomplete' || response.incomplete_details) {
        const reason = response.incomplete_details?.reason ?? 'incomplete';
        if (reason === 'content_filter') blockedReason = reason;
        else incompleteReason = reason;
      } else if (type === 'response.failed' || type === 'response.cancelled' ||
          status === 'failed' || status === 'cancelled' || ((!streaming || done) && status && status !== 'completed')) {
        incompleteReason = status && status !== 'completed' ? status : type;
      }
      const output = response.output ?? [];
      if (type.startsWith('response.refusal.') || output.some((item) => item.content?.some((part) => part.type === 'refusal'))) {
        blockedReason = 'refusal';
      }
      if (type === 'response.output_text.delta') text = typeof data.delta === 'string' ? data.delta : '';
      else if (type === 'response.reasoning_summary_text.delta' && typeof data.delta === 'string') reasoning = data.delta;
      else if (done) text = response.output_text || output.map((item) => partsText(item.content)).join('');
      break;
    }
    case 'anthropic-messages': {
      const delta = typeof data.delta === 'object' ? data.delta : undefined;
      const reason = streaming && type === 'message_delta' ? delta?.stop_reason : data.stop_reason;
      const successful = reason === 'end_turn' || reason === 'stop_sequence' || reason === 'tool_use';
      if (reason === 'refusal') blockedReason = reason;
      else if (reason && !successful) incompleteReason = reason;
      text = delta?.type === 'text_delta' ? delta.text ?? '' : partsText(data.content);
      if (delta?.type === 'thinking_delta') reasoning = delta.thinking;
      done = streaming ? type === 'message_stop' : successful;
      break;
    }
    case 'ollama-chat':
      text = data.message?.content ?? '';
      reasoning = data.message?.thinking;
      done = data.done === true;
      if (data.done_reason === 'length' || data.done_reason === 'load' || data.done_reason === 'unload') incompleteReason = data.done_reason;
      if (!streaming && !done) incompleteReason ??= 'missing_done';
      break;
    case 'gemini-generate-content': {
      const candidate = data.candidates?.[0];
      const parts = candidate?.content?.parts;
      const block = data.promptFeedback?.blockReason;
      const finish = candidate?.finishReason;
      if (block && block !== 'BLOCK_REASON_UNSPECIFIED') blockedReason = block;
      if (finish && GEMINI_BLOCKED.has(finish)) blockedReason ??= finish;
      else if (finish && finish !== 'STOP' && finish !== 'FINISH_REASON_UNSPECIFIED') incompleteReason = finish;
      text = partsText(parts);
      if (Array.isArray(parts)) reasoning = parts.filter((part) => part?.thought).map((part) => part.text ?? '').join('') || undefined;
      done = finish === 'STOP';
      break;
    }
  }
  const failed = Boolean(data.error || data.response?.error || type === 'error' || incompleteReason || blockedReason);
  return { text: typeof text === 'string' ? text : '', reasoning, model, done: !failed && done, failed, incompleteReason, blockedReason };
}

/** Require each protocol's affirmative stop marker for a vision observation. */
export function hasVisionProbeStop(protocol: CanonicalByokProtocol, data: ProviderReply): boolean {
  switch (protocol) {
    case 'openai-chat-completions': return data.choices?.[0]?.finish_reason === 'stop';
    case 'openai-responses': return data.status === 'completed';
    case 'anthropic-messages': return data.stop_reason === 'end_turn';
    case 'ollama-chat': return data.done === true && data.done_reason === 'stop';
    case 'gemini-generate-content': return data.candidates?.[0]?.finishReason === 'STOP';
  }
}
