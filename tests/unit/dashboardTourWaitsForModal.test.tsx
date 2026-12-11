// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { DashboardTour } from '../../src/app/onboarding/DashboardTour';
import { SettingsService } from '../../src/app/services/SettingsService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

// jsdom lays nothing out, so no element would count as on screen; the start page here always is.
vi.mock('../../src/app/platform/elementShown', () => ({ isElementShown: (): boolean => true }));

// The changelog opens after an update in an Obsidian modal; the welcome tour took its clicks (#231).
describe('the welcome tour and an open modal', () => {
  let app: App;
  let root: HTMLElement;
  let modal: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    app = createInMemoryApp({ files: {} }).app;
    new SettingsService(app);
    root = document.body.appendChild(document.createElement('div'));
    modal = document.body.appendChild(document.createElement('div'));
    modal.className = 'modal-container';
  });

  afterEach(() => {
    cleanup();
    root.remove();
    modal.remove();
    vi.useRealTimers();
  });

  const tour = (): HTMLElement | null => screen.queryByRole('dialog');

  it('waits while a modal is open, unmarked, and begins once it is closed', () => {
    render(<DashboardTour app={app} root={root} hasScene onCreateScene={() => {}} />);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(tour()).toBeNull();
    expect(document.querySelector('.atlas-onboarding-overlay')).toBeNull();
    expect(SettingsService.forApp(app)!.shouldShowTutorial('dashboard')).toBe(true);

    modal.remove();
    act(() => { vi.advanceTimersByTime(500); });
    expect(tour()).not.toBeNull();
    expect(SettingsService.forApp(app)!.shouldShowTutorial('dashboard')).toBe(true);
  });

  it('begins at once where no modal is open', () => {
    modal.remove();
    render(<DashboardTour app={app} root={root} hasScene onCreateScene={() => {}} />);
    expect(tour()).not.toBeNull();
  });
});
