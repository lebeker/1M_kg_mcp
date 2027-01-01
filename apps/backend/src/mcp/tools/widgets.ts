import { MissingInputs, UnresolvedInputs } from '../../operations/binding';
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
    description: 'Display by subject (optional graphId), graphId with optional nodeIds, or graphId with named bindings. With only widgetId, search by input descriptions. If unresolvedInputs are returned, inspect the evidence and supply explicit bindings.',
    inputSchema: display,
    _meta: { ui: { resourceUri: uri } },
  }, async request => {
    let result;
    try {
      result = await widgets.resolve(caller, request);
    } catch (error) {
      if (error instanceof UnresolvedInputs)
        return { isError: true, content: [{ type: 'text', text: error.message }],
          structuredContent: { unresolvedInputs: error.unresolvedInputs } };
      if (!(error instanceof MissingInputs)) throw error;
      return { isError: true, content: [{ type: 'text', text: error.message }],
        structuredContent: { missingInputs: error.missingInputs } };
    }
    return { content: [{ type: 'text', text: 'Resolved widget ' + request.widgetId }],
      structuredContent: result };
  });
}
