window.addEventListener("hashchange", () => location.reload());
if (location.hash === "#city") {
  import("./city.js")
    .then((module) => module.city())
    .catch((error) => {
      const target = document.getElementById("loading") ?? document.body;
      target.textContent = "无法启动城市预览 · " + error.message;
    });
} else if (location.hash !== "#editor") {
  import("./home.js");
} else {
  import("./main.js");
  fetch("/city/view.json").then((res) => {
    if (res.ok) document.getElementById("mapLink")!.hidden = false;
  });
}
