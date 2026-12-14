import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  statSync,
  renameSync,
} from "node:fs";
import { join, resolve, basename, relative } from "node:path";
import { execFileSync } from "node:child_process";
import * as R from "resedit";
import { PNG } from "pngjs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
if (process.platform !== "win32" || process.arch !== "x64") throw Error("请在 Windows x64 构建");
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const version = pkg.version;
mkdirSync("release", { recursive: true });
const build = mkdtempSync(resolve("release", version + "-"));
const root = join(build, "Block Build");
const app = join(root, "resources", "app");
console.log("构建目录", build);

// 使用与网页一致的几何标志，生成各档任务栏图标。
function icon() {
  const shapes = [
    [
      "629cff",
      [
        [20, 1],
        [37, 10],
        [20, 19],
        [3, 10],
      ],
    ],
    [
      "2463ef",
      [
        [3, 12],
        [19, 21],
        [19, 39],
        [3, 30],
      ],
    ],
    [
      "1747ca",
      [
        [21, 21],
        [37, 12],
        [37, 30],
        [21, 39],
      ],
    ],
    [
      "ffffff",
      [
        [10, 16],
        [15, 18.8],
        [15, 23.8],
        [10, 21],
      ],
    ],
    [
      "bad9ff",
      [
        [20, 6],
        [27, 10],
        [20, 14],
        [13, 10],
      ],
    ],
  ];
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = sizes.map((n) => {
    const img = new PNG({ width: n, height: n });
    for (let i = 0; i < n * n; i++) {
      const x = (((i % n) + 0.5) * 40) / n,
        y = ((Math.floor(i / n) + 0.5) * 40) / n;
      for (const [color, polygon] of shapes) {
        if (
          polygon.every(([a, b], j) => {
            const [c, d] = polygon[(j + 1) % 4];
            return (c - a) * (y - b) - (d - b) * (x - a) >= 0;
          })
        )
          img.data.writeUInt32BE(parseInt(color + "ff", 16), i * 4);
      }
    }
    return PNG.sync.write(img);
  });
  const header = Buffer.alloc(6 + images.length * 16);
  header[2] = 1;
  header[4] = images.length;
  let pos = header.length;
  images.forEach((png, i) => {
    const k = 6 + i * 16;
    header[k] = header[k + 1] = sizes[i] % 256;
    header[k + 4] = 1;
    header[k + 6] = 32;
    header.writeUInt32LE(png.length, k + 8);
    header.writeUInt32LE(pos, k + 12);
    pos += png.length;
  });
  return Buffer.concat([header, ...images]);
}
const ico = icon();
const electron = "node_modules/electron/dist";
cpSync(electron, root, {
  recursive: true,
  filter: (path) => !["electron.exe", "default_app.asar"].includes(basename(path)),
});
mkdirSync(app, { recursive: true });
writeFileSync(join(app, "app.ico"), ico);
const exe = R.NtExecutable.from(readFileSync(join(electron, "electron.exe")), { ignoreCert: true });
const resources = R.NtExecutableResource.from(exe);
const icons = R.Data.IconFile.from(ico).icons.map((i) => i.data);
for (const group of R.Resource.IconGroupEntry.fromEntries(resources.entries))
  R.Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons);
for (const v of R.Resource.VersionInfo.fromEntries(resources.entries)) {
  const nums = version.match(/\d+/g).map(Number);
  v.setProductVersion(...nums, 1033);
  v.setFileVersion(...nums, 1033);
  for (const lang of v.getAllLanguagesForStringValues())
    v.setStringValues(lang, {
      ProductName: "Block Build",
      ProductVersion: version,
      FileVersion: version,
      FileDescription: "Block Build",
      InternalName: "Block Build",
      OriginalFilename: "Block Build.exe",
      CompanyName: "MentonLiu",
    });
  v.outputToResourceEntries(resources.entries);
}
resources.outputResource(exe);
writeFileSync(join(root, "Block Build.exe"), Buffer.from(exe.generate()));
writeFileSync(
  join(app, "package.json"),
  JSON.stringify({
    name: "block-build",
    productName: "Block Build",
    version,
    main: "main.cjs",
    type: "module",
  }),
);
copyFileSync("desktop/main.cjs", join(app, "main.cjs"));
copyFileSync(process.execPath, join(app, "node.exe"));
const license = "LICENSE-node-" + process.version;
mkdirSync("out/desktop-cache", { recursive: true });
const local = join("out/desktop-cache", license);
if (!existsSync(local))
  execFileSync(
    "curl.exe",
    [
      "--fail",
      "--retry",
      "3",
      "-sS",
      "https://raw.githubusercontent.com/nodejs/node/" + process.version + "/LICENSE",
      "-o",
      local,
    ],
    { windowsHide: true },
  );
copyFileSync(local, join(app, license + ".txt"));
for (const item of ["dist/src", "dist/ui", "dist/web/examples.js", "dist/fixtures", "runtime/world.mjs"]) {
  cpSync(item, join(app, item), { recursive: true });
}
// 只分发锁文件记录的运行依赖，不把开发目录、原版资源、测试存档或密钥复制到应用。
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path || info.dev || !existsSync(path)) continue;
  if (!path.startsWith("node_modules/") || path.includes("..") || info.link)
    throw Error("不支持的依赖路径 " + path);
  cpSync(path, join(app, path), {
    recursive: true,
    filter: (p) => {
      const part = relative(path, p).replaceAll("\\", "/");
      if (!part) return true;
      if (["node_modules", ".git", ".env", "__tests__", "__pycache__"].includes(basename(p))) return false;
      if (/\.(?:map|d\.ts|d\.cts|d\.mts|tgz)$/.test(part)) return false;
      if (["node_modules/lucide", "node_modules/three"].includes(path))
        return /^(?:LICENSE|NOTICE|package.json)/i.test(part);
      if (
        path === "node_modules/@minecraft/creator-tools" &&
        /^(?:res\/samples|res\/snapshots|skills|web|lib|mc|dist)$/.test(part)
      )
        return false;
      return true;
    },
  });
}
// 先加载生产服务，缺少运行文件时立即停止安装包构建。
execFileSync(
  join(app, "node.exe"),
  [
    "--input-type=module",
    "-e",
    "await import('./dist/src/server.js');await import('./dist/src/tools.js');await import('classic-level');await import('yazl')",
  ],
  { cwd: app, windowsHide: true },
);
const installer = "Block-Build-" + version + "-Setup-x64.exe";
if (!process.argv.includes("--portable")) {
  const manifest = [];
  function uninstall(folder) {
    for (const file of readdirSync(join(root, folder))) {
      const item = join(folder, file);
      if (statSync(join(root, item)).isDirectory()) uninstall(item);
      else manifest.push('Delete "$INSTDIR\\' + item.replaceAll("$", "$$$$") + '"');
    }
    if (folder) manifest.push('RMDir "$INSTDIR\\' + folder.replaceAll("$", "$$$$") + '"');
  }
  uninstall("");
  writeFileSync(join(build, "uninstall.nsh"), "\ufeff" + manifest.join("\r\n"));
  execFileSync(
    resolve("node_modules/@nsis-u/makensis/makensis.exe"),
    [
      "/V2",
      "/INPUTCHARSET",
      "UTF8",
      "/DBUILD=" + build,
      "/DVERSION=" + version,
      "/DOUTPUT=" + installer,
      resolve("desktop/installer.nsi"),
    ],
    { windowsHide: true, stdio: "inherit" },
  );
  const hash = createHash("sha256")
    .update(readFileSync(join(build, installer)))
    .digest("hex");
  writeFileSync(join(build, installer + ".sha256"), hash + "  " + installer + "\n");
  console.log("安装包", join(build, installer), hash);
}
console.log("桌面程序", join(root, "Block Build.exe"));
