import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Caller } from '../../models/caller';
import { REACT_VERSION } from '../../config';
import { definition, display } from '../../models/widget';
import type { WidgetOperations } from '../../operations/widgets';
import { uri, mimeType, html, csp } from '../apps/wrapper';

export function registerWidgetTools(server: McpServer, caller: Caller, widgets: WidgetOperations) {
  server.registerResource('widget', uri, { mimeType, _meta: { ui: { csp } } }, async () => ({
    contents: [{ uri, mimeType, text: html, _meta: { ui: { csp } } }],
  }));
  server.registerTool('createWidget', {
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    description: `Register a private React ${REACT_VERSION} ES module with a default component export.`,
    inputSchema: definition,
  }, async data => {
    const result = await widgets.create(caller, data);
    return { content: [{ type: 'text', text: result.widgetId }], structuredContent: result };
  });
  server.registerTool('getWidget', {
    annotations: { readOnlyHint: true, openWorldHint: false },
    description: 'Inspect a private widget by ID.',
    inputSchema: { widgetId: z.string() },
  }, async ({ widgetId }) => {
    const widget = await widgets.get(caller, widgetId);
    return { content: [{ type: 'text', text: JSON.stringify(widget) }], structuredContent: widget };
  });
  server.registerTool('displayWidget', {
    annotations: { readOnlyHint: true, openWorldHint: false },
    description: 'Display a widget using named graph IDs, node IDs or arrays of node IDs in one graph.',
    inputSchema: display,
    _meta: { ui: { resourceUri: uri } },
  }, async request => {
    const result = await widgets.resolve(caller, request);
    return { content: [{ type: 'text', text: 'Resolved widget ' + request.widgetId }],
      structuredContent: result };
  });
}
