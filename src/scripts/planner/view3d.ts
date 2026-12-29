// 3D-вид участка (Three.js): свет, небо, камера. Модели — в models3d.ts. Загружается только при переключении в 3D.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { isBuilding, isHole, isPlant } from './model';
import { buildScene, type Kit } from './models3d';
import { canvas, concreteSurface, grassSurface, random } from './textures';
import type { Scene } from './view2d';

export type Shot = 'overview' | 'street' | 'top' | 'closeup';

/** Свободное место на плитке для ракурса «Плитка»: ни над ним, ни там, где встанет камера, нет машины, стен и крон */
function openPaving(s: Scene) {
  const blockers = s.items.filter((i) => i.kind === 'car' || isBuilding(i) || isPlant(i) || isHole(i));
  const clear = (x: number, y: number) => Math.min(1.5, ...blockers.map((b) => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h))));
  const paved = (x: number, y: number) => s.region.cells.some((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
  let best = { x: s.field.w / 2, y: s.field.h / 2, score: -1 };
  for (let x = 0.25; x < s.field.w; x += 0.5) for (let y = 0.25; y < s.field.h; y += 0.5) {
    if (!paved(x, y)) continue;
    // камера встаёт правее и «ниже» по плану, смещение совпадает с ракурсом closeup
    const around = [[-0.8, 0], [0.8, 0], [0, -0.8], [0, 0.8]].filter(([dx, dy]) => paved(x + dx, y + dy)).length;
    const score = Math.min(clear(x, y), clear(x + 0.55, y + 0.85), clear(x + 1.1, y + 1.7)) + around * 0.2;
    if (score > best.score) best = { x, y, score };
  }
  return best;
}

/** Панорама неба: по ней же считаются отражения в стёклах и на кузове */
function sky(night: boolean) {
  const [el, ctx] = canvas(2048, 1024), rand = random(night ? 3 : 8);
  const g = ctx.createLinearGradient(0, 0, 0, 1024);
  const stops: [number, string][] = night
    ? [[0, '#0d1636'], [0.3, '#2b3566'], [0.45, '#8a5f7d'], [0.498, '#f2a06a'], [0.52, '#4a3f3a'], [1, '#15180f']]
    : [[0, '#3f7fce'], [0.3, '#79aee6'], [0.47, '#cfe3f4'], [0.5, '#e9f1f4'], [0.53, '#9aa983'], [1, '#56663f']];
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 2048, 1024);
  // облака из мягких пятен
  for (let cloud = 0; cloud < 26; cloud++) {
    const x = rand() * 2048, y = 250 + rand() * 215, w = 60 + rand() * 170;
    for (let i = 0; i < 22; i++) {
      const cx = x + (rand() - 0.5) * w * 1.8, cy = y + (rand() - 0.5) * w * 0.22, r = w * (0.12 + rand() * 0.2);
      for (const dx of [-2048, 0, 2048]) {
        const p = ctx.createRadialGradient(cx + dx, cy, 0, cx + dx, cy, r);
        p.addColorStop(0, night ? 'rgba(255,170,130,.11)' : 'rgba(255,255,255,.22)'); p.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = p; ctx.fillRect(cx + dx - r, cy - r, r * 2, r * 2);
      }
    }
  }
  if (night) for (let i = 0; i < 700; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.2 + rand() * 0.7})`;
    ctx.fillRect(rand() * 2048, rand() * rand() * 420, 1.6, 1.6);
  }
  return el;
}

export function create3d(host: HTMLElement, onUserMove: () => void) {
  const lite = !matchMedia('(pointer: fine)').matches || innerWidth < 900;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const ratio = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping; // не искажает цвета плитки
  renderer.domElement.className = 'block size-full touch-none';
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.3, 700);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = 1.5;
  controls.minDistance = 3;
  controls.maxDistance = 90;
  controls.autoRotateSpeed = 0.9;

  const hemi = new THREE.HemisphereLight(0xdcebff, 0x6a7a45, 0.5);
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(lite ? 2048 : 4096);
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 3;
  scene.add(hemi, sun);

  // фактуры переиспользуются между перестроениями сцены
  const textures = new Map<HTMLCanvasElement, THREE.CanvasTexture>();
  const texture: Kit['texture'] = (image) => {
    let t = textures.get(image);
    if (!t) {
      t = new THREE.CanvasTexture(image);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      textures.set(image, t);
    }
    return t;
  };

  const pmrem = new THREE.PMREMGenerator(renderer);
  const skies = new Map<boolean, { background: THREE.Texture; environment: THREE.Texture }>();
  const skyFor = (night: boolean) => {
    let s = skies.get(night);
    if (!s) {
      const background = new THREE.CanvasTexture(sky(night));
      background.mapping = THREE.EquirectangularReflectionMapping;
      background.colorSpace = THREE.SRGBColorSpace;
      skies.set(night, (s = { background, environment: pmrem.fromEquirectangular(background).texture }));
    }
    return s;
  };

  let content = new THREE.Group();
  let frame = 0, motion = 0, size = { w: 0, h: 0 }, framed = '', night = false;
  let field = { w: 18, h: 14 };
  let focus = new THREE.Vector3(); // куда смотреть в ракурсе «Плитка»

  const draw = () => renderer.render(scene, camera);
  const render = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
  controls.addEventListener('change', render);
  controls.addEventListener('start', () => { stop(); onUserMove(); });

  function stop() {
    cancelAnimationFrame(motion);
    controls.autoRotate = false;
  }
  /** Медленный облёт вокруг участка */
  function spin(on: boolean) {
    stop();
    if (!on) return;
    controls.autoRotate = true;
    let last = performance.now();
    const step = (now: number) => {
      controls.update((now - last) / 1000);
      last = now;
      draw();
      motion = requestAnimationFrame(step);
    };
    motion = requestAnimationFrame(step);
  }

  function place(shot: Shot) {
    const narrow = camera.aspect < 1.15 ? 1.15 / Math.max(camera.aspect, 0.6) : 1;
    const reach = Math.max(field.w, field.h) * narrow;
    if (shot === 'closeup') return { position: focus.clone().add(new THREE.Vector3(1.1 * narrow, 2.1 * narrow, 1.7 * narrow)), target: focus.clone() };
    if (shot === 'top') return { position: new THREE.Vector3(0, reach * 1.5, 0.05), target: new THREE.Vector3() };
    if (shot === 'street') return { position: new THREE.Vector3(field.w * 0.1 * narrow, 3, field.h / 2 + 10 * narrow), target: new THREE.Vector3(field.w * 0.03, 1.2, -field.h * 0.1) };
    return { position: new THREE.Vector3(reach * 0.45, reach * 0.65, reach * 0.92), target: new THREE.Vector3(0, 0.2, field.h * 0.02) };
  }
  /** Плавный перелёт камеры */
  function fly(shot: Shot, ms = 900) {
    stop();
    const to = place(shot), from = camera.position.clone(), aim = controls.target.clone(), start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(from, to.position, e);
      controls.target.lerpVectors(aim, to.target, e);
      controls.update();
      draw();
      if (k < 1) motion = requestAnimationFrame(step);
    };
    motion = requestAnimationFrame(step);
  }

  function dispose(group: THREE.Group) {
    group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  }

  function update(s: Scene, isNight: boolean) {
    // старую сцену освобождаем после отрисовки новой, иначе шейдеры компилируются заново при каждом изменении
    const previous = content;
    scene.remove(previous);
    if (textures.size > 30) { textures.forEach((t) => t.dispose()); textures.clear(); }
    night = isNight;
    field = s.field;
    const open = openPaving(s);
    focus = new THREE.Vector3(open.x - s.field.w / 2, 0, open.y - s.field.h / 2);
    content = new THREE.Group();
    const { region, curb } = s;
    const X = (x: number) => x - field.w / 2, Z = (y: number) => y - field.h / 2;

    // газон участка и луг вокруг
    const grass = grassSurface();
    const lawnMap = texture(grass.image);
    lawnMap.repeat.set(1, 1);
    const ground = (geometry: THREE.BufferGeometry, ru: number, rv: number, color: number, y: number) => {
      const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
      const m = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: lawnMap, color, roughness: 1 }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      m.receiveShadow = true;
      content.add(m);
    };
    ground(new THREE.PlaneGeometry(field.w, field.h), field.w / grass.w, field.h / grass.h, 0xffffff, 0);
    ground(new THREE.CircleGeometry(300, 64), 600 / grass.w, 600 / grass.h, 0xdde3cc, -0.04);

    // покрытие: одна сетка, цвет и рельеф из фактуры
    const paving = s.pavingAt(256);
    if (region.cells.length) {
      const pos: number[] = [], uv: number[] = [], normal: number[] = [];
      for (const c of region.cells) {
        for (const [x, y] of [[c.x, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h], [c.x, c.y], [c.x + c.w, c.y + c.h], [c.x + c.w, c.y]]) {
          pos.push(X(x), 0.055, Z(y));
          normal.push(0, 1, 0);
          uv.push(x / paving.w, 1 - y / paving.h);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const map = texture(paving.image), bumps = texture(s.relief.image);
      map.repeat.set(1, 1);
      bumps.colorSpace = THREE.NoColorSpace;
      const m = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, normalMap: bumps, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.78 }));
      m.receiveShadow = true;
      content.add(m);
    }

    // бордюры: камни по метру со скруглённой фаской
    if (curb) {
      const T = curb.width, H = curb.height;
      const source = concreteSurface(curb.color);
      const map = texture(source.image);
      map.repeat.set(1, 1);
      const material = new THREE.MeshStandardMaterial({ map, roughness: 0.82 });
      const stone = (w: number, d: number, x: number, z: number) => {
        const m = new THREE.Mesh(new RoundedBoxGeometry(w, H, d, 2, 0.018), material);
        m.position.set(x, H / 2, z);
        m.castShadow = m.receiveShadow = true;
        content.add(m);
      };
      for (const e of region.edges) {
        const horizontal = e.ny !== 0;
        const a = horizontal ? e.x1 : e.y1, b = horizontal ? e.x2 : e.y2;
        for (let from = a; from < b - 0.001;) {
          const to = Math.min(b, Math.floor(from + 0.001) + 1), len = to - from - 0.008, mid = (from + to) / 2;
          if (len > 0.04) stone(horizontal ? len : T, horizontal ? T : len, X(horizontal ? mid : e.x1 + (e.nx * T) / 2), Z(horizontal ? e.y1 + (e.ny * T) / 2 : mid));
          from = to;
        }
      }
      // угловые камни на внешних углах
      const paved = (x: number, y: number) => region.cells.some((c) => x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h);
      for (const h of region.edges.filter((e) => e.ny)) for (const v of region.edges.filter((e) => e.nx)) {
        for (const px of [h.x1, h.x2]) {
          if (Math.abs(px - v.x1) > 0.001 || (Math.abs(h.y1 - v.y1) > 0.001 && Math.abs(h.y1 - v.y2) > 0.001)) continue;
          const cx = px + (v.nx * T) / 2, cy = h.y1 + (h.ny * T) / 2;
          if (!paved(cx, cy)) stone(T, T, X(cx), Z(cy));
        }
      }
    }

    content.add(buildScene({ night, lite, texture }, s));
    scene.add(content);

    const reach = Math.max(field.w, field.h), air = skyFor(night);
    scene.background = air.background;
    scene.environment = air.environment;
    scene.environmentIntensity = 0.55;
    scene.fog = new THREE.Fog(night ? 0x7a5a5c : 0xdbe8ef, reach * 3.2, reach * 11);
    renderer.toneMappingExposure = night ? 1.25 : 1;
    hemi.intensity = 0.55;
    hemi.color.set(night ? 0x8f9be0 : 0xdcebff);
    sun.intensity = night ? 1.35 : 2.5;
    sun.color.set(night ? 0xff9a62 : 0xfff0d6);
    sun.position.set(-reach * 0.75, reach * (night ? 0.4 : 0.95), reach * 0.55);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -reach * 0.85; sc.right = sc.top = reach * 0.85; sc.near = 0.5; sc.far = reach * 3.5;
    sc.updateProjectionMatrix();

    // первый показ участка этого размера — подлетаем сверху
    const key = `${field.w}x${field.h}`;
    if (framed !== key && size.w) {
      framed = key;
      const start = place('top');
      camera.position.set(start.position.x + field.w * 0.3, start.position.y, start.position.z + field.h * 0.5);
      controls.target.copy(start.target);
      fly('overview', 1400);
    }
    draw();
    dispose(previous);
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
    draw();
    const [el, ctx] = canvas(renderer.domElement.width, renderer.domElement.height);
    ctx.drawImage(renderer.domElement, 0, 0);
    return el;
  }

  return { update, resize, snapshot, fly, spin, stop };
}
export type View3d = ReturnType<typeof create3d>;
