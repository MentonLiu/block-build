import { randomUUID, createHash } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { examples } from "../web/examples.js";
import { blueprint, compile, InputError } from "./blueprint.js";

export const workspace = resolve(process.env.BUILDMC_HOME || "out/buildmc");
export const projectId = (home = workspace) =>
  createHash("sha256").update(resolve(home)).digest("hex").slice(0, 16);
const source = z.enum([
  "新建",
  "打开",
  "API",
  "示例",
  "导入",
  "历史",
  "Codex",
  "对话修改",
  "调整尺寸",
  "MCP",
  "MCP 修改",
  "MCP 恢复",
]);
const version = z.int().nonnegative();
const commit = z.strictObject({ baseRevision: version, source, plan: blueprint });
const snapshot = z.strictObject({
  revision: version,
  source,
  plan: blueprint,
  updatedAt: z.string(),
  fileId: version.optional(),
});
export type Snapshot = z.infer<typeof snapshot>;
export type Summary = Omit<Snapshot, "plan"> & { name: string };
export class Conflict extends InputError {}

const first: Snapshot = { revision: 0, source: "示例", plan: examples[0].plan, updatedAt: "" };

// Only the preview service writes revisions. A hard link publishes each complete snapshot
// before notifying clients. Tests without a directory keep all state in memory.
export class Project {
  private memory = new Map<number, Snapshot>([[0, first]]);
  current = first;
  private directory?: string;
  readonly id: string;
  constructor(home?: string) {
    this.id = projectId(home);
    if (!home) return;
    const directory = (this.directory = join(home, "revisions"));
    mkdirSync(directory, { recursive: true });
    const latest = readdirSync(directory).reduce((n, file) => {
      const match = /^(\d+)\.json$/.exec(file);
      return match ? Math.max(n, Number(match[1])) : n;
    }, 0);
    if (latest) this.current = this.read(latest);
  }
  read(revision: number): Snapshot {
    if (!Number.isSafeInteger(revision) || revision < 0) throw new InputError("版本号无效");
    if (revision === this.current.revision) return this.current;
    if (this.directory && revision) {
      const file = join(this.directory, revision + ".json");
      if (existsSync(file)) {
        const item = snapshot.parse(JSON.parse(readFileSync(file, "utf8")));
        if (item.revision !== revision) throw new InputError("版本号与文件不符");
        return item;
      }
    }
    const item = this.memory.get(revision);
    if (!item) throw new InputError("找不到版本 v" + revision);
    return item;
  }
  refresh() {
    // A legacy client may publish on its still-running service. Revisions are
    // immutable and hard-linked in sequence, so a gap indicates we're current.
    if (!this.directory) return false;
    const start = this.current.revision;
    while (existsSync(join(this.directory, this.current.revision + 1 + ".json"))) {
      this.current = this.read(this.current.revision + 1);
    }
    return start !== this.current.revision;
  }
  recent(): Summary[] {
    const list: Summary[] = [];
    for (let n = this.current.revision; n > 0 && list.length < 24; n--) {
      const { plan, ...meta } = this.read(n);
      list.push({ ...meta, name: plan.name });
    }
    return list;
  }
  // 文件标识沿用首次提交的版本号，旧快照可直接读取。
  files() {
    const seen = new Set<number>();
    const files = [];
    for (let n = this.current.revision; n > 0; n--) {
      const item = this.read(n);
      const id = item.fileId ?? n;
      if (seen.has(id)) continue;
      seen.add(id);
      files.push({
        fileId: id,
        revision: n,
        name: item.plan.name,
        size: item.plan.size,
        updatedAt: item.updatedAt,
      });
    }
    return { revision: this.current.revision, files };
  }
  open(data: unknown) {
    const input = z.strictObject({ revision: version, baseRevision: version }).safeParse(data);
    if (!input.success) throw new InputError("文件版本无效");
    const { revision, baseRevision } = input.data;
    if (baseRevision !== this.current.revision) throw new Conflict("项目已更新，请刷新后重新打开");
    if (revision === baseRevision) return this.current;
    const item = this.read(revision);
    if (!this.files().files.some((file) => file.revision === revision))
      throw new Conflict("文件已有更新，请打开最新版本");
    return this.publish({ source: "打开", baseRevision, plan: item.plan }, item.fileId ?? revision);
  }
  publish(data: unknown, opened?: number) {
    const parsed = commit.safeParse(data);
    if (!parsed.success) throw new InputError("无效提交 " + parsed.error.issues[0].path.join("."));
    const { baseRevision, source, plan } = parsed.data;
    if (baseRevision !== this.current.revision)
      throw new Conflict("当前已更新到 v" + this.current.revision + "，请重新读取后再修改");
    compile(plan);
    const edit = ["MCP 修改", "对话修改", "调整尺寸"].includes(source);
    const fileId = opened ?? (edit ? (this.current.fileId ?? baseRevision) : baseRevision + 1);
    const item: Snapshot = {
      revision: baseRevision + 1,
      fileId,
      source,
      plan,
      updatedAt: new Date().toISOString(),
    };
    if (this.directory) {
      const tmp = join(this.directory, randomUUID() + ".tmp");
      writeFileSync(tmp, JSON.stringify(item), { flag: "wx" });
      try {
        linkSync(tmp, join(this.directory, item.revision + ".json"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST")
          throw new Conflict("已存在相同版本，请确认当前只运行一个工作台服务");
        throw error;
      } finally {
        unlinkSync(tmp);
      }
    } else this.memory.set(item.revision, item);
    this.current = item;
    return item;
  }
}
