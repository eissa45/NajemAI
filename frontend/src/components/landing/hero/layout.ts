/**
 * Where every tile of the hero stands: one tile per agent. The tiles first form an
 * eight-pointed star (نجم), then fly into one tower per company, whose height is that
 * company's real agent count. Seeded, so the server's still image and the browser's
 * 3D scene place them identically.
 */

export type Vec3 = [number, number, number];

export type Tile = {
  /** Position in the star, relative to the star's centre. */
  star: Vec3;
  /** Rotation in the star (radians). */
  rot: Vec3;
  /** Size in the star. */
  size: Vec3;
  /** Resting place in its company's tower. */
  tower: Vec3;
  company: number;
  /** Glowing tiles carry the light; the rest catch it. */
  hot: boolean;
  /** Brightness of a glowing tile, 0..1. */
  heat: number;
  /** When it leaves the star, 0..1. */
  delay: number;
  /** Sideways and upward bend of its flight. */
  arc: Vec3;
};

export type HeroLayout = {
  tiles: Tile[];
  /** Base centre and height of each company's tower. */
  towers: { base: Vec3; height: number }[];
  /** The star's outline, as points around its centre. */
  outline: [number, number][];
};

export const STAR_CENTER: Vec3 = [0, 4.4, 0];
export const STAR_RADIUS = 2.7;
/** Slab that a tile becomes once it is part of a tower. */
export const SLAB: Vec3 = [0.8, 0.22, 0.8];
const SLAB_PITCH = 0.92;
const LAYER = 0.3;
const TOWER_SPACING = 3.3;
const TOWER_Z = -19;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Sixteen corners: the outline of two squares laid over each other at 45°. */
function starOutline(): [number, number][] {
  const inner = STAR_RADIUS * 0.765;
  return Array.from({ length: 16 }, (_, i) => {
    const angle = Math.PI / 2 + (i * Math.PI) / 8;
    const radius = i % 2 === 0 ? STAR_RADIUS : inner;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as [number, number];
  });
}

/** `mirror` flips the place left to right, for pages read left to right. */
export function buildLayout(counts: number[], mirror = false): HeroLayout {
  const flip = mirror ? -1 : 1;
  const random = seeded(189);
  const outline = starOutline();
  const total = counts.reduce((sum, count) => sum + count, 0);

  const towers = counts.map((count, k) => {
    const side = k - (counts.length - 1) / 2;
    // The first company stands on the right, as the page reads right to left; the row bows towards the viewer.
    const base: Vec3 = [-side * TOWER_SPACING * flip, 0, TOWER_Z + side * side * 0.55];
    return { base, height: Math.ceil(count / 4) * LAYER + 0.1 };
  });

  const tiles: Tile[] = [];
  let index = 0;
  counts.forEach((count, company) => {
    for (let i = 0; i < count; i += 1, index += 1) {
      // Along the outline, clockwise from the top so the first company starts on the right.
      const along = ((total - index) / total) * 16;
      const corner = Math.floor(along) % 16;
      const t = along - Math.floor(along);
      const [ax, ay] = outline[corner];
      const [bx, by] = outline[(corner + 1) % 16];
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      const length = Math.hypot(x, y) || 1;
      const push = (random() - 0.5) * 0.42;
      const big = random() < 0.22;
      const edge = big ? 0.34 + random() * 0.2 : 0.16 + random() * 0.16;
      const hot = random() < 0.46;

      const cell = i % 4;
      const layer = Math.floor(i / 4);
      const base = towers[company].base;
      tiles.push({
        star: [(x + (x / length) * push) * flip, y + (y / length) * push, (random() - 0.5) * 0.9],
        rot: [(random() - 0.5) * 0.7, (random() - 0.5) * 0.7, (random() - 0.5) * 1.2 * flip],
        size: [edge, edge * (0.7 + random() * 0.5), 0.06 + random() * 0.2],
        tower: [
          base[0] + ((cell % 2) - 0.5) * SLAB_PITCH,
          0.13 + layer * LAYER,
          base[2] + (Math.floor(cell / 2) - 0.5) * SLAB_PITCH,
        ],
        company,
        hot,
        heat: 0.35 + random() * 0.65,
        delay: (i / Math.max(1, count - 1)) * 0.75 + random() * 0.25,
        arc: [(-1.6 + (random() - 0.5) * 3) * flip, 3.5 + random() * 3.5, (random() - 0.5) * 2],
      });
    }
  });

  return { tiles, towers, outline };
}
