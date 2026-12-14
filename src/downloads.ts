import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { compile, InputError } from "./blueprint.js";
import type { Project } from "./project.js";
import { exportWorld, worldFormat } from "./world.js";

const options = z.strictObject({ revision: z.int().nonnegative(), format: worldFormat });
type Job = { done: number; total: number; file?: string; error?: string; controller: AbortController };
export class Downloads {
  private jobs = new Map<string, Job>();
  async start(project: Project, data: unknown) {
    const input = options.safeParse(data);
    if (!input.success) throw new InputError("存档格式或版本无效");
    if ([...this.jobs.values()].some((job) => !job.error && !job.file))
      throw new InputError("已有地图正在导出");
    const { revision, format } = input.data;
    const scene = compile(project.read(revision).plan);
    const [w, , d] = scene.plan.size;
    const id = randomUUID();
    const job: Job = {
      done: 0,
      total: Math.ceil(w / 16) * Math.ceil(d / 16),
      controller: new AbortController(),
    };
    this.jobs.set(id, job);
    const directory = await mkdtemp(join(tmpdir(), "buildmc-download-")).catch((error) => {
      this.jobs.delete(id);
      throw error;
    });
    exportWorld(
      scene,
      format,
      directory,
      "BuildMC-v" + revision,
      (n) => (job.done = n),
      job.controller.signal,
    )
      .then((file) => (job.file = file))
      .catch((error) => {
        if (!job.controller.signal.aborted) console.error(error);
        job.error = job.controller.signal.aborted
          ? "已取消导出"
          : error instanceof InputError
            ? error.message
            : "存档生成失败，请检查 Python 依赖和磁盘空间";
      })
      .finally(() => {
        setTimeout(() => {
          this.jobs.delete(id);
          rm(directory, { recursive: true, force: true, maxRetries: 3 }).catch(console.error);
        }, 30 * 60_000).unref();
      });
    return { id };
  }
  cancel(id: string) {
    this.jobs.get(id)?.controller.abort();
  }
  async serve(id: string, download: boolean, res: ServerResponse) {
    const job = this.jobs.get(id);
    if (!job) throw new InputError("下载任务已过期");
    const { file, error, done, total } = job;
    if (!download) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ done, total, error, ready: !!file }));
      return;
    }
    if (!file) throw new InputError("存档尚未就绪");
    res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Length": (await stat(file)).size,
      "Content-Disposition": 'attachment; filename="' + basename(file) + '"',
    });
    await pipeline(createReadStream(file), res).catch(() => res.destroy());
  }
}
