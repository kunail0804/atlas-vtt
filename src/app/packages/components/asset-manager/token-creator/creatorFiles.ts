import { formatList, tPointer } from '../../../../i18n';
import { isVideoMapPath } from '../../../../pixi/mosaicCanvas/video/videoMapFiles';
import { showNotice } from '../../../../ui/notice';
import type { CreatorMode } from './types';

/** Whether the creator takes `file`: an image, and in the map creator an animated map's video too. */
export function creatorTakes(file: Pick<File, 'type' | 'name'>, mode: CreatorMode): boolean {
  return file.type.startsWith('image/') || (mode === 'map' && isVideoMapPath(file.name));
}

/** Tells the GM which files the creator did not take, in the words of what it takes. */
export function sayNotTaken(files: readonly Pick<File, 'name'>[], mode: CreatorMode): void {
  if (files.length === 0) return;
  const values = { count: files.length, files: formatList(files.map((file) => file.name)) };
  showNotice(mode === 'map' ? tPointer('uvtt.notMaps', values) : tPointer('creator.notImages', values));
}
