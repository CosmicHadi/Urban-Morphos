import { hexToOKLCH } from './scientific-colour.js';
export const scientificPalettes = {
  viridis: ['#440154', '#414487', '#2a788e', '#22a884', '#7ad151', '#fde725'],
  cividis: ['#00224e', '#414d6b', '#7d7c78', '#bcae6c', '#fee838'],
  ylgnbu: ['#ffffcc', '#a1dab4', '#41b6c4', '#2c7fb8', '#253494'],
  rdbu: ['#2166ac', '#67a9cf', '#d1e5f0', '#f7f7f7', '#fddbc7', '#ef8a62', '#b2182b'],
  puor: ['#542788', '#998ec3', '#d8daeb', '#f7f7f7', '#fee0b6', '#f1a340', '#b35806'],
};
// Okabe–Ito (colour-vision-deficiency safe). The two most common uses, Residential and Commercial,
// take maximally distinct hues (orange / blue); Office shares the business blue family. Other is a
// mid grey that does not outweigh real categories; Unknown is a light "no data" grey.
export const okabeIto = {
  Residential: '#e69f00',
  Commercial: '#0072b2',
  Office: '#56b4e9',
  Industrial: '#cc79a7',
  Education: '#d55e00',
  Healthcare: '#009e73',
  Recreation: '#f0e442',
  Other: '#8c96a0',
  Unknown: '#d6dbe0',
};
export const shadeBins = [0, 20, 40, 60, 80, 100];
export const scientificPaletteNotice =
  'Fixed sequential scales encode magnitude; zero-centred diverging scales encode signed differences. Categorical colours do not encode a numerical ranking.';

export const scientificScaleDefinitions = Object.fromEntries(
  Object.entries(scientificPalettes).map(([id, colours]) => [
    id,
    {
      space: 'OKLCH',
      classes: colours.map((hex) => ({ hex, ...hexToOKLCH(hex) })),
      encoding: ['puor', 'rdbu'].includes(id) ? 'zero-centred diverging' : 'sequential',
      locked: true,
    },
  ]),
);
