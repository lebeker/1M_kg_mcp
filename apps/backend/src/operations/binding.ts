import { Injectable } from '@nestjs/common';
import type { User } from '../models/user';
import type { DisplayRequest, Selection, Widget } from '../models/widget';
import { Graphs } from '../storage/dgraph/graphs';
import { LookupError, required } from './errors';
import { NodeOperations } from './node';

type Inputs = Widget['inputs'];
type Nodes = Awaited<ReturnType<NodeOperations['getNodes']>>;

export class MissingInputs extends LookupError {
  constructor(readonly missingInputs: string[]) {
    super('Missing inputs: ' + missingInputs.join(', '));
  }
}

export class UnresolvedInputs extends LookupError {
  constructor(readonly unresolvedInputs: string[]) {
    super('Review selected records with getNode and supply named bindings for all node inputs. Unresolved: ' +
      unresolvedInputs.join(', '));
  }
}

type Group = { name: string; values: Nodes | null };

function selected(inputs: Inputs, nodes: Nodes) {
  const counts = new Map<string, number>();
  for (const spec of Object.values(inputs)) {
    if ('nodeType' in spec) counts.set(spec.nodeType, (counts.get(spec.nodeType) ?? 0) + 1);
  }
  const unresolved: string[] = [];
  const groups = Object.entries(inputs).map(([name, spec]) => {
    if ('graph' in spec) return { name, values: null };
    const values = nodes.filter(n => n.kind === spec.nodeType);
    if (values.length && (!spec.typeOnly || counts.get(spec.nodeType) !== 1 || (!spec.many && values.length > 1)))
      unresolved.push(name);
    return { name, values };
  });
  return { groups, unresolved };
}

@Injectable()
export class InputResolver {
  constructor(private readonly lookup: NodeOperations, private readonly graphs: Graphs) {}

  async compatible(caller: User, { graphId, nodeIds }: Selection) {
    if (!graphId) return () => true;
    const nodes = nodeIds ? await this.lookup.getNodes(caller, graphId, nodeIds) : [];
    if (!nodeIds) required(await this.graphs.overview(caller.userId, graphId, 0), 'Graph');
    return ({ inputs }: Pick<Widget, 'inputs'>) => {
      const { groups, unresolved } = selected(inputs, nodes);
      return !unresolved.length && groups.every(g => g.values === null || g.values.length > 0) &&
        (!nodeIds || groups.some(g => g.values !== null));
    };
  }

  async bind(caller: User, inputs: Inputs, request: DisplayRequest) {
    const { graphId, bindings, nodeIds } = request;
    if (bindings) return this.explicit(caller, inputs, graphId, bindings);
    const nodes = nodeIds ? await this.lookup.getNodes(caller, graphId, nodeIds) : [];
    const { groups, unresolved } = selected(inputs, nodes);
    if (unresolved.length) throw new UnresolvedInputs(unresolved.sort());
    return this.props(caller, inputs, graphId, groups);
  }

  private async props(caller: User, inputs: Inputs, graphId: string, groups: Group[]) {
    const missing = groups.filter(g => g.values?.length === 0).map(g => g.name);
    if (missing.length) throw new MissingInputs(missing);
    const graph = groups.some(g => g.values === null)
      ? required(await this.graphs.find(caller.userId, graphId), 'Graph') : undefined;
    return Object.fromEntries(groups.map(({ name, values }) => {
      const spec = inputs[name];
      return [name, values && 'many' in spec ? (spec.many ? values : values[0]) : graph];
    }));
  }

  private async explicit(caller: User, inputs: Inputs, graphId: string, bindings: NonNullable<DisplayRequest['bindings']>) {
    if (Object.keys(bindings).some(key => !Object.hasOwn(inputs, key)))
      throw new LookupError('Input names do not match');
    const groups = Object.entries(inputs).map(([name, spec]) => {
      if (!Object.hasOwn(bindings, name)) return { name, spec, ids: [] };
      const value = bindings[name];
      if ('graph' in spec || Array.isArray(value) !== spec.many)
        throw new LookupError('Invalid binding for ' + name);
      return { name, spec, ids: Array.isArray(value) ? value : [value] };
    });
    const ids = groups.flatMap(group => group.ids);
    const nodes = ids.length ? await this.lookup.getNodes(caller, graphId, ids) : [];
    let offset = 0;
    return this.props(caller, inputs, graphId, groups.map(({ name, spec, ids }) => {
      if ('graph' in spec) return { name, values: null };
      const values = nodes.slice(offset, offset + ids.length);
      offset += ids.length;
      if (values.some(node => node.type !== spec.nodeType))
        throw new LookupError('Wrong node type for ' + name);
      return { name, values };
    }));
  }
}
