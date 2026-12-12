import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SLAB, STAR_CENTER, type HeroLayout, type Vec3 } from './layout';

/**
 * One place, three shots. The camera's position is a pure function of the scroll
 * progress (0..1), so the same scroll position always gives the same frame:
 *   0.00–0.25  the star of tiles over the floor,
 *   0.25–0.70  through the star's frame and down the colonnade while the tiles fly
 *              into one tower per company,
 *   0.70–1.00  light runs from the towers into one six-stage path; the camera rises.
 */

export type Anchor = { x: number; y: number; visible: boolean };

export type SceneHandle = {
  /** `glide` travels there slowly, as a move between pages; without it the camera keeps up with the scroll. */
  setProgress(progress: number, glide?: boolean): void;
  setPointer(x: number, y: number): void;
  setActive(active: boolean): void;
  resize(): void;
  dispose(): void;
};

type Options = {
  layout: HeroLayout;
  /** Mirrors the camera path, to go with a mirrored layout. */
  mirror?: boolean;
  /** Called after every frame with the eased progress and where each tower's top is on screen. */
  onFrame?: (progress: number, anchors: Anchor[]) => void;
  onFirstFrame?: () => void;
};

// Deep plum (#1A0B2E), the brand dark background, so the scene meets the page without a seam.
const CHARCOAL = 0x1a0b2e;
// The brand's champagne gold, and the hotter tone of the same hue at the heart of a light.
const GOLD = new THREE.Color('#C8A56A');
const GLOW = new THREE.Color('#FFD08A');

const HUB: Vec3 = [0, 0, -12.5];
const PATH_END: Vec3 = [0, 0, -5.5];
const STAGES = 6;

type Key = { at: number; pos: Vec3; look: Vec3 };

const WIDE: Key[] = [
  { at: 0, pos: [0, 1.5, 20], look: [0, 1.75, 0] },
  { at: 0.25, pos: [1.6, 2.2, 9.5], look: [0, 3.4, 0] },
  { at: 0.45, pos: [1.5, 3.6, 1.6], look: [1.2, 3.0, -14] },
  { at: 0.62, pos: [-4.1, 2.5, -6.2], look: [1.4, 2.4, -19] },
  { at: 0.76, pos: [-2.6, 6, -3.2], look: [0, 1, -15] },
  { at: 1, pos: [0, 21, 16], look: [0, 0, -10] },
];

const TALL: Key[] = [
  { at: 0, pos: [0, 1.6, 17.5], look: [0, 2.6, 0] },
  { at: 0.25, pos: [1.2, 2.2, 10.5], look: [0, 3.3, 0] },
  { at: 0.45, pos: [1.1, 3.6, 1.6], look: [0, 2.6, -14] },
  { at: 0.62, pos: [-2.3, 2.5, -6.4], look: [0, 1.6, -19] },
  { at: 0.76, pos: [-2.2, 7, -2.5], look: [0, 0, -15] },
  { at: 1, pos: [0, 23, 13], look: [0, 0, -7.5] },
];

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const range = (value: number, from: number, to: number) => clamp01((value - from) / (to - from));
const smooth = (t: number) => t * t * (3 - 2 * t);

function track(keys: Key[], pick: (key: Key) => Vec3) {
  const curve = new THREE.CatmullRomCurve3(keys.map(key => new THREE.Vector3(...pick(key))), false, 'centripetal');
  const out = new THREE.Vector3();
  return (progress: number) => {
    let i = 0;
    while (i < keys.length - 2 && progress > keys[i + 1].at) i += 1;
    const local = range(progress, keys[i].at, keys[i + 1].at);
    return curve.getPoint((i + local) / (keys.length - 1), out);
  };
}

function glowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createScene(canvas: HTMLCanvasElement, { layout, mirror = false, onFrame, onFirstFrame }: Options): SceneHandle {
  const flip = mirror ? -1 : 1;
  const mirrored = (keys: Key[]): Key[] => keys.map(key => ({ at: key.at, pos: [key.pos[0] * flip, key.pos[1], key.pos[2]], look: [key.look[0] * flip, key.look[1], key.look[2]] }));
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CHARCOAL);
  scene.fog = new THREE.FogExp2(CHARCOAL, 0.02);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 160);
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(item: T) => {
    disposables.push(item);
    return item;
  };

  // ── Light: one warm colour, plus a faint cold rim that only draws edges.
  scene.add(new THREE.HemisphereLight(0x2a2630, 0x050406, 0.55));
  const rim = new THREE.DirectionalLight(0xbfc8de, 0.5);
  rim.position.set(-8, 9, -30);
  scene.add(rim);
  const starLight = new THREE.PointLight(GLOW, 0, 40, 1.6);
  starLight.position.set(STAR_CENTER[0], STAR_CENTER[1], STAR_CENTER[2] + 0.8);
  scene.add(starLight);
  const towerLights = layout.towers.map(tower => {
    const light = new THREE.PointLight(GLOW, 0, 16, 1.7);
    light.position.set(tower.base[0], tower.height + 1.2, tower.base[2] + 1.6);
    scene.add(light);
    return light;
  });
  const beaconLight = new THREE.PointLight(GLOW, 0, 14, 1.7);
  beaconLight.position.set(PATH_END[0], 1.1, PATH_END[2]);
  scene.add(beaconLight);

  // ── Floor: dark and polished, so lights lie on it as streaks.
  const floor = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(240, 240)),
    keep(new THREE.MeshStandardMaterial({ color: 0x0c0b0d, roughness: 0.38, metalness: 0.82 })),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const grid = new THREE.GridHelper(120, 60, 0x3a3026, 0x1d1915);
  grid.position.y = 0.005;
  const gridMaterial = grid.material as THREE.Material;
  gridMaterial.transparent = true;
  gridMaterial.opacity = 0.32;
  scene.add(grid);
  disposables.push(grid.geometry, gridMaterial);

  const glowMap = keep(glowTexture());
  const pool = (x: number, z: number, size: number) => {
    const material = keep(new THREE.MeshBasicMaterial({ map: glowMap, color: GOLD, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    const mesh = new THREE.Mesh(poolGeometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.02, z);
    mesh.scale.setScalar(size);
    scene.add(mesh);
    return material;
  };
  const poolGeometry = keep(new THREE.PlaneGeometry(1, 1));
  const starPool = pool(0, 0.5, 15);
  const towerPools = layout.towers.map(tower => pool(tower.base[0], tower.base[2] + 0.8, 7));
  const beaconPool = pool(PATH_END[0], PATH_END[2], 6);

  // ── Colonnade: the near elements the camera passes, lit only on their edges.
  const columnGeometry = keep(new THREE.BoxGeometry(0.7, 9, 0.7));
  const columnMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x15131a, roughness: 0.5, metalness: 0.6 }));
  // The avenue widens with distance, so no column stands between the last shot and a tower.
  for (const [x, z] of [[5.4, -2.2], [5.4, -5.6], [6.8, -9.4]] as const) {
    for (const sign of [-1, 1]) {
      const column = new THREE.Mesh(columnGeometry, columnMaterial);
      column.position.set(x * sign, 4.5, z);
      scene.add(column);
    }
  }

  // ── People, for scale.
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.9 }));
  const bodyGeometry = keep(new THREE.CylinderGeometry(0.06, 0.085, 0.4, 10));
  const headGeometry = keep(new THREE.SphereGeometry(0.065, 12, 10));
  for (const [x, z] of [[-2.1, 2.6], [-1.75, 2.9], [1.5, 3.4], [3.1, 1.6], [-3.6, 0.9]] as const) {
    const body = new THREE.Mesh(bodyGeometry, dark);
    body.position.set(x, 0.2, z);
    const head = new THREE.Mesh(headGeometry, dark);
    head.position.set(x, 0.48, z);
    scene.add(body, head);
  }

  // ── The tiles: one per agent, in two instanced meshes (glowing, and lit).
  const box = keep(new THREE.BoxGeometry(1, 1, 1));
  const hotTiles = layout.tiles.filter(tile => tile.hot);
  const bodyTiles = layout.tiles.filter(tile => !tile.hot);
  const hotMaterial = keep(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const hotMesh = new THREE.InstancedMesh(box, hotMaterial, hotTiles.length);
  const bodyMesh = new THREE.InstancedMesh(box, keep(new THREE.MeshStandardMaterial({ color: 0x8a6c44, roughness: 0.42, metalness: 0.75 })), bodyTiles.length);
  hotMesh.frustumCulled = bodyMesh.frustumCulled = false;
  hotMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const tint = new THREE.Color();
  hotTiles.forEach((tile, i) => {
    // Above 1 so only these cross the bloom threshold.
    tint.copy(GOLD).lerp(GLOW, tile.heat).multiplyScalar(0.85 + tile.heat * 1.45);
    hotMesh.setColorAt(i, tint);
  });
  scene.add(hotMesh, bodyMesh);

  // ── The star's frame: what stays when the tiles have left, and the gate the camera goes through.
  const frameMaterial = keep(new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0 }));
  const frame = new THREE.Group();
  frame.position.set(...STAR_CENTER);
  layout.outline.forEach(([ax, ay], i) => {
    const [bx, by] = layout.outline[(i + 1) % layout.outline.length];
    const bar = new THREE.Mesh(box, frameMaterial);
    bar.position.set((ax + bx) / 2, (ay + by) / 2, 0);
    bar.rotation.z = Math.atan2(by - ay, bx - ax);
    bar.scale.set(Math.hypot(bx - ax, by - ay) + 0.045, 0.045, 0.045);
    frame.add(bar);
  });
  scene.add(frame);

  // ── Light paths: every tower into the hub, then one path of six stages to the result.
  const lineMaterial = keep(new THREE.MeshBasicMaterial({ color: GLOW.clone().multiplyScalar(1.5) }));
  const ribbonGeometry = keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5));
  const ribbon = (from: Vec3, to: Vec3, width: number) => {
    const mesh = new THREE.Mesh(ribbonGeometry, lineMaterial);
    mesh.position.set(from[0], 0.03, from[2]);
    mesh.lookAt(to[0], 0.03, to[2]);
    const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
    mesh.visible = false;
    scene.add(mesh);
    return (amount: number) => {
      mesh.visible = amount > 0.001;
      mesh.scale.set(width, 0.02, length * amount);
    };
  };
  const feeders = layout.towers.map(tower => ribbon([tower.base[0], 0, tower.base[2] + 1.1], HUB, 0.05));
  const mainPath = ribbon(HUB, PATH_END, 0.09);
  const stageMaterial = keep(new THREE.MeshBasicMaterial({ color: GLOW.clone().multiplyScalar(1.7) }));
  const stageNodes = Array.from({ length: STAGES }, (_, i) => {
    const at = (i + 0.5) / STAGES;
    const node = new THREE.Mesh(box, stageMaterial);
    node.position.set(HUB[0], 0.2, HUB[2] + (PATH_END[2] - HUB[2]) * at);
    node.visible = false;
    scene.add(node);
    return { node, at };
  });
  const beacon = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 8)), keep(new THREE.MeshBasicMaterial({ color: GLOW.clone().multiplyScalar(1.9) })));
  beacon.position.set(PATH_END[0], 0.07, PATH_END[2]);
  beacon.rotation.y = Math.PI / 8;
  const beamMaterial = keep(new THREE.MeshBasicMaterial({ color: GLOW, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  const beam = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.035, 0.035, 9, 8)), beamMaterial);
  beam.position.set(PATH_END[0], 4.5, PATH_END[2]);
  scene.add(beacon, beam);

  // ── Dust in the light.
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const dustCount = small ? 140 : 320;
  const dustPositions = new Float32Array(dustCount * 3);
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < dustCount; i += 1) {
    dustPositions[i * 3] = (random() - 0.5) * 26;
    dustPositions[i * 3 + 1] = random() * 10;
    dustPositions[i * 3 + 2] = 12 - random() * 36;
  }
  const dustGeometry = keep(new THREE.BufferGeometry());
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeometry, keep(new THREE.PointsMaterial({ color: GOLD, size: 0.05, map: glowMap, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })));
  scene.add(dust);

  // ── Post: bloom above a threshold only the emissive pieces reach.
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), small ? 0.36 : 0.46, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let cameraAt = track(mirrored(WIDE), key => key.pos);
  let lookAt = track(mirrored(WIDE), key => key.look);

  const resize = () => {
    const width = canvas.clientWidth || 1;
    const height = canvas.clientHeight || 1;
    const tall = width / height < 0.9;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tall ? 1.5 : 2));
    renderer.setSize(width, height, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.fov = tall ? 56 : 40;
    camera.updateProjectionMatrix();
    const keys = mirrored(tall ? TALL : WIDE);
    cameraAt = track(keys, key => key.pos);
    lookAt = track(keys, key => key.look);
  };

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const bend = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const flat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const anchor = new THREE.Vector3();
  const anchors: Anchor[] = layout.towers.map(() => ({ x: 0, y: 0, visible: false }));
  const arrived = layout.towers.map(() => 0);
  const perTower = layout.towers.map((_, k) => layout.tiles.filter(tile => tile.company === k).length);

  const place = (mesh: THREE.InstancedMesh, index: number, tile: (typeof layout.tiles)[number], progress: number, time: number) => {
    const t = smooth(range(progress, 0.27 + tile.delay * 0.25, 0.47 + tile.delay * 0.25));
    arrived[tile.company] += t;
    // In the star each tile breathes a little; the motion fades as the tile leaves.
    const sway = (1 - t) * Math.sin(time * 0.6 + tile.delay * 40) * 0.05;
    from.set(STAR_CENTER[0] + tile.star[0], STAR_CENTER[1] + tile.star[1] + sway, STAR_CENTER[2] + tile.star[2]);
    to.set(...tile.tower);
    bend.lerpVectors(from, to, 0.5);
    bend.x += tile.arc[0];
    bend.y += tile.arc[1];
    bend.z += tile.arc[2];
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const c = t * t;
    position.set(a * from.x + b * bend.x + c * to.x, a * from.y + b * bend.y + c * to.y, a * from.z + b * bend.z + c * to.z);
    euler.set(tile.rot[0] + t * 3, tile.rot[1] + sway * 2, tile.rot[2]);
    quaternion.setFromEuler(euler).slerp(flat, t);
    scale.set(tile.size[0] + (SLAB[0] - tile.size[0]) * t, tile.size[1] + (SLAB[1] - tile.size[1]) * t, tile.size[2] + (SLAB[2] - tile.size[2]) * t);
    mesh.setMatrixAt(index, matrix.compose(position, quaternion, scale));
  };

  const FOLLOW = 7;
  const GLIDE = 1.5;
  let rate = FOLLOW;
  let target = 0;
  let current = 0;
  let pointerX = 0;
  let pointerY = 0;
  let easedX = 0;
  let easedY = 0;
  let active = true;
  let raf = 0;
  let last = performance.now();
  let first = true;
  const side = new THREE.Vector3();

  const frameOnce = (now: number) => {
    raf = requestAnimationFrame(frameOnce);
    const delta = Math.min(0.05, (now - last) / 1000);
    last = now;
    const time = now / 1000;
    // Ease towards the scroll position; it always settles on exactly that position.
    current += (target - current) * (1 - Math.exp(-delta * rate));
    if (Math.abs(target - current) < 0.0002) {
      current = target;
      rate = FOLLOW;
    }
    const p = current;

    arrived.fill(0);
    hotTiles.forEach((tile, i) => place(hotMesh, i, tile, p, time));
    bodyTiles.forEach((tile, i) => place(bodyMesh, i, tile, p, time));
    hotMesh.instanceMatrix.needsUpdate = true;
    bodyMesh.instanceMatrix.needsUpdate = true;

    const left = 1 - range(p, 0.3, 0.66);
    starLight.intensity = 12 + left * 70;
    // Tiles burn brightest as the star; in the towers they settle to a steady glow.
    hotMaterial.color.setScalar(1 - 0.28 * range(p, 0.3, 0.7));
    starPool.opacity = 0.05 + left * 0.3;
    frameMaterial.opacity = (0.25 + (1 - left) * 0.75) * (1 - range(p, 0.72, 0.84));
    frame.visible = frameMaterial.opacity > 0.01;
    layout.towers.forEach((_, k) => {
      const share = arrived[k] / perTower[k];
      towerLights[k].intensity = share * 20;
      towerPools[k].opacity = share * 0.34;
    });

    const feed = smooth(range(p, 0.72, 0.84));
    feeders.forEach(set => set(feed));
    const run = smooth(range(p, 0.82, 0.95));
    mainPath(run);
    for (const { node, at } of stageNodes) {
      const grow = smooth(clamp01((run - at) * 9));
      node.visible = grow > 0.001;
      node.scale.set(0.34 * grow, 0.4 * grow, 0.34 * grow);
      node.position.y = 0.2 * grow;
    }
    const lit = smooth(range(p, 0.93, 1));
    beacon.visible = lit > 0.001;
    beacon.scale.set(lit, 1, lit);
    beamMaterial.opacity = lit * 0.55;
    beaconLight.intensity = lit * 30;
    beaconPool.opacity = lit * 0.5;

    dust.position.y = Math.sin(time * 0.15) * 0.25;
    dust.rotation.y = Math.sin(time * 0.05) * 0.03;

    camera.position.copy(cameraAt(p));
    const look = lookAt(p);
    // A little parallax from the pointer, around the framed subject.
    easedX += (pointerX - easedX) * (1 - Math.exp(-delta * 3));
    easedY += (pointerY - easedY) * (1 - Math.exp(-delta * 3));
    camera.lookAt(look);
    side.setFromMatrixColumn(camera.matrixWorld, 0);
    camera.position.addScaledVector(side, easedX * 0.35);
    camera.position.y = Math.max(0.6, camera.position.y + easedY * 0.2);
    camera.lookAt(look);

    composer.render(delta);

    if (onFrame) {
      layout.towers.forEach((tower, k) => {
        anchor.set(tower.base[0], tower.height + 0.5, tower.base[2]).project(camera);
        anchors[k].x = (anchor.x * 0.5 + 0.5) * canvas.clientWidth;
        anchors[k].y = (-anchor.y * 0.5 + 0.5) * canvas.clientHeight;
        anchors[k].visible = anchor.z < 1;
      });
      onFrame(p, anchors);
    }
    if (first) {
      first = false;
      onFirstFrame?.();
    }
  };

  resize();
  raf = requestAnimationFrame(frameOnce);

  return {
    setProgress(progress, glide = false) {
      const next = clamp01(progress);
      if (glide) rate = GLIDE;
      else if (next !== target) rate = FOLLOW;
      target = next;
      // The first position is taken as it is, so a reloaded page opens on its own frame.
      if (first) current = target;
    },
    setPointer(x, y) {
      pointerX = x;
      pointerY = y;
    },
    setActive(next) {
      if (next === active) return;
      active = next;
      cancelAnimationFrame(raf);
      if (active) {
        last = performance.now();
        raf = requestAnimationFrame(frameOnce);
      }
    },
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      disposables.forEach(item => item.dispose());
      hotMesh.dispose();
      bodyMesh.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}
