export interface JsonExtractionOptions {
  allowDeepSeekControlTokenStrip?: boolean;
  validate?: (value: Record<string, unknown>) => boolean;
}

const CONTROL_TOKENS = ['<|endoftext|>', '<|im_end|>', '<｜end▁of▁sentence｜>'];

function stripControlTokens(text: string, allowed: boolean): string | null {
  if (!CONTROL_TOKENS.some((token) => text.includes(token))) return text;
  let inString = false;
  let escaped = false;
  let start = 0;
  let cleaned = '';
  const boundary = (char: string | undefined) => char === undefined || /[\s{}\[\],:"`]/.test(char);

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === '<') {
      const token = CONTROL_TOKENS.find((candidate) => text.startsWith(candidate, i));
      if (!token) continue;
      const end = i + token.length;
      if (!allowed || (!boundary(text[i - 1]) && !boundary(text[end]))) return null;
      // Whitespace preserves token separation, so a marker inside a number or keyword cannot repair it.
      cleaned += `${text.slice(start, i)} `;
      start = end;
      i = end - 1;
    }
  }
  return cleaned + text.slice(start);
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text) as unknown; }
  catch { return undefined; }
}

/** Read one unambiguous JSON object, optionally selected by a schema check. */
export function extractBalancedJsonObject(
  rawText: string,
  options: JsonExtractionOptions = {},
): Record<string, unknown> | null {
  const text = stripControlTokens(rawText.trim(), options.allowDeepSeekControlTokenStrip === true);
  if (text === null) return null;
  const accepts = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (options.validate?.(value as Record<string, unknown>) ?? true);

  const direct = parseJson(text);
  if (direct !== undefined) return accepts(direct) ? direct : null;

  const fenced = /^```json[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(text.trim());
  const candidateText = fenced?.[1] ?? text;
  const closes: string[] = [];
  let start = 0;
  let inString = false;
  let escaped = false;
  let result: Record<string, unknown> | null = null;

  for (let i = 0; i < candidateText.length; i++) {
    const char = candidateText[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      if (!closes.length) start = i;
      closes.push(char === '{' ? '}' : ']');
    } else if ((char === '}' || char === ']') && closes.length) {
      if (closes.pop() !== char) return null;
      if (!closes.length && candidateText[start] === '{') {
        const value = parseJson(candidateText.slice(start, i + 1));
        if (!accepts(value)) continue;
        if (result) return null;
        result = value;
      }
    }
  }
  return closes.length || inString ? null : result;
}
