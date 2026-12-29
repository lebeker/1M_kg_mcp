import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { z } from 'zod';
import type { User } from '../../models/user';
import type { Actions } from '../../operations/actions';
import { failure } from '../../operations/errors';

export function registerActions(server: McpServer, caller: User, actions: Actions) {
  for (const [name, action] of Object.entries(actions.for(caller))) {
    server.registerTool(name, {
      annotations: { readOnlyHint: action.readOnly, openWorldHint: false },
      description: action.description,
      inputSchema: action.schema as z.ZodObject,
    }, async input => {
      try {
        const result = await action.execute(input);
        const text = name === 'createWidget' ? String(result.widgetId) : JSON.stringify(result);
        return { content: [{ type: 'text', text }], structuredContent: result };
      } catch (error) {
        const result = failure(error);
        return { isError: true, content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
      }
    });
  }
}
