/**
 * What tells outputs apart in a narrow list: the labels without the words every one of them begins with. A sound
 * card names its outputs after itself ("500 Series Chipset Family … (HD Audio) HDMI / DisplayPort 1 Output"), so a
 * row cut at the menu's width showed four alike. Words are kept whole, and every label keeps a word of its own; a
 * single output, and outputs two of which share a whole label, keep their full labels.
 */
export function distinctOutputLabels(labels: readonly string[]): string[] {
  if (labels.length < 2) return [...labels];
  const words = labels.map((label) => label.split(/(\s+)/));
  let shared = 0;
  for (; ; shared += 2) {
    const word = words[0]![shared];
    if (word === undefined || !words.every((parts) => parts[shared] === word && parts[shared + 1] !== undefined)) break;
  }
  if (shared === 0) return [...labels];
  const rests = words.map((parts) => parts.slice(shared).join('').trim());
  // Outputs that share a whole label are told apart by nothing a cut could show
  return new Set(labels).size === labels.length ? rests : [...labels];
}
