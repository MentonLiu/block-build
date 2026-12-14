// A one-shot stdio client for sessions which started before MCP registration.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { text } from "node:stream/consumers";

const client = new Client({ name: "buildmc-local", version: "1" });
const [name, raw] = process.argv.slice(2);
try {
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("./mcp.js", import.meta.url))],
      env: Object.fromEntries(
        ["BUILDMC_PORT", "BUILDMC_HOME", "BUILDMC_PYTHON"]
          .filter((key) => process.env[key])
          .map((key) => [key, process.env[key]!]),
      ),
    }),
  );
  if (!name) console.log(JSON.stringify((await client.listTools()).tools));
  else {
    const data = raw === "-" ? await text(process.stdin) : (raw ?? "{}");
    const result = await client.callTool({ name, arguments: JSON.parse(data) });
    for (const part of result.content as { text: string }[]) console.log(part.text);
    if (result.isError) process.exitCode = 1;
  }
} finally {
  await client.close();
}
