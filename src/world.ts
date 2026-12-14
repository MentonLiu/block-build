import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import { InputError, type Scene } from "./blueprint.js";

export const worldFormat = z.enum(["java", "mcworld", "bedrock"]);
export type WorldFormat = z.infer<typeof worldFormat>;
export function suffix(format: WorldFormat) {
  return format === "mcworld" ? ".mcworld" : "-" + format + ".zip";
}

export const python =
  process.env.BUILDMC_PYTHON ||
  resolve("out/city-env", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

export async function exportWorld(
  scene: Scene,
  format: WorldFormat,
  directory: string,
  name: string,
  progress?: (done: number) => void,
  signal?: AbortSignal,
) {
  if (!existsSync(python))
    throw new InputError("缺少存档环境，请按 README 安装 city/requirements.txt 或设置 BUILDMC_PYTHON");
  const temp = await mkdtemp(join(directory, ".world-"));
  const source = join(temp, "boxes.json"),
    partial = join(temp, "world.part");
  const file = join(directory, name + suffix(format));
  try {
    const {
      plan: { name: title, size },
      boxes,
    } = scene;
    await writeFile(source, JSON.stringify({ name: title, size, boxes }));
    const child = spawn(python, ["-B", "city/export_world.py", source, partial, format], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONUTF8: "1" },
    });
    const stop = () => {
      child.kill();
    };
    if (signal?.aborted) stop();
    signal?.addEventListener("abort", stop, { once: true });
    let diagnostic = "";
    child.stderr.on("data", (data) => {
      diagnostic = (diagnostic + data).slice(-3000);
    });
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (/^\d+$/.test(line)) progress?.(Number(line));
    });
    try {
      await new Promise<void>((ok, fail) => {
        child.once("error", fail);
        child.once("close", (code) => (code === 0 ? ok() : fail(new Error(diagnostic || "导出进程已停止"))));
      });
    } finally {
      signal?.removeEventListener("abort", stop);
    }
    await rename(partial, file);
    return file;
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
