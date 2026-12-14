import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { spawn } from "node:child_process";
import { readFileSync, createReadStream } from "node:fs";
import { exportWorld, worldFormat } from "./world.js";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import {
  blueprint,
  bounds,
  inside,
  overlaps,
  validateBounds,
  MAX_OPS,
  canStructure,
  compile,
  type Blueprint,
  type Op,
} from "./blueprint.js";
import { ids, catalog } from "./catalog.js";
import { exportVolume } from "./export-mct/export.js";
import { projectId, workspace, type Snapshot, type Summary } from "./project.js";

import { studioPort } from "./endpoint.js";
const port = await studioPort(process.env.BUILDMC_PORT);
const preview = "http://127.0.0.1:" + port + "/";
const revision = z.int().nonnegative();
const baseRevision = revision.describe("Current revision returned by buildmc_get. Re-read on conflict.");
const op = blueprint.shape.ops.element;
const readOnly = { readOnlyHint: true, openWorldHint: false };
const writes = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
export const server = new McpServer(
  { name: "block-build", version: JSON.parse(readFileSync("package.json", "utf8")).version },
  {
    instructions:
      "Build and revise Minecraft Java and Bedrock maps directly from the user's text or images. Design the blueprint yourself. Use buildmc_get before editing. Web preview updates automatically. Never invoke a second model.",
  },
);

function reply(value: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

async function available() {
  const response = await fetch(preview + "api/workspace", {
    redirect: "error",
    signal: AbortSignal.timeout(2500),
  }).catch(() => null);
  if (!response) return false;
  const info = await response.json().catch(() => null);
  if (info?.buildmc !== 1 || info?.blockBuild !== 1 || info?.projectId !== projectId())
    throw new Error("预览端口被其他服务或旧版本占用，请先关闭冲突的服务");
  return true;
}

// Keep HTTP separate from stdio so that multiple Codex conversations can share one
// project and closing an MCP client doesn't close a preview still open in the browser.
async function connect() {
  if (await available()) return;
  const child = spawn(process.execPath, ["dist/src/start.js"], {
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
    detached: true,
    windowsHide: true,
  });
  let failure: Error | undefined;
  child.once("error", (error) => {
    failure = error;
  });
  child.unref();
  for (let n = 0; n < 50; n++) {
    await sleep(120);
    if (failure) throw failure;
    if (await available()) return;
  }
  throw new Error("无法启动 BuildMC，请在项目中运行 npm start 查看错误");
}

async function api<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(preview + "api/" + path, {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    ...(data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-BuildMC": "1" },
          body: JSON.stringify(data),
        }),
  });
  const json = await response.json();
  if (!response.ok) throw new Error(json.error || "工作台请求失败");
  return json;
}

async function load(number?: number) {
  await connect();
  return api<Snapshot>(number === undefined ? "current" : "revisions/" + number);
}
function check(item: Snapshot, base: number) {
  if (item.revision !== base)
    throw new Error("当前已更新到 v" + item.revision + "，请先用 buildmc_get 重新读取");
}
function summary(item: Snapshot) {
  const { plan, solid, counts } = compile(item.plan);
  return {
    preview: preview + "#editor",
    revision: item.revision,
    source: item.source,
    name: plan.name,
    size: plan.size,
    solid,
    counts,
    opCount: plan.ops.length,
  };
}
async function publish(plan: Blueprint, baseRevision: number, source: Snapshot["source"]) {
  compile(plan);
  const item = await api<Snapshot>("current", { baseRevision, plan, source });
  return reply(summary(item));
}

server.registerTool(
  "buildmc_catalog",
  {
    description:
      "List supported Bedrock block IDs, Chinese names and blueprint coordinate rules. Design structures directly in this conversation.",
    inputSchema: {},
    annotations: readOnly,
  },
  async () =>
    reply({
      materials: Object.fromEntries(ids.map((id) => [id, catalog[id].name])),
      size: "[X,Y,Z] max [9102,256,9102], Y up, +Z front. from inclusive, to exclusive. Later operations override earlier ones. Untouched cells remain void.",
      operations:
        "fill solid box, walls four sides, shell six faces, carve with air only. gableX/Z roof ridge along X/Z, hip four slopes, cylinder solid ellipse, ring hollow ellipse, both vertical. 1-12000 ops. World exports use origin [0,48,0]. For a selected edit pass the selection returned by buildmc_get and append only.",
    }),
);

server.registerTool(
  "buildmc_get",
  {
    description:
      "Read the currently previewed Minecraft blueprint, recent revision history and indexed operations. Also starts the local preview if needed. Use offset/limit to page, limit 0 for summary, revision to inspect a past version.",
    inputSchema: {
      revision: revision.optional(),
      offset: z.int().min(0).max(MAX_OPS).optional(),
      limit: z.int().min(0).max(150).optional(),
    },
    annotations: readOnly,
  },
  async ({ revision, offset = 0, limit = 80 }) => {
    const item = await load(revision);
    const recent = await api<Summary[]>("history");
    const ops = item.plan.ops
      .slice(offset, offset + limit)
      .map((operation, i) => ({ index: offset + i, ...operation }));
    const active = await api<{ revision: number; selection: z.infer<typeof bounds> | null }>("selection");
    const selection = active.revision === item.revision ? active.selection : null;
    const selectedOps = selection
      ? item.plan.ops
          .flatMap((op, index) => (overlaps(op, selection) ? [{ index, ...op }] : []))
          .slice(offset, offset + limit)
      : undefined;
    return reply({ ...summary(item), recent, ops, selection, selectedOps });
  },
);

server.registerTool(
  "buildmc_create",
  {
    description:
      "Create a new Java/Bedrock map or structure and publish to the live web preview. Design the plan yourself using the user's description/images. From is inclusive, to exclusive [X,Y,Z], Y up, +Z front, size max [9102,256,9102]. See buildmc_catalog. Previous revisions remain available.",
    inputSchema: { plan: blueprint, baseRevision: baseRevision.optional() },
    annotations: writes,
  },
  async ({ plan, baseRevision }) => {
    const current = await load();
    return publish(plan, baseRevision ?? current.revision, "MCP");
  },
);

const editSchema = z.strictObject({
  baseRevision,
  selection: bounds.optional(),
  name: blueprint.shape.name.optional(),
  size: blueprint.shape.size.optional(),
  replace: z
    .array(
      z.strictObject({
        index: z
          .int()
          .min(0)
          .max(MAX_OPS - 1),
        operation: op,
      }),
    )
    .max(800)
    .optional(),
  remove: z
    .array(
      z
        .int()
        .min(0)
        .max(MAX_OPS - 1),
    )
    .max(800)
    .optional(),
  recolor: z.strictObject({ from: z.enum(ids), to: z.enum(ids) }).optional(),
  append: z.array(op).max(800).optional(),
});
export function editPlan(plan: Blueprint, edit: z.infer<typeof editSchema>): Blueprint {
  if (edit.selection) {
    validateBounds(edit.selection, plan.size);
    if (edit.name || edit.size || edit.replace || edit.remove || edit.recolor || !edit.append?.length)
      throw new Error("框选修改只允许追加选区内操作");
    if (edit.append.some((op) => !inside(op, edit.selection!))) throw new Error("操作超出选区");
  }
  const edits = new Map<number, Op | null>();
  function put(index: number, value: Op | null) {
    if (index >= plan.ops.length || edits.has(index)) throw new Error("操作编号超出范围或重复 " + index);
    edits.set(index, value);
  }
  for (const index of edit.remove ?? []) put(index, null);
  for (const entry of edit.replace ?? []) put(entry.index, entry.operation);
  const ops: Op[] = [];
  plan.ops.forEach((original, i) => {
    if (edits.has(i)) {
      const replacement = edits.get(i);
      if (replacement) ops.push(replacement);
    } else if (edit.recolor && original.block === edit.recolor.from) {
      ops.push({ ...original, block: edit.recolor.to });
    } else ops.push(original);
  });
  ops.push(...(edit.append ?? []));
  const next = { name: edit.name ?? plan.name, size: edit.size ?? plan.size, ops };
  if (JSON.stringify(next) === JSON.stringify(plan)) throw new Error("修改没有产生变化，请检查编号或材料");
  return next;
}
server.registerTool(
  "buildmc_edit",
  {
    description:
      "Modify the current building without regenerating it. Get baseRevision and zero-based indices with buildmc_get. Remove/replace refer to ORIGINAL indices, recolor changes all other original ops of that block, append runs last. While a web selection is active only append inside it. Supply selection from buildmc_get. Publishes one validated revision.",
    inputSchema: editSchema,
    annotations: writes,
  },
  async (edit) => {
    const current = await load();
    check(current, edit.baseRevision);
    return publish(editPlan(current.plan, edit), edit.baseRevision, "MCP 修改");
  },
);

server.registerTool(
  "buildmc_restore",
  {
    description:
      "Restore a previous revision as a new preview version. Use revision 0 for the initial chalet. Preserves subsequent history.",
    inputSchema: { baseRevision, revision },
    annotations: writes,
  },
  async ({ baseRevision, revision }) => {
    const item = await load(revision);
    return publish(item.plan, baseRevision, "MCP 恢复");
  },
);

server.registerTool(
  "buildmc_export",
  {
    description:
      "Export Java save ZIP (java), Bedrock .mcworld (mcworld), Bedrock ZIP (bedrock), or small .mcstructure (structure) plus JSON. Default mcworld for large maps. Returns absolute file paths. Never exports just a screen slice.",
    inputSchema: {
      revision: revision.optional(),
      format: z.enum(["structure", ...worldFormat.options]).optional(),
    },
    annotations: writes,
  },
  async ({ revision, format }) => {
    const item = await load(revision);
    const scene = compile(item.plan);
    const { plan } = scene;
    format ??= canStructure(plan.size) ? "structure" : "mcworld";
    const bytes = format === "structure" ? await exportVolume(scene.volume) : undefined;
    const folder = join(workspace, "exports");
    await mkdir(folder, { recursive: true });
    const dir = await mkdtemp(join(folder, "v" + item.revision + "-"));
    const name = "Block-Build-" + plan.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    const blueprintPath = join(dir, name + ".json");
    await writeFile(blueprintPath, JSON.stringify(plan, null, 2));
    const file =
      format === "structure" ? join(dir, name + ".mcstructure") : await exportWorld(scene, format, dir, name);
    if (bytes) await writeFile(file, bytes);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return reply({
      ...summary(item),
      format,
      file,
      ...(bytes ? { structure: file } : { world: file }),
      blueprintPath,
      sha256: hash.digest("hex"),
    });
  },
);
