import { execFile } from "node:child_process";
import { studio } from "./server.js";
import { Project, workspace } from "./project.js";

import { studioPort } from "./endpoint.js";
const port = await studioPort(process.env.PORT);
const url = "http://127.0.0.1:" + port + "/";
const project = new Project(workspace);
const server = studio(undefined, undefined, project);
function openStudio() {
  console.log("Block Build  " + url);
  if (process.platform === "win32" && process.argv.includes("--open")) {
    execFile("explorer.exe", [url], { windowsHide: true }, () => {});
  }
}
server.on("error", async (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    const info = await fetch(url + "api/workspace", { redirect: "error", signal: AbortSignal.timeout(1500) })
      .then((response) => response.json())
      .catch(() => null);
    if (info?.blockBuild === 1 && info?.projectId === project.id) {
      console.log("工作台已在运行。如需更新后端，请先关闭之前的服务。");
      return openStudio();
    }
  }
  console.error("工作台启动失败", error.message);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", openStudio);
