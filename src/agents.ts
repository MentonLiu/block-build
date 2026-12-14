import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, rmSync, lstatSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { parse as toml } from "smol-toml";
import { z } from "zod";
import { InputError } from "./blueprint.js";
import { workspace } from "./project.js";
import { python } from "./world.js";

export const clients = z.enum(["claude", "codex", "zcode"]);
type Client = z.infer<typeof clients>;
const name = "block-build";
type Config = Record<string, any>;
function object(data: unknown): Config {
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new InputError("现有配置不是有效对象，未修改");
  return data;
}
export class Agents {
  private paths: Record<Client, string>;
  private spec;
  constructor(port: number, home?: string) {
    const root = home ?? homedir();
    this.paths = {
      claude: join(home ? root : process.env.CLAUDE_CONFIG_DIR || root, ".claude.json"),
      zcode: join(root, ".zcode", "cli", "config.json"),
      codex: join((!home && process.env.CODEX_HOME) || join(root, ".codex"), "config.toml"),
    };
    this.spec = {
      command: process.execPath,
      args: [resolve("dist/src/mcp.js")],
      env: { BUILDMC_PORT: String(port), BUILDMC_HOME: workspace, BUILDMC_PYTHON: python },
    };
  }
  private read(id: Client) {
    const file = this.paths[id];
    if (existsSync(file) && !lstatSync(file).isFile()) throw new InputError("配置路径不是普通文件");
    const raw = existsSync(file) ? readFileSync(file, "utf8") : undefined;
    const str = raw?.replace(/^\uFEFF/, "") ?? "";
    const config = object(id === "codex" ? toml(str) : JSON.parse(raw === undefined ? "{}" : str));
    const servers =
      id === "codex"
        ? object((config.mcp_servers ??= {}))
        : id === "claude"
          ? object((config.mcpServers ??= {}))
          : object((object((config.mcp ??= {})).servers ??= {}));
    const prior = servers[name];
    const same =
      prior?.command === this.spec.command &&
      prior?.args?.[0] === this.spec.args[0] &&
      Object.entries(this.spec.env).every(([k, v]) => prior.env?.[k] === v);
    return { file, raw, config, servers, prior, same };
  }
  status() {
    return clients.options.map((id) => {
      try {
        const { prior, same } = this.read(id);
        return {
          id,
          file: this.paths[id],
          state: same ? "已配置" : prior !== undefined ? "同名冲突" : "待配置",
        };
      } catch {
        return { id, file: this.paths[id], state: "配置不可读" };
      }
    });
  }
  install(data: unknown) {
    const input = z.strictObject({ client: clients }).safeParse(data);
    if (!input.success) throw new InputError("请选择支持的客户端");
    const id = input.data.client;
    try {
      const { file, raw, config, servers, prior, same } = this.read(id);
      if (same) return { changed: false };
      if (prior !== undefined) throw new InputError("已存在不同的 block-build 配置，未覆盖");
      let content: string;
      if (id === "codex") {
        const { command, args, env } = this.spec;
        content =
          (raw ?? "") +
          "\n[mcp_servers.block-build]\ncommand = " +
          JSON.stringify(command) +
          "\nargs = " +
          JSON.stringify(args) +
          "\nenv = { " +
          Object.entries(env)
            .map(([k, v]) => k + " = " + JSON.stringify(v))
            .join(", ") +
          " }\n";
        toml(content.replace(/^\uFEFF/, ""));
      } else {
        servers[name] = id === "claude" ? { type: "stdio", ...this.spec } : this.spec;
        content = JSON.stringify(config, null, 2) + "\n";
      }
      mkdirSync(dirname(file), { recursive: true });
      const tmp = file + "." + randomUUID() + ".tmp";
      try {
        writeFileSync(tmp, content, { mode: 0o600, flag: "wx" });
        if ((existsSync(file) ? readFileSync(file, "utf8") : undefined) !== raw)
          throw new InputError("配置已变化，请重试");
        if (raw !== undefined)
          writeFileSync(file + ".block-build-" + Date.now() + ".bak", raw, { flag: "wx", mode: 0o600 });
        renameSync(tmp, file);
      } finally {
        rmSync(tmp, { force: true });
      }
      return { changed: true };
    } catch (err) {
      if (err instanceof InputError) throw err;
      throw new InputError("无法安全更新客户端配置，请检查原文件格式和写入权限");
    }
  }
}
