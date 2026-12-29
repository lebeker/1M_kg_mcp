import { checkRecords, Records, records } from '../../models/records';
import { revision, scoped } from './access';
import { buildRecords, Target } from './graph';
import { ensureRelations, predicate } from './predicates';

type Row = { uid: string; nodeId: string } & Record<string, Target[]>;

// Edge IDs are facets, so uniqueness requires checking all links within this graph.
// Read only identity fields. Retry the entire check on a revision conflict.
export async function append(userId: string, graphId: string, input: Records) {
  const data = records.parse(input);
  return scoped(userId, graphId, 'edit', async ({ uid, types = [] }, read, commit) => {
    const links = data.edges.length ? types : [];
    const { rows } = await read<{ rows: Row[] }>(`
      var(func: uid(g)) { m as ~kg.memberOf }
      rows(func: uid(m)) {
        uid nodeId: kg.nodeId
        ${links.map(type => predicate(type) + ' @filter(uid(m)) @facets(edgeId) { nodeId: kg.nodeId }').join('\n')}
      }`);
    const existing = new Map(rows.map(row => [row.nodeId, row.uid]));
    const edges = rows.flatMap(row => links.flatMap(type => {
      const key = predicate(type);
      return (row[key] ?? []).map(target => ({
        fromNodeId: row.nodeId, type, toNodeId: target.nodeId, edgeId: target[key + '|edgeId'],
      }));
    }));
    checkRecords(data, existing.keys(), edges);
    const newTypes = [...new Set(data.edges.map(e => e.type))];
    await ensureRelations(newTypes, types);
    const additions = buildRecords(uid, data.nodes, data.edges, existing);
    await commit({ set: [
      { ...revision(uid), 'kg.edgeTypes': newTypes },
      ...additions.values(),
    ] });
  });
}
