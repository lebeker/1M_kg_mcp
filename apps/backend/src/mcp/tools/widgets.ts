import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { User } from '../../models/user';
import { display } from '../../models/widget';
import type { WidgetOperations } from '../../operations/widgets';
import { uri, mimeType, html, csp } from '../apps/wrapper';

export function registerWidgetTools(server: McpServer, caller: User, widgets: WidgetOperations) {
  server.registerResource('widget', uri, { mimeType, _meta: { ui: { csp } } }, async () => ({
    contents: [{ uri, mimeType, text: html, _meta: { ui: { csp } } }],
  }));
  server.registerTool('displayWidget', {
    annotations: { readOnlyHint: true, openWorldHint: false },
    description: 'Display a widget using named node IDs or arrays of IDs in one graph.',
    inputSchema: display,
    _meta: { ui: { resourceUri: uri } },
  }, async request => {
    const result = await widgets.resolve(caller, request);
    return { content: [{ type: 'text', text: 'Resolved widget ' + request.widgetId }],
      structuredContent: result };
  });
}
