const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");
const { join, resolve } = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");
const root = __dirname;
const test = process.env.BLOCK_BUILD_SMOKE === "1";
if (test && process.env.BLOCK_BUILD_TEST_HOME)
  app.setPath("userData", resolve(process.env.BLOCK_BUILD_TEST_HOME));
const home = join(app.getPath("userData"), "projects");
const projectId = createHash("sha256").update(resolve(home)).digest("hex").slice(0, 16);
const port = test ? Number(process.env.BLOCK_BUILD_TEST_PORT) : 4387;
const origin = "http://127.0.0.1:" + port;
let win, service;

async function ready() {
  const result = await fetch(origin + "/api/workspace", {
    signal: AbortSignal.timeout(900),
    redirect: "error",
  }).catch(() => null);
  if (!result) return false;
  const info = await result.json().catch(() => null);
  if (info?.projectId !== projectId || info.blockBuild !== 1)
    throw Error("本地端口 " + port + " 已被其他应用占用");
  return true;
}

async function start() {
  if (!(await ready())) {
    service = spawn(join(root, "node.exe"), ["dist/src/start.js"], {
      cwd: root,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, PORT: String(port), BUILDMC_HOME: home, BUILDMC_PORT: String(port) },
    });
    let failure = "";
    service.stderr.on("data", (chunk) => (failure = (failure + chunk).slice(-900)));
    service.on("error", (err) => (failure = err.message));
    for (let i = 0; !(await ready()); i++) {
      if (service.exitCode !== null || i > 120) throw Error("工作台启动失败。" + failure);
      await pause(120);
    }
  }
  win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 950,
    minHeight: 640,
    show: false,
    title: "Block Build",
    backgroundColor: "#f6f8fc",
    icon: join(root, "app.ico"),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e, url) => {
    if (new URL(url).origin !== origin) e.preventDefault();
  });
  win.webContents.session.setPermissionRequestHandler((_web, _permission, respond) => respond(false));
  const visit = (hash) => win.loadURL(origin + "/" + hash);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "文件",
        submenu: [
          { label: "开始页", accelerator: "CmdOrCtrl+Shift+H", click: () => visit("") },
          { label: "工作台", click: () => visit("#editor") },
          { label: "在浏览器打开", click: () => shell.openExternal(origin + "/") },
          { label: "打开项目目录", click: () => shell.openPath(home) },
          { type: "separator" },
          { label: "退出", role: "quit" },
        ],
      },
      {
        label: "编辑",
        submenu: ["undo", "redo", "cut", "copy", "paste", "selectAll"].map((role, i) => ({
          role,
          label: ["撤销", "重做", "剪切", "复制", "粘贴", "全选"][i],
        })),
      },
      {
        label: "视图",
        submenu: [
          { label: "刷新", role: "reload" },
          { label: "放大", role: "zoomIn" },
          { label: "缩小", role: "zoomOut" },
          { label: "重置缩放", role: "resetZoom" },
          { label: "全屏", role: "togglefullscreen" },
        ],
      },
      {
        label: "帮助",
        submenu: [
          {
            label: "使用说明",
            click: () => shell.openExternal("https://github.com/MentonLiu/block-build#readme"),
          },
          {
            label: "关于 Block Build",
            click: () =>
              dialog.showMessageBox(win, {
                message: "Block Build " + app.getVersion(),
                detail: "Java 与基岩版地图工作台\n本地项目目录 " + home,
              }),
          },
        ],
      },
    ]),
  );
  win.once("ready-to-show", () => {
    if (!test) win.show();
  });
  await visit("");
}
app.setAppUserModelId("MentonLiu.BlockBuild");
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win) {
      win.restore();
      win.focus();
    }
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    if (service?.exitCode === null) service.kill();
  });
  app
    .whenReady()
    .then(start)
    .catch((err) => {
      if (test) console.error(err.message);
      else dialog.showErrorBox("Block Build", err.message);
      app.quit();
    });
}
