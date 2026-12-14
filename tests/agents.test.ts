import { test, expect } from "vitest";
import { Agents } from "../src/agents.js";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requestSchema, planWithApi } from "../src/codex.js";
import { examples } from "../web/examples.js";

test("三种客户端配置保持原值、写入备份、拒绝损坏文件与同名冲突", () => {
  const root = mkdtempSync(join(tmpdir(), "block build "));
  try {
    const a = new Agents(4386, root);
    for (const { id, file } of a.status()) {
      mkdirSync(join(file, ".."), { recursive: true });
      const original = id === "codex" ? '# 保留注释\nmodel="test"' : '{"other":"test"}';
      writeFileSync(file, original);
      expect(a.install({ client: id }).changed).toBe(true);
      expect(readFileSync(file, "utf8")).toContain("test");
      expect(readdirSync(join(file, "..")).some((n) => n.endsWith(".bak"))).toBe(true);
      expect(a.install({ client: id }).changed).toBe(false);
      expect(() => new Agents(5000, root).install({ client: id })).toThrow(/覆盖/);
      writeFileSync(file, "[");
      expect(() => a.install({ client: id })).toThrow();
      expect(readFileSync(file, "utf8")).toBe("[");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test.each(["openai", "anthropic"] as const)("模拟 %s 接入并验证选区、图片和响应解析", async (protocol) => {
  const api = { protocol, key: "sample-key", model: "local", endpoint: "http://127.0.0.1:8000/v1" };
  const input = requestSchema.parse({ prompt: "石墙", api, image: "data:image/png;base64,AQID" });
  expect(
    requestSchema.safeParse({ ...input, api: { ...api, endpoint: "http://outside.example" } }).success,
  ).toBe(false);
  const context = examples[0].plan;
  const result = await planWithApi(
    { ...input, context },
    new AbortController().signal,
    async (url, options) => {
      expect(String(url)).toContain(protocol === "openai" ? "/chat/completions" : "/messages");
      const payload = String(options?.body);
      expect(payload).toContain(context.name);
      expect(payload).toContain("AQID");
      expect(payload).not.toContain(api.key);
      const text = JSON.stringify({ ops: context.ops.slice(0, 1) });
      return Response.json(
        protocol === "openai"
          ? { choices: [{ message: { content: text } }] }
          : { content: [{ type: "text", text }] },
      );
    },
  );
  expect(result.ops).toEqual(context.ops.slice(0, 1));
});
