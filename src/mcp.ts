import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

// Codex may launch us from any working directory. Resolve paths before loading the workspace.
process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
const { server } = await import("./tools.js");
await server.connect(new StdioServerTransport());
