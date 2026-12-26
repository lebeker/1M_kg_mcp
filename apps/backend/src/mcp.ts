import { Controller, Inject, Module, Post, Req, Res } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Caller, GraphModule, GraphOperations, LookupError } from './graph';

@Controller('mcp')
class McpController {
  constructor(
    private readonly graph: GraphOperations,
    @Inject('Caller') private readonly caller: Caller,
  ) {}

  @Post()
  async handle(@Req() req: Request, @Res() res: Response) {
    // Stateless transport. Never share a connection between requests.
    const server = new McpServer({ name: 'kg-mcp', version: '0.1.0' });
    server.registerTool('getNode', {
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

@Module({ imports: [GraphModule], controllers: [McpController] })
export class McpModule {}
