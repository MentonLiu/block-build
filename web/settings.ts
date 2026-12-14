import "./settings.css";
type Api = { protocol: "openai" | "anthropic"; key: string; endpoint: string; model: string };
const session = "block-build.api";
export function connection(): Api | undefined {
  const raw = sessionStorage.getItem(session);
  return raw ? JSON.parse(raw) : undefined;
}
export function settings(changed = () => {}) {
  const modal = document.createElement("dialog");
  modal.className = "connections";
  modal.innerHTML = `<div class="heading"><h2>智能体与 API</h2><button id="exitSettings" aria-label="关闭设置">✕</button></div>
    <h3>外部智能体 · MCP</h3><p>点击配置会在当前用户的客户端配置中添加 block-build，并备份已有文件。重启客户端后生效。</p>
    <div id="agents"></div><p id="agentNote" role="status"></p>
    <form id="provider">
      <h3>应用内生成</h3>
      <label>接入方式<select name="protocol"><option value="codex">Codex CLI · 本机订阅</option><option value="openai">OpenAI 兼容 · Chat Completions</option><option value="anthropic">Anthropic · Messages</option></select></label>
      <fieldset><label>API 基础地址<input name="endpoint" type="url" placeholder="https://api.openai.com/v1" required/></label>
      <label>模型名称<input name="model" placeholder="填写服务商提供的模型 ID" required maxlength="150"/></label>
      <label>API Key<input name="key" type="password" autocomplete="off" placeholder="本地无鉴权服务可留空"/></label>
      <p>使用 HTTPS 或本机 HTTP。提交时将描述、参考图与相关蓝图发送给所选服务。密钥仅供当前窗口会话使用，切换回 Codex 并保存可清除。</p></fieldset>
      <button class="apply">保存接入方式</button>
    </form>`;
  document.body.append(modal);
  const note = modal.querySelector<HTMLElement>("#agentNote")!;
  const form = modal.querySelector("form")!;
  const field = (key: string) => form.elements.namedItem(key) as HTMLInputElement;
  const protocol = field("protocol");
  const stored = connection();
  if (stored) for (const [key, value] of Object.entries(stored)) field(key).value = value;
  function update() {
    const group = modal.querySelector("fieldset")!;
    group.disabled = group.hidden = protocol.value === "codex";
  }
  protocol.onchange = () => {
    update();
    field("key").value = "";
    field("model").value = "";
    field("endpoint").value =
      protocol.value === "anthropic" ? "https://api.anthropic.com/v1" : "https://api.openai.com/v1";
  };
  field("endpoint").oninput = () => {
    field("key").value = "";
    field("endpoint").setCustomValidity("");
  };
  update();
  form.onsubmit = (e) => {
    e.preventDefault();
    if (protocol.value === "codex") sessionStorage.removeItem(session);
    else {
      const url = new URL(field("endpoint").value);
      if (
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !(
          url.protocol === "https:" ||
          (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
        )
      ) {
        field("endpoint").setCustomValidity("请输入 HTTPS 或本机 HTTP 基础地址，不含参数及凭据");
        field("endpoint").reportValidity();
        return;
      }
      sessionStorage.setItem(session, JSON.stringify(Object.fromEntries(new FormData(form))));
    }
    modal.close();
    changed();
  };
  modal.querySelector<HTMLButtonElement>("#exitSettings")!.onclick = () => modal.close();
  modal.onclose = () => modal.remove();
  modal.showModal();
  const names: Record<string, string> = { codex: "Codex", claude: "Claude Code", zcode: "ZCode" };
  async function load() {
    const response = await fetch("/api/agents");
    if (!response.ok) throw Error("无法读取客户端状态");
    const list = modal.querySelector("#agents")!;
    list.replaceChildren();
    for (const { id, file, state } of await response.json()) {
      const row = document.createElement("div");
      row.innerHTML = "<span><strong></strong><small></small></span><button></button>";
      row.querySelector("strong")!.textContent = names[id];
      row.querySelector("small")!.textContent = file;
      row.querySelector("small")!.title = file;
      const b = row.querySelector("button")!;
      b.disabled = state !== "待配置";
      b.textContent = b.disabled ? state : "一键配置";
      b.dataset.agent = id;
      b.onclick = async () => {
        b.disabled = true;
        try {
          const r = await fetch("/api/agents", {
            method: "POST",
            headers: { "X-BuildMC": "1", "Content-Type": "application/json" },
            body: JSON.stringify({ client: id }),
          });
          if (!r.ok) throw new Error((await r.json()).error);
          note.textContent = names[id] + " 已配置。请重新打开客户端。";
          await load();
        } catch (err) {
          b.disabled = false;
          note.textContent = err instanceof Error ? err.message : "配置失败";
        }
      };
      list.append(row);
    }
  }
  load().catch(() => (note.textContent = "无法读取客户端配置"));
}
