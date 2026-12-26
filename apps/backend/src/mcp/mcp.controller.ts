import { Controller, Inject, Post, Req, Res } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { MCP_PATH, MCP_SERVER } from '../config';
import { CALLER, Caller } from '../models/caller';
import { GraphOperations } from '../operations/graph';
import { WidgetOperations } from '../operations/widgets';
import { registerTools } from './tools/index';

@Controller(MCP_PATH)
export class McpController {
  constructor(
    private readonly widgets: WidgetOperations,
    private readonly graph: GraphOperations,
    @Inject(CALLER) private readonly caller: Caller,
  ) {}

  @Post()
  async handle(@Req() req: Request, @Res() res: Response) {
    // Stateless transport. Never share a connection between requests.
    const server = new McpServer(MCP_SERVER);
    registerTools(server, this.caller, this.graph, this.widgets);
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
