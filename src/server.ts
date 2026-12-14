import { previewTexture } from "./textures.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Conflict, Project } from "./project.js";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { z } from "zod";
import { Agents } from "./agents.js";
import { Downloads } from "./downloads.js";
import { bounds, type Bounds, inside, validateBounds, compile, InputError } from "./blueprint.js";
import { generate, loggedIn, requestSchema } from "./codex.js";
import { textures } from "./catalog.js";
import { exportVolume } from "./export-mct/export.js";

const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".bin": "application/octet-stream",
  ".json": "application/json; charset=utf-8",
  ".mcworld": "application/octet-stream",
};
async function body(req: IncomingMessage) {
  const parts: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 7_100_000) throw new InputError("文件过大");
    parts.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    throw new InputError("JSON 格式无效");
  }
}

export function studio(planner = generate, status = loggedIn, project = new Project(), agentHome?: string) {
  const downloads = new Downloads();
  let selection: Bounds | null = null;
  const pending = new Set<string>();
  const subscribers = new Set<ServerResponse>();
  const event = () => "data: " + JSON.stringify(project.current) + "\n\n";
  function publish(data: unknown, selected: Bounds | null = null) {
    const updated = project.publish(data);
    selection = selected;
    for (const client of subscribers) client.write(event());
    return updated;
  }
  return createServer(async (req, res) => {
    const host = "127.0.0.1:" + req.socket.localPort;
    const agents = new Agents(req.socket.localPort!, agentHome);
    const url = req.url ?? "";
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    );
    res.setHeader("Cache-Control", "no-store");
    const json = (data: unknown, code = 200) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(data));
    };
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== "http://" + host))
      return json({ error: "仅限本机访问" }, 403);
    try {
      if (url.startsWith("/api/") && !url.startsWith("/api/world/") && project.refresh()) {
        selection = null;
        for (const client of subscribers) client.write(event());
      }
      if (req.method === "GET") {
        if (url === "/api/agents") return json(agents.status());
        if (url === "/api/workspace")
          return json({ buildmc: 1, maps: 1, blockBuild: 1, projectId: project.id });
        const job = /^\/api\/world\/([a-f0-9-]+)(\/file)?$/.exec(url);
        if (job) return await downloads.serve(job[1], !!job[2], res);
        if (url === "/api/selection") return json({ revision: project.current.revision, selection });
        if (url === "/api/files") return json(project.files());
        if (url === "/api/current") return json(project.current);
        if (url === "/api/history") return json(project.recent());
        const revision = /^\/api\/revisions\/(\d+)$/.exec(url);
        if (revision) return json(project.read(Number(revision[1])));
        if (url === "/api/events") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream; charset=utf-8",
            Connection: "keep-alive",
          });
          res.write("retry: 1500\n" + event());
          subscribers.add(res);
          const ping = setInterval(() => res.write(": ping\n\n"), 20_000);
          res.on("close", () => {
            clearInterval(ping);
            subscribers.delete(res);
          });
          return;
        }
        if (url === "/api/status") return json({ ready: await status() });
        const texture = /^\/textures\/([a-z0-9_/]+)\.png$/.exec(url)?.[1];
        let path: string;
        if (/^\/city\/(view\.json|map\.png|faces\.bin|height\.bin|Tidebay-2048\.mcworld)$/.test(url)) {
          path = join("out/tidebay", url.slice(6));
          if (url.endsWith(".mcworld"))
            res.setHeader("Content-Disposition", "attachment; filename=Tidebay-2048.mcworld");
        } else if (texture && textures.has(texture)) {
          path = join("resource_packs/vanilla/textures/blocks", texture + ".png");
          res.setHeader("Cache-Control", "private, max-age=3600");
        } else if (url === "/" || /^\/assets\/[\w.-]+\.(js|css|svg)$/.test(url)) {
          path = join("dist/ui", url === "/" ? "index.html" : url);
        } else return json({ error: "未找到资源" }, 404);
        const file = await readFile(path).catch(() =>
          texture && textures.has(texture) ? previewTexture(texture) : null,
        );
        if (!file) return json({ error: "未找到资源" }, 404);
        res.writeHead(200, { "Content-Type": mime[extname(path)] });
        return res.end(file);
      }
      if (
        req.method !== "POST" ||
        ![
          "/api/generate",
          "/api/agents",
          "/api/export",
          "/api/current",
          "/api/open",
          "/api/world",
          "/api/cancel",
          "/api/selection",
        ].includes(url) ||
        !req.headers["content-type"]?.startsWith("application/json") ||
        req.headers["x-buildmc"] !== "1"
      )
        return json({ error: "请求无效" }, 400);
      if (url === "/api/agents") return json(agents.install(await body(req)));
      if (url === "/api/open") {
        const updated = project.open(await body(req));
        selection = null;
        for (const client of subscribers) client.write(event());
        return json(updated);
      }
      if (url === "/api/current") {
        const data = await body(req);
        const scoped = selection && data?.source === "MCP 修改";
        if (scoped) {
          const plan = project.current.plan;
          const next = data?.plan;
          if (
            !Array.isArray(next?.ops) ||
            next.name !== plan.name ||
            String(next.size) !== String(plan.size) ||
            JSON.stringify(next.ops.slice(0, plan.ops.length)) !== JSON.stringify(plan.ops) ||
            !next.ops.slice(plan.ops.length).every((op: unknown) => {
              const result = bounds.strip().safeParse(op);
              return result.success && inside(result.data, selection!);
            })
          )
            throw new InputError("当前框选生效中，只能追加选区内操作。全图修改请先移除选区");
        }
        return json(publish(data, scoped ? selection : null));
      }
      if (url === "/api/world") return json(await downloads.start(project, await body(req)));
      if (url === "/api/cancel") {
        const input = z.strictObject({ id: z.uuid() }).safeParse(await body(req));
        if (!input.success) throw new InputError("任务无效");
        downloads.cancel(input.data.id);
        return json({ ok: true });
      }
      if (url === "/api/selection") {
        const input = z
          .strictObject({ revision: z.int(), selection: bounds.nullable() })
          .safeParse(await body(req));
        if (!input.success) throw new InputError("选区无效");
        if (input.data.revision !== project.current.revision) throw new Conflict("版本已更新，请重新框选");
        if (input.data.selection) validateBounds(input.data.selection, project.current.plan.size);
        selection = input.data.selection;
        return json({ ok: true });
      }
      if (pending.has(url)) return json({ error: "已有任务正在处理" }, 409);
      pending.add(url);
      try {
        const data = await body(req);
        if (url === "/api/generate") {
          const input = requestSchema.safeParse(data);
          if (!input.success) throw new InputError("请提供 1–2000 字的描述，参考图支持 PNG、JPEG 和 WebP");
          const controller = new AbortController();
          res.on("close", () => controller.abort());
          const { baseRevision, selection: region } = input.data;
          if (baseRevision === undefined) {
            if (region) throw new InputError("框选修改缺少版本");
            return json(await planner(input.data, controller.signal));
          }
          const { plan, revision } = project.current;
          if (baseRevision !== revision) throw new Conflict("地图已更新，请核对后再提交");
          if (region) validateBounds(region, plan.size);
          const patch = await planner({ ...input.data, context: plan }, controller.signal);
          if (controller.signal.aborted) return;
          if (!patch.ops.length || patch.ops.length > 800) throw new InputError("每轮需要 1–800 项操作");
          if (region && patch.ops.some((op) => !inside(op, region)))
            throw new InputError("修改超出选区，未写入任何方块，请重试");
          return json(
            publish(
              { baseRevision, source: "对话修改", plan: { ...plan, ops: [...plan.ops, ...patch.ops] } },
              region ?? null,
            ),
          );
        }
        const bytes = await exportVolume(compile(data).volume);
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": "attachment; filename=build.mcstructure",
        });
        res.end(bytes);
      } finally {
        pending.delete(url);
      }
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof InputError)
        return json({ error: error.message }, error instanceof Conflict ? 409 : 400);
      console.error(error);
      json({ error: "处理失败，请检查服务端日志。未通过校验的结构不会导出。" }, 500);
    }
  });
}
