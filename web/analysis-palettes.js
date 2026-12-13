// Ordered value ramps. Category colours (land-use/land-cover) retain their meanings.
export const analysisPalettes = [
  {
    id: 'mist',
    name: 'Mist · soft teal',
    colors: ['#edf6f2', '#cce8dc', '#97cabb', '#5d9f93', '#30756e', '#184b49'],
    scene: ['#b8c6c0', '#566b67', '#76a7bc', '#96b98e', '#d4c4a7', '#f5f7f4'],
  },
  {
    id: 'ocean',
    name: 'Ocean · soft blue',
    colors: ['#eff6fc', '#d6e7f5', '#abcfe4', '#78adca', '#437eaa', '#254f7b'],
    scene: ['#becbd5', '#566b80', '#6b9dbb', '#a2b49a', '#c7ad94', '#f5f7fa'],
  },
  {
    id: 'clay',
    name: 'Clay · warm earth',
    colors: ['#fbf1e9', '#efd5bf', '#dfb493', '#c78a65', '#9e5f3d', '#653d2b'],
    scene: ['#d5bba9', '#765f54', '#82a6af', '#a5b298', '#d99a72', '#faf6f0'],
  },
  {
    id: 'lilac',
    name: 'Lilac · soft violet',
    colors: ['#f4f0fb', '#e1d8ef', '#c2aedb', '#9e83c1', '#76579f', '#4e376f'],
    scene: ['#c7bfd6', '#69617b', '#83a9bd', '#a5b69b', '#c5a5b5', '#f7f5fa'],
  },
  {
    id: 'sage',
    name: 'Sage · soft green',
    colors: ['#f4f5e9', '#e0e6bf', '#b7cd94', '#87ab72', '#547d50', '#31563e'],
    scene: ['#bec7ac', '#66765d', '#80a7b3', '#92ad73', '#d0b88b', '#f7f8f1'],
  },
  {
    id: 'viridis',
    name: 'Viridis · vivid contrast',
    colors: ['#440154', '#414487', '#2a788e', '#22a884', '#7ad151', '#fde725'],
    scene: ['#adb7b7', '#435366', '#398aaa', '#68a67c', '#d6ba4e', '#f4f6f4'],
  },
  {
    id: 'inferno',
    name: 'Inferno · bold heat',
    colors: ['#000004', '#420a68', '#932667', '#dd513a', '#fca50a', '#fcffa4'],
    scene: ['#c3ada7', '#725b6d', '#5689a6', '#8caa83', '#d38553', '#faf6f1'],
  },
  {
    id: 'cividis',
    name: 'Cividis · accessible contrast',
    colors: ['#00224e', '#35456c', '#666970', '#98916d', '#cebc56', '#fee838'],
    scene: ['#b9bbba', '#49596d', '#658fab', '#94a482', '#c8b762', '#f7f7f3'],
  },
  {
    id: 'ember',
    name: 'Ember · bold warm',
    colors: ['#fff4bc', '#fed976', '#fdb14a', '#f46d43', '#c73535', '#7f1d35'],
    scene: ['#d2baaa', '#7c5858', '#6698ad', '#99ac7c', '#d58551', '#faf6ef'],
  },
  {
    id: 'atlas',
    name: 'Atlas · cool to warm',
    colors: ['#2c4687', '#347eb0', '#5eafac', '#b6d387', '#f3cc5b', '#d85e43'],
    scene: ['#b6c2c2', '#506979', '#4b96bd', '#8cb17f', '#d4a45a', '#f5f7f4'],
  },
];
export const paletteFor = (id) => analysisPalettes.find((p) => p.id === id) || analysisPalettes[0];
