/**
 * The template as text, for the editor's JSON view: what a typed text reads
 * as, in the parser's own sentences. A text is taken only where it is a whole
 * template of this Atlas with the id the session holds, whose field keys
 * follow the editor's rule (`keyProblem`), and always with its header (`withHeader`): a field it leaves out comes back, a block repeating
 * the header goes. Pure.
 */

import { describeValue, isRecord, own, parseJsonText } from '../../../format/jsonValues';
import { parseTemplate } from '../../../format/parseTemplate';
import { keyProblem } from '../../../model/fieldKeys';
import { serializeTemplate } from '../../../format/templateFormat';
import { withHeader } from '../../../model/headerDuplicates';
import type { StatblockTemplate, TemplateId } from '../../../model/templateTypes';
import { t } from '../../../../i18n';

export interface JsonReading {
  /** The template the text holds; null where it cannot be taken. */
  template: StatblockTemplate | null;
  /** Plain sentences: why it cannot be taken, or what was read around. */
  problems: string[];
}

/**
 * Why the fields' keys of a typed text cannot be taken, by the rule the editor's own fields follow
 * (`keyProblem`). Only the JSON view asks this: a file or a bundle with such a key still reads.
 */
function fieldKeyProblems(text: string): string[] {
  const parsed = parseJsonText(text);
  if ('error' in parsed || !isRecord(parsed.value)) return [];
  const fields = own(parsed.value, 'fields');
  if (!Array.isArray(fields)) return [];
  const keys: string[] = [];
  const problems: string[] = [];
  fields.forEach((field: unknown, index) => {
    const key = isRecord(field) ? own(field, 'key') : undefined;
    if (typeof key !== 'string' || key === '') return;
    const problem = keyProblem(key, keys);
    if (problem) problems.push(t('templateEditor.json.fieldKey', { index: index + 1, key: describeValue(key), problem }));
    keys.push(key);
  });
  return problems;
}

/** Reads a typed text as the template `id`. */
export function readTemplateJson(text: string, id: TemplateId): JsonReading {
  const keyProblems = fieldKeyProblems(text);
  if (keyProblems.length > 0) return { template: null, problems: keyProblems };
  const { template, status, problems } = parseTemplate(text);
  if (status !== 'ok' || !template) return { template: null, problems };
  if (template.id !== id) return { template: null, problems: [...problems, t('templateEditor.json.keepId', { id })] };
  const whole = withHeader(template);
  if (whole === template) return { template, problems };
  return { template: whole, problems: [...problems, t('templateEditor.json.header')] };
}

/** The text the JSON view shows for a template: with its header, as a reading takes it, so a first edit elsewhere never says a header field came back. */
export function templateJsonText(template: StatblockTemplate): string {
  return serializeTemplate(withHeader(template));
}

/** Whether a reading holds the same template as `text`, the file text of another. */
export function saysTheSame(reading: JsonReading, text: string): boolean {
  return reading.template !== null && serializeTemplate(reading.template) === text;
}
