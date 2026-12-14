// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CreateCollectionModal } from '../../src/app/packages/components/asset-manager/CreateCollectionModal';
import { AtlasUIContext, type AtlasUIContextValue } from '../../src/app/react/root/AtlasUIContext';
import { t } from '../../src/app/i18n';
import { createInMemoryApp } from '../mocks/inMemoryVault';

afterEach(cleanup);

function renderModal(initialName?: string): void {
  const { app } = createInMemoryApp({ files: {} });
  const ui = { app, view: null, pixiApp: null, renderer: null } as unknown as AtlasUIContextValue;
  render(
    <AtlasUIContext.Provider value={ui}>
      <CreateCollectionModal existingNames={['Default']} {...(initialName === undefined ? {} : { initialName })} onClose={() => undefined} onCreated={() => undefined} />
    </AtlasUIContext.Provider>,
  );
}

const nameField = (): HTMLInputElement => screen.getByPlaceholderText(t('am.create.namePlaceholder')) as HTMLInputElement;

describe('the create collection dialog', () => {
  it('opens with the name typed in the manager\'s search', () => {
    renderModal('Tempdonjon');
    expect(nameField().value).toBe('Tempdonjon');
  });

  it('opens empty otherwise', () => {
    renderModal();
    expect(nameField().value).toBe('');
  });

  it('checks a name it opens with as one typed', () => {
    renderModal('Default');
    expect(screen.getByRole('alert').textContent).toBe(t('am.collection.nameTaken', { name: 'Default' }));
  });
});
