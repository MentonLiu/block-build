window.addEventListener("hashchange", () => location.reload());
if (location.hash === "#city") {
  import("./city.js")
    .then((module) => module.city())
    .catch((error) => {
      const target = document.getElementById("loading") ?? document.body;
      target.textContent = "无法启动城市预览 · " + error.message;
    });
} else if (location.port === "4317" && !(await (await fetch("/api/workspace")).json()).maps) {
  const link = document.createElement("a");
  link.href = "http://127.0.0.1:4318/";
  link.textContent = "旧版服务仍在运行。打开新版 BuildMC 地图工作台 ↗";
  link.style.margin = "auto";
  document.body.replaceChildren(link);
} else {
  import("./main.js");
  fetch("/city/view.json").then((res) => {
    if (res.ok) document.getElementById("mapLink")!.hidden = false;
  });
}
