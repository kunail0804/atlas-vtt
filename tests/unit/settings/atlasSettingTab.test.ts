// @vitest-environment jsdom
import { App, Plugin } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { AtlasSettingTab } from '../../../src/app/settings/AtlasSettingTab';

// Online play's sections come and go while Atlas runs (#238): the page Obsidian keeps must take the new list.
describe('Atlas\'s settings page when its sections change', () => {
  it('has Obsidian 1.13+ take the definitions anew, which draws an open page again', () => {
    const tab = new AtlasSettingTab(new App() as never, new Plugin() as never, () => []);
    const update = vi.fn();
    Object.assign(tab, { update });
    const display = vi.spyOn(tab, 'display');
    tab.sectionsChanged();
    expect(update).toHaveBeenCalledTimes(1);
    expect(display).not.toHaveBeenCalled();
  });

  it('asks nothing of an Obsidian before 1.13, which draws the page from the sections each time it opens', () => {
    const tab = new AtlasSettingTab(new App() as never, new Plugin() as never, () => []);
    expect(() => tab.sectionsChanged()).not.toThrow();
  });
});
