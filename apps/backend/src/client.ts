import { HOST, MCP_PATH, PORT, version } from './config';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export async function lookup(base: string, graphId: string, id: string) {
  const client = new Client({ name: 'kg-lookup', version });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(MCP_PATH, base)));
    const result = CallToolResultSchema.parse(await client.callTool({ name: 'getNode', arguments: { graphId, id } }));
    if (result.isError) throw new Error(JSON.stringify(result.content));
    return result.structuredContent;
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  const [, , graph, node] = process.argv;
  if (!graph || !node) throw new Error('Usage: pnpm lookup <graphId> <nodeId>');
  lookup(`http://${HOST}:${PORT}`, graph, node)
    .then(result => console.log(JSON.stringify(result, null, 2)));
}
