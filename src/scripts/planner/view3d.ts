// 3D-вид участка (Three.js). Загружается только при переключении в 3D.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { frontSide, isBuilding, isPlant, type Item, type Side } from './model';
import { canvas, concreteSurface, grassSurface, type Surface } from './textures';
import type { Scene } from './view2d';

const TURN: Record<Side, number> = { bottom: 0, top: Math.PI, right: Math.PI / 2, left: -Math.PI / 2 };

function stripes(base: string, line: string, rows: number) {
  const [el, ctx] = canvas(128, 128);
  ctx.fillStyle = base; ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < rows; i++) {
    const y = (i * 128) / rows;
    ctx.fillStyle = line; ctx.fillRect(0, y, 128, 4);
    ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(0, y + 4, 128, 3);
    ctx.fillStyle = 'rgba(0,0,0,.12)';
    for (let x = i % 2 ? 0 : 16; x < 128; x += 32) ctx.fillRect(x, y, 2, 128 / rows);
  }
  return el;
}
function sky(night: boolean) {
  const [el, ctx] = canvas(8, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  if (night) { g.addColorStop(0, '#0b1226'); g.addColorStop(1, '#3a3f5c'); }
  else { g.addColorStop(0, '#7fb2e5'); g.addColorStop(1, '#e6eef2'); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, 8, 256);
  return el;
}

export function create3d(host: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.className = 'block size-full touch-none';
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = 1.42;
  controls.minDistance = 4;
  controls.maxDistance = 90;

  const hemi = new THREE.HemisphereLight(0xffffff, 0x55663f, 1.5);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(hemi, sun);

  const textures = new Map<HTMLCanvasElement, THREE.CanvasTexture>();
  const texture = (image: HTMLCanvasElement, rx = 1, ry = 1) => {
    let t = textures.get(image);
    if (!t) {
      t = new THREE.CanvasTexture(image);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      textures.set(image, t);
    }
    t.repeat.set(rx, ry);
    return t;
  };
  const roofTiles = stripes('#a2503c', 'rgba(0,0,0,.28)', 5);
  const metal = stripes('#59626b', 'rgba(0,0,0,.2)', 4);
  const gate = stripes('#cfd4da', 'rgba(0,0,0,.25)', 6);
  const skies = { day: texture(sky(false)), night: texture(sky(true)) };

  let content = new THREE.Group();
  scene.add(content);
  let frame = 0, size = { w: 0, h: 0 }, framed = '';

  const render = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => renderer.render(scene, camera)); };
  controls.addEventListener('change', render);

  const std = (opts: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...opts });
  function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  const box = (parent: THREE.Object3D, w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) => mesh(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);

  /** Грани из точек (по 3 или 4), UV в метрах */
  function faces(list: number[][][]) {
    const pos: number[] = [], uv: number[] = [];
    for (const f of list) {
      const origin = new THREE.Vector3(...(f[0] as [number, number, number]));
      const along = new THREE.Vector3(...(f[1] as [number, number, number])).sub(origin).normalize();
      for (const tri of f.length === 4 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 2]]) for (const i of tri) {
        const p = new THREE.Vector3(...(f[i] as [number, number, number]));
        const rel = p.clone().sub(origin), u = rel.dot(along);
        pos.push(p.x, p.y, p.z);
        uv.push(u, rel.sub(along.clone().multiplyScalar(u)).length());
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  }

  function house(item: Item, items: Item[], night: boolean) {
    const g = new THREE.Group(), H = 2.8, o = 0.45;
    const { side, along } = frontSide(item, items);
    const wall = std({ color: 0xf0e7d6 }), trim = std({ color: 0xffffff }), door = std({ color: 0x6b432b });
    const glass = std({ color: night ? 0xffd27a : 0x35506b, emissive: night ? 0xffb347 : 0x000000, emissiveIntensity: night ? 1.4 : 0, roughness: 0.15, metalness: 0.3 });
    box(g, item.w, H, item.h, wall, 0, H / 2, 0);
    box(g, item.w + 0.1, 0.45, item.h + 0.1, std({ color: 0x776d63 }), 0, 0.225, 0);
    // окна и дверь по всем четырём стенам
    (['bottom', 'top', 'right', 'left'] as Side[]).forEach((s) => {
      const facade = new THREE.Group();
      const horizontal = s === 'bottom' || s === 'top';
      const width = horizontal ? item.w : item.h, depth = (horizontal ? item.h : item.w) / 2;
      const count = Math.max(1, Math.floor(width / 2.2));
      const flip = s === 'top' || s === 'right' ? -1 : 1; // направление оси стены после поворота
      const doorX = s === side ? THREE.MathUtils.clamp((along - width / 2) * flip, -width / 2 + 0.7, width / 2 - 0.7) : null;
      for (let i = 0; i < count; i++) {
        const x = -width / 2 + (width / count) * (i + 0.5);
        if (doorX !== null && Math.abs(x - doorX) < 1.3) continue;
        box(facade, 1.2, 1.2, 0.05, trim, x, 1.6, depth + 0.02);
        box(facade, 1.04, 1.04, 0.05, glass, x, 1.6, depth + 0.04);
        box(facade, 0.05, 1.04, 0.02, trim, x, 1.6, depth + 0.075);
        box(facade, 1.36, 0.08, 0.16, trim, x, 0.96, depth + 0.07);
      }
      if (doorX !== null) {
        box(facade, 1.15, 2.25, 0.06, trim, doorX, 1.12, depth + 0.03);
        box(facade, 0.95, 2.1, 0.06, door, doorX, 1.06, depth + 0.06);
        box(facade, 1.8, 0.1, 0.9, std({ color: 0x8e4a3a }), doorX, 2.45, depth + 0.4);
        box(facade, 1.5, 0.14, 0.6, std({ color: 0x9a958c }), doorX, 0.07, depth + 0.3);
      }
      facade.rotation.y = TURN[s];
      g.add(facade);
    });
    const hw = item.w / 2 + o, hd = item.h / 2 + o, top = H + Math.min(item.w, item.h) * 0.3 + 0.2;
    const wide = hw >= hd, r = Math.abs(hw - hd);
    const [tl, tr, br, bl] = [[-hw, H, -hd], [hw, H, -hd], [hw, H, hd], [-hw, H, hd]];
    const a = wide ? [-r, top, 0] : [0, top, -r], b = wide ? [r, top, 0] : [0, top, r];
    const roof = std({ map: texture(roofTiles), side: THREE.DoubleSide, roughness: 0.75 });
    mesh(g, faces(wide
      ? [[bl, br, b, a], [br, tr, b], [tr, tl, a, b], [tl, bl, a]]
      : [[bl, br, b], [br, tr, a, b], [tr, tl, a], [tl, bl, b, a]]), roof);
    box(g, hw * 2 - 0.1, 0.08, hd * 2 - 0.1, trim, 0, H - 0.01, 0);
    const chimneyX = wide ? r * 0.6 : hw * 0.35, chimneyZ = wide ? -hd * 0.35 : r * 0.6;
    box(g, 0.45, 1.5, 0.45, std({ color: 0x7d3f30 }), chimneyX, top - 0.35, chimneyZ);
    box(g, 0.58, 0.1, 0.58, std({ color: 0x3a3f45 }), chimneyX, top + 0.42, chimneyZ);
    return g;
  }

  function garage(item: Item, items: Item[]) {
    const g = new THREE.Group(), H = 2.5, o = 0.25;
    const { side } = frontSide(item, items);
    const horizontal = side === 'bottom' || side === 'top';
    const w = horizontal ? item.w : item.h, d = horizontal ? item.h : item.w;
    const wall = std({ color: 0xded8cc });
    box(g, w, H, d, wall, 0, H / 2, 0);
    const gw = Math.min(w - 0.6, 3.2);
    box(g, gw + 0.2, 2.25, 0.05, std({ color: 0x59626b }), 0, 1.12, d / 2 + 0.01);
    box(g, gw, 2.15, 0.05, std({ map: texture(gate), roughness: 0.5 }), 0, 1.07, d / 2 + 0.04);
    const top = H + Math.min(1.3, w * 0.22), hw = w / 2 + o, hd = d / 2 + o;
    const roof = std({ map: texture(metal), side: THREE.DoubleSide, roughness: 0.55, metalness: 0.2 });
    mesh(g, faces([[[-hw, H, hd], [-hw, H, -hd], [0, top, -hd], [0, top, hd]], [[hw, H, -hd], [hw, H, hd], [0, top, hd], [0, top, -hd]]]), roof);
    mesh(g, faces([[[-w / 2, H, d / 2], [w / 2, H, d / 2], [0, top - 0.06, d / 2]], [[w / 2, H, -d / 2], [-w / 2, H, -d / 2], [0, top - 0.06, -d / 2]]]), std({ color: 0xded8cc, side: THREE.DoubleSide }));
    g.rotation.y = TURN[side];
    return g;
  }

  function plant(item: Item) {
    const g = new THREE.Group(), r = Math.min(item.w, item.h) / 2;
    const greens = [0x4d7d31, 0x5d9139, 0x6fa344].map((c) => std({ color: c, flatShading: true }));
    const blob = (radius: number, x: number, y: number, z: number, i: number, squash = 1) => {
      const m = mesh(g, new THREE.IcosahedronGeometry(radius, 1), greens[i % 3], x, y, z);
      m.scale.y = squash;
      m.rotation.set(i, i * 2.1 + item.id, 0);
    };
    if (item.kind === 'tree') {
      const h = 1 + r * 0.7;
      mesh(g, new THREE.CylinderGeometry(r * 0.08, r * 0.13, h, 8), std({ color: 0x6b4a2e }), 0, h / 2, 0);
      blob(r * 0.8, 0, h + r * 0.45, 0, 0);
      blob(r * 0.55, r * 0.45, h + r * 0.2, r * 0.2, 1);
      blob(r * 0.55, -r * 0.4, h + r * 0.3, -r * 0.3, 2);
      blob(r * 0.5, -r * 0.1, h + r, r * 0.15, 1);
    } else {
      blob(r * 0.75, 0, r * 0.55, 0, 1, 0.8);
      blob(r * 0.55, r * 0.45, r * 0.35, r * 0.25, 2, 0.8);
      blob(r * 0.55, -r * 0.45, r * 0.35, -r * 0.15, 0, 0.8);
    }
    return g;
  }

  /** Крупный внедорожник: угловатый силуэт, чёрная крыша, вертикальные фонари. Без эмблем и названий марок. */
  function car(item: Item) {
    const g = new THREE.Group();
    const W = Math.min(item.w, item.h), L = Math.max(item.w, item.h);
    const paint = std({ color: 0xe6e8e4, roughness: 0.32, metalness: 0.35 });
    const black = std({ color: 0x15181b, roughness: 0.35, metalness: 0.4 });
    const trim = std({ color: 0x2b2f33, roughness: 0.8 });
    const chrome = std({ color: 0xc3c8cd, roughness: 0.25, metalness: 0.8 });
    const glass = std({ color: 0x223240, roughness: 0.08, metalness: 0.6 });
    const rounded = (w: number, h: number, d: number, r: number, m: THREE.Material, x: number, y: number, z: number) => mesh(g, new RoundedBoxGeometry(w, h, d, 3, r), m, x, y, z);

    // кузов, нижний обвес и капот
    rounded(W * 0.94, 0.66, L * 0.97, 0.13, paint, 0, 0.78, 0);
    rounded(W * 0.96, 0.22, L * 0.9, 0.06, trim, 0, 0.5, 0);
    rounded(W * 0.88, 0.1, L * 0.27, 0.04, paint, 0, 1.13, L * 0.335);

    // остекление: профиль сбоку (покатое лобовое, почти вертикальная корма), выдавленный на ширину
    const side = new THREE.Shape([[L * 0.2, 1.08], [L * 0.09, 1.7], [-L * 0.44, 1.7], [-L * 0.478, 1.08]].map(([z, y]) => new THREE.Vector2(z, y)));
    mesh(g, new THREE.ExtrudeGeometry(side, { depth: W * 0.86, bevelEnabled: false }), glass, W * 0.43, 0, 0).rotation.y = -Math.PI / 2;
    for (const x of [-W * 0.432, W * 0.432]) {
      for (const [z, t] of [[-L * 0.05, 0.08], [-L * 0.255, 0.08], [-L * 0.445, 0.16]]) box(g, 0.03, 0.62, t, z === -L * 0.445 ? paint : black, x, 1.39, z);
      box(g, 0.05, 0.05, L * 0.62, chrome, x, 1.1, -L * 0.14);
    }
    // «парящая» крыша и рейлинги
    rounded(W * 0.88, 0.12, L * 0.56, 0.05, black, 0, 1.76, -L * 0.17);
    for (const x of [-W * 0.34, W * 0.34]) box(g, 0.06, 0.05, L * 0.46, chrome, x, 1.85, -L * 0.18);

    // колёса с дисками и арками
    const wheelX = W / 2 - 0.14, R = 0.43;
    for (const x of [-wheelX, wheelX]) for (const z of [-L * 0.31, L * 0.31]) {
      const out = Math.sign(x);
      mesh(g, new THREE.CylinderGeometry(R, R, 0.3, 24), std({ color: 0x17191b }), x, R, z).rotation.z = Math.PI / 2;
      mesh(g, new THREE.CylinderGeometry(R * 0.66, R * 0.66, 0.32, 24), black, x, R, z).rotation.z = Math.PI / 2;
      for (let i = 0; i < 5; i++) box(g, 0.02, R * 0.62, 0.07, chrome, x + out * 0.165, R + Math.cos((i * Math.PI * 2) / 5) * R * 0.3, z + Math.sin((i * Math.PI * 2) / 5) * R * 0.3).rotation.x = (i * Math.PI * 2) / 5;
      mesh(g, new THREE.CylinderGeometry(0.07, 0.07, 0.36, 12), chrome, x, R, z).rotation.z = Math.PI / 2;
      mesh(g, new THREE.TorusGeometry(R + 0.06, 0.055, 6, 20, Math.PI), trim, out * W * 0.47, R, z).rotation.y = Math.PI / 2;
    }

    // перед: решётка и узкие фары; корма: вертикальные фонари
    const front = L * 0.485;
    box(g, W * 0.5, 0.24, 0.04, black, 0, 0.87, front);
    for (const y of [0.83, 0.91]) box(g, W * 0.46, 0.025, 0.02, chrome, 0, y, front + 0.025);
    for (const x of [-W * 0.35, W * 0.35]) {
      box(g, W * 0.17, 0.09, 0.04, std({ color: 0xfff7d6, emissive: 0x7a7040 }), x, 0.92, front);
      box(g, 0.09, 0.36, 0.04, std({ color: 0xc8402f, emissive: 0x4a0f0a }), x * 1.04, 0.88, -front);
    }
    for (const z of [front, -front]) box(g, W * 0.6, 0.16, 0.05, trim, 0, 0.56, z);
    // зеркала
    for (const x of [-1, 1]) rounded(0.24, 0.15, 0.12, 0.04, black, x * (W / 2 + 0.05), 1.2, L * 0.15);

    if (item.w > item.h) g.rotation.y = Math.PI / 2;
    return g;
  }

  function update(s: Scene, night: boolean) {
    scene.remove(content);
    content.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    });
    // фактуры удалённых из кэша плиток освобождаем, чтобы память не росла
    if (textures.size > 24) { textures.forEach((t, key) => { if (t !== skies.day && t !== skies.night) { t.dispose(); textures.delete(key); } }); }
    content = new THREE.Group();
    const { field, region, curb } = s;
    const X = (x: number) => x - field.w / 2, Z = (y: number) => y - field.h / 2;
    const grass: Surface = grassSurface();

    // газон участка и луг вокруг: одна фактура, повторы заданы в UV
    const ground = (geometry: THREE.BufferGeometry, ru: number, rv: number, color: number, y: number) => {
      const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
      mesh(content, geometry, std({ map: texture(grass.image), color }), 0, y, 0).rotation.x = -Math.PI / 2;
    };
    ground(new THREE.PlaneGeometry(field.w, field.h), field.w / grass.w, field.h / grass.h, 0xffffff, 0);
    ground(new THREE.CircleGeometry(140, 48), 280 / grass.w, 280 / grass.h, 0xc4c9b8, -0.03);
    const edge = std({ color: 0xb8b2a4 });
    for (const [w, d, x, z] of [[field.w + 0.2, 0.1, 0, -field.h / 2 - 0.05], [field.w + 0.2, 0.1, 0, field.h / 2 + 0.05], [0.1, field.h, -field.w / 2 - 0.05, 0], [0.1, field.h, field.w / 2 + 0.05, 0]]) box(content, w, 0.06, d, edge, x, 0.03, z);

    // Покрытие: одна сетка по всем ячейкам, UV — метры участка, делённые на период фактуры
    if (region.cells.length) {
      const pos: number[] = [], uv: number[] = [], normal: number[] = [];
      for (const c of region.cells) {
        for (const [x, y] of [[c.x, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h], [c.x, c.y], [c.x + c.w, c.y + c.h], [c.x + c.w, c.y]]) {
          pos.push(X(x), 0.05, Z(y));
          normal.push(0, 1, 0);
          uv.push(x / s.paving.w, 1 - y / s.paving.h);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      mesh(content, geo, std({ map: texture(s.paving.image), roughness: 0.85 }));
    }

    if (curb) {
      const T = curb.width, H = curb.height;
      const mat = std({ map: texture(concreteSurface(curb.color).image) });
      for (const e of region.edges) {
        const horizontal = e.ny !== 0;
        const a = horizontal ? e.x1 : e.y1, b = horizontal ? e.x2 : e.y2;
        for (let from = a; from < b - 0.001; ) {
          const to = Math.min(b, Math.floor(from + 0.001) + 1), len = to - from - 0.012, mid = (from + to) / 2;
          if (len > 0) box(content, horizontal ? len : T, H, horizontal ? T : len, mat, X(horizontal ? mid : e.x1 + (e.nx * T) / 2), H / 2, Z(horizontal ? e.y1 + (e.ny * T) / 2 : mid));
          from = to;
        }
      }
      // угловые камни на внешних углах
      const paved = (x: number, y: number) => region.cells.some((c) => x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h);
      for (const h of region.edges.filter((e) => e.ny)) for (const v of region.edges.filter((e) => e.nx)) {
        for (const px of [h.x1, h.x2]) {
          if (Math.abs(px - v.x1) > 0.001 || (Math.abs(h.y1 - v.y1) > 0.001 && Math.abs(h.y1 - v.y2) > 0.001)) continue;
          const cx = px + (v.nx * T) / 2, cy = h.y1 + (h.ny * T) / 2;
          if (!paved(cx, cy)) box(content, T, H, T, mat, X(cx), H / 2, Z(cy));
        }
      }
    }

    for (const item of s.items) {
      const g = item.kind === 'house' ? house(item, s.items, night) : isBuilding(item) ? garage(item, s.items) : isPlant(item) ? plant(item) : item.kind === 'car' ? car(item) : null;
      if (!g) continue;
      g.position.set(X(item.x + item.w / 2), 0, Z(item.y + item.h / 2));
      content.add(g);
    }
    scene.add(content);

    const reach = Math.max(field.w, field.h);
    scene.background = night ? skies.night : skies.day;
    scene.fog = new THREE.Fog(night ? 0x3a3f5c : 0xe6eef2, reach * 3, reach * 8);
    hemi.intensity = night ? 1.25 : 1.5;
    hemi.color.set(night ? 0xaab8e6 : 0xffffff);
    sun.intensity = night ? 1.1 : 2.4;
    sun.color.set(night ? 0xffb98a : 0xfff1d6);
    sun.position.set(-reach * 0.6, reach, reach * 0.45);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -reach * 0.85; sc.right = sc.top = reach * 0.85; sc.far = reach * 3;
    sc.updateProjectionMatrix();

    const key = `${field.w}x${field.h}`;
    if (framed !== key && size.w) { framed = key; home(field); }
    render();
  }

  /** Исходный ракурс: весь участок с юго-востока */
  function home(field: { w: number; h: number }) {
    const reach = Math.max(field.w, field.h) * (camera.aspect < 1.1 ? 1.1 / Math.max(camera.aspect, 0.55) : 1);
    camera.position.set(reach * 0.46, reach * 0.66, reach * 0.84);
    controls.target.set(0, 0.3, field.h * 0.04);
    controls.update();
    render();
  }

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h || (w === size.w && h === size.h)) return;
    size = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  }

  /** Текущий кадр в отдельный canvas (копируем сразу после отрисовки, пока буфер жив) */
  function snapshot() {
    renderer.render(scene, camera);
    const [el, ctx] = canvas(renderer.domElement.width, renderer.domElement.height);
    ctx.drawImage(renderer.domElement, 0, 0);
    return el;
  }

  return { update, resize, snapshot, home };
}
export type View3d = ReturnType<typeof create3d>;
