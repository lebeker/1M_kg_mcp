import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { User } from '../../models/user';
import type { Actions } from '../../operations/actions';
import type { WidgetOperations } from '../../operations/widgets';
import { registerActions } from './graph';
import { registerWidgetTools } from './widgets';

export function registerTools(
  server: McpServer, caller: User, actions: Actions, widgets: WidgetOperations,
) {
  registerActions(server, caller, actions);
  registerWidgetTools(server, caller, widgets);
}
