import { Flight } from "./flight.js";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { catalog, type Block, textureUrl } from "../src/catalog.js";
import "./city.css";

const spots: [string, number, number, number, number, number, number][] = [
  ["天际线", 1024, 954, 30, 380, 292, 520],
  ["全城鸟瞰", 1024, 1130, 0, 0, 3050, 290],
  ["市政广场", 1064, 1064, 13, 18, 27, 60],
  ["双塔海桥", 660, 864, 12, -143, 73, 141],
  ["北岭之巅", 1290, 218, 74, -166, 149, 175],
  ["西湾机场", 303, 475, 0, 405, 380, 220],
  ["深水码头", 1845, 1080, 15, 310, 195, 198],
  ["海岛球场", 1024, 1744, 8, 167, 184, 153],
  ["西岸街区", 358, 1434, 10, -150, 160, 175],
];
const byId = (id: string) => document.getElementById(id)!;
const get = async (file: string) => {
  const r = await fetch("/city/" + file);
  if (!r.ok) throw Error("缺少城市文件 " + file);
  return r;
};
export async function city() {
  document.title = "潮汐湾 · Block Build 城市全景";
  const brand = document.querySelector(".brand")!.outerHTML;
  document.body.className = "city";
  document.body.innerHTML = `<header>${brand}<span class="divider"></span><span class="subtitle">城市全景</span><div class="spacer"></div>
 <button id="cityFly" class="outline">浏览</button><a href="/" class="outline">返回工作台</a><a href="/city/Tidebay-2048.mcworld" download class="saveWorld">下载 .mcworld</a></header>
 <div id="scene"><div id="loading">载入城市…</div><div class="cityInfo"><h1>潮汐湾</h1><span id="facts"></span></div>
 <div class="destinations"><div id="spots"></div></div>
 <div id="locator"><button id="map" title="点击地图定位"><img src="/city/map.png" alt="潮汐湾平面图"><span></span></button><div id="pos"></div></div>
 <div class="cityHint">左键旋转　右键平移　滚轮缩放　点击地图定位</div></div>`;
  const [info, bytes, heights] = await Promise.all([
    get("view.json").then((r) => r.json()),
    get("faces.bin").then((r) => r.arrayBuffer()),
    get("height.bin").then((r) => r.arrayBuffer()),
  ]);
  if (bytes.byteLength !== info.count * 16 || heights.byteLength !== 2048 * 2048)
    throw Error("城市数据不完整");
  byId("facts").textContent = `2048 × 2048　·　${info.stats.buildings} 栋建筑　·　${info.stats.bridges} 座桥`;
  const host = byId("scene");
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(1.75, devicePixelRatio));
  host.append(renderer.domElement);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(46, 1, 0.6, 10500);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minDistance = 18;
  controls.maxDistance = 5200;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.screenSpacePanning = false;
  controls.zoomSpeed = 1.25;
  const surface = new Uint8Array(heights);
  const heightTex = new T.DataTexture(surface, 2048, 2048, T.RedFormat);
  heightTex.needsUpdate = true;
  const atlas = document.createElement("canvas");
  atlas.width = 32;
  atlas.height = 16 * 64;
  const ctx = atlas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const colors: T.Vector3[] = Array.from({ length: 64 }, () => new T.Vector3());
  await Promise.all(
    info.palette.map(async (id: Block, index: number) => {
      const c = info.colors[index];
      colors[index].set(c >> 16, (c >> 8) & 255, c & 255).divideScalar(255);
      const mat = catalog[id];
      if (!mat) return;
      await Promise.all(
        [mat.side, mat.top].map(async (name, i) => {
          const img = new Image();
          img.src = textureUrl(name);
          try {
            await img.decode();
            ctx.drawImage(img, 0, 0, img.width, img.width, i * 16, index * 16, 16, 16);
          } catch {}
        }),
      );
    }),
  );
  const tex = new T.CanvasTexture(atlas);
  tex.flipY = false;
  tex.magFilter = T.NearestFilter;
  tex.minFilter = T.NearestFilter;
  tex.generateMipmaps = false;
  const geo = new T.InstancedBufferGeometry();
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute("position", new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  const packed = new T.InstancedInterleavedBuffer(new Uint16Array(bytes), 8);
  geo.setAttribute("originFace", new T.InterleavedBufferAttribute(packed, 4, 0));
  geo.setAttribute("extent", new T.InterleavedBufferAttribute(packed, 4, 4));
  geo.instanceCount = info.count;
  const shader = new T.ShaderMaterial({
    uniforms: { heights: { value: heightTex }, atlas: { value: tex }, palette: { value: colors } },
    vertexShader: `
    attribute vec4 originFace;
    attribute vec4 extent;
    uniform vec3 palette[64];
    varying vec3 world;
    varying vec3 shade;
    varying vec2 tile;
    flat varying float blockId;
    flat varying float face;
    void main(){
      face=originFace.w;
      vec2 p=position.xy;
      if(face==1.||face==2.||face==4.)p.x=1.-p.x;
      p*=extent.xy;
      world=originFace.xyz-vec3(0.,17.,0.);
      world+=face<2.?vec3(0.,p.y,p.x):(face<4.?vec3(p.x,p.y,0.):vec3(p.x,0.,p.y));
      tile=p;
      blockId=extent.z;
      shade=palette[int(blockId)];
      gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`,
    fragmentShader: `
    uniform sampler2D heights;
    uniform sampler2D atlas;
    varying vec3 world;
    varying vec3 shade;
    varying vec2 tile;
    flat varying float blockId;
    flat varying float face;
    void main(){
      float dist=distance(world,cameraPosition);
      float light=face==4.?1.07:face==0.?.96:face==1.?.73:face==2.?.71:.91;
      vec3 tint=shade;
      if(dist<215.){
        vec2 uv=(vec2(face==4.?1.:0.,blockId)+fract(vec2(tile.x,-tile.y)))/vec2(2.,64.);
        vec4 s=texture2D(atlas,uv);
        tint=mix(tint,s.rgb,s.a*.82*(1.-smoothstep(58.,215.,dist)));
      }
      float sh=0.;
      vec2 ray=vec2(-.64,.49);
      vec2 start=world.xz+(face==4.?vec2(0.):face==0.?vec2(-.65,0.):face==1.?vec2(.65,0.):face==2.?vec2(0.,-.65):vec2(0.,.65));
      for(int i=1;i<=13;i++){
         float stepSize=float(i*i)*.52;
         float h=texture2D(heights,(start+stepSize*ray)/2048.).r*255.-17.;
         if(h>world.y+stepSize+.8){sh=.28;break;}
      }
      if(blockId==3.){
        tint+=vec3(.016,.05,.066)*sin(world.z*.009+world.x*.002);
        tint+=.009*sin(world.z*3.+sin(world.x*.81))*vec3(1.);
      }
      vec3 color=tint*light*(1.-sh);
      if(blockId==11.||blockId==35.)color=tint*1.12;
      float fog=min(.85,smoothstep(220.,2650.,dist)*clamp(1.-cameraPosition.y/1650.,.06,1.));
      gl_FragColor=vec4(mix(color,vec3(.79,.88,.96),fog),1.);
    }`,
  });
  const model = new T.Mesh(geo, shader);
  model.frustumCulled = false;
  scene.add(model);
  const sea = new T.Mesh(
    new T.PlaneGeometry(50000, 50000),
    new T.ShaderMaterial({
      vertexShader: `varying vec3 v;
   void main(){v=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);}`,
      fragmentShader: `varying vec3 v;
   void main(){
     float fog=smoothstep(220.,2650.,distance(v,cameraPosition))*clamp(1.-cameraPosition.y/1650.,.06,1.);
     vec3 tint=vec3(.212,.541,.667)+vec3(.016,.05,.066)*sin(v.z*.009+v.x*.002);
     gl_FragColor=vec4(mix(tint,vec3(.79,.88,.96),fog),1.);
   }`,
    }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(1024, -3.16, 1024);
  scene.add(sea);
  const hint = document.querySelector<HTMLElement>(".cityHint")!;
  const orbitHint = hint.textContent;
  const flight = new Flight(renderer.domElement, draw, () => fly(false));
  function fly(on: boolean) {
    controls.enabled = !on;
    byId("cityFly").textContent = on ? "退出浏览" : "浏览";
    hint.textContent = on ? "拖动转向　WASD 移动　Q / E 升降　Shift 加速　滚轮调速　Esc 退出" : orbitHint;
    if (on) flight.start(camera.position, controls.target, 80);
    else flight.stop();
  }
  byId("cityFly").onclick = () => fly(!flight.active);
  let frame = 0;
  function draw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const { x, z } = flight.active ? flight.camera.position : controls.target;
      const marker = byId("map").querySelector("span")!;
      marker.style.left = x / 20.48 + "%";
      marker.style.top = z / 20.48 + "%";
      byId("pos").textContent = "X " + Math.round(x) + "　 Z " + Math.round(z);
      renderer.render(scene, flight.active ? flight.camera : camera);
    });
  }
  function go(i: number) {
    fly(false);
    const [, x, z, h, dx, dy, dz] = spots[i];
    controls.target.set(x, h, z);
    camera.position.set(x + dx, h + dy, z + dz);
    if (i === 1 && camera.aspect < 1.3)
      camera.position
        .sub(controls.target)
        .multiplyScalar(1.3 / camera.aspect)
        .add(controls.target);
    controls.update();
    byId("spots")
      .querySelectorAll("button")
      .forEach((b, j) => b.classList.toggle("chosen", i === j));
    draw();
  }
  spots.forEach(([title], i) => {
    const b = document.createElement("button");
    b.textContent = title;
    b.onclick = () => go(i);
    byId("spots").append(b);
  });
  byId("map").onclick = (e) => {
    fly(false);
    const bounds = byId("map").getBoundingClientRect();
    const x = Math.min(2047, Math.max(0, Math.floor((2048 * (e.clientX - bounds.left)) / bounds.width)));
    const z = Math.min(2047, Math.max(0, Math.floor((2048 * (e.clientY - bounds.top)) / bounds.height)));
    controls.target.set(x, Math.max(8, surface[z * 2048 + x] - 17), z);
    camera.position.copy(controls.target).add(new T.Vector3(114, 152, 175));
    controls.update();
    byId("spots").querySelector(".chosen")?.classList.remove("chosen");
    draw();
  };
  controls.addEventListener("change", draw);
  function resize() {
    renderer.setSize(host.clientWidth, host.clientHeight);
    flight.resize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    draw();
  }
  new ResizeObserver(resize).observe(host);
  resize();
  go(0);
  byId("loading").remove();
}
