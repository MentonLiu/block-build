import { settings } from "./settings.js";
import {
  createIcons,
  Plus,
  FolderOpen,
  Clock3,
  ArrowRight,
  Box,
  Settings2,
  Search,
  ChevronRight,
  X,
  Layers3,
} from "lucide";
import { examples } from "./examples.js";
import { island } from "./island.js";
import "./home.css";

const brand = document.querySelector(".brand")!.outerHTML;
document.title = "Block Build · 开始";
document.body.className = "home";
document.body.innerHTML = `
<header>${brand}<span class="divider"></span><span class="subtitle">开始</span><div class="spacer"></div>
<button id="settings" class="outline"><i data-lucide="settings-2"></i>智能体与 API</button>
<a id="continue" href="#editor">进入工作台 <i data-lucide="arrow-right"></i></a></header>
<div class="start">
<div class="hero">
<div class="intro"><div class="edition">JAVA　 /　 BEDROCK</div><h1>从一个方块开始。</h1>
<p>创建建筑与地图，和智能体一起完善每个细节。</p>
<div class="heroActions"><button id="newFile"><i data-lucide="plus"></i>新建项目</button>
<button id="importFile"><i data-lucide="folder-open"></i>打开文件</button>
<input hidden type="file" id="file" accept=".blockbuild,.json" /></div></div>
<div class="island">${island(0)}</div></div>
<div class="panels">
<div><div class="heading"><h2><i data-lucide="clock-3"></i>最近项目</h2>
<label class="search"><i data-lucide="search"></i><input type="search" id="find" placeholder="搜索项目" aria-label="搜索项目"/></label></div>
<div id="recent" aria-live="polite">正在读取本机项目…</div></div>
<div><div class="heading"><h2><i data-lucide="layers-3"></i>从模板开始</h2></div>
<div id="templates"></div></div>
</div><footer>Block Build　·　项目自动保存在本机 <span>支持 .blockbuild 和蓝图 JSON</span></footer>
</div>
<dialog id="newDialog"><form id="newForm">
<div class="heading"><h2>新建项目</h2><button type="button" id="dismiss" aria-label="关闭"><i data-lucide="x"></i></button></div>
<label>项目名称<input id="fileName" required maxlength="40" value="未命名地图" /></label>
<div class="axes">${["宽 X", "高 Y", "深 Z"].map((label, i) => "<label>" + label + '<input type="number" min="1" max="' + (i === 1 ? 256 : 9102) + '" required value="' + (i === 1 ? 64 : 128) + '"></label>').join("")}</div>
<label>初始地面<select id="ground"><option value="grass_block">草方块</option><option value="stone">石头</option><option value="sandstone">砂岩</option><option value="snow">雪块</option></select></label>
<p>最大 9102 × 256 × 9102 格，地面厚度为 1 格。</p>
<button class="primary">创建并打开</button></form></dialog>
<div id="startError" hidden role="alert"></div>`;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const icons = { Plus, FolderOpen, Clock3, ArrowRight, Box, Settings2, Search, ChevronRight, X, Layers3 };
const dialog = el<HTMLDialogElement>("newDialog");
let revision = -1;
let busy = false;
function error(err: unknown) {
  const node = el("startError");
  node.hidden = false;
  node.textContent = err instanceof Error ? err.message : "无法读取项目";
  setTimeout(() => (node.hidden = true), 6500);
}
async function openFile(payload: object, route = "current") {
  if (busy) return;
  busy = true;
  try {
    const result = await fetch("/api/" + route, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-BuildMC": "1" },
      body: JSON.stringify({ ...payload, baseRevision: revision }),
    });
    if (!result.ok) {
      if (result.status === 409) await refresh();
      throw new Error((await result.json()).error);
    }
    location.hash = "editor";
  } catch (err) {
    error(err);
  } finally {
    busy = false;
  }
}
el("newFile").onclick = () => {
  dialog.showModal();
  el<HTMLInputElement>("fileName").select();
};
el("dismiss").onclick = () => dialog.close();
el("newForm").onsubmit = (e) => {
  e.preventDefault();
  const name = el<HTMLInputElement>("fileName").value.trim();
  if (!name) return;
  const size = Array.from(
    document.querySelectorAll<HTMLInputElement>(".axes input"),
    (field) => field.valueAsNumber,
  );
  const block = el<HTMLSelectElement>("ground").value;
  dialog.close();
  void openFile({
    source: "新建",
    plan: { name, size, ops: [{ op: "fill", block, from: [0, 0, 0], to: [size[0], 1, size[2]] }] },
  });
};
const input = el<HTMLInputElement>("file");
el("importFile").onclick = () => input.click();
input.onchange = async () => {
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  try {
    if (file.size > 7000000) throw new Error("文件超过 7 MB");
    await openFile({ source: "导入", plan: JSON.parse(await file.text()) });
  } catch (err) {
    error(err);
  }
};
examples.forEach(({ plan }, i) => {
  const button = document.createElement("button");
  button.innerHTML = `<div>${island(i)}</div><span><strong>${plan.name}</strong><small>${plan.size.join(" × ")}</small></span><i data-lucide="plus"></i>`;
  button.onclick = () => openFile({ source: "示例", plan });
  el("templates").append(button);
});
let files: { revision: number; name: string; size: number[]; updatedAt: string }[] = [];
function list() {
  const panel = el("recent");
  panel.replaceChildren();
  const query = el<HTMLInputElement>("find").value.toLowerCase().trim();
  for (const item of files.filter((f) => f.name.toLowerCase().includes(query))) {
    const b = document.createElement("button");
    b.innerHTML =
      '<div><i data-lucide="box"></i></div><span><strong></strong><small></small></span><time></time><i data-lucide="chevron-right"></i>';
    b.querySelector("strong")!.textContent = item.name;
    b.querySelector("small")!.textContent = item.size.join(" × ") + "　·　v" + item.revision;
    b.querySelector("time")!.textContent = new Date(item.updatedAt).toLocaleString("zh-CN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    b.onclick = () => openFile({ revision: item.revision }, "open");
    panel.append(b);
  }
  if (!panel.children.length)
    panel.innerHTML =
      '<div class="empty"><i data-lucide="folder-open"></i>' +
      (query ? "没有匹配的项目" : "新建或打开文件后，项目会显示在这里。") +
      "</div>";
  createIcons({ icons });
}
async function refresh() {
  const result = await fetch("/api/files");
  if (!result.ok) throw new Error("无法读取最近项目，请检查服务版本");
  ({ revision, files } = await result.json());
  list();
}
el("find").oninput = list;
createIcons({ icons });
refresh().catch(error);
window.addEventListener("focus", () => refresh().catch(error));
el("settings").onclick = () => settings();
