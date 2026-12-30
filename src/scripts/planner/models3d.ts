// 3D-модели участка: дом, гараж, растения, клумбы, машина, забор, трава, фонари и окружение. Всё строится кодом.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { fenceRuns, frontSide, isBuilding, isHole, isPaving, type Item, type Side } from './model';
import { contains, corners } from './geometry';
import { BLOOMS } from './sprites';
import { asphaltSurface, concreteSurface, plasterSurface, random, roofSurface, soilSurface, stoneSurface, woodSurface, type Surface } from './textures';
import type { Scene } from './view2d';

export type Kit = {
  night: boolean;
  /** упрощённая детализация для телефонов */
  lite: boolean;
  texture: (image: HTMLCanvasElement) => THREE.CanvasTexture;
};

const TURN: Record<Side, number> = { bottom: 0, top: Math.PI, right: Math.PI / 2, left: -Math.PI / 2 };
type V3 = [number, number, number];

let tuftCache: { key: string; matrices: Float32Array; colors: Float32Array } | null = null;

export function buildScene(kit: Kit, s: Scene) {
  const root = new THREE.Group();
  const { night } = kit;
  const materials = new Map<string, THREE.Material>();
  const cached = <T extends THREE.Material>(key: string, make: () => T) => {
    let m = materials.get(key) as T | undefined;
    if (!m) materials.set(key, (m = make()));
    return m;
  };
  const flat = (color: number, roughness = 0.85, metalness = 0) =>
    cached(`f:${color}:${roughness}:${metalness}`, () => new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  /** Материал с фактурой; UV у геометрии — в метрах */
  const surf = (key: string, make: () => Surface, roughness = 0.9, metalness = 0, side: THREE.Side = THREE.FrontSide) =>
    cached(`s:${key}:${side}`, () => {
      const source = make(), map = kit.texture(source.image);
      map.repeat.set(1 / source.w, 1 / source.h);
      return new THREE.MeshStandardMaterial({ map, roughness, metalness, side });
    });
  const lamp = () => cached('lamp', () => new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffc066, emissiveIntensity: night ? 3 : 0.15 }));
  const glass = () => cached('glass', () => new THREE.MeshStandardMaterial(night
    ? { color: 0xffe0ae, emissive: 0xffb257, emissiveIntensity: 1.5, roughness: 0.2 }
    : { color: 0x9cc4e4, emissive: 0x1b3550, emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.05 }));

  function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  /** Коробка с UV в метрах */
  function boxGeometry(w: number, h: number, d: number) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const size = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size[i >> 2][0], uv.getY(i) * size[i >> 2][1]);
    return g;
  }
  const box = (parent: THREE.Object3D, w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) => mesh(parent, boxGeometry(w, h, d), material, x, y, z);
  const round = (parent: THREE.Object3D, w: number, h: number, d: number, r: number, material: THREE.Material, x = 0, y = 0, z = 0) => mesh(parent, new RoundedBoxGeometry(w, h, d, 2, r), material, x, y, z);
  function rod(parent: THREE.Object3D, a: V3, b: V3, radius: number, material: THREE.Material, top = radius) {
    const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from);
    const m = mesh(parent, new THREE.CylinderGeometry(top, radius, dir.length(), 8), material);
    m.position.copy(from).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return m;
  }
  /** Грани из 3–4 точек, UV в метрах: u вдоль первого ребра, v вверх по скату */
  function faces(list: V3[][]) {
    const pos: number[] = [], uv: number[] = [];
    for (const f of list) {
      const origin = new THREE.Vector3(...f[0]);
      const along = new THREE.Vector3(...f[1]).sub(origin).normalize();
      for (const tri of f.length === 4 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 2]]) for (const i of tri) {
        const p = new THREE.Vector3(...f[i]);
        const rel = p.clone().sub(origin), u = rel.dot(along);
        pos.push(p.x, p.y, p.z);
        uv.push(u, rel.addScaledVector(along, -u).length());
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  }

  /* ---------- пятна света и тени ---------- */
  const spot = (inner: string, outer: string) => {
    const el = document.createElement('canvas');
    el.width = el.height = 64;
    const ctx = el.getContext('2d')!, g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, inner); g.addColorStop(1, outer);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(el);
  };
  const glowMap = spot('rgba(255,196,110,.75)', 'rgba(255,196,110,0)');
  const shadowMap = spot('rgba(0,0,0,.5)', 'rgba(0,0,0,0)');
  function glow(parent: THREE.Object3D, size: number, x: number, y: number, z: number) {
    if (!night) return;
    const sprite = new THREE.Sprite(cached('glow', () => new THREE.SpriteMaterial({ map: glowMap, blending: THREE.AdditiveBlending, depthWrite: false })));
    sprite.scale.setScalar(size);
    sprite.position.set(x, y, z);
    parent.add(sprite);
  }
  function contact(parent: THREE.Object3D, w: number, d: number) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), cached('contact', () => new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false })));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.075;
    parent.add(m);
  }

  /* ---------- дом и гараж ---------- */
  const plaster = () => surf('plaster', () => plasterSurface('#f1eadd'), 0.95);
  const stone = () => surf('stone', stoneSurface, 0.95);
  const roofing = (side: THREE.Side = THREE.DoubleSide) => surf('roof', () => roofSurface('#46505b'), 0.6, 0.15, side);
  const graphite = () => flat(0x30363d, 0.5, 0.35);
  const white = () => flat(0xf7f6f2, 0.6);
  const wood = () => surf('wood', () => woodSurface('#a8713f'), 0.65);

  function window3d(parent: THREE.Object3D, x: number, y: number, w: number, h: number, z: number) {
    box(parent, w + 0.14, h + 0.14, 0.08, graphite(), x, y, z + 0.02);
    box(parent, w, h, 0.07, glass(), x, y, z + 0.035);
    box(parent, 0.045, h, 0.03, graphite(), x, y, z + 0.075);
    box(parent, w, 0.045, 0.03, graphite(), x, y + h * 0.17, z + 0.075);
    box(parent, w + 0.3, 0.07, 0.22, flat(0xd9d3c6, 0.8), x, y - h / 2 - 0.11, z + 0.09);
    box(parent, w + 0.24, 0.1, 0.1, white(), x, y + h / 2 + 0.13, z + 0.04);
  }
  function lantern(parent: THREE.Object3D, x: number, y: number, z: number) {
    box(parent, 0.14, 0.05, 0.16, graphite(), x, y + 0.15, z + 0.07);
    box(parent, 0.11, 0.22, 0.11, lamp(), x, y, z + 0.07);
    glow(parent, 1.1, x, y, z + 0.18);
  }
  function porchLight(parent: THREE.Object3D, x: number, y: number, z: number) {
    if (!night) return;
    const light = new THREE.PointLight(0xffb566, 9, 9, 1.8);
    light.position.set(x, y, z);
    parent.add(light);
  }
  /** Обшивка по скатам: доски по свесу, водосточные желоба */
  function gutters(parent: THREE.Object3D, lines: [V3, V3][]) {
    for (const [a, b] of lines) rod(parent, a, b, 0.065, white());
  }

  function house(item: Item, items: Item[]) {
    const g = new THREE.Group(), H = 3.05, o = 0.55;
    const { side, along } = frontSide(item, region.has);
    contact(g, item.w * 1.45, item.h * 1.45);
    box(g, item.w, H, item.h, plaster(), 0, H / 2, 0);
    box(g, item.w + 0.14, 0.55, item.h + 0.14, stone(), 0, 0.275, 0);
    for (const x of [-item.w / 2, item.w / 2]) for (const z of [-item.h / 2, item.h / 2]) box(g, 0.2, H - 0.5, 0.2, white(), x, H / 2 + 0.25, z);

    (['bottom', 'top', 'right', 'left'] as Side[]).forEach((s) => {
      const facade = new THREE.Group();
      const horizontal = s === 'bottom' || s === 'top';
      const width = horizontal ? item.w : item.h, z = (horizontal ? item.h : item.w) / 2;
      const count = Math.max(1, Math.floor(width / 2.3));
      const flip = s === 'top' || s === 'right' ? -1 : 1; // направление оси стены после поворота
      const doorX = s === side ? THREE.MathUtils.clamp((along - width / 2) * flip, -width / 2 + 1.1, width / 2 - 1.1) : null;
      for (let i = 0; i < count; i++) {
        const x = -width / 2 + (width / count) * (i + 0.5);
        if (doorX !== null && Math.abs(x - doorX) < 1.75) continue;
        window3d(facade, x, 1.75, Math.min(1.45, width / count - 0.7), 1.35, z);
      }
      if (doorX !== null) {
        // деревянная вставка вокруг входа
        box(facade, 2.1, H - 0.56, 0.05, wood(), doorX, (H + 0.54) / 2, z + 0.025);
        for (let i = 0; i <= 14; i++) box(facade, 0.035, H - 0.56, 0.03, flat(0x6e4526, 0.7), doorX - 1.05 + i * 0.15, (H + 0.54) / 2, z + 0.062);
        box(facade, 1.2, 2.34, 0.1, graphite(), doorX, 1.45, z + 0.05);
        box(facade, 1.02, 2.2, 0.1, flat(0x5a3620, 0.45), doorX, 1.4, z + 0.07);
        box(facade, 0.16, 1.55, 0.03, glass(), doorX - 0.22, 1.5, z + 0.125);
        rod(facade, [doorX + 0.32, 1.1, z + 0.17], [doorX + 0.32, 1.7, z + 0.17], 0.022, flat(0xd8dde2, 0.2, 0.9));
        // крыльцо: навес на стойках и ступени
        box(facade, 2.5, 0.12, 1.35, graphite(), doorX, 2.83, z + 0.66);
        box(facade, 2.4, 0.05, 1.25, roofing(), doorX, 2.91, z + 0.64);
        for (const x of [doorX - 1.13, doorX + 1.13]) box(facade, 0.11, 2.75, 0.11, graphite(), x, 1.42, z + 1.2);
        box(facade, 2.5, 0.16, 1.4, stone(), doorX, 0.14, z + 0.7);
        box(facade, 1.8, 0.14, 0.45, stone(), doorX, 0.07, z + 1.58);
        box(facade, 0.85, 0.025, 0.5, flat(0x4a3b2c, 1), doorX, 0.235, z + 0.5);
        lantern(facade, doorX - 0.82, 2.0, z + 0.06);
        lantern(facade, doorX + 0.82, 2.0, z + 0.06);
        porchLight(facade, doorX, 2.45, z + 0.9);
        for (const x of [doorX - 1.5, doorX + 1.5]) { // вазоны
          if (Math.abs(x) > width / 2 - 0.2) continue;
          round(facade, 0.42, 0.45, 0.42, 0.06, graphite(), x, 0.23, z + 0.4);
          leaves(facade, 90, 0.09, [0x3f7a2c, 0x5a9a38, 0x74b347], item.id + x, (r) => sphere(r, x, 0.62, z + 0.4, 0.27, 0.24));
        }
      }
      facade.rotation.y = TURN[s];
      g.add(facade);
    });

    const hw = item.w / 2 + o, hd = item.h / 2 + o, top = H + Math.min(item.w, item.h) * 0.3 + 0.35;
    const wide = hw >= hd, r = Math.abs(hw - hd);
    const tl: V3 = [-hw, H, -hd], tr: V3 = [hw, H, -hd], br: V3 = [hw, H, hd], bl: V3 = [-hw, H, hd];
    const a: V3 = wide ? [-r, top, 0] : [0, top, -r], b: V3 = wide ? [r, top, 0] : [0, top, r];
    mesh(g, faces(wide
      ? [[bl, br, b, a], [br, tr, b], [tr, tl, a, b], [tl, bl, a]]
      : [[bl, br, b], [br, tr, a, b], [tr, tl, a], [tl, bl, b, a]]), roofing());
    // коньки, свесы, желоба и водостоки
    const cap = graphite();
    for (const [from, to] of [[tl, a], [bl, wide ? a : b], [tr, wide ? b : a], [br, b], [a, b]] as [V3, V3][]) rod(g, from, to, 0.085, cap);
    box(g, hw * 2, 0.06, hd * 2, white(), 0, H - 0.04, 0);
    gutters(g, [[tl, tr], [tr, br], [br, bl], [bl, tl]]);
    for (const [x, z] of [[-1, 1], [1, -1]]) {
      rod(g, [x * (hw - 0.05), H - 0.05, z * (hd - 0.05)], [x * (item.w / 2 + 0.09), H - 0.45, z * (item.h / 2 + 0.09)], 0.04, white());
      rod(g, [x * (item.w / 2 + 0.09), H - 0.45, z * (item.h / 2 + 0.09)], [x * (item.w / 2 + 0.09), 0.1, z * (item.h / 2 + 0.09)], 0.045, white());
    }
    const cx = wide ? r * 0.6 : hw * 0.35, cz = wide ? -hd * 0.35 : r * 0.6;
    box(g, 0.55, 1.7, 0.55, surf('brick', () => plasterSurface('#96503c'), 0.95), cx, top - 0.4, cz);
    box(g, 0.7, 0.1, 0.7, flat(0xc9c2b4), cx, top + 0.5, cz);
    for (const d of [-0.12, 0.12]) rod(g, [cx + d, top + 0.5, cz], [cx + d, top + 0.82, cz], 0.075, graphite());
    return g;
  }

  function garage(item: Item, items: Item[]) {
    const g = new THREE.Group(), H = 2.75, o = 0.35;
    const { side } = frontSide(item, region.has);
    const horizontal = side === 'bottom' || side === 'top';
    const w = horizontal ? item.w : item.h, d = horizontal ? item.h : item.w;
    contact(g, w * 1.45, d * 1.45);
    box(g, w, H, d, plaster(), 0, H / 2, 0);
    box(g, w + 0.12, 0.3, d + 0.12, stone(), 0, 0.15, 0);
    const gw = Math.min(w - 0.7, 3.3), z = d / 2;
    box(g, gw + 0.22, 2.42, 0.08, graphite(), 0, 1.21, z + 0.02);
    for (let i = 0; i < 5; i++) round(g, gw, 0.43, 0.06, 0.015, flat(0x3b424a, 0.45, 0.45), 0, 0.245 + i * 0.45, z + 0.055);
    for (let i = 0; i < 4; i++) box(g, gw / 5.5, 0.2, 0.02, glass(), -gw * 0.33 + (i * gw * 0.66) / 3, 2.045, z + 0.09);
    box(g, 0.3, 0.05, 0.05, flat(0xd8dde2, 0.2, 0.9), 0, 0.72, z + 0.11);
    for (const x of [-gw / 2 - 0.3, gw / 2 + 0.3]) if (Math.abs(x) < w / 2 - 0.1) lantern(g, x, 2.15, z);
    porchLight(g, 0, 2.6, z + 1);

    const top = H + Math.min(1.35, w * 0.23), hw = w / 2 + o, hd = d / 2 + o;
    const L: V3 = [-hw, H, hd], Lb: V3 = [-hw, H, -hd], R: V3 = [hw, H, hd], Rb: V3 = [hw, H, -hd], T: V3 = [0, top, hd], Tb: V3 = [0, top, -hd];
    mesh(g, faces([[L, T, Tb, Lb], [Rb, Tb, T, R]]), roofing());
    mesh(g, faces([[[-w / 2, H, z], [w / 2, H, z], [0, top - 0.08, z]], [[w / 2, H, -z], [-w / 2, H, -z], [0, top - 0.08, -z]]]), plaster());
    for (const [a, b] of [[L, T], [T, R], [Lb, Tb], [Tb, Rb]] as [V3, V3][]) rod(g, a, b, 0.075, white());
    rod(g, T, Tb, 0.09, graphite());
    gutters(g, [[L, Lb], [R, Rb]]);
    g.rotation.y = TURN[side];
    return g;
  }

  /* ---------- растения ---------- */
  const leafShape = new THREE.BufferGeometry();
  leafShape.setAttribute('position', new THREE.Float32BufferAttribute([0, -0.5, 0, 0.3, -0.12, 0.08, 0.2, 0.28, 0.05, 0, 0.52, 0, -0.2, 0.28, 0.05, -0.3, -0.12, 0.08], 3));
  leafShape.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]);
  leafShape.computeVertexNormals();
  const leafMaterial = () => cached('leaf', () => new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide }));
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  type Placed = [number, number, number];

  function sphere(rand: () => number, x: number, y: number, z: number, r: number, ry = r): Placed {
    const a = rand() * Math.PI * 2, b = Math.acos(2 * rand() - 1), d = Math.cbrt(rand() * 0.75 + 0.25);
    return [x + Math.sin(b) * Math.cos(a) * r * d, y + Math.cos(b) * ry * d, z + Math.sin(b) * Math.sin(a) * r * d];
  }
  /** Облако листьев одной сеткой: place даёт положение каждого */
  function leaves(parent: THREE.Object3D, count: number, size: number, colors: number[], seed: number, place: (rand: () => number, i: number) => Placed, geometry = leafShape) {
    const rand = random(Math.round(seed * 977) + 5);
    const n = Math.max(1, Math.round(count * (kit.lite ? 0.55 : 1)));
    const m = new THREE.InstancedMesh(geometry.clone(), leafMaterial(), n);
    let low = Infinity, high = -Infinity;
    const at = Array.from({ length: n }, (_, i) => { const p = place(rand, i); low = Math.min(low, p[1]); high = Math.max(high, p[1]); return p; });
    at.forEach((p, i) => {
      dummy.position.set(...p);
      dummy.rotation.set(rand() * 6.3, rand() * 6.3, rand() * 6.3);
      dummy.scale.setScalar(size * (0.75 + rand() * 0.6) * (kit.lite ? 1.3 : 1));
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      // выше — светлее
      const k = (p[1] - low) / (high - low || 1);
      const tone = Math.max(0, Math.min(colors.length - 1, Math.floor(k * colors.length + (rand() - 0.5) * 1.5)));
      m.setColorAt(i, tint.setHex(colors[tone]));
    });
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function tree(item: Item) {
    const g = new THREE.Group(), r = Math.min(item.w, item.h) / 2;
    const bark = flat(0x6a4b32, 1), trunk = 1.15 + r * 0.55, mid = trunk + r * 0.72;
    contact(g, r * 2.4, r * 2.4);
    rod(g, [0, 0, 0], [0, trunk, 0], r * 0.12, bark, r * 0.075);
    const clumps: V3[] = [[0, mid + r * 0.25, 0]];
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047 + item.id;
      clumps.push([Math.cos(a) * r * 0.52, mid + ((i % 3) - 1) * r * 0.22, Math.sin(a) * r * 0.52]);
      if (i % 2 === 0) rod(g, [0, trunk - 0.15, 0], clumps[i + 1], r * 0.055, bark, r * 0.02);
    }
    leaves(g, 1500 * Math.min(1.6, r), 0.2, [0x2f5a22, 0x3f7229, 0x549032, 0x6dab3e, 0x8ac44f], item.id, (rand, i) => {
      const [x, y, z] = clumps[i % clumps.length];
      return sphere(rand, x, y, z, r * (i % clumps.length ? 0.48 : 0.6), r * 0.46);
    });
    return g;
  }

  function thuja(item: Item) {
    const g = new THREE.Group(), r = Math.min(item.w, item.h) / 2, h = 1.35 + r * 2.2;
    contact(g, r * 2.6, r * 2.6);
    mesh(g, new THREE.ConeGeometry(r * 0.72, h * 0.92, 12), flat(0x1f4223, 1), 0, h * 0.48, 0);
    leaves(g, 900, 0.14, [0x1f4a25, 0x2a5e2c, 0x367234, 0x47883d, 0x5da049], item.id, (rand) => {
      const k = Math.pow(rand(), 1.15), a = rand() * Math.PI * 2;
      const radius = r * Math.pow(1 - k, 0.65) * (0.82 + rand() * 0.24) + 0.02;
      return [Math.cos(a) * radius, 0.08 + k * h, Math.sin(a) * radius];
    });
    return g;
  }

  const petal = new THREE.IcosahedronGeometry(0.5, 0);
  petal.scale(1, 0.55, 1);
  function blooms(parent: THREE.Object3D, count: number, size: number, color: number, seed: number, place: (rand: () => number) => Placed) {
    leaves(parent, count, size, [color], seed, (rand) => place(rand), petal);
  }

  function bush(item: Item) {
    const g = new THREE.Group(), r = Math.min(item.w, item.h) / 2;
    contact(g, r * 2.5, r * 2.5);
    leaves(g, 650 * Math.max(0.7, Math.min(2, r * 1.6)), 0.12, [0x36631f, 0x487c28, 0x5f9833, 0x78b040], item.id, (rand) => sphere(rand, 0, r * 0.68, 0, r * 0.95, r * 0.75));
    if (item.id % 3 !== 2) {
      blooms(g, 70 * Math.max(0.8, r * 2), 0.085, item.id % 3 === 0 ? 0xfbf8ee : 0xee8fb4, item.id + 3, (rand) => {
        const a = rand() * Math.PI * 2, b = rand() * 1.25;
        return [Math.sin(b) * Math.cos(a) * r * 0.95, r * 0.68 + Math.cos(b) * r * 0.75, Math.sin(b) * Math.sin(a) * r * 0.95];
      });
    }
    return g;
  }

  function flowers(item: Item) {
    const g = new THREE.Group(), { w, h } = item;
    box(g, w, 0.14, h, surf('soil', soilSurface, 1), 0, 0.07, 0);
    const edge = surf('edge', () => concreteSurface('#c6bfb0'), 0.95);
    for (const z of [-h / 2 + 0.05, h / 2 - 0.05]) box(g, w, 0.22, 0.1, edge, 0, 0.11, z);
    for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) box(g, 0.1, 0.22, h - 0.2, edge, x, 0.11, 0);
    const spots = Math.max(3, Math.round(w * h * 11));
    const rand = random(item.id * 131 + 7);
    const plants = Array.from({ length: spots }, () => [(rand() - 0.5) * (w - 0.45), (rand() - 0.5) * (h - 0.45)]);
    leaves(g, spots * 26, 0.11, [0x3f7a2a, 0x559534, 0x6fae40], item.id, (r, i) => { const [x, z] = plants[i % spots]; return sphere(r, x, 0.24, z, 0.14, 0.09); });
    // цветы группами по цвету
    for (let group = 0; group < 4; group++) {
      const mine = plants.filter(([x]) => Math.min(3, Math.floor((x / w + 0.5) * 4)) === group);
      if (!mine.length) continue;
      let i = 0;
      blooms(g, mine.length * 8, 0.085, parseInt(BLOOMS[(group + item.id) % BLOOMS.length].slice(1), 16), item.id + group, (r) => {
        const [x, z] = mine[i++ % mine.length];
        return [x + (r() - 0.5) * 0.2, 0.32 + r() * 0.08, z + (r() - 0.5) * 0.2];
      });
    }
    return g;
  }

  /* ---------- машина ---------- */
  function car(item: Item) {
    const g = new THREE.Group();
    const W = Math.min(item.w, item.h), L = Math.max(item.w, item.h);
    const gloss = (key: string, color: number, metalness: number) => cached(`car:${key}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness, clearcoat: 1, clearcoatRoughness: 0.08 }));
    const paint = gloss('paint', 0xe9ebe7, 0.25), black = gloss('black', 0x14171a, 0.3);
    const windows = cached('car:glass', () => new THREE.MeshPhysicalMaterial({ color: 0x1c2b38, roughness: 0.04, metalness: 0.75, clearcoat: 1 }));
    const trim = flat(0x2b2f33, 0.8), chrome = flat(0xd3d8dd, 0.18, 0.95);
    const part = (w: number, h: number, d: number, r: number, m: THREE.Material, x: number, y: number, z: number) => mesh(g, new RoundedBoxGeometry(w, h, d, 4, r), m, x, y, z);
    contact(g, item.w * 1.25, item.h * 1.12);

    part(W * 0.94, 0.66, L * 0.97, 0.16, paint, 0, 0.78, 0);
    part(W * 0.96, 0.22, L * 0.9, 0.06, trim, 0, 0.5, 0);
    part(W * 0.88, 0.11, L * 0.27, 0.045, paint, 0, 1.13, L * 0.335);
    const profile = new THREE.Shape([[L * 0.2, 1.08], [L * 0.09, 1.7], [-L * 0.44, 1.7], [-L * 0.478, 1.08]].map(([z, y]) => new THREE.Vector2(z, y)));
    mesh(g, new THREE.ExtrudeGeometry(profile, { depth: W * 0.86, bevelEnabled: false }), windows, W * 0.43, 0, 0).rotation.y = -Math.PI / 2;
    for (const x of [-W * 0.432, W * 0.432]) {
      for (const [z, t, m] of [[-L * 0.05, 0.08, black], [-L * 0.255, 0.08, black], [-L * 0.445, 0.16, paint]] as [number, number, THREE.Material][]) box(g, 0.03, 0.62, t, m, x, 1.39, z);
      box(g, 0.05, 0.05, L * 0.62, chrome, x, 1.1, -L * 0.14);
    }
    part(W * 0.88, 0.12, L * 0.56, 0.05, black, 0, 1.76, -L * 0.17);
    for (const x of [-W * 0.34, W * 0.34]) box(g, 0.06, 0.05, L * 0.46, chrome, x, 1.85, -L * 0.18);

    const R = 0.43, wheelX = W / 2 - 0.14;
    for (const x of [-wheelX, wheelX]) for (const z of [-L * 0.31, L * 0.31]) {
      const out = Math.sign(x);
      mesh(g, new THREE.TorusGeometry(R - 0.1, 0.11, 10, 28), flat(0x151719, 0.95), x, R, z).rotation.y = Math.PI / 2;
      mesh(g, new THREE.CylinderGeometry(R * 0.66, R * 0.66, 0.24, 28), black, x, R, z).rotation.z = Math.PI / 2;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        box(g, 0.025, R * 0.6, 0.065, chrome, x + out * 0.125, R + Math.cos(a) * R * 0.32, z + Math.sin(a) * R * 0.32).rotation.x = a;
      }
      mesh(g, new THREE.TorusGeometry(R * 0.66, 0.022, 8, 28), chrome, x + out * 0.125, R, z).rotation.y = Math.PI / 2;
      mesh(g, new THREE.CylinderGeometry(0.07, 0.07, 0.3, 12), chrome, x, R, z).rotation.z = Math.PI / 2;
      mesh(g, new THREE.TorusGeometry(R + 0.06, 0.055, 6, 24, Math.PI), trim, out * W * 0.47, R, z).rotation.y = Math.PI / 2;
    }
    const front = L * 0.485;
    box(g, W * 0.5, 0.24, 0.04, black, 0, 0.87, front);
    for (const y of [0.82, 0.87, 0.92]) box(g, W * 0.46, 0.018, 0.02, chrome, 0, y, front + 0.025);
    for (const x of [-W * 0.35, W * 0.35]) {
      box(g, W * 0.17, 0.09, 0.04, lamp(), x, 0.92, front);
      box(g, 0.09, 0.36, 0.04, cached('tail', () => new THREE.MeshStandardMaterial({ color: 0xc8301f, emissive: 0x57100a, roughness: 0.2 })), x * 1.04, 0.88, -front);
    }
    for (const z of [front, -front]) box(g, W * 0.6, 0.16, 0.05, trim, 0, 0.56, z);
    for (const x of [-1, 1]) part(0.24, 0.15, 0.12, 0.045, black, x * (W / 2 + 0.05), 1.2, L * 0.15);
    if (item.w > item.h) g.rotation.y = Math.PI / 2;
    return g;
  }

  /* ---------- участок: забор, трава, фонари ---------- */
  const { field, items, region } = s;
  const X = (x: number) => x - field.w / 2, Z = (y: number) => y - field.h / 2;

  function fence() {
    const post = graphite(), slat = wood(), H = 1.25;
    for (const { side, length, runs } of fenceRuns(region.has, field)) {
      const at = (a: number, y: number): V3 => side === 'top' ? [X(a), y, Z(0)] : side === 'bottom' ? [X(a), y, Z(field.h)] : side === 'left' ? [X(0), y, Z(a)] : [X(field.w), y, Z(a)];
      const horizontal = side === 'top' || side === 'bottom';
      for (const [a, b] of runs) {
        const n = Math.max(1, Math.round((b - a) / 2.2));
        for (let i = 0; i <= n; i++) {
          const p = a + ((b - a) * i) / n;
          const gate = (i === 0 && a > 0.01) || (i === n && b < length - 0.01);
          if (gate) {
            box(root, 0.36, H + 0.3, 0.36, stone(), ...at(p, (H + 0.3) / 2));
            box(root, 0.46, 0.09, 0.46, flat(0xd5cec0), ...at(p, H + 0.34));
            mesh(root, new THREE.SphereGeometry(0.09, 16, 12), lamp(), ...at(p, H + 0.47));
            const [gx, gy, gz] = at(p, H + 0.47);
            glow(root, 1.3, gx, gy, gz);
          } else box(root, 0.09, H + 0.08, 0.09, post, ...at(p, (H + 0.08) / 2));
        }
        for (let row = 0; row < 6; row++) box(root, horizontal ? b - a : 0.035, 0.13, horizontal ? 0.035 : b - a, slat, ...at((a + b) / 2, 0.22 + row * 0.19));
      }
    }
  }

  const covered = (x: number, y: number) =>
    region.has(x, y) || items.some((i) => (isBuilding(i) || isHole(i) || i.kind === 'car') && contains(i, x, y));

  function grass() {
    const blades: number[] = [];
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26, lean = 0.35 + (i % 3) * 0.12, dx = Math.cos(a), dz = Math.sin(a);
      blades.push(-dz * 0.07, 0, dx * 0.07, dz * 0.07, 0, -dx * 0.07, dx * lean, 1, dz * lean);
    }
    const tuft = new THREE.BufferGeometry();
    tuft.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
    // нормали вверх: травинки освещаются как газон, без чёрных изнанок
    tuft.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: blades.length / 3 }, () => [0, 1, 0]).flat(), 3));
    const { matrices, colors } = tufts();
    const m = new THREE.InstancedMesh(tuft, cached('tuft', () => new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide })), matrices.length / 16);
    m.instanceMatrix.array.set(matrices);
    m.instanceColor = new THREE.InstancedBufferAttribute(colors.slice(), 3);
    m.receiveShadow = true;
    root.add(m);
  }

  /** Расстановка травинок. Долгая, поэтому пересчитывается только после перестановок на участке */
  function tufts() {
    const blockers = items.filter((i) => isBuilding(i) || isHole(i) || i.kind === 'car').map(corners);
    const key = JSON.stringify([field, region.polys, blockers, kit.lite]);
    if (tuftCache?.key === key) return tuftCache;
    // занятые места рисуем на холсте 10 точек на метр: так любые углы проверяются одним чтением
    const cols = Math.ceil(field.w * 10) + 1, rows = Math.ceil(field.h * 10) + 1;
    const mask = document.createElement('canvas');
    mask.width = cols; mask.height = rows;
    const ctx = mask.getContext('2d', { willReadFrequently: true })!;
    ctx.scale(10, 10);
    ctx.lineJoin = 'round';
    const trace = (ring: { x: number; y: number }[]) => { ring.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); };
    ctx.beginPath();
    for (const { outer, holes } of region.polys) for (const ring of [outer, ...holes]) trace(ring);
    ctx.fill();
    ctx.lineWidth = 0.34; ctx.stroke(); // отступ 17 см под бордюр
    for (const ring of blockers) { ctx.beginPath(); trace(ring); ctx.fill(); ctx.lineWidth = 0.1; ctx.stroke(); }
    const busy = ctx.getImageData(0, 0, cols, rows).data;
    const count = Math.round(Math.min(26000, field.w * field.h * 80) * (kit.lite ? 0.35 : 1));
    const step = Math.sqrt((field.w * field.h) / count), rand = random(41);
    const palette = [0x6fa23a, 0x83b446, 0x5d9032, 0x9ac653, 0x76a93f].map((c) => new THREE.Color(c));
    const matrices: number[] = [], colors: number[] = [];
    for (let x = step / 2; x < field.w; x += step) for (let y = step / 2; y < field.h; y += step) {
      const px = x + (rand() - 0.5) * step, py = y + (rand() - 0.5) * step;
      const size = 0.055 + rand() * 0.05;
      if (busy[(Math.floor(py * 10) * cols + Math.floor(px * 10)) * 4 + 3] > 100) continue;
      dummy.position.set(X(px), 0, Z(py));
      dummy.rotation.set(0, rand() * 6.3, 0);
      dummy.scale.set(size * 0.8, size, size * 0.8);
      dummy.updateMatrix();
      matrices.push(...dummy.matrix.elements);
      // пятна потемнее и посветлее, как полосы на плане
      tint.copy(palette[Math.floor(rand() * palette.length)]).multiplyScalar(Math.floor(px / 1.3) % 2 ? 0.9 : 1.08);
      colors.push(tint.r, tint.g, tint.b);
    }
    return (tuftCache = { key, matrices: new Float32Array(matrices), colors: new Float32Array(colors) });
  }

  /** Садовые фонари вдоль дорожек — только вечером */
  function lamps() {
    const placed: [number, number][] = [];
    for (const e of region.edges) {
      for (const k of [0.25, 0.75]) {
        const x = e.x1 + (e.x2 - e.x1) * k + e.nx * 0.28, y = e.y1 + (e.y2 - e.y1) * k + e.ny * 0.28;
        if (x < 0.2 || y < 0.2 || x > field.w - 0.2 || y > field.h - 0.2 || placed.length >= 26 || covered(x, y) || placed.some(([a, b]) => Math.hypot(a - x, b - y) < 2.6)) continue;
        placed.push([x, y]);
        box(root, 0.06, 0.46, 0.06, graphite(), X(x), 0.23, Z(y));
        box(root, 0.11, 0.1, 0.11, lamp(), X(x), 0.51, Z(y));
        box(root, 0.16, 0.03, 0.16, graphite(), X(x), 0.575, Z(y));
        glow(root, 1.2, X(x), 0.5, Z(y));
      }
    }
  }

  /** Улица перед участком и деревья вдали */
  function surroundings() {
    const zRoad = field.h / 2 + 3.6;
    const road = box(root, 260, 0.02, 4.6, surf('asphalt', asphaltSurface, 0.95), 0, -0.012, zRoad);
    road.castShadow = false;
    for (const d of [-2.45, 2.45]) box(root, 260, 0.1, 0.22, surf('roadcurb', () => concreteSurface('#bdb8ac')), 0, 0.02, zRoad + d);
    for (let x = -120; x < 120; x += 4) box(root, 2, 0.008, 0.12, white(), x, 0.002, zRoad);
    const reach = Math.max(field.w, field.h), rand = random(9), count = kit.lite ? 70 : 170;
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), cached('far', () => new THREE.MeshStandardMaterial({ roughness: 1 })), count * 3);
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 1, 6), flat(0x5f4632, 1), count);
    let c = 0;
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2, d = reach * (1.35 + rand() * 2.8);
      const x = Math.cos(a) * d;
      let z = Math.sin(a) * d;
      if (Math.abs(z - zRoad) < 5) z = zRoad + 6 + rand() * 6;
      const size = 0.9 + rand() * 1.3;
      dummy.rotation.set(0, rand() * 6.3, 0);
      dummy.position.set(x, size * 0.7, z); dummy.scale.set(1, size * 1.4, 1); dummy.updateMatrix(); trunks.setMatrixAt(i, dummy.matrix);
      for (const [dx, dy, k] of [[0, 1.9, 1], [0.6, 1.45, 0.7], [-0.55, 1.6, 0.65]]) {
        dummy.position.set(x + dx * size, dy * size, z + dx * size * 0.4); dummy.scale.setScalar(size * k); dummy.updateMatrix();
        crowns.setMatrixAt(c, dummy.matrix);
        crowns.setColorAt(c++, tint.setHex([0x42702c, 0x548636, 0x37602a, 0x6a9b3f][i % 4]));
      }
    }
    crowns.castShadow = true;
    root.add(crowns, trunks);
  }

  for (const item of items) {
    const make = { house: () => house(item, items), garage: () => garage(item, items), tree: () => tree(item), thuja: () => thuja(item), bush: () => bush(item), flowers: () => flowers(item), car: () => car(item), area: null, path: null }[item.kind];
    if (!make || (isPaving(item))) continue;
    const g = make();
    g.position.set(X(item.x + item.w / 2), 0, Z(item.y + item.h / 2));
    if (item.angle) g.rotation.y = (-item.angle * Math.PI) / 180;
    root.add(g);
  }
  if (s.fence) fence();
  grass();
  if (night) lamps();
  surroundings();
  leafShape.dispose();
  petal.dispose();
  return root;
}
