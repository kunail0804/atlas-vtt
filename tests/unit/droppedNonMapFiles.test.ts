// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mayCarryImport, sortDroppedFiles } from '../../src/app/packages/components/asset-manager/hooks/useUvttImport';
import { creatorTakes, sayNotTaken } from '../../src/app/packages/components/asset-manager/token-creator/creatorFiles';
import { formatList, t } from '../../src/app/i18n';

const notices = vi.hoisted(() => [] as string[]);
vi.mock('../../src/app/ui/notice', () => ({ showNotice: (message: string) => { notices.push(message); } }));

const file = (name: string, type = ''): File => new File(['x'], name, { type });
const TEXT = file('notes.txt', 'text/plain');
const PDF = file('plan.pdf', 'application/pdf');
const UNTYPED = file('notes');
const MAP = file('Room.dd2vtt');
const IMAGE = file('cave.png', 'image/png');
const VIDEO = file('river.webm', 'video/webm');

afterEach(() => { notices.length = 0; });

describe('files dropped on the asset manager', () => {
  it('names a text file, a PDF and a file without a type as no maps', () => {
    const sorted = sortDroppedFiles([TEXT, PDF, UNTYPED], true);
    expect(sorted).toEqual({ uvtt: [], forCreator: [], unrelated: [TEXT, PDF, UNTYPED] });
    sayNotTaken(sorted!.unrelated, 'map');
    expect(notices).toEqual([t('uvtt.notMaps', { count: 3, files: formatList(['notes.txt', 'plan.pdf', 'notes']) })]);
  });

  it('imports a map file alone without a notice', () => {
    const sorted = sortDroppedFiles([MAP], true);
    expect(sorted).toEqual({ uvtt: [MAP], forCreator: [], unrelated: [] });
    sayNotTaken(sorted!.unrelated, 'map');
    expect(notices).toEqual([]);
  });

  it('gives images and animated maps to a creator', () => {
    expect(sortDroppedFiles([IMAGE, VIDEO, TEXT], true)).toEqual({ uvtt: [], forCreator: [IMAGE, VIDEO], unrelated: [TEXT] });
  });

  it('leaves a file of a known type to a dialog that is open, and still names a file without a type', () => {
    expect(sortDroppedFiles([TEXT], false)).toBeNull();
    expect(sortDroppedFiles([TEXT, UNTYPED], false)).toEqual({ uvtt: [], forCreator: [], unrelated: [UNTYPED] });
  });

  it('takes the drag of any file while no dialog is open, so its drop arrives', () => {
    const drag = (type: string): Pick<DataTransfer, 'items'> => ({ items: [{ kind: 'file', type }] as unknown as DataTransferItemList });
    expect(mayCarryImport(drag('text/plain'), true)).toBe(true);
    expect(mayCarryImport(drag('text/plain'), false)).toBe(false);
    expect(mayCarryImport(drag(''), false)).toBe(true);
  });
});

describe('files chosen in a creator', () => {
  it('are refused when they are no images, in the words of the creator', () => {
    expect(creatorTakes(TEXT, 'map')).toBe(false);
    expect(creatorTakes(VIDEO, 'map')).toBe(true);
    expect(creatorTakes(VIDEO, 'token')).toBe(false);
    expect(creatorTakes(IMAGE, 'token')).toBe(true);
    sayNotTaken([TEXT], 'map');
    sayNotTaken([TEXT], 'token');
    expect(notices).toEqual([
      t('uvtt.notMaps', { count: 1, files: 'notes.txt' }),
      t('creator.notImages', { count: 1, files: 'notes.txt' }),
    ]);
  });
});
