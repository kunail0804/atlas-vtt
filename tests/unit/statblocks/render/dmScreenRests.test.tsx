// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TokenAsset } from '../../../../src/app/services/AssetService';
import type { StatblockTemplate } from '../../../../src/app/statblocks/model/templateTypes';
import { PressableCounters } from '../../../../src/app/statblocks/render/shared/noteCounters';
import { StatblockSheet } from '../../../../src/app/statblocks/render/StatblockSheet';
import { withStatblockEditor } from '../../../mocks/experimentalFeatures';
import { templateOf } from './sheetTestKit';

const mocks = vi.hoisted(() => ({
  tokens: [] as TokenAsset[],
  takeRest: vi.fn(async () => null),
}));
vi.mock('../../../../src/app/services/AssetService', () => ({
  AssetService: { getInstance: () => ({ loadedTokenAssets: () => mocks.tokens }) },
}));
vi.mock('../../../../src/app/recovery/takeRest', () => ({ takeRest: mocks.takeRest }));
vi.mock('../../../../src/app/recovery/characterRest', () => ({ characterRestOf: () => ({ character: {}, buttons: [] }) }));
vi.mock('../../../../src/app/statblocks/notes/noteSource', () => ({
  NoteSource: { forApp: () => ({ read: () => ({ frontmatter: { name: 'Lia' } }) }) },
}));

const NOTE = 'Personnages/Lia.md';
const TEMPLATE: StatblockTemplate = {
  ...templateOf([{ key: 'name', label: 'Name', type: 'text' }, { key: 'hp', label: 'HP', type: 'number', meaning: 'hit-points' }], []),
  recovery: [{ id: 'long', name: 'Long rest', rules: [{ target: { kind: 'resource', field: 'hp' }, does: 'full' }] }],
};
const LIA = { id: 'lia', name: 'Lia', imagePath: 'lia.png', collection: 'c', playerCharacter: true, statblockPath: NOTE, createdAt: 1 } as TokenAsset;
const GOBLIN = { ...LIA, id: 'goblin', name: 'Goblin', playerCharacter: false } as TokenAsset;

function card(rests: boolean): ReturnType<typeof render> {
  const app = withStatblockEditor({ workspace: { on: () => ({}), offref: () => undefined } } as never);
  return render(
    <PressableCounters app={app} statblock={{ path: NOTE, source: { kind: 'atlas', templateId: TEMPLATE.id }, template: TEMPLATE } as never} rests={rests}>
      <StatblockSheet template={TEMPLATE} fields={{ name: 'Lia' }} name="Test" variant="feed" />
    </PressableCounters>,
  );
}

beforeEach(() => {
  mocks.takeRest.mockClear();
});
afterEach(cleanup);

describe('the rest buttons of a card in the DM screen', () => {
  it('are offered for a player character whose template has some, and a press takes the rest', () => {
    mocks.tokens = [LIA];
    card(true);
    fireEvent.click(screen.getByRole('button', { name: /Long rest/ }));
    expect(mocks.takeRest).toHaveBeenCalledTimes(1);
    expect(mocks.takeRest.mock.calls[0]?.[2]).toBe('long');
  });

  it('are not offered for a monster', () => {
    mocks.tokens = [GOBLIN];
    card(true);
    expect(screen.queryByRole('button', { name: /Long rest/ })).toBeNull();
  });

  it('are not offered on a card that asks for none (a hover preview)', () => {
    mocks.tokens = [LIA];
    card(false);
    expect(screen.queryByRole('button', { name: /Long rest/ })).toBeNull();
  });
});
