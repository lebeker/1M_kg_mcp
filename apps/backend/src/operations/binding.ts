import type { Caller } from '../models/caller';
import type { Graph, GraphNode } from '../models/graph';
import type { DisplayRequest, Widget } from '../models/widget';
import { GraphOperations, LookupError } from './graph';

export async function bindInputs(
  graph: GraphOperations, caller: Caller, inputs: Widget['inputs'], { graphId, bindings }: DisplayRequest,
) {
  const props: Record<string, Graph | GraphNode | GraphNode[]> = {};
  if (Object.keys(bindings).length !== Object.keys(inputs).length)
    throw new LookupError('Input names do not match');
  for (const [key, spec] of Object.entries(inputs)) {
    const ids = bindings[key];
    if (!Object.hasOwn(bindings, key)) throw new LookupError('Invalid binding for ' + key);
    if ('kind' in spec) {
      if (ids !== graphId) throw new LookupError('Invalid graph binding for ' + key);
      const [record] = await graph.accessibleGraphs(caller, graphId);
      if (!record) throw new LookupError('Graph not found');
      props[key] = record;
      continue;
    }
    if (Array.isArray(ids) !== spec.many)
      throw new LookupError('Invalid binding for ' + key);
    const nodes = await Promise.all((Array.isArray(ids) ? ids : [ids]).map(async id => {
      const { node } = await graph.getNode(caller, graphId, id);
      if (node.type !== spec.nodeType) throw new LookupError('Wrong node type for ' + key);
      return node;
    }));
    props[key] = spec.many ? nodes : nodes[0];
  }
  return props;
}
