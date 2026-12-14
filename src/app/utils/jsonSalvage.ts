/** The most places a damaged text is tried at, from its end, before nothing is kept. */
const MAX_ATTEMPTS = 400;

interface CutPoint {
  /** Where the text is cut: everything before it is kept. */
  readonly at: number;
  /** What closes the containers still open there, innermost first. */
  readonly closers: string;
}

/**
 * The places where a JSON text can be cut and closed again: before each comma and after each
 * container that closes, outside strings. A text cut off halfway through a write (a crash, a full
 * disk) is read back up to the last whole value of every container.
 */
function cutPoints(text: string): CutPoint[] {
  const points: CutPoint[] = [];
  const open: string[] = [];
  let inString = false;
  let escaped = false;
  const closers = (): string => open.slice().reverse().map((bracket) => (bracket === '{' ? '}' : ']')).join('');
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{' || character === '[') open.push(character);
    else if (character === '}' || character === ']') {
      open.pop();
      if (open.length > 0) points.push({ at: i + 1, closers: closers() });
    } else if (character === ',' && open.length > 0) points.push({ at: i, closers: closers() });
  }
  return points;
}

/**
 * What can still be read of a JSON text that does not parse: the longest beginning of it that parses
 * once its open containers are closed, or null when none does. Values after the damage are lost; a
 * container's values before it are kept as they were written.
 */
export function salvageJson(text: string): unknown {
  for (const { at, closers } of cutPoints(text).slice(-MAX_ATTEMPTS).reverse()) {
    try {
      return JSON.parse(text.slice(0, at) + closers) as unknown;
    } catch {
      // An earlier place may still parse.
    }
  }
  return null;
}
