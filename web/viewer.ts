import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Flight } from "./flight.js";
import { canStructure, type Bounds, type Scene } from "../src/blueprint.js";
import { catalog, textureUrl, type Block } from "../src/catalog.js";

type Direction = [number, number, number];
const axes: Direction[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const corners = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const loader = new T.TextureLoader();
const materials = new Map<string, T.MeshLambertMaterial>();
const missing = new Set<string>();
function faceMaterial(id: Block, face: string, redraw: () => void) {
  const saved = materials.get(face);
  if (saved) return saved;
  const luminous = id === "glowstone" || id === "sea_lantern";
  const mat = new T.MeshLambertMaterial({
    vertexColors: true,
    transparent: id === "glass",
    alphaTest: id === "glass" ? 0.01 : 0.4,
    side: id === "glass" ? T.DoubleSide : T.FrontSide,
    emissive: luminous ? (id === "glowstone" ? 0xffac46 : 0xbcffff) : 0,
    emissiveIntensity: 0.48,
  });
  const tex = loader.load(
    textureUrl(face),
    (texture) => {
      texture.repeat.y = texture.image.width / texture.image.height;
      texture.offset.y = 1 - texture.repeat.y;
      redraw();
    },
    undefined,
    () => {
      mat.map = null;
      mat.color.set(0xc396e9);
      mat.needsUpdate = true;
      missing.add(face);
      redraw();
    },
  );
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `
      #include <uv_vertex>
      #if defined(USE_INSTANCING) && defined(USE_MAP)
        vec3 extent=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vec2 tile=abs(normal.x)>.5?extent.zy:(abs(normal.y)>.5?extent.xz:extent.xy);
        vMapUv=(mapTransform*vec3(uv*tile,1.)).xy;
      #endif`,
    );
  };
  tex.colorSpace = T.SRGBColorSpace;
  tex.magFilter = T.NearestFilter;
  tex.minFilter = T.NearestMipmapLinearFilter;
  tex.anisotropy = 4;
  mat.map = tex;
  materials.set(face, mat);
  return mat;
}

// Large maps draw a single instance for each resolved box, even for the entire ground.
function mapMesh(scene: Scene, height: number, redraw: () => void) {
  const group = new T.Group(),
    matrix = new T.Matrix4();
  const [w, , d] = scene.plan.size;
  const batches = new Map<Block, T.Matrix4[]>();
  for (const {
    block,
    from: [x, y, z],
    to: [X, Y, Z],
  } of scene.boxes) {
    if (block === "air" || y >= height) continue;
    const top = Math.min(height, Y);
    matrix.makeScale(X - x, top - y, Z - z).setPosition((X + x - w) / 2, (top + y) / 2, (Z + z - d) / 2);
    if (!batches.has(block)) batches.set(block, []);
    batches.get(block)!.push(matrix.clone());
  }
  for (const [block, instances] of batches) {
    const material = catalog[block];
    const sides = [
      material.side,
      material.side,
      material.top,
      material.bottom,
      material.side,
      material.side,
    ].map((face) => faceMaterial(block, face, redraw));
    const box = new T.BoxGeometry();
    box.setAttribute("color", new T.Float32BufferAttribute(new Float32Array(72).fill(1), 3));
    const obj = new T.InstancedMesh(box, sides, instances.length);
    instances.forEach((m, i) => obj.setMatrixAt(i, m));
    group.add(obj);
  }
  return group;
}

// Build only the exposed faces. For each corner, sample its three neighbours
// on the outside plane to soften the seams where two walls meet.
function mesh(scene: Scene, height: number, redraw: () => void) {
  const { blockLayersBottomToTop: layers, size, key } = scene.volume;
  const blocks = new Map(Object.entries(key).map(([c, b]) => [c, b.typeId.slice(10) as Block]));
  function at(x: number, y: number, z: number) {
    if (y < 0 || y >= height || z < 0 || z >= size.z || x < 0 || x >= size.x) return;
    const c = layers[y][z][x];
    if (c !== "." && c !== "_") return blocks.get(c);
  }
  const groups = new Map<
    string,
    { id: Block; positions: number[]; colors: number[]; uv: number[]; indices: number[]; normals: number[] }
  >();
  for (let y = 0; y < height; y++)
    for (let z = 0; z < size.z; z++)
      for (let x = 0; x < size.x; x++) {
        const id = at(x, y, z);
        if (!id) continue;
        const material = catalog[id];
        for (let axis = 0; axis < 3; axis++)
          for (const sign of [-1, 1]) {
            const normal = axes[axis].map((v) => v * sign);
            const [a, b, c] = [x + normal[0], y + normal[1], z + normal[2]];
            const neighbor = at(a, b, c);
            if (neighbor && (neighbor === id || (neighbor !== "glass" && !neighbor.includes("leaves"))))
              continue;
            const face = axis === 1 ? (sign > 0 ? material.top : material.bottom) : material.side;
            let batch = groups.get(face);
            if (!batch) {
              batch = { id, positions: [], normals: [], colors: [], uv: [], indices: [] };
              groups.set(face, batch);
            }
            const { positions, colors, uv, indices, normals } = batch;
            const start = positions.length / 3;
            const u = axes[axis === 0 ? 2 : 0],
              v = axes[axis === 1 ? 2 : 1];
            const flip = (axis === 2 ? 1 : -1) * sign;
            const occludes = (i: number, j: number) => {
              const block = at(a + i * u[0] + j * v[0], b + i * u[1] + j * v[1], c + i * u[2] + j * v[2]);
              return block && block !== "glass" ? 1 : 0;
            };
            for (const [s, t] of corners) {
              const i = (2 * s - 1) * flip,
                j = 2 * t - 1;
              positions.push(
                x + 0.5 + (normal[0] + i * u[0] + j * v[0]) * 0.5 - size.x / 2,
                y + 0.5 + (normal[1] + i * u[1] + j * v[1]) * 0.5,
                z + 0.5 + (normal[2] + i * u[2] + j * v[2]) * 0.5 - size.z / 2,
              );
              normals.push(...normal);
              uv.push(s, t);
              const sideA = occludes(i, 0),
                sideB = occludes(0, j);
              const ao = sideA && sideB ? 3 : sideA + sideB + occludes(i, j);
              const light = [1, 0.83, 0.69, 0.52][ao];
              colors.push(light, light, light);
            }
            indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
          }
      }
  const group = new T.Group();
  for (const [face, g] of groups) {
    const geo = new T.BufferGeometry();
    for (const [k, values] of Object.entries({
      position: g.positions,
      normal: g.normals,
      color: g.colors,
      uv: g.uv,
    }))
      geo.setAttribute(k, new T.Float32BufferAttribute(values, k === "uv" ? 2 : 3));
    geo.setIndex(g.indices);
    const obj = new T.Mesh(geo, faceMaterial(g.id, face, redraw));
    obj.castShadow = g.id !== "glass";
    obj.receiveShadow = true;
    group.add(obj);
  }
  return group;
}

export type View = "orbit" | "top" | "front";
export class Viewer {
  private renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  private world = new T.Scene();
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  private controls: OrbitControls;
  private sun = new T.DirectionalLight(0xfff6e3, 2.05);
  private sky = new T.HemisphereLight(0xfffeff, 0xd5dfed, 2.1);
  private mapGrid = new T.GridHelper(1, 32, 0x6b8eb1, 0x93adc6);
  private grid = new T.GridHelper(180, 180, 0x91aabc, 0xa3b9ce);
  private floor = new T.Mesh(
    new T.PlaneGeometry(220, 220),
    new T.ShadowMaterial({ opacity: 0.17, color: 0x455875 }),
  );
  private object = new T.Group();
  private data!: Scene;
  private view: View = "orbit";
  private frame = 0;
  private flight: Flight;
  private outline = new T.Box3Helper(new T.Box3(), 0x1467ff);
  private shade = new T.Mesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial({
      color: 0x3683ff,
      transparent: true,
      opacity: 0.17,
      depthTest: false,
      depthWrite: false,
    }),
  );
  private selecting = false;
  private width = 0;
  private height = 0;
  constructor(
    private host: HTMLElement,
    private changed: (view: View, missing: number, position: string) => void,
    private selected: (region: Bounds) => void,
  ) {
    const { renderer, world, sun, grid, camera, floor } = this;
    host.append(renderer.domElement);
    this.controls = new OrbitControls(camera, renderer.domElement);
    this.flight = new Flight(renderer.domElement, this.redraw, () => this.fly(false));
    this.outline.visible = this.shade.visible = false;
    Object.assign(this.outline.material, { depthTest: false, transparent: true });
    this.outline.renderOrder = 11;
    this.shade.renderOrder = 10;
    world.add(this.outline, this.shade);
    this.bindSelection(renderer.domElement);
    this.controls.maxPolarAngle = Math.PI * 0.98;
    this.controls.minZoom = 0.18;
    this.controls.maxZoom = 15;
    this.controls.addEventListener("change", this.redraw);
    this.controls.addEventListener("start", () => {
      if (this.view !== "orbit") {
        this.view = "orbit";
        this.redraw();
      }
    });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    sun.position.set(-24, 64, 31);
    sun.shadow.radius = 3;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 160 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.045;
    sun.shadow.bias = -0.0002;
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.03;
    floor.receiveShadow = true;
    grid.position.y = -0.015;
    grid.material.transparent = true;
    grid.material.opacity = 0.24;
    grid.material.onBeforeCompile = (shader) => {
      shader.vertexShader =
        "varying vec2 gridCoords;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ngridCoords=position.xz;",
        );
      shader.fragmentShader =
        "varying vec2 gridCoords;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          "diffuseColor.a*=1.0-smoothstep(12.0,46.0,length(gridCoords));\n#include <opaque_fragment>",
        );
    };
    grid.material.depthWrite = false;
    this.mapGrid.material.transparent = true;
    this.mapGrid.material.opacity = 0.32;
    this.mapGrid.position.y = -0.03;
    world.add(this.sky, sun, grid, floor, this.mapGrid);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }
  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h || (w === this.width && h === this.height)) return;
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.flight.resize(w, h);
    if (this.data) this.fit(this.view);
  }
  private redraw = () => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.data) return;
      const flight = this.flight;
      this.renderer.render(this.world, flight.active ? flight.camera : this.camera);
      const [w, , d] = this.data.plan.size;
      this.changed(this.view, missing.size, flight.active ? flight.readout(w / 2, d / 2) : "");
    });
  };
  show(data: Scene, height = data.plan.size[1], reset = true) {
    this.data = data;
    this.world.remove(this.object);
    this.object.children.forEach((o) => {
      (o as T.Mesh).geometry.dispose();
      if (o instanceof T.InstancedMesh) o.dispose();
    });
    const small = canStructure(data.plan.size);
    this.mapGrid.scale.set(data.plan.size[0], 1, data.plan.size[2]);
    this.mapGrid.visible = this.grid.visible && !small;
    this.floor.visible = small;
    this.sun.castShadow = small;
    this.controls.maxZoom = small ? 15 : Math.max(40, ...data.plan.size);
    this.object = (small ? mesh : mapMesh)(data, height, this.redraw);
    this.world.add(this.object);
    this.grid.position.x = (data.plan.size[0] % 2) * 0.5;
    this.grid.position.z = (data.plan.size[2] % 2) * 0.5;
    if (reset) this.fit("orbit");
    this.redraw();
  }
  fit(view: View, thumb = false) {
    this.view = view;
    const { camera, controls, width: w, height: h } = this;
    const direction = view === "top" ? [0, 1, 0.00001] : view === "front" ? [0, 0, 1] : [0.65, 0.54, 1];
    const target = new T.Vector3(0, this.data.plan.size[1] / 2, 0);
    const distance = Math.max(110, Math.max(...this.data.plan.size) * 2.5);
    camera.far = distance * 5;
    camera.position
      .set(...(direction as Direction))
      .normalize()
      .multiplyScalar(distance)
      .add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const bounds = new T.Box3(),
      point = new T.Vector3();
    if (!canStructure(this.data.plan.size)) {
      const [x, y, z] = this.data.plan.size;
      bounds
        .set(new T.Vector3(-x / 2, 0, -z / 2), new T.Vector3(x / 2, y, z / 2))
        .applyMatrix4(camera.matrixWorldInverse);
    } else
      for (const obj of this.object.children) {
        const pos = (obj as T.Mesh).geometry.getAttribute("position");
        for (let i = 0; i < pos.count; i++)
          bounds.expandByPoint(point.fromBufferAttribute(pos, i).applyMatrix4(camera.matrixWorldInverse));
      }
    if (bounds.isEmpty()) bounds.setFromCenterAndSize(new T.Vector3(0, 0, -110), new T.Vector3(16, 16, 16));
    const size = bounds.getSize(point);
    const usableHeight = thumb ? h * 0.92 : Math.min(h * 0.72, Math.max(h * 0.55, h - (w < 600 ? 140 : 205)));
    const scale = Math.max(size.x / (w * (thumb ? 0.91 : 0.84)), size.y / usableHeight);
    const offset = bounds.getCenter(new T.Vector3());
    offset.z = 0;
    offset.applyQuaternion(camera.quaternion);
    camera.position.add(offset);
    controls.target.copy(target).add(offset);
    Object.assign(camera, {
      left: (-w * scale) / 2,
      right: (w * scale) / 2,
      top: (h * scale) / 2,
      bottom: (-h * scale) / 2,
      zoom: 1,
    });
    camera.updateProjectionMatrix();
    controls.update();
    this.redraw();
  }
  locate(region: Bounds) {
    this.fly(false);
    this.fit("top");
    const [w, , d] = this.data.plan.size;
    const a = new T.Vector3().fromArray(region.from),
      b = new T.Vector3().fromArray(region.to);
    const target = a
      .clone()
      .lerp(b, 0.5)
      .sub(new T.Vector3(w / 2, 0, d / 2));
    this.camera.position.add(target.clone().sub(this.controls.target));
    this.controls.target.copy(target);
    this.zoom(
      Math.min(
        (this.camera.right - this.camera.left) / (b.x - a.x),
        (this.camera.top - this.camera.bottom) / (b.z - a.z),
      ) * 0.65,
    );
  }
  fly(on: boolean) {
    this.selecting = false;
    this.host.classList.remove("selecting");
    this.controls.enabled = !on;
    if (!on) {
      this.flight.stop();
      return;
    }
    const [, h] = this.data.plan.size;
    const distance = T.MathUtils.clamp(
      ((this.camera.right - this.camera.left) * 0.46) / this.camera.zoom,
      6,
      160,
    );
    const target = this.controls.target.clone();
    target.y = T.MathUtils.clamp(target.y, 1, h);
    this.flight.start(
      target.clone().add(new T.Vector3(0.28 * distance, 0.54 * distance, distance)),
      target,
      Math.max(6, Math.min(90, distance * 0.5)),
    );
  }
  select(on: boolean) {
    if (this.flight.active) this.fly(false);
    if (on && this.view !== "top") {
      const target = this.controls.target.clone(),
        zoom = this.camera.zoom;
      this.fit("top");
      if (zoom > 1) {
        this.camera.position.add(target.clone().sub(this.controls.target));
        this.controls.target.copy(target);
        this.zoom(zoom);
      }
    }
    this.selecting = on;
    this.controls.enabled = !on;
    this.host.classList.toggle("selecting", on);
  }
  highlight(region?: Bounds) {
    this.outline.visible = this.shade.visible = !!region;
    if (region) {
      const [w, , d] = this.data.plan.size,
        offset = new T.Vector3(w / 2, 0, d / 2);
      const box = this.outline.box;
      box.min.fromArray(region.from).sub(offset);
      box.max.fromArray(region.to).sub(offset);
      box.getCenter(this.shade.position);
      box.getSize(this.shade.scale);
    }
    this.redraw();
  }
  private bindSelection(canvas: HTMLCanvasElement) {
    let start: number[] | undefined;
    const locate = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      this.camera.updateMatrixWorld();
      const p = new T.Vector3(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((e.clientY - rect.top) / rect.height) * 2,
        0,
      ).unproject(this.camera);
      const [w, , d] = this.data.plan.size;
      return [
        T.MathUtils.clamp(Math.floor(p.x + w / 2), 0, w - 1),
        T.MathUtils.clamp(Math.floor(p.z + d / 2), 0, d - 1),
      ];
    };
    canvas.addEventListener("pointerdown", (e) => {
      if (!this.selecting || e.button !== 0 || !e.isPrimary) return;
      start = locate(e);
      canvas.setPointerCapture(e.pointerId);
    });
    const drag = (e: PointerEvent) => {
      if (!this.selecting || !start) return;
      const [a, b] = start,
        [x, z] = locate(e);
      const region = {
        from: [Math.min(a, x), 0, Math.min(b, z)],
        to: [Math.max(a, x) + 1, this.data.plan.size[1], Math.max(b, z) + 1],
      };
      this.highlight(region);
      if (e.type === "pointerup") {
        start = undefined;
        this.select(false);
        this.selected(region);
      }
    };
    canvas.addEventListener("pointermove", drag);
    canvas.addEventListener("pointerup", drag);
    canvas.addEventListener("pointercancel", () => {
      start = undefined;
    });
  }
  zoom(factor: number) {
    if (this.flight.active) {
      this.flight.accelerate(factor);
      return;
    }
    this.camera.zoom = T.MathUtils.clamp(this.camera.zoom * factor, 0.18, this.controls.maxZoom);
    this.camera.updateProjectionMatrix();
    this.redraw();
  }
  toggleGrid() {
    this.grid.visible = !this.grid.visible;
    this.mapGrid.visible = this.grid.visible && !canStructure(this.data.plan.size);
    this.redraw();
    return this.grid.visible;
  }
  toggleLight() {
    this.sun.visible = !this.sun.visible;
    this.sky.intensity = this.sun.visible ? 2.1 : 3.4;
    this.redraw();
    return this.sun.visible;
  }
  async thumbnails(examples: Scene[]) {
    const manager = T.DefaultLoadingManager;
    const loaded = new Promise<void>((resolve) => {
      manager.onLoad = () => resolve();
    });
    for (const data of examples) this.show(data);
    await loaded;
    const saved = this.data;
    this.grid.visible = false;
    this.floor.visible = false;
    this.renderer.setSize(200, 150, false);
    this.width = 200;
    this.height = 150;
    const thumbs = examples.map((data) => {
      this.show(data, undefined, false);
      this.floor.visible = false;
      this.fit("orbit", true);
      this.renderer.render(this.world, this.camera);
      return this.renderer.domElement.toDataURL();
    });
    this.grid.visible = this.floor.visible = true;
    this.show(saved);
    this.resize();
    return thumbs;
  }
}
