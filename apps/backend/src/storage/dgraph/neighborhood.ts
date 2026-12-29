import { neighborhoodRequest, type NeighborhoodRequest } from '../../models/neighborhood';
import type { Edge } from '../../models/edge';
import { scoped, type Read, type Ref } from './access';
import { pageCursor, type Position } from './cursor';
import { decodeEdge, decodeNode, type Row, type Target } from './graph';
import { predicate, uuidLiteral } from './predicates';
import { nodeFields, selection } from './properties';

const member = '@filter(uid_in(kg.memberOf, uid(g)))';
const boundary = '@filter(uid(inside))';
type Counts = Ref & Record<`n${number}`, number>;
type Candidate = { row: Counts; outer: boolean };
type Slice = { index: number; count: number; after?: string };

// For a finite radius, only vertices strictly inside it expand. The last
// hop includes boundary nodes but no edges between two boundary nodes.
function traversal(id: string, depth: number | undefined, keys: string[]) {
  const root = `var(func: eq(kg.nodeId, ${uuidLiteral(id)})) ${member}`;
  const links = keys.flatMap(key => [key, '~' + key]);
  const bounded = depth !== undefined && depth > 0 && links.length > 0;
  const inside = depth === 0 || depth === 1 || !links.length ? 'inside as ' + root :
    `${root} @recurse(${bounded ? 'depth: ' + (depth - 1) + ', ' : ''}loop: false) {
      inside as uid
      ${links.map(key => key + ' ' + member).join('\n')}
    }`;
  if (!bounded) return { inside, expand: '', reached: 'inside' };
  const last = links.map((key, i) => `r${i} as ${key} ${member}`);
  return {
    inside, expand: `var(func: uid(inside)) { ${last.join('\n')} }`,
    reached: 'inside,' + links.map((_, i) => 'r' + i).join(','),
  };
}

// Read only UIDs and degrees to size the page before fetching any properties
// or facets. The same snapshot is used for both queries.
async function candidates(read: Read, walk: ReturnType<typeof traversal>, keys: string[],
  pageSize: number, after?: string) {
  const counts = (filter: string) => keys.map((k, i) => `n${i}: count(${k}) ${filter}`).join('\n');
  const page = `rows(func: uid(${walk.reached}), first: ${pageSize + 1}${after ? ', after: ' + after : ''})`;
  if (!walk.expand) {
    const { rows } = await read<{ rows: Counts[] }>(`
      ${walk.inside}
      ${page} { uid ${counts(member)} }`);
    return rows.map(row => ({ row, outer: false }));
  }
  const { rows, inner, outer } = await read<{ rows: Ref[]; inner: Counts[]; outer: Counts[] }>(`
    ${walk.inside}
    ${walk.expand}
    page as ${page} { uid }
    inner(func: uid(page)) @filter(uid(inside)) { uid ${counts(member)} }
    outer(func: uid(page)) @filter(NOT uid(inside)) { uid ${counts(boundary)} }`);
  const byUid = new Map([...inner, ...outer].map(row => [row.uid, row]));
  const shell = new Set(outer.map(row => row.uid));
  return rows.map(({ uid }) => ({ row: byUid.get(uid)!, outer: shell.has(uid) }));
}

// Pack complete sources where possible. If one source exceeds a page,
// continue its edges in predicate and target UID order on subsequent pages.
function planPage(page: Candidate[], keys: string[], pageSize: number, position: Position) {
  const groups = { inner: [] as string[], outer: [] as string[] };
  const slices: Slice[] = [];
  let budget = pageSize;
  let after = position.after;
  let resume: Position['pending'];
  let consumed = 0;
  for (const { row, outer } of page.slice(0, pageSize)) {
    const counts = keys.map((_, i) => row[`n${i}`] ?? 0);
    const degree = counts.reduce((a, b) => a + b, 0);
    if (consumed && degree > budget) break;
    (outer ? groups.outer : groups.inner).push(row.uid);
    consumed++;
    if (position.pending || degree > budget) {
      for (let i = position.pending?.index ?? 0; i < keys.length; i++) {
        const previous = i === position.pending?.index ? position.pending : undefined;
        const available = previous?.remaining ?? counts[i];
        const count = Math.min(available, budget);
        if (count) slices.push({ index: i, count, after: previous?.target });
        budget -= count;
        if (available > count) {
          resume = { index: i, remaining: available - count };
          break;
        }
      }
      if (!resume) after = row.uid;
      break;
    }
    budget -= degree;
    after = row.uid;
  }
  const fields = slices.length ? slices.map(({ index, count, after }) =>
    `${keys[index]}(first: ${count}${after ? ', after: ' + after : ''})`) : keys;
  return { groups, fields, after, resume, more: page.length > consumed };
}

function records(name: string, uids: string[], filter: string, fields: string[], includeNodes: boolean) {
  if (!uids.length) return '';
  return `${name}(func: uid(${uids.join(',')})) ${member} {
    nodeId: kg.nodeId
    ${includeNodes ? 'kind: kg.kind label: kg.label description: kg.description ' + selection(nodeFields) : ''}
    ${fields.map(f => f + ' ' + filter + ' @facets { uid nodeId: kg.nodeId }').join('\n')}
  }`;
}

export function neighborhood(userId: string, input: NeighborhoodRequest) {
  const request = neighborhoodRequest.parse(input);
  const { graphId, id, pageSize } = request;
  return scoped(userId, graphId, 'read', async ({ types = [], revision }, read) => {
    const { position, encode } = pageCursor(userId, request, revision);
    const { depth, pending } = position;
    const keys = depth === 0 ? [] : types.sort().map(predicate);
    const walk = traversal(id, depth, keys);
    const page = await candidates(read, walk, keys, pageSize, position.after);
    if (!page.length) return;

    const { groups, fields, after, resume, more } = planPage(page, keys, pageSize, position);
    const { inner = [], outer = [] } = await read<{ inner?: Row[]; outer?: Row[] }>([
      groups.outer.length ? walk.inside : '',
      records('inner', groups.inner, member, fields, !pending),
      records('outer', groups.outer, boundary, fields, !pending),
    ].join('\n'));
    const rows = [...inner, ...outer];
    const edges: Edge[] = [];
    for (const row of rows) {
      keys.forEach((key, index) => {
        for (const target of (row[key] as Target[] ?? [])) {
          edges.push(decodeEdge(row.nodeId, types[index], target));
          if (resume?.index === index) resume.target = target.uid;
        }
      });
    }
    const nextCursor = resume || more ? encode({ revision, depth, after, pending: resume }) : null;
    return { graphId, nodes: pending ? [] : rows.map(decodeNode), edges, nextCursor };
  }, AbortSignal.timeout(30_000));
}
