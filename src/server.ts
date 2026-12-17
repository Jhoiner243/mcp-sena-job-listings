import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Core } from "./app.ts";
import { SERVER_NAME, SERVER_VERSION } from "./config/constants.ts";
import { ASSISTANT_RULES, registerPrompts } from "./prompts/academic-assistant.ts";
import { registerResources } from "./resources/index.ts";
import { registerActivityTools } from "./tools/activities.ts";
import { registerAuthTools } from "./tools/auth.ts";
import { registerCourseTools } from "./tools/courses.ts";
import { registerDeadlineTools } from "./tools/deadlines.ts";
import { registerDiagnosticTools } from "./tools/diagnostics.ts";
import { registerDocumentTools } from "./tools/documents.ts";
import { ToolRegistry } from "./tools/shared.ts";
import { registerPlanningTools } from "./tools/weekly.ts";

export function createServer(core: Core): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: ASSISTANT_RULES });
  const tools = new ToolRegistry(server, core);
  registerAuthTools(tools);
  registerCourseTools(tools);
  registerActivityTools(tools);
  registerDocumentTools(tools);
  registerDeadlineTools(tools);
  registerPlanningTools(tools);
  registerDiagnosticTools(tools);
  registerResources(server, core);
  registerPrompts(server);
  return server;
}
