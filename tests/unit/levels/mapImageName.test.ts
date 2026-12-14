import { describe, expect, it } from 'vitest';
import { mapImageName } from '../../../src/app/react/components/levels/mapImageName';

// The test of 0.19.0 found a roof named by the file Atlas stored it in (#255).
describe('the name a level\'s roof image is shown by', () => {
  const maps = [
    { name: "Château d'Été", mapFilePath: 'atlas-vtt/assets/Ch_teau_d__t__1795978555415_wtwyoq.png' },
    { name: 'carte sans grille', mapFilePath: 'atlas-vtt/assets/carte_sans_grille_1795978555419_al5b02.jpg' },
  ];

  it('is the name of the library\'s map whose image it is', () => {
    expect(mapImageName('atlas-vtt/assets/Ch_teau_d__t__1795978555415_wtwyoq.png', maps)).toBe("Château d'Été");
    expect(mapImageName('atlas-vtt/assets/carte_sans_grille_1795978555419_al5b02.jpg', maps)).toBe('carte sans grille');
  });

  it('is a readable name from its file where the library no longer holds it', () => {
    expect(mapImageName('atlas-vtt/assets/Old_keep_1795978555420_abc123.webp', maps)).toBe('Old keep');
    expect(mapImageName('maps/Tower.png', [])).toBe('Tower');
  });
});
