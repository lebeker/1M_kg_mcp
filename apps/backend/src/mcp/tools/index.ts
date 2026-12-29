import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { User } from '../../models/user';
import type { OperationRegistry } from '../../operations/registry';
import type { WidgetOperations } from '../../operations/widgets';
import { registerOperations } from './operations';
import { registerWidgetTools } from './widgets';

export function registerTools(
  server: McpServer, caller: User, registry: OperationRegistry, widgets: WidgetOperations,
) {
  registerOperations(server, caller, registry);
  registerWidgetTools(server, caller, widgets);
}
