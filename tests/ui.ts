import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Project } from "../src/project.js";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright";
import { compile } from "../src/blueprint.js";
import type { RequestData } from "../src/codex.js";
import { readback } from "../src/export-mct/readback.js";
import { studio } from "../src/server.js";
import { examples } from "../web/examples.js";

// Always inject a local planner. A broken mock must never fall through to a subscription.
const result = { ...examples[1].plan, name: "本地模拟灯塔" };
let input: RequestData | undefined;
const home = await mkdtemp(join(tmpdir(), "BuildMC UI "));
const server = studio(
  async (data) => {
    input = data;
    if (data.context && data.selection) {
      const { from, to } = data.selection;
      return {
        ...data.context,
        ops: [
          {
            op: "fill" as const,
            block: data.prompt === "换成玻璃" ? ("glass" as const) : ("gold_block" as const),
            from,
            to,
          },
        ],
      };
    }
    return result;
  },
  async () => true,
  new Project(home),
  home,
).listen(0, "127.0.0.1");
await once(server, "listening");
const client = new Client({ name: "buildmc-ui-test", version: "1" });
try {
  const port = String((server.address() as AddressInfo).port);
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve("dist/src/mcp.js")],
      cwd: home,
      env: { BUILDMC_PORT: port, BUILDMC_HOME: home },
    }),
  );
  const call = async (name: string, args: Record<string, unknown>, expectError = false) => {
    const result = await client.callTool({ name: "buildmc_" + name, arguments: args });
    const content = result.content as { text: string }[];
    assert.equal(Boolean(result.isError), expectError, content[0].text);
    return expectError ? content[0].text : JSON.parse(content[0].text);
  };
  assert.equal((await client.listTools()).tools.length, 6);
  assert.equal((await call("catalog", {})).materials.glass, "玻璃");
  const browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    page.setDefaultTimeout(12000);
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error" && /Shader Error|GL_INVALID/.test(msg.text())) errors.push(msg.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("http://127.0.0.1:" + (server.address() as AddressInfo).port);
    await page.waitForSelector("#newFile");
    await page.click("#settings");
    for (const id of ["claude", "codex", "zcode"]) {
      const row = page.locator('[data-agent="' + id + '"]');
      await row.click();
      await page.waitForFunction(
        (id) => document.querySelector('[data-agent="' + id + '"]')?.textContent === "已配置",
        id,
      );
    }
    await page.selectOption("#provider select", "openai");
    await page.fill("#provider input[name=model]", "test-model");
    await page.fill("#provider input[name=key]", "test-session-key");
    await page.click("#provider .apply");
    await page.click("#continue");
    await page.waitForFunction(() => document.querySelector("#status span")?.textContent === "OpenAI 兼容");
    await page.click("#agentSettings");
    await page.selectOption("#provider select", "codex");
    await page.click("#provider .apply");
    await page.waitForSelector(".example img[src]");
    await page.waitForSelector("#sync.live");
    assert.equal(await page.inputValue("#prompt"), examples[0].prompt);
    assert.equal(await page.isVisible("#warn"), false);
    await page.fill("#prompt", "测试灯塔");
    await page.setInputFiles("#image", "resource_packs/vanilla/textures/blocks/stone.png");
    await page.waitForSelector("#attachment");
    await page.click("#generate");
    await page.waitForFunction(() => document.querySelector("#source")?.textContent === "Codex");
    assert.equal(input?.prompt, "测试灯塔");
    assert.ok(input.image?.startsWith("data:image/png;base64,"));
    assert.equal(await page.textContent("#height"), "28 / 28");
    assert.equal(await page.isVisible("#attachment"), false);
    await page.click("#materials");
    assert.ok((await page.locator("dialog .row").count()) > 5);
    await page.click("#close");
    await page.locator(".example").first().click();
    await page.click("#history");
    await page.locator("dialog .row").filter({ hasText: result.name }).first().click();
    await page.waitForFunction(() => document.querySelector("#source")?.textContent === "历史");
    assert.equal(await page.textContent("#name"), result.name);
    await page.click("#more");
    const saved = page.waitForEvent("download");
    await page.click("#save");
    const file = await (await saved).path();
    assert.deepEqual(JSON.parse(await readFile(file, "utf8")), result);
    await page.setInputFiles("#json", file);
    await page.waitForFunction(() => document.querySelector("#source")?.textContent === "导入");
    await page.click("[data-view=top]");
    await page.locator("#layer").fill("15");
    assert.equal(await page.textContent("#height"), "15 / 28");
    const downloaded = page.waitForEvent("download");
    await page.click("#export");
    const download = await downloaded;
    assert.equal(download.suggestedFilename(), result.name + ".mcstructure");
    const bytes = await readFile(await download.path());
    const report = await readback(bytes, compile(result).volume);
    assert.deepEqual(report.summary.size, result.size);
    const fromPage = await call("get", { limit: 2 });
    assert.equal(fromPage.name, result.name);
    assert.equal(fromPage.ops.length, 2);
    const created = await call("create", { baseRevision: fromPage.revision, plan: examples[2].plan });
    await page.waitForFunction(() => document.querySelector("#source")?.textContent === "MCP");
    assert.equal(await page.textContent("#name"), examples[2].plan.name);
    await page.click("[data-view=front]");
    await page.locator("#layer").fill("10");
    await page.fill("#prompt", "尚未发送的草稿");
    const edited = await call("edit", {
      baseRevision: created.revision,
      name: "青柱亭",
      recolor: { from: "red_concrete", to: "cyan_concrete" },
    });
    await page.waitForFunction(() => document.querySelector("#name")?.textContent === "青柱亭");
    assert.equal(await page.inputValue("#prompt"), "尚未发送的草稿");
    assert.equal(await page.textContent("#height"), "10 / 18");
    assert.ok(await page.isVisible("[data-view=front].active"));
    assert.equal(created.counts.red_concrete, edited.counts.cyan_concrete);
    assert.match(await call("edit", { baseRevision: created.revision, name: "覆盖" }, true), /更新/);
    assert.match(await call("edit", { baseRevision: edited.revision, remove: [799] }, true), /编号/);
    assert.match(await call("edit", { baseRevision: edited.revision, size: [2, 2, 2] }, true), /越界/);
    const changes = await call("edit", {
      baseRevision: edited.revision,
      remove: [1],
      replace: [{ index: 0, operation: { op: "fill", block: "glass", from: [0, 0, 0], to: [2, 1, 2] } }],
      append: [{ op: "fill", block: "gold_block", from: [0, 1, 0], to: [1, 2, 1] }],
    });
    assert.equal(changes.opCount, created.opCount);
    assert.equal(changes.counts.glass, 4);
    const exported = await call("export", { revision: edited.revision });
    const expected = structuredClone(examples[2].plan);
    expected.name = "青柱亭";
    for (const op of expected.ops) if (op.block === "red_concrete") op.block = "cyan_concrete";
    assert.deepEqual(JSON.parse(await readFile(exported.blueprintPath, "utf8")), expected);
    await readback(await readFile(exported.structure), compile(expected).volume);
    const restored = await call("restore", { baseRevision: changes.revision, revision: created.revision });
    assert.equal(restored.name, created.name);
    assert.deepEqual(new Project(home).current.plan, examples[2].plan);
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#source")?.textContent === "MCP 恢复");
    assert.equal(await page.textContent("#name"), created.name);
    await page.click("#resize");
    await page.locator("#dimensions input").first().fill("256");
    await page.click("#dimensions button");
    await page.waitForFunction(() => document.querySelector("#source")?.textContent === "调整尺寸");
    const resized = await call("get", { limit: 0 });
    assert.equal(resized.size[0], 256);
    assert.equal(resized.solid, restored.solid);
    // Exercise the sparse renderer with a full ground and a distant landmark.
    const large = await call("create", {
      baseRevision: resized.revision,
      plan: {
        name: "边界测试",
        size: [9102, 256, 9102],
        ops: [
          { op: "fill", block: "grass_block", from: [0, 0, 0], to: [9102, 1, 9102] },
          { op: "walls", block: "brick_block", from: [3000, 1, 3000], to: [5000, 200, 5000] },
        ],
      },
    });
    await page.waitForFunction(() => document.querySelector("#name")?.textContent === "边界测试");
    assert.equal(await page.textContent("#export span"), "导出世界");
    await page.click("#fly");
    await page.waitForSelector("#flightInfo:visible");
    const oldPosition = await page.textContent("#flightInfo");
    await page.keyboard.down("w");
    await page.waitForFunction(
      (old) => document.querySelector("#flightInfo")?.textContent !== old,
      oldPosition,
    );
    await page.keyboard.up("w");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#flightInfo", { state: "hidden" });
    await page.click("#select");
    const rect = (await page.locator("#canvas canvas").boundingBox())!;
    const cx = rect.x + rect.width / 2,
      cz = rect.y + rect.height / 2;
    await page.mouse.move(cx - 46, cz - 25);
    await page.mouse.down();
    await page.mouse.move(cx + 36, cz + 12, { steps: 5 });
    await page.mouse.up();
    await page.waitForSelector("#region");
    await page.fill('[aria-label="起点Y"]', "2");
    await page.fill('[aria-label="终点Y"]', "9");
    await page.fill("#prompt", "选区加金块");
    await page.waitForFunction(
      async () => (await (await fetch("/api/selection")).json()).selection?.to[1] === 10,
    );
    const selected = await call("get", {});
    assert.equal(selected.selection.from[1], 2);
    assert.equal(selected.selection.to[1], 10);
    assert.equal(selected.selectedOps.length, 1);
    assert.match(
      await call(
        "edit",
        {
          baseRevision: large.revision,
          selection: selected.selection,
          append: [{ op: "fill", block: "stone", from: [0, 0, 0], to: [1, 1, 1] }],
        },
        true,
      ),
      /选区/,
    );
    assert.match(
      await call(
        "edit",
        { baseRevision: large.revision, recolor: { from: "grass_block", to: "stone" } },
        true,
      ),
      /选区/,
    );
    if (process.env.BUILDMC_SCREENSHOTS) await page.screenshot({ path: "out/selection-check.png" });
    await page.click("#generate");
    await page.waitForSelector("#turns p");
    assert.deepEqual(input?.selection, selected.selection);
    assert.equal(input?.context?.name, "边界测试");
    await page.fill("#prompt", "换成玻璃");
    await page.click("#generate");
    await page.waitForSelector("#turns p:nth-of-type(2)");
    assert.deepEqual(input?.turns, ["选区加金块"]);
    const final = await call("get", {});
    assert.equal(final.revision, large.revision + 2);
    assert.equal(final.counts.grass_block, 9102 ** 2);
    assert.equal(final.counts.gold_block, undefined);
    assert.ok(final.counts.glass > 0);
    assert.ok(await page.isVisible("#region"));
    await page.click("#locate");
    const localized = await call("edit", {
      baseRevision: final.revision,
      selection: final.selection,
      append: [{ op: "fill", block: "stone", ...final.selection }],
    });
    assert.equal(localized.counts.stone, final.counts.glass);
    assert.equal(localized.counts.grass_block, 9102 ** 2);
    await page.waitForFunction(
      (v) => document.querySelector("#sync")?.textContent?.endsWith("v" + v),
      localized.revision,
    );
    await page.click("#unselect");
    await call("restore", { baseRevision: localized.revision, revision: created.revision });
    await page.waitForFunction(() => document.querySelector("#name")?.textContent !== "边界测试");
    if (existsSync("out/city-env/Scripts/python.exe") || process.env.BUILDMC_PYTHON) {
      for (const format of ["java", "mcworld", "bedrock"]) {
        await page.click("#more");
        const waiting = page.waitForEvent("download", { timeout: 30000 });
        await page.click('[data-format="' + format + '"]');
        const archive = await waiting;
        assert.ok(archive.suggestedFilename().endsWith(format === "mcworld" ? ".mcworld" : ".zip"));
        const bytes = await readFile(await archive.path());
        assert.equal(bytes.readUInt32LE(), 0x04034b50);
        assert.ok(bytes.includes(Buffer.from(format === "java" ? "BuildMC/region/r.0.0.mca" : "db/")));
      }
      const java = await call("export", { revision: created.revision, format: "java" });
      assert.ok(java.world.endsWith("-java.zip"));
      assert.ok(existsSync(java.world));
    }
    if (existsSync("out/tidebay/Tidebay-2048.mcworld")) {
      await page.click("#mapLink");
      await page.waitForSelector("#scene canvas");
      await page.waitForSelector("#loading", { state: "detached" });
      assert.equal(await page.locator("#spots button").count(), 9);
      await page.locator("#spots button").nth(2).click();
      await page.waitForFunction(() => /1064.*1064/.test(document.querySelector("#pos")?.textContent ?? ""));
      await page.click("#cityFly");
      assert.equal(await page.textContent("#cityFly"), "退出浏览");
      await page.keyboard.press("Escape");
      assert.equal(await page.textContent("#cityFly"), "浏览");
      const worldDownload = page.waitForEvent("download");
      await page.click(".saveWorld");
      const archive = await worldDownload;
      assert.equal(archive.suggestedFilename(), "Tidebay-2048.mcworld");
      assert.ok(
        (await readFile(await archive.path())).equals(await readFile("out/tidebay/Tidebay-2048.mcworld")),
      );
      console.log("Tidebay city preview and download verified");
    }
    await page.goto("http://127.0.0.1:" + port + "/");
    await page.click("#newFile");
    await page.fill("#fileName", "离线新项目");
    await page.click("#newForm .primary");
    await page.waitForFunction(() => document.querySelector("#name")?.textContent === "离线新项目");
    await page.click("a.brand");
    await page.fill("#find", "离线新项目");
    await page.waitForSelector("#recent button");
    assert.equal(await page.locator("#recent button").count(), 1);
    await page.click("#recent button");
    await page.waitForFunction(() => document.querySelector("#name")?.textContent === "离线新项目");
    assert.deepEqual(errors, []);
    console.log("Edge UI verified · local planner · full structure", report.summary.counts);
  } finally {
    await browser.close();
  }
} finally {
  await client.close();
  server.close();
  await rm(home, { recursive: true, force: true, maxRetries: 3 });
}
