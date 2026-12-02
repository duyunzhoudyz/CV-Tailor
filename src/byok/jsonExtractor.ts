export interface JsonExtractionOptions {
  allowDeepSeekControlTokenStrip?: boolean;
  validate?: (value: Record<string, unknown>) => boolean;
}

const CONTROL_TOKENS = ['<|endoftext|>', '<|im_end|>', '<｜end▁of▁sentence｜>'];

function stripThoughtBlocks(text: string): string {
  const tags = /<(\/?)(think|thought)>/gi;
  if (!/<\/?(?:think|thought)>/i.test(text)) return text;

  // Protocol tags at the start take precedence over broken prose quotes in reasoning.
  const opening = /\s*<(think|thought)>/iy;
  const closes = /"<\/(?:think|thought)>"|(?<=[{[:,]\s*)"(?:[^"\\\r\n]|\\[^\r\n])*"(?=\s*[:},\]])|<(\/?)(think|thought)>/gi;
  let bodyStart = 0;
  for (let match = opening.exec(text); match; match = opening.exec(text)) {
    closes.lastIndex = opening.lastIndex;
    let depth = 1;
    for (const tag = match[1].toLowerCase(); depth > 0;) {
      const close = closes.exec(text);
      if (!close) break;
      if (close[2]?.toLowerCase() === tag) depth += close[1] ? -1 : 1;
    }
    if (depth !== 0) break;
    bodyStart = opening.lastIndex = closes.lastIndex;
  }
  if (bodyStart === 0 && !/^(?:\{|```)/.test(text.trimStart())) {
    closes.lastIndex = 0;
    for (let tag = closes.exec(text); tag; tag = closes.exec(text)) {
      if (!tag[2]) continue;
      if (tag[1]) bodyStart = closes.lastIndex;
      break;
    }
  }
  text = text.slice(bodyStart);

  // Mask complete strings without shifting tag offsets. Broken quotes in reasoning can still precede a real close.
  const strings = /"(?:[^"\\\r\n]|\\[^\r\n])*(?:(")|\\?(?=[\r\n]|$))/g;
  const unquoted = text.replace(strings, (quoted, closed) => closed ? ' '.repeat(quoted.length) : quoted);
  type Removal = { start: number; end: number; orphanClose?: true };
  const removals: Removal[] = [];
  const openTags = new Map<string, Removal[]>();
  for (const match of unquoted.matchAll(tags)) {
    const start = match.index;
    const end = start + match[0].length;
    const tag = match[2].toLowerCase();
    const open = openTags.get(tag);
    if (match[1]) {
      const opening = open?.pop();
      if (opening) opening.end = end;
      else removals.push({ start, end, orphanClose: true });
    } else {
      const opening = { start, end };
      removals.push(opening);
      if (open) open.push(opening);
      else openTags.set(tag, [opening]);
    }
  }

  let start = 0;
  let cleaned = '';
  for (const removal of removals) {
    if (removal.start < start) continue;
    cleaned = removal.orphanClose ? '' : `${cleaned}${text.slice(start, removal.start)}\n`;
    start = removal.end;
  }
  return cleaned + text.slice(start);
}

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
      else if (char === '"' || char === '\n' || char === '\r') inString = false;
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
  const raw = rawText.trim();
  const allowControlTokenStrip = options.allowDeepSeekControlTokenStrip === true;
  const directText = stripControlTokens(raw, allowControlTokenStrip);
  const accepts = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (options.validate?.(value as Record<string, unknown>) ?? true);

  const direct = directText === null ? undefined : parseJson(directText);
  if (direct !== undefined) return accepts(direct) ? direct : null;

  const withoutThoughts = stripThoughtBlocks(raw).trim();
  const text = withoutThoughts === raw ? directText : stripControlTokens(withoutThoughts, allowControlTokenStrip);
  if (text === null) return null;
  if (text !== directText) {
    const stripped = parseJson(text);
    if (stripped !== undefined) return accepts(stripped) ? stripped : null;
  }

  const fences = /"(?:[^"\\\r\n]|\\[^\r\n])*(?:"|\\?(?=[\r\n]|$))|```(?:json\b)?[ \t]*(?:\r?\n)?((?:"(?:[^"\\\r\n]|\\[^\r\n])*"|[^"`]|`(?!``))*?)```/gi;
  let result: Record<string, unknown> | null = null;
  let malformed = false;
  const collect = (value: unknown): boolean => {
    if (!accepts(value)) return true;
    if (result) return false;
    result = value;
    return true;
  };
  const collectBare = (from: number, to: number): boolean => {
    const closes: string[] = [];
    let start = from;
    let inString = false;
    let escaped = false;
    for (let i = from; i < to; i++) {
      const char = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"' || (!closes.length && (char === '\n' || char === '\r'))) inString = false;
      } else if (char === '"') {
        inString = true;
      } else if (char === '{' || char === '[') {
        if (!closes.length) start = i;
        closes.push(char === '{' ? '}' : ']');
      } else if ((char === '}' || char === ']') && closes.length) {
        if (closes.pop() !== char) {
          malformed = true;
          closes.length = 0;
        } else if (!closes.length && text[start] === '{' && !collect(parseJson(text.slice(start, i + 1)))) {
          return false;
        }
      }
    }
    malformed ||= closes.length > 0 || inString;
    return true;
  };

  let offset = 0;
  let acceptedFence = false;
  for (const match of text.matchAll(fences)) {
    if (match[1] === undefined) continue;
    if (!collectBare(offset, match.index)) return null;
    const fenced = parseJson(match[1]);
    if (accepts(fenced)) {
      if (result) return null;
      result = fenced;
      acceptedFence = true;
    }
    offset = match.index + match[0].length;
  }
  // A complete fence can disambiguate malformed prose, not another accepted object.
  return collectBare(offset, text.length) && (!malformed || acceptedFence) ? result : null;
}
