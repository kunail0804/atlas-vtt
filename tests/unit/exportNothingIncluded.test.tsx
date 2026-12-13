// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { ExportCollectionDialog } from '../../src/app/packages/components/asset-manager/collection-transfer/ExportCollectionDialog';
import type { ExportPreview } from '../../src/app/services/collectionBundle/collectionExport';
import type { ContentMedia } from '../../src/app/packages/components/asset-manager/collection-transfer/contentMedia';
import { setLocale, t } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';

const MAP = 'atlas-vtt/collections/Fen/scenes/Cave.atlasmap';

function preview(): ExportPreview {
  return {
    collection: { id: 'Fen', uid: 'uid-fen', version: 1, name: 'Fen', tags: {}, settings: { conditions: [] }, createdAt: 1, modifiedAt: 1 },
    assets: [{ id: 'scene-1', type: 'scene', name: 'Cave', collection: 'Fen', tags: [], data: { mapPath: MAP }, createdAt: 1, modifiedAt: 1 }],
    files: [{ vaultPath: MAP, role: 'scene-map', owners: ['scene-1'] }],
    missing: [],
    fileSizes: new Map([[MAP, 9_730_000]]),
    coverCandidates: [],
    publisher: 'self',
    minimumVersion: 1,
    suggestedVersion: 1,
  } as unknown as ExportPreview;
}

const media = { app: {} as App, imageUrl: () => null, noteText: async () => undefined, dispose: () => undefined } as ContentMedia;

afterEach(() => {
  cleanup();
  setLocale('en', TRANSLATIONS);
});

function renderDialog(): void {
  render(<ExportCollectionDialog preview={preview()} media={media} onExport={async () => null} onCancel={() => undefined} />);
}

describe('exporting a collection with nothing included', () => {
  it('says in the dialog why it cannot export, and stops saying it once something is included', () => {
    renderDialog();
    expect(screen.queryByRole('alert')).toBeNull();
    const [scenes] = screen.getAllByRole('checkbox');

    fireEvent.click(scenes!);
    expect(screen.getByRole('alert').textContent).toBe(t('exportDialog.includeOne'));
    fireEvent.click(scenes!);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('gives the size in Obsidian\'s language', () => {
    setLocale('fr', TRANSLATIONS);
    renderDialog();
    const size = new Intl.NumberFormat('fr', { style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: 1 }).format(9_730_000 / 1024 ** 2);
    expect(document.body.textContent).toContain(size);
    expect(document.body.textContent).not.toContain('MB');
  });
});
