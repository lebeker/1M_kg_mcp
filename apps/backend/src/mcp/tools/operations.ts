import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { z } from 'zod';
import type { User } from '../../models/user';
import type { OperationRegistry } from '../../operations/registry';
import { failure } from '../../operations/errors';

export function registerOperations(server: McpServer, caller: User, registry: OperationRegistry) {
  for (const [name, operation] of Object.entries(registry.entries)) {
    server.registerTool(name, {
      annotations: { readOnlyHint: operation.readOnly, openWorldHint: false },
      description: operation.description,
      inputSchema: operation.schema as z.ZodObject,
    }, async input => {
      try {
        const result = await operation.execute(caller, input);
        const text = name === 'createWidget' ? String(result.widgetId) : JSON.stringify(result);
        return { content: [{ type: 'text', text }], structuredContent: result };
      } catch (error) {
        const result = failure(error);
        return { isError: true, content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
      }
    });
  }
}
