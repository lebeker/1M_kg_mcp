import { Controller, Inject, Module, Post, Req, Res } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Caller, GraphModule, GraphOperations, LookupError } from './graph';
import { Widgets, definition, display } from './widgets';
import { uri, mimeType, html, csp } from './wrapper';

@Controller('mcp')
class McpController {
  constructor(
    private readonly widgets: Widgets,
    private readonly graph: GraphOperations,
    @Inject('Caller') private readonly caller: Caller,
  ) {}

  @Post()
  async handle(@Req() req: Request, @Res() res: Response) {
    // Stateless transport. Never share a connection between requests.
    const server = new McpServer({ name: 'kg-mcp', version: '0.1.0' });
    server.registerTool('getNode', {
      annotations: { readOnlyHint: true, openWorldHint: false },
      description: 'Read one node by graph and node ID.',
      inputSchema: { graphId: z.string().min(1), id: z.string().min(1) },
    }, async ({ graphId, id }) => {
      try {
        const result = await this.graph.getNode(this.caller, graphId, id);
        return {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
        };
      } catch (error) {
        if (!(error instanceof LookupError)) throw error;
        return { isError: true, content: [{ type: 'text', text: error.message }] };
      }
    });
    server.registerResource('widget', uri, { mimeType, _meta: { ui: { csp } } }, async () => ({
      contents: [{ uri, mimeType, text: html, _meta: { ui: { csp } } }],
    }));
    server.registerTool('createWidget', {
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      description: 'Register a private React 19.2.0 ES module with a default component export.',
      inputSchema: definition,
    }, data => {
      const result = this.widgets.create(this.caller, data);
      return { content: [{ type: 'text', text: result.widgetId }], structuredContent: result };
    });
    server.registerTool('getWidget', {
      annotations: { readOnlyHint: true, openWorldHint: false },
      description: 'Inspect a private widget by ID.',
      inputSchema: { widgetId: z.string() },
    }, ({ widgetId }) => {
      const widget = this.widgets.get(this.caller, widgetId);
      return { content: [{ type: 'text', text: JSON.stringify(widget) }], structuredContent: widget };
    });
    server.registerTool('displayWidget', {
      annotations: { readOnlyHint: true, openWorldHint: false },
      description: 'Display a widget using named node IDs or arrays of IDs in one graph.',
      inputSchema: display,
      _meta: { ui: { resourceUri: uri } },
    }, async request => {
      const result = await this.widgets.resolve(this.caller, request);
      return { content: [{ type: 'text', text: 'Resolved widget ' + request.widgetId }],
        structuredContent: result };
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } finally {
      await server.close();
    }
  }
}

@Module({ imports: [GraphModule], providers: [Widgets], controllers: [McpController] })
export class McpModule {}
