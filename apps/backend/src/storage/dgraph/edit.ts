import { z } from 'zod';
import { edge, Edge } from '../../models/edge';
import { graphDetails, GraphDetails } from '../../models/graph';
import { node, NodeRecord } from '../../models/node';
import { Change, Entity, Read, Ref, revision, Root, scoped } from './access';
import { decodeEdge, edgeTarget, nodeFieldsFor, Target } from './graph';
import { predicate } from './predicates';
import { encode, graphFields, nodeFields } from './properties';

const uuid = z.uuid().lowercase();

async function write(userId: string, graphId: string, permission: 'edit' | 'manage',
  plan: (root: Root, read: Read) => Promise<Change>) {
  await scoped(userId, graphId, permission, async (root, read, commit) => {
    const change = await plan(root, read);
    // Deleting the root also deletes its revision, conflicting with other writers.
    if (permission === 'edit') change.set = [...(change.set ?? []), revision(root.uid)];
    await commit(change);
  });
}

function clearFields(record: Entity, fields: string[], replacement: Record<string, unknown>) {
  const removed = fields.map(key => 'kg.' + key).filter(key => !(key in replacement));
  const result: object[] = [...(record.extra ?? [])];
  if (record.extra?.length) result.push({ uid: record.uid, 'kg.extra': record.extra });
  if (removed.length) result.push({ uid: record.uid, ...Object.fromEntries(removed.map(key => [key, null])) });
  return result;
}

export async function updateGraph(userId: string, input: GraphDetails) {
  const { graphId, title, description, properties } = graphDetails.parse(input);
  await write(userId, graphId, 'edit', async (root, read) => {
    const { graphs: [metadata] } = await read<{graphs: Entity[]}>('graphs(func: uid(g)) { uid extra: kg.extra { uid } }');
    const fields = encode(properties, graphFields);
    return {
      set: [{ uid: root.uid, 'kg.title': title, 'kg.description': description, ...fields }],
      delete: clearFields(metadata, graphFields, fields),
    };
  });
}

function removeNode(record: Entity, types: string[]) {
  // Dgraph's wildcard only clears fields declared on the type. Dynamic relationships
  // have to be removed explicitly.
  return [{ uid: record.uid }, ...(record.extra ?? []),
    ...types.map(type => ({ uid: record.uid, [predicate(type)]: null }))];
}

export function deleteGraph(owner: string, graphId: string) {
  return write(owner, graphId, 'manage', async (root, read) => {
    const { graphs: [graph] } = await read<{graphs: (Entity & {users: Ref[]; nodes?: Entity[]})[]}>(`
      graphs(func: uid(g)) {
        extra: kg.extra { uid }
        users: ~kg.access { uid }
        nodes: ~kg.memberOf { uid extra: kg.extra { uid } }
      }`);
    return { delete: [
      ...graph.users.map(u => ({ uid: u.uid, 'kg.access': [{ uid: root.uid }] })),
      ...(graph.nodes ?? []).flatMap(n => removeNode(n, root.types ?? [])),
      ...(graph.extra ?? []), { uid: root.uid },
    ] };
  });
}

export async function saveNode(userId: string, graphId: string, input: NodeRecord, mode: 'create' | 'update') {
  const data = node.parse(input);
  if (data.externalId === data.nodeId) throw new Error('Ambiguous external ID');
  await write(userId, graphId, 'edit', async (root, read) => {
    const ids = JSON.stringify([data.nodeId, ...(data.externalId ? [data.externalId] : [])]);
    const { matches, aliases } = await read<{matches: (Entity & {id: string})[]; aliases: Ref[]}>(`
      matches(func: eq(kg.nodeId, ${ids})) @filter(uid_in(kg.memberOf, uid(g))) {
        uid id: kg.nodeId extra: kg.extra { uid }
      }
      aliases(func: eq(kg.externalId, ${ids})) @filter(uid_in(kg.memberOf, uid(g))) { uid }`);
    const existing = matches.find(n => n.id === data.nodeId);
    if (mode === 'create' && existing) throw new Error('Duplicate node ID');
    if (mode === 'update' && !existing) throw new Error('Node not found');
    if ([...matches, ...aliases].some(n => n.uid !== existing?.uid)) throw new Error('Ambiguous external ID');
    const fields = nodeFieldsFor(data);
    if (!existing) return { set: [{ uid: '_:new', 'dgraph.type': 'Node', 'kg.memberOf': { uid: root.uid }, ...fields }] };
    const optional = [...nodeFields, 'description', 'externalId'];
    const replacement = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    return { set: [{ uid: existing.uid, ...replacement }], delete: clearFields(existing, optional, replacement) };
  });
}

export function deleteNode(userId: string, graphId: string, nodeId: string) {
  return write(userId, graphId, 'edit', async (root, read) => {
    const types = root.types ?? [];
    const incoming = types.map(type => {
      const key = predicate(type);
      return `${key}(func: uid(m)) @filter(uid_in(${key}, uid(n))) { uid }`;
    });
    const data = await read<Record<string, Entity[]>>(`
      var(func: uid(g)) { m as ~kg.memberOf }
      found(func: eq(kg.nodeId, "${uuid.parse(nodeId)}")) @filter(uid(m)) {
        n as uid extra: kg.extra { uid }
      }
      ${incoming.join('\n')}`);
    const target = data.found[0];
    if (!target) throw new Error('Node not found');
    const removed = removeNode(target, types);
    for (const type of types) {
      const key = predicate(type);
      for (const source of data[key]) {
        if (source.uid !== target.uid) removed.push({ uid: source.uid, [key]: [{ uid: target.uid }] });
      }
    }
    return { delete: removed };
  });
}

async function locateEdge(read: Read, types: string[], edgeId: string) {
  const id = uuid.parse(edgeId);
  if (!types.length) return;
  const blocks = types.map(type => {
    const key = predicate(type);
    return `found_${key}(func: uid(m)) @cascade {
      uid id: kg.nodeId
      ${key} @filter(uid(m)) @facets(eq(edgeId, "${id}")) @facets { uid nodeId: kg.nodeId }
    }`;
  });
  const result = await read<Record<string, (Ref & {id: string} & Record<string, Target[]>)[]>>(
    `var(func: uid(g)) { m as ~kg.memberOf } ${blocks.join('\n')}`);
  for (const type of types) {
    const key = predicate(type);
    const source = result['found_' + key][0];
    if (!source) continue;
    const target = source[key][0];
    return { edge: decodeEdge(source.id, type, target),
      remove: { uid: source.uid, [key]: [{ uid: target.uid }] } };
  }
}

export function findEdge(userId: string, graphId: string, edgeId: string) {
  return scoped(userId, graphId, 'read', async (root, read) =>
    (await locateEdge(read, root.types ?? [], edgeId))?.edge);
}

export async function saveEdge(userId: string, graphId: string, input: Edge, mode: 'create' | 'update') {
  const data = edge.parse(input);
  await write(userId, graphId, 'edit', async (root, read) => {
    const existing = await locateEdge(read, root.types ?? [], data.edgeId);
    if (mode === 'create' && existing) throw new Error('Duplicate edge ID');
    if (mode === 'update' && !existing) throw new Error('Edge not found');
    const key = predicate(data.type);
    const { sources: [source], targets: [target] } = await read<{
      sources: (Ref & {occupied?: Ref[]})[]; targets: Ref[];
    }>(`
      targets(func: eq(kg.nodeId, "${data.toNodeId}")) @filter(uid_in(kg.memberOf, uid(g))) { t as uid }
      sources(func: eq(kg.nodeId, "${data.fromNodeId}")) @filter(uid_in(kg.memberOf, uid(g))) {
        uid occupied: ${key} @filter(uid(t)) { uid }
      }`);
    if (!source || !target) throw new Error('Invalid edge endpoint');
    const same = existing && existing.edge.fromNodeId === data.fromNodeId
      && existing.edge.toNodeId === data.toNodeId && existing.edge.type === data.type;
    if (source.occupied?.length && !same) throw new Error('Duplicate source, type and target');
    return {
      set: [{ uid: source.uid, [key]: [edgeTarget(data, target.uid)] },
        { uid: root.uid, 'kg.edgeTypes': [data.type] }],
      delete: existing && !same ? [existing.remove] : [],
    };
  });
}

export function deleteEdge(userId: string, graphId: string, edgeId: string) {
  return write(userId, graphId, 'edit', async (root, read) => {
    const existing = await locateEdge(read, root.types ?? [], edgeId);
    if (!existing) throw new Error('Edge not found');
    return { delete: [existing.remove] };
  });
}
