import type { App } from 'obsidian';
import { NoteFieldWriter } from '../statblocks/notes/NoteFieldWriter';
import { TEMPLATE_KEY } from '../statblocks/notes/statblockSource';
import { toFieldValue } from '../statblocks/values/fieldValueOf';
import { characterEditionOf, characterTemplateLookup } from './characterTemplates';

/**
 * Puts a character sheet on another character template: another rule set, or a copy of a character
 * template the GM picked by name (`characterTemplateChoices`). The note names that template; every
 * value is kept. Nothing happens to a note that is no character sheet, or for a template that is no
 * character template.
 */
export async function switchEdition(app: App, path: string, templateId: string): Promise<boolean> {
  const lookup = characterTemplateLookup(app);
  if (characterEditionOf(templateId, lookup) === null) return false;
  const outcome = await NoteFieldWriter.forApp(app).patchNow(path, (note) => {
    const current = note?.[TEMPLATE_KEY];
    if (typeof current !== 'string' || current === templateId || characterEditionOf(current, lookup) === null) return [];
    return [{ op: 'set', path: [TEMPLATE_KEY], base: toFieldValue(current), next: templateId }];
  });
  return outcome.applied.length > 0;
}
