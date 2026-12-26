import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export async function lookup(base: string, graphId: string, id: string) {
  const client = new Client({ name: 'kg-lookup', version: '0.1.0' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base)));
    const result = CallToolResultSchema.parse(await client.callTool({ name: 'getNode', arguments: { graphId, id } }));
    if (result.isError) throw new Error(JSON.stringify(result.content));
    return result.structuredContent;
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  const [, , graph = 'biology', node = 'P1'] = process.argv;
  lookup('http://127.0.0.1:3100', graph, node)
    .then(result => console.log(JSON.stringify(result, null, 2)));
}
