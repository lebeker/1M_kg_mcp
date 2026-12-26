import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Caller, GraphNode, GraphOperations, LookupError } from './graph';

const name = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/);
const version = z.string().regex(/^\d+\.\d+\.\d+$/);
export const definition = z.object({
  name: z.string().trim().min(1),
  code: z.string().trim().min(1).max(64000),
  inputs: z.record(name, z.object({
    nodeType: z.enum(['publication', 'topic']),
    many: z.boolean(),
    description: z.string().trim().min(1),
  })).refine(inputs => Object.keys(inputs).length > 0),
  dependencies: z.record(z.string().regex(/^(@[a-z0-9-]+\/)?[a-z0-9-]+$/), version)
    .refine(deps => deps.react === '19.2.0' && !('react-dom' in deps),
      'Declare react 19.2.0. The wrapper supplies react-dom.'),
});
export const display = z.object({
  widgetId: z.string(),
  graphId: z.string().min(1),
  bindings: z.record(name, z.union([z.string().min(1), z.array(z.string().min(1)).min(1)])),
});

type Widget = z.infer<typeof definition> & { widgetId: string };

@Injectable()
export class Widgets {
  private readonly catalog = new Map<string, Widget>();

  constructor(private readonly graph: GraphOperations) {}

  create(caller: Caller, data: z.infer<typeof definition>) {
    const widgetId = randomUUID();
    this.catalog.set(caller.userId + '/' + widgetId, { ...data, widgetId });
    return { widgetId };
  }

  get(caller: Caller, widgetId: string) {
    const widget = this.catalog.get(caller.userId + '/' + widgetId);
    if (!widget) throw new LookupError('Widget not found');
    return widget;
  }

  async resolve(caller: Caller, request: z.infer<typeof display>) {
    const { graphId, widgetId, bindings } = request;
    const { inputs, dependencies, code } = this.get(caller, widgetId);
    const props: Record<string, GraphNode | GraphNode[]> = {};
    if (Object.keys(bindings).length !== Object.keys(inputs).length)
      throw new LookupError('Input names do not match');
    for (const [key, spec] of Object.entries(inputs)) {
      const ids = bindings[key];
      if (!Object.hasOwn(bindings, key) || Array.isArray(ids) !== spec.many)
        throw new LookupError('Invalid binding for ' + key);
      const nodes = await Promise.all((Array.isArray(ids) ? ids : [ids]).map(async id => {
        const { node } = await this.graph.getNode(caller, graphId, id);
        if (node.type !== spec.nodeType) throw new LookupError('Wrong node type for ' + key);
        return node;
      }));
      props[key] = spec.many ? nodes : nodes[0];
    }
    return { widgetId, props, dependencies, code };
  }
}
