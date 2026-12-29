import type { User } from '../models/user';
import type { DisplayRequest, Widget } from '../models/widget';
import { LookupError } from './errors';
import { NodeOperations } from './node';

export async function bindInputs(
  lookup: NodeOperations, caller: User, inputs: Widget['inputs'], { graphId, bindings }: DisplayRequest,
) {
  if (Object.keys(bindings).length !== Object.keys(inputs).length)
    throw new LookupError('Input names do not match');

  const groups = Object.entries(inputs).map(([key, spec]) => {
    const value = bindings[key];
    if (!Object.hasOwn(bindings, key) || Array.isArray(value) !== spec.many)
      throw new LookupError('Invalid binding for ' + key);
    return { key, spec, ids: Array.isArray(value) ? value : [value] };
  });
  const nodes = await lookup.getNodes(caller, graphId, groups.flatMap(group => group.ids));
  let offset = 0;
  return Object.fromEntries(groups.map(({ key, spec, ids }) => {
    const values = nodes.slice(offset, offset + ids.length);
    offset += ids.length;
    if (values.some(node => node.type !== spec.nodeType))
      throw new LookupError('Wrong node type for ' + key);
    return [key, spec.many ? values : values[0]];
  }));
}
