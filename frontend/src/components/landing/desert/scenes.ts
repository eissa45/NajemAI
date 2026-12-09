/**
 * The eight pictures of the desert day, in the order the day passes.
 * tint: the colour laid under the words (RGB). sun: the sun's colour at that hour. hour: 0 dawn .. 7 night.
 */
export const SCENES = [
  { key: 'home', hour: 0, tint: [38, 22, 30], sun: [255, 214, 160] },
  { key: 'finance', hour: 1, tint: [40, 24, 10], sun: [255, 226, 170] },
  { key: 'legal', hour: 2, tint: [34, 24, 14], sun: [255, 240, 196] },
  { key: 'operations', hour: 3, tint: [18, 30, 36], sun: [255, 248, 220] },
  { key: 'marketing', hour: 4, tint: [40, 24, 8], sun: [255, 214, 130] },
  { key: 'realestate', hour: 5, tint: [46, 20, 8], sun: [255, 150, 70] },
  { key: 'plans', hour: 6, tint: [12, 14, 38], sun: [226, 224, 255] },
  { key: 'privacy', hour: 7, tint: [6, 10, 26], sun: [244, 242, 255] },
] as const;

export type SceneKey = (typeof SCENES)[number]['key'];
