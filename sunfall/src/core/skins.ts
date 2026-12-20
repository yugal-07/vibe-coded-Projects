// Explorer outfits. Outfits unlock permanently as the player's best score rises.
// Internal ids stay stable ('azure' is the default Wayfarer) so saves keep working.
import type { BikeSkin } from './types';

export const SKINS: readonly BikeSkin[] = [
  {
    id: 'azure',
    name: 'THE WAYFARER',
    tagline: 'Dust-worn khakis and a sun-red sash. Has outrun worse.',
    unlockScore: 0,
    body: '#c9b48a',
    secondary: '#4a3a28',
    accent: '#c8552e',
    thruster: '#e2b24a',
    trail: '#e2b24a',
    underglow: '#c8552e',
    chrome: '#e8d9b8',
    swatch: ['#c9b48a', '#c8552e'],
  },
  {
    id: 'crimson',
    name: 'CRIMSON OATH',
    tagline: 'A temple guard turned defector. The oath still burns.',
    unlockScore: 12000,
    body: '#8e2f2a',
    secondary: '#2e1a16',
    accent: '#e2b24a',
    thruster: '#f2b84b',
    trail: '#e2b24a',
    underglow: '#c8552e',
    chrome: '#f0d9a8',
    swatch: ['#8e2f2a', '#e2b24a'],
  },
  {
    id: 'venom',
    name: 'JADE SCOUT',
    tagline: 'Moves silent as the canopy. Collects what the jungle leaves.',
    unlockScore: 35000,
    body: '#3f7355',
    secondary: '#1f2e22',
    accent: '#e7c65a',
    thruster: '#e7c65a',
    trail: '#d9c06a',
    underglow: '#7fa65a',
    chrome: '#e6e0c2',
    swatch: ['#3f7355', '#e7c65a'],
  },
  {
    id: 'solar',
    name: 'SUN MONARCH',
    tagline: 'Gilded robes of the last priest-king. Reserved for legends.',
    unlockScore: 80000,
    body: '#e3c36a',
    secondary: '#5a3a1e',
    accent: '#c8552e',
    thruster: '#ffe0a6',
    trail: '#f2c14e',
    underglow: '#e2b24a',
    chrome: '#fff3d0',
    swatch: ['#e3c36a', '#c8552e'],
  },
];

export function getSkin(id: string): BikeSkin {
  return SKINS.find((s) => s.id === id) ?? SKINS[0];
}

export function isSkinUnlocked(skin: BikeSkin, bestScore: number): boolean {
  return bestScore >= skin.unlockScore;
}
