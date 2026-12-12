import { describe, expect, it } from 'vitest';
import { distinctOutputLabels } from '../../src/app/sound/engine/outputLabels';

const CARD = '500 Series Chipset Family On-Package High Definition Audio (HD Audio)';

// Four outputs of one sound card read alike once cut at the menu's width (#247).
describe('the labels that tell outputs apart', () => {
  it('leaves out the words every output begins with', () => {
    expect(distinctOutputLabels([
      `${CARD} HDMI / DisplayPort 3 Output (Stereo)`,
      `${CARD} HDMI / DisplayPort 2 Output (Stereo)`,
      `${CARD} HDMI / DisplayPort 1 Output (Stereo)`,
      `${CARD} Speaker`,
    ])).toEqual(['HDMI / DisplayPort 3 Output (Stereo)', 'HDMI / DisplayPort 2 Output (Stereo)', 'HDMI / DisplayPort 1 Output (Stereo)', 'Speaker']);
  });

  it('keeps words whole', () => {
    expect(distinctOutputLabels(['Speakers left', 'Speakerphone'])).toEqual(['Speakers left', 'Speakerphone']);
    expect(distinctOutputLabels(['USB Headset A', 'USB Headphones'])).toEqual(['Headset A', 'Headphones']);
  });

  it('keeps full labels where nothing is shared, for one output, and where a label is only the shared words', () => {
    expect(distinctOutputLabels(['Speakers', 'HDMI'])).toEqual(['Speakers', 'HDMI']);
    expect(distinctOutputLabels([`${CARD} Speaker`])).toEqual([`${CARD} Speaker`]);
    expect(distinctOutputLabels(['Dock', 'Dock Audio'])).toEqual(['Dock', 'Dock Audio']);
    expect(distinctOutputLabels(['Output 1', 'Output 1'])).toEqual(['Output 1', 'Output 1']);
    expect(distinctOutputLabels([])).toEqual([]);
  });
});
