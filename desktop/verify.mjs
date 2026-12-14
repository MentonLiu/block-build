// 使用临时项目启动打包后的可执行文件，不更改本机智能体设置。
import assert from "node:assert/strict";
import { _electron } from "playwright";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, rm, readdir, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import JSZip from "jszip";
const home = await mkdtemp(join(tmpdir(), "BlockBuild-"));
const builds = await Promise.all(
  (await readdir("release")).map(async (name) => ({
    name,
    stamp: (await stat(join("release", name))).mtimeMs,
  })),
);
const executablePath = resolve(
  process.argv[2] ??
    join("release", builds.sort((a, b) => b.stamp - a.stamp)[0].name, "Block Build", "Block Build.exe"),
);
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = String(probe.address().port);
probe.close();
const env = {
  ...process.env,
  BLOCK_BUILD_SMOKE: "1",
  BLOCK_BUILD_TEST_HOME: home,
  BLOCK_BUILD_TEST_PORT: port,
};
delete env.ELECTRON_RUN_AS_NODE;
async function launch() {
  const app = await _electron.launch({
    executablePath,
    env,
    timeout: 25000,
    args: ["--enable-unsafe-swiftshader"],
  });
  app.process().stderr.on("data", (chunk) => {
    if (String(chunk).includes("Error")) console.log(String(chunk).slice(-400));
  });
  return app;
}
let app;
try {
  app = await launch();
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.waitForSelector("#newFile");
  await page.click("#newFile");
  await page.fill("#fileName", "独立桌面验证");
  await page.click("#newForm .primary");
  await page.waitForSelector("#sync.live");
  await page.waitForSelector(".example img[src]");
  assert.equal(await page.textContent("#name"), "独立桌面验证");
  assert.equal(await page.isVisible("#warn"), false);
  await page.locator(".example").first().click();
  await page.waitForFunction(() => document.querySelector("#source")?.textContent === "示例");
  await page.waitForTimeout(500);
  const url = "http://127.0.0.1:" + port + "/api/";
  const { plan, revision } = await (await fetch(url + "current")).json();
  async function post(path, data) {
    const r = await fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-BuildMC": "1" },
      body: JSON.stringify(data),
    });
    if (!r.ok) throw Error(await r.text());
    return r;
  }
  assert.ok((await (await post("export", plan)).arrayBuffer()).byteLength > 512);
  for (const format of ["java", "mcworld", "bedrock"]) {
    const { id } = await (await post("world", { revision, format })).json();
    for (let n = 0; n < 120; n++) {
      const state = await (await fetch(url + "world/" + id)).json();
      if (state.error) throw Error(state.error);
      if (state.ready) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const bytes = await (await fetch(url + "world/" + id + "/file")).arrayBuffer();
    const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    assert.ok(zip.file(format === "java" ? "Block Build/level.dat" : "level.dat"));
  }
  assert.deepEqual(errors, []);
  await app.close();
  app = await launch();
  const second = await app.firstWindow();
  await second.waitForSelector("#recent button");
  assert.ok((await second.textContent("#recent")).includes("独立桌面验证"));
  console.log("桌面程序通过启动、预览、项目重开与四种导出检查", executablePath);
} finally {
  if (app) await app.close().catch(() => {});
  await rm(home, { recursive: true, force: true, maxRetries: 5 });
}
