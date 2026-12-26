import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Caller } from '../../models/caller';
import { GraphOperations, LookupError } from '../../operations/graph';

export function registerGraphTools(server: McpServer, caller: Caller, graph: GraphOperations) {
  server.registerTool('getNode', {
    annotations: { readOnlyHint: true, openWorldHint: false },
    description: 'Read one node by graph and node ID.',
    inputSchema: { graphId: z.string().min(1), id: z.string().min(1) },
  }, async ({ graphId, id }) => {
    try {
      const result = await graph.getNode(caller, graphId, id);
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
      };
    } catch (error) {
      if (!(error instanceof LookupError)) throw error;
      return { isError: true, content: [{ type: 'text', text: error.message }] };
    }
  });
}
