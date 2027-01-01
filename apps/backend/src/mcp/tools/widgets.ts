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
    description: 'Render a graph or provide reviewed named bindings. Use nodeIds only for unambiguous typeOnly inputs. ' +
      'For selected records inspect each with getNode and bind by evidence. Leave unsupported roles unresolved. ' +
      'Bind each node input to one UUID or an ordered array for many. Graph inputs use graphId.',
    inputSchema: display,
    _meta: { ui: { resourceUri: uri } },
  }, async request => {
    let result;
    try {
      result = await widgets.resolve(caller, request);
    } catch (error) {
      if (!(error instanceof MissingInputs || error instanceof UnresolvedInputs)) throw error;
      return { isError: true, content: [{ type: 'text', text: error.message }],
        structuredContent: error instanceof MissingInputs
          ? { missingInputs: error.missingInputs } : { unresolvedInputs: error.unresolvedInputs } };
    }
    return { content: [{ type: 'text', text: 'Resolved widget ' + request.widgetId }],
      structuredContent: result };
  });
}
