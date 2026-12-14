import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../../../../src/app/i18n';
import { TRANSLATIONS } from '../../../../src/app/i18n/languages';
import { readTemplateJson, templateJsonText } from '../../../../src/app/statblocks/editor/template-editor/json/templateJson';
import { parseTemplate } from '../../../../src/app/statblocks/format/parseTemplate';
import { readTemplateFile } from '../../../../src/app/statblocks/library/templateFiles';
import { TEMPLATE_FORMAT, type StatblockTemplate } from '../../../../src/app/statblocks/model/templateTypes';

const ID = 'tiny-abc123';

/** A template with one value field and the block that shows it, under `key`. */
function textWith(key: string): string {
  return JSON.stringify({
    format: TEMPLATE_FORMAT, version: 1, id: ID,
    fields: [{ key, label: 'Strength', type: 'number' }],
    layout: { maxColumns: 2, blocks: [{ type: 'stat', field: key }] },
  });
}

/** A template as a new one starts: no header field yet. */
function blankTemplate(): StatblockTemplate {
  const { template } = parseTemplate({ format: TEMPLATE_FORMAT, version: 1, id: ID, fields: [], layout: { maxColumns: 2, blocks: [] } });
  return template!;
}

afterEach(() => setLocale('en', TRANSLATIONS));

describe('the template as JSON', () => {
  it.each(['9bad', 'a b', 'a.b'])('refuses the field key %j with the rule keys follow', (key) => {
    const reading = readTemplateJson(textWith(key), ID);
    expect(reading.template).toBeNull();
    expect(reading.problems).toEqual([t('templateEditor.json.fieldKey', { index: 1, key: JSON.stringify(key), problem: t('statblockEditor.key.pattern') })]);
  });

  it('takes a well-formed key', () => {
    const reading = readTemplateJson(textWith('force'), ID);
    expect(reading.template?.fields.map((field) => field.key)).toContain('force');
  });

  it('says in French why it refuses the reserved key tags', () => {
    setLocale('fr', TRANSLATIONS);
    const reading = readTemplateJson(textWith('tags'), ID);
    expect(reading.template).toBeNull();
    expect(reading.problems).toEqual([expect.stringContaining(t('statblockEditor.key.tags'))]);
    expect(reading.problems[0]).toMatch(/^Champ 1/);
    expect(t('statblockEditor.key.tags')).not.toBe(TRANSLATIONS.en!['statblockEditor.key.tags']);
  });

  it('says nothing of the header on a first edit of a new template that leaves the header alone', () => {
    const shown = JSON.parse(templateJsonText(blankTemplate())) as { fields: unknown[] };
    shown.fields.push({ key: 'force', label: 'Strength', type: 'number' });
    const reading = readTemplateJson(JSON.stringify(shown), ID);
    expect(reading.template).not.toBeNull();
    expect(reading.problems).not.toContain(t('templateEditor.json.header'));
  });

  it('says a header field came back where the text took one out', () => {
    const shown = JSON.parse(templateJsonText(blankTemplate())) as { fields: Array<{ key: string }> };
    shown.fields.shift();
    expect(readTemplateJson(JSON.stringify(shown), ID).problems).toContain(t('templateEditor.json.header'));
  });

  it('still reads a template file whose key the editor would refuse', () => {
    const file = readTemplateFile('atlas-vtt/statblock-templates/Tiny.atlastemplate', textWith('a.b'));
    expect(file.entry?.template.fields.map((field) => field.key)).toContain('a.b');
  });
});
