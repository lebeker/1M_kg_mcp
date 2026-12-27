import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Caller } from '../../models/caller';
import type { GraphOperations } from '../../operations/graph';
import type { WidgetOperations } from '../../operations/widgets';
import { registerGraphTools } from './graph';
import { registerWidgetTools } from './widgets';

export function registerTools(
  server: McpServer, caller: Caller, graph: GraphOperations, widgets: WidgetOperations,
) {
  registerGraphTools(server, caller, graph);
  registerWidgetTools(server, caller, widgets);
}
