import { connection, settings } from "./settings.js";
import {
  createIcons,
  FolderOpen,
  Download,
  FileJson,
  ChevronDown,
  Sparkles,
  History,
  ImagePlus,
  X,
  WandSparkles,
  Box,
  CircleHelp,
  Scaling,
  Blocks,
  Grid3x3,
  Sun,
  Maximize,
  Plus,
  Minus,
  Scan,
  Layers3,
  Layers,
  Mouse,
  ChevronRight,
} from "lucide";
import {
  canStructure,
  validateBounds,
  type Bounds,
  compile,
  type Blueprint,
  type Scene,
} from "../src/blueprint.js";
import { catalog, textureUrl, type Block } from "../src/catalog.js";
import { examples } from "./examples.js";
import { Viewer, type View } from "./viewer.js";
import type { Snapshot, Summary } from "../src/project.js";

const el = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const button = (id: string) => el<HTMLButtonElement>(id);
const input = (id: string) => el<HTMLInputElement>(id);
const prompt = el<HTMLTextAreaElement>("prompt");
const dialog = document.querySelector("dialog")!;
const layer = input("layer");
const samples = examples.map((e) => compile(e.plan));
const format = (n: number) => n.toLocaleString("en-US");
const dims = (s: Scene) => s.plan.size.join(" × ");
const views = document.querySelectorAll<HTMLButtonElement>("[data-view]");
let current = samples[0],
  viewer: Viewer | undefined,
  image: string | undefined,
  timer = 0;
let request: AbortController | undefined;
let revision = -1;
const key = "buildmc.history.v1";
type Revision = { plan: Blueprint; prompt: string; date: string };
function history(): Revision[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
}
function toast(message: string) {
  const box = el("toast");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => (box.hidden = true), 5000);
}
function message(error: unknown) {
  toast(error instanceof Error ? error.message : "操作失败，请重试");
}
function modal(name: string, content: string) {
  dialog.querySelector("h2")!.textContent = name;
  el("content").textContent = content;
  dialog.showModal();
}
button("close").onclick = () => dialog.close();
button("help").onclick = () =>
  modal(
    "使用说明",
    `输入描述，按需选择一张 PNG、JPEG 或 WebP 图片（最大 5 MB），点击「生成结构」。提交时会使用所选 API 或本机 Codex 订阅，并发送描述和所选图片。继续修改时会附带地图上下文和最近 8 轮请求。

在 Codex 对话中要求使用 Block Build 创建或修改建筑，网页会自动同步。选择示例、导入蓝图或恢复历史也会更新对话中的当前建筑。工作台在本机保存版本，不保存参考图。点击尺寸旁的「调整」可扩展地图。新建会创建独立地图。继续修改会在当前版本上追加操作。框选时拖动俯视地图，可调整起止坐标和高度。选区会同步给本机 MCP，移除选区可恢复全图修改。

拖动鼠标旋转，右键平移，滚轮缩放。降低显示层高可查看内部，导出始终保留完整结构。按 Esc 退出专注预览。

浏览模式中拖动转向，WASD 移动，Q/E 升降，Shift 加速，滚轮调速，Esc 退出。\n\n最大地图 9102 × 256 × 9102。右上角下拉可导出 Java ZIP、基岩版 .mcworld 或 ZIP。单体结构上限 48 × 32 × 48。预览使用本地基岩版材质，光照、透明效果与游戏可能有所不同。`,
  );
let editing = false,
  selecting = false,
  region: Bounds | undefined;
let turns: { text: string; revision: number; note: string }[] = [];
const coords: HTMLInputElement[] = [];
for (const side of ["起点", "终点"]) {
  const label = document.createElement("span");
  label.textContent = side;
  el("coords").append(label);
  for (const axis of ["X", "Y", "Z"]) {
    const field = document.createElement("input");
    field.type = "number";
    field.required = true;
    field.min = "0";
    field.setAttribute("aria-label", side + axis);
    coords.push(field);
    el("coords").append(field);
    field.onchange = () => {
      try {
        attachRegion(readRegion());
      } catch (error) {
        message(error);
        attachRegion(region);
      }
    };
  }
}
function readRegion(): Bounds {
  const values = coords.map((c) => c.valueAsNumber);
  if (coords.some((c) => !c.validity.valid)) throw new Error("请输入地图内的整数坐标");
  const box = { from: values.slice(0, 3), to: values.slice(3).map((n) => n + 1) };
  validateBounds(box, current.plan.size);
  return box;
}
let selectionSync = Promise.resolve();
function attachRegion(box?: Bounds, sync = true) {
  region = box;
  el("region").hidden = !box;
  viewer?.highlight(box);
  if (box) {
    const values = [...box.from, ...box.to.map((v) => v - 1)];
    coords.forEach((c, i) => {
      c.max = String(current.plan.size[i % 3] - 1);
      c.value = String(values[i]);
    });
  }
  if (sync && revision >= 0) {
    const data = { revision, selection: box ?? null };
    selectionSync = selectionSync
      .then(async () => {
        await post("selection", data);
      })
      .catch(message);
  }
  actionLabel();
}
function actionLabel() {
  button("generate").querySelector("span")!.textContent = request
    ? "取消生成"
    : region
      ? "修改选区"
      : editing
        ? "继续修改"
        : "生成结构";
  button("newBuild").classList.toggle("active", !editing);
  button("revise").classList.toggle("active", editing && !selecting && !region);
  button("select").classList.toggle("active", selecting || !!region);
  prompt.placeholder = region
    ? "描述只在蓝色选区内进行的修改…"
    : editing
      ? "继续描述希望调整的部分…"
      : "描述地图、尺寸、风格和细节…";
}
function picking(on: boolean) {
  selecting = on;
  viewer?.select(on);
  el("selectHint").hidden = !on;
  if (!on) viewer?.highlight(region);
  actionLabel();
}
function mode(edit: boolean, clear = true) {
  if (edit !== editing && examples.some((e) => e.prompt === prompt.value)) {
    prompt.value = "";
    updateCount();
  }
  editing = edit;
  if (clear && region) attachRegion();
  picking(false);
  el("turns").hidden = !edit || !turns.length;
}
function showTurns() {
  const log = el("turns");
  log.replaceChildren();
  for (const turn of turns) {
    const text = document.createElement("p"),
      result = document.createElement("small");
    text.textContent = turn.text;
    result.textContent = "✓ v" + turn.revision + " · " + turn.note;
    log.append(text, result);
  }
  log.hidden = !editing || !turns.length;
  log.scrollTop = log.scrollHeight;
}
button("newBuild").onclick = () => mode(false);
button("revise").onclick = () => mode(true);
button("select").onclick = () => {
  if (selecting) return picking(false);
  if (!viewer) return toast("框选需要 WebGL 2");
  mode(true, false);
  picking(true);
  if (matchMedia("(max-width:760px)").matches) el("stage").scrollIntoView();
};
button("unselect").onclick = () => mode(true);
button("locate").onclick = () => {
  if (region) {
    picking(false);
    viewer?.locate(region);
    if (matchMedia("(max-width:760px)").matches) el("stage").scrollIntoView();
  }
};
button("resize").onclick = () => {
  const base = revision,
    plan = current.plan;
  modal("调整地图尺寸", "以原点为基准，保留建筑坐标。新增范围默认为空，缩小时不能裁掉已有操作。");
  const form = document.createElement("form");
  form.id = "dimensions";
  const fields = ["宽 X", "高 Y", "深 Z"].map((title, i) => {
    const label = document.createElement("label");
    label.textContent = title;
    const field = document.createElement("input");
    field.type = "number";
    field.min = "1";
    field.max = i === 1 ? "256" : "9102";
    field.value = String(plan.size[i]);
    field.required = true;
    label.append(field);
    form.append(label);
    return field;
  });
  const note = document.createElement("small");
  note.textContent = "最大 9102 × 256 × 9102 格";
  const submit = document.createElement("button");
  submit.textContent = "应用尺寸";
  form.append(note, submit);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const size = fields.map((f) => f.valueAsNumber);
    if (String(size) === String(plan.size)) return dialog.close();
    submit.disabled = true;
    try {
      const item = await publish({ ...plan, size }, "调整尺寸", undefined, base);
      if (item.revision === revision) mode(true);
      dialog.close();
    } catch (err) {
      note.textContent = err instanceof Error ? err.message : "调整失败";
      submit.disabled = false;
    }
  };
  el("content").append(form);
};
function updateCount() {
  el("counter").textContent = prompt.value.length + " / 2000";
}
prompt.oninput = updateCount;
button("clear").onclick = () => {
  prompt.value = "";
  updateCount();
  prompt.focus();
};
function resetImage() {
  image = undefined;
  el("attachment").hidden = true;
  el("drop").hidden = false;
  el<HTMLImageElement>("ref").removeAttribute("src");
  input("image").value = "";
}
function attach(file?: File) {
  if (!file || request) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)
    return toast("请选择不超过 5 MB 的 PNG、JPEG 或 WebP 图片");
  const reader = new FileReader();
  reader.onload = () => {
    image = String(reader.result);
    const ref = el<HTMLImageElement>("ref");
    ref.onerror = () => {
      resetImage();
      toast("无法读取这张图片");
    };
    ref.src = image;
    el("attachment").querySelector("span")!.textContent = file.name;
    el("attachment").hidden = false;
    el("drop").hidden = true;
  };
  reader.readAsDataURL(file);
}
button("remove").onclick = resetImage;
input("image").onchange = (e) => attach((e.target as HTMLInputElement).files?.[0]);
const drop = el("drop");
drop.ondragover = (e) => {
  e.preventDefault();
  drop.classList.add("over");
};
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  attach(e.dataTransfer?.files[0]);
};
document.onpaste = (e) => {
  if (e.clipboardData?.files.length) attach(e.clipboardData.files[0]);
};

function render(data: Scene, source: string, description?: string, keepView = false) {
  current = data;
  el("name").textContent = data.plan.name;
  el("source").textContent = source;
  el("dims").textContent = dims(data);
  const small = canStructure(data.plan.size);
  button("export").querySelector("span")!.textContent = small ? "导出结构" : "导出世界";
  button("export").title = small ? "下载基岩版 .mcstructure" : "下载基岩版 .mcworld";
  el("total").textContent = format(data.solid) + " 方块";
  button("materials").querySelector("span")!.textContent = String(Object.keys(data.counts).length);
  layer.max = String(data.plan.size[1]);
  if (!keepView) layer.value = layer.max;
  el("height").textContent = layer.value + " / " + layer.max;
  if (description !== undefined) {
    prompt.value = description;
    updateCount();
    resetImage();
  }
  document
    .querySelectorAll(".example")
    .forEach((node, i) => node.classList.toggle("selected", data === samples[i]));
  viewer?.show(data, +layer.value, !keepView);
}
const events = new EventSource("/api/events");
function syncLabel() {
  const live = events.readyState === EventSource.OPEN;
  el("sync").classList.toggle("live", live);
  el("sync").textContent = live ? "实时同步 · v" + revision : "等待重连";
}
function display(item: Snapshot) {
  if (item.revision <= revision) return;
  const initial = revision < 0;
  const keepView =
    revision >= 0 &&
    (item.source === "MCP 修改" || item.source === "对话修改") &&
    String(current.plan.size) === String(item.plan.size);
  const normalized = compile(item.plan);
  const example =
    item.source === "示例"
      ? samples.findIndex((s) => JSON.stringify(s.plan) === JSON.stringify(normalized.plan))
      : -1;
  const data = example >= 0 ? samples[example] : normalized;
  if (!request && !image && examples.some((e) => e.prompt === prompt.value)) {
    prompt.value = examples[example]?.prompt ?? "";
    updateCount();
  }
  if (!keepView) {
    viewer?.fly(false);
    if (item.source !== "调整尺寸") turns = [];
    attachRegion(undefined, false);
    mode(false);
    showTurns();
  } else if (selecting) picking(false);
  revision = item.revision;

  render(data, item.source, undefined, keepView);
  if (initial) {
    if (item.revision > 0) mode(true);
    fetch("/api/selection")
      .then((r) => r.json())
      .then((active) => {
        if (active.revision === revision && active.selection && !selecting && !region) {
          mode(true);
          attachRegion(active.selection, false);
        }
      })
      .catch(message);
  }
  syncLabel();
}
events.onmessage = (event) => {
  try {
    display(JSON.parse(event.data));
    syncLabel();
  } catch (error) {
    message(error);
  }
};
events.onerror = syncLabel;

async function publish(
  plan: Blueprint,
  source: Snapshot["source"],
  description?: string,
  baseRevision = revision,
) {
  if (baseRevision < 0) throw new Error("正在连接工作台，请稍后重试");
  const response = await post("current", { plan, source, baseRevision });
  const item: Snapshot = await response.json();
  display(item);
  if (description !== undefined && revision === item.revision) {
    prompt.value = description;
    updateCount();
    resetImage();
  }
  return item;
}
for (const [i, sample] of samples.entries()) {
  const item = document.createElement("button");
  item.className = "example";
  item.innerHTML =
    '<img alt=""><span><strong></strong><small></small></span><i data-lucide="chevron-right"></i>';
  item.querySelector("strong")!.textContent = sample.plan.name;
  item.querySelector("small")!.textContent = dims(sample);
  item.onclick = () => publish(sample.plan, "示例", examples[i].prompt).catch(message);
  el("examples").append(item);
}
createIcons({
  icons: {
    FolderOpen,
    Download,
    FileJson,
    ChevronDown,
    Sparkles,
    History,
    ImagePlus,
    X,
    WandSparkles,
    Box,
    CircleHelp,
    Scaling,
    Blocks,
    Grid3x3,
    Sun,
    Maximize,
    Plus,
    Minus,
    Scan,
    Layers3,
    Layers,
    Mouse,
    ChevronRight,
  },
});
render(current, "示例", examples[0].prompt);
try {
  viewer = new Viewer(
    el("canvas"),
    (view, missing, position) => {
      button("fly").classList.toggle("active", !!position);
      el("flightInfo").hidden = el("flyHint").hidden = !position;
      el("orbitHint").hidden = !!position;
      el("flightInfo").textContent = position;
      views.forEach((b) => b.classList.toggle("active", !position && b.dataset.view === view));
      if (missing) {
        el("warn").hidden = false;
        el("warn").textContent = missing + " 张材质未找到，已用紫色标记";
      }
    },
    (box) => {
      selecting = false;
      el("selectHint").hidden = true;
      attachRegion(box);
      prompt.focus();
    },
  );
  viewer
    .thumbnails(samples)
    .then((images) => {
      document
        .querySelectorAll<HTMLImageElement>(".example img")
        .forEach((node, i) => (node.src = images[i]));
      viewer!.show(current, +layer.value);
    })
    .catch(message);
} catch {
  el("warn").hidden = false;
  el("warn").textContent = "无法启动 WebGL 2，请开启浏览器硬件加速后刷新";
}
function preset(view: View) {
  picking(false);
  viewer?.fly(false);
  viewer?.fit(view);
}
views.forEach((b) => (b.onclick = () => preset(b.dataset.view as View)));
button("fly").onclick = () => {
  picking(false);
  viewer?.fly(!button("fly").classList.contains("active"));
};
button("plus").onclick = () => viewer?.zoom(1.22);
button("minus").onclick = () => viewer?.zoom(1 / 1.22);
button("grid").onclick = () => button("grid").classList.toggle("active", viewer?.toggleGrid());
button("light").onclick = () => button("light").classList.toggle("active", !viewer?.toggleLight());
button("fit").onclick = () => preset("orbit");
button("expand").onclick = () => document.body.classList.toggle("focus");
let frame = 0;
layer.oninput = () => {
  el("height").textContent = layer.value + " / " + layer.max;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => viewer?.show(current, +layer.value, false));
};
button("materials").onclick = () => {
  modal("材料清单 · " + format(current.solid) + " 方块", "");
  for (const [id, count] of Object.entries(current.counts).sort((a, b) => b[1] - a[1])) {
    const row = document.createElement("div"),
      mat = catalog[id as Block];
    row.className = "row";
    row.innerHTML = '<img alt=""><span></span><strong></strong>';
    row.title = "minecraft:" + id;
    row.querySelector("img")!.src = textureUrl(mat.side);
    row.querySelector("span")!.textContent = mat.name;
    row.querySelector("strong")!.textContent = format(count);
    el("content").append(row);
  }
};
button("history").onclick = async () => {
  modal("历史记录", "正在读取…");
  const local = history();
  const records: Summary[] = await fetch("/api/history")
    .then((r) => r.json())
    .catch(() => []);
  el("content").textContent = records.length || local.length ? "" : "暂无历史版本";
  function entry(name: string, date: string, load: () => Promise<unknown>) {
    const row = document.createElement("button");
    row.className = "row";
    row.innerHTML = "<span></span><small></small>";
    row.querySelector("span")!.textContent = name;
    row.querySelector("small")!.textContent = date;
    row.onclick = () => {
      dialog.close();
      load().catch(message);
    };
    el("content").append(row);
  }
  for (const record of records) {
    entry(
      "v" + record.revision + " · " + record.name,
      record.source + " · " + new Date(record.updatedAt).toLocaleTimeString("zh-CN"),
      async () => {
        const base = revision;
        const item: Snapshot = await fetch("/api/revisions/" + record.revision).then((r) => r.json());
        const description =
          local.find((r) => JSON.stringify(r.plan) === JSON.stringify(item.plan))?.prompt ?? "";
        await publish(item.plan, "历史", description, base);
      },
    );
  }
  for (const record of local) {
    if (!records.some((r) => r.source === "Codex" && r.name === record.plan.name))
      entry(record.plan.name, record.date, () => publish(record.plan, "历史", record.prompt));
  }
};
button("open").onclick = () => input("json").click();
input("json").onchange = async () => {
  const file = input("json").files?.[0];
  input("json").value = "";
  if (!file) return;
  try {
    if (file.size > 7_000_000) throw new Error("蓝图超过 7 MB");
    const base = revision;
    await publish(compile(JSON.parse(await file.text())).plan, "导入", "", base);
  } catch (e) {
    message(e);
  }
};
function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function menu(open: boolean) {
  el("menu").hidden = !open;
  button("more").setAttribute("aria-expanded", String(open));
}
document.onclick = (e) => menu(button("more").contains(e.target as Node) && el("menu").hidden);
button("projectSave").onclick = () =>
  download(
    new Blob([JSON.stringify(current.plan)], { type: "application/json" }),
    current.plan.name + ".blockbuild",
  );
button("save").onclick = () =>
  download(
    new Blob([JSON.stringify(current.plan, null, 2)], { type: "application/json" }),
    current.plan.name + ".json",
  );
async function post(path: string, data: unknown, signal?: AbortSignal) {
  const result = await fetch("/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-BuildMC": "1" },
    body: JSON.stringify(data),
    signal,
  });
  if (!result.ok) throw new Error((await result.json()).error);
  return result;
}
async function saveWorld(kind: string) {
  const bar = el("worldProgress");
  if (!bar.hidden) return toast("已有地图正在导出");
  const label = bar.querySelector("span")!;
  const name = current.plan.name;
  const base = revision;
  bar.hidden = false;
  label.textContent = "正在准备存档…";
  button("cancelWorld").disabled = true;
  try {
    const { id } = await (await post("world", { revision: base, format: kind })).json();
    button("cancelWorld").disabled = false;
    button("cancelWorld").onclick = () => post("cancel", { id }).catch(message);
    const url = "/api/world/" + id;
    for (;;) {
      const { done, total, ready, error } = await (await fetch(url)).json();
      if (error) throw new Error(error);
      if (ready) break;
      label.textContent =
        done === total
          ? "正在压缩并校验…"
          : "v" + base + " · 已写入 " + format(done) + " / " + format(total) + " 区块";
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    const link = document.createElement("a");
    link.href = url + "/file";
    link.download = name + (kind === "mcworld" ? ".mcworld" : "-" + kind + ".zip");
    link.click();
    toast("世界存档已生成，开始下载");
  } catch (error) {
    message(error);
  } finally {
    bar.hidden = true;
  }
}
document
  .querySelectorAll<HTMLButtonElement>("[data-format]")
  .forEach((b) => (b.onclick = () => saveWorld(b.dataset.format!)));
button("export").onclick = async () => {
  if (!canStructure(current.plan.size)) return saveWorld("mcworld");
  const { plan } = current;
  button("export").disabled = true;
  toast("正在导出并核对方块…");
  try {
    const response = await post("export", plan);
    download(await response.blob(), plan.name + ".mcstructure");
    toast("「" + plan.name + "」校验通过，已开始下载");
  } catch (error) {
    message(error);
  } finally {
    button("export").disabled = false;
  }
};
button("agentSettings").onclick = () => settings(status);
function status() {
  const api = connection();
  if (api) {
    el("status").classList.add("on");
    el("status").title = api.model;
    el("status").querySelector("span")!.textContent = api.protocol === "openai" ? "OpenAI 兼容" : "Anthropic";
    return;
  }
  el("status").title = "通过本机 Codex CLI 使用 ChatGPT 订阅";
  fetch("/api/status")
    .then((r) => r.json())
    .then(({ ready }) => {
      el("status").classList.toggle("on", ready);
      el("status").querySelector("span")!.textContent = ready ? "Codex 已登录" : "Codex 未登录";
    })
    .catch(() => (el("status").querySelector("span")!.textContent = "服务未连接"));
}
status();
function busy(on: boolean) {
  prompt.disabled = on;
  for (const id of [
    "agentSettings",
    "clear",
    "open",
    "history",
    "remove",
    "revise",
    "select",
    "newBuild",
    "unselect",
    "resize",
  ])
    button(id).disabled = on;
  input("image").disabled = on;
  document.querySelectorAll<HTMLButtonElement>(".example").forEach((b) => (b.disabled = on));
  button("generate").classList.toggle("busy", on);
  coords.forEach((c) => (c.disabled = on));
  actionLabel();
  el("progress").hidden = !on;
}
button("generate").onclick = async () => {
  if (request) {
    request.abort();
    return;
  }
  if (selecting) return toast("请先拖动框选，或按 Esc 取消");
  const text = prompt.value.trim();
  if (!text) {
    prompt.focus();
    return toast("请先输入建筑描述");
  }
  const base = revision;
  if (base < 0) return toast("正在连接工作台，请稍后重试");
  request = new AbortController();
  busy(true);
  const start = Date.now();
  const api = connection();
  el("progress").textContent = "正在连接模型…";
  const ticker = setInterval(
    () => (el("progress").textContent = "正在设计蓝图 · " + Math.floor((Date.now() - start) / 1000) + " 秒"),
    1000,
  );
  try {
    const edit = editing;
    const selection = region ? readRegion() : undefined;
    const payload = edit ? { baseRevision: base, selection, turns: turns.slice(-8).map((t) => t.text) } : {};
    const response = await post("generate", { prompt: text, image, api, ...payload }, request.signal);
    const result = await response.json();
    const item: Snapshot = edit
      ? result
      : await publish(compile(result).plan, api ? "API" : "Codex", undefined, base);
    display(item);
    if (revision !== item.revision) return toast("已提交，但其他客户端更新了版本");
    const data = current;
    turns.push({
      text,
      revision,
      note: selection
        ? "选区 " + selection.from.join(",") + " → " + selection.to.map((v) => v - 1).join(",")
        : edit
          ? "已修改当前地图"
          : "已生成 " + data.plan.name,
    });
    turns = turns.slice(-8);
    mode(true, false);
    showTurns();
    prompt.value = "";
    updateCount();
    resetImage();
    const record = { plan: data.plan, prompt: text, date: new Date().toLocaleString("zh-CN") };
    try {
      localStorage.setItem(key, JSON.stringify([record, ...history()].slice(0, 12)));
    } catch {
      toast("历史记录保存失败，请手动保存蓝图");
    }
    if (matchMedia("(max-width:760px)").matches) el("stage").scrollIntoView();
  } catch (error) {
    if (request.signal.aborted) toast("已取消生成");
    else message(error);
  } finally {
    request = undefined;
    clearInterval(ticker);
    busy(false);
    status();
  }
};
document.onkeydown = (e) => {
  if (e.key === "Escape") {
    menu(false);
    if (selecting) return picking(false);
    if (button("fly").classList.contains("active")) return viewer?.fly(false);
    if (!dialog.open) document.body.classList.remove("focus");
  }
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !request && !document.querySelector("dialog[open]"))
    button("generate").click();
};
