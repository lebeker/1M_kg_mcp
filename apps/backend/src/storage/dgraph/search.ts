import { Injectable } from '@nestjs/common';
import { fragmentDocument, graphDocument, nodeDocument, SearchRequest } from '../../models/search';
import { embed } from '../embeddings';
import { query, transaction, TransactionRead } from './client';
import { readScope, Ref } from './access';
import { decodeEdge, Row, Target } from './graph';
import { predicate } from './predicates';
import { nodeText, refresh, version } from './vectors';

type Scope = Ref & { graphId: string; title: string; description: string; revision: string; stamp?: string };
type Member = Ref & Pick<Row, 'nodeId'|'kind'|'label'|'description'>;
type FragmentHit = { owner: Ref; edgeId: string; relation: string; source: Member; target: Member };
type Hit = Ref & { score: number } & (FragmentHit | (Member & { parent: Ref }) | {});

// Scope the UID set before scoring. A global similar_to(k) with @filter
// loses matches when a closer neighbor belongs to another graph.
function ranking(access: string, { category, kind }: SearchRequest, limit: number) {
  const include = (c: string) => !category || category === c;
  const ids = [];
  if (include('graph') && !kind) ids.push('g');
  if (include('node')) ids.push('n');
  if (include('fragment')) ids.push('f');
  const members = include('node') || (include('fragment') && kind)
    ? 'var(func: uid(g)) { n as ~kg.memberOf ' + (kind ? '@filter(eq(kg.kind,$kind))' : '') + ' }' : '';
  const fragments = include('fragment') ? `var(func: uid(g)) { f as ~kg.fragmentOf
    ${kind ? '@filter(uid_in(kg.source,uid(n)) OR uid_in(kg.target,uid(n)))' : ''} }` : '';
  return `query search($v: float32vector${kind ? ', $kind: string' : ''}) {
    ${access} ${members} ${fragments}
    var(func: uid(${ids.join(',')})) { vector as kg.embedding score as math(vector dot $v) }
    hits(func: uid(score), orderdesc: val(score), first: ${limit}) @filter(ge(val(score),0.4)) {
      ${nodeText} score: val(score) parent: kg.memberOf { uid }
      owner: kg.fragmentOf { uid } edgeId: kg.edgeId relation: kg.relation
      source: kg.source { ${nodeText} } target: kg.target { ${nodeText} }
    }
  }`;
}

async function results(read: TransactionRead, scopes: Scope[], access: string, input: SearchRequest) {
  const [vector] = await embed([input.query]);
  const vars: Record<string, string> = { $v: JSON.stringify(vector) };
  if (input.kind) vars.$kind = input.kind;
  const end = input.offset + input.pageSize;
  let limit = Math.min(end + 1, 2147483647);
  let hits: Hit[];
  // DQL can't combine sorting by val(score) with a secondary sort. Fetch
  // the complete tie at the page boundary before breaking ties by UUID.
  do {
    ({ hits } = await read<{hits: Hit[]}>(ranking(access, input, limit), vars));
    if (hits.length < limit || hits.length <= end || hits[end - 1].score !== hits[end].score) break;
    limit *= 2;
  } while (true);

  const roots = new Map(scopes.map(g => [g.uid, g]));
  const graph = (h: Hit) => roots.get(('owner' in h ? h.owner : 'parent' in h ? h.parent : h).uid)!;
  const key = (h: Hit) => graph(h).graphId + ('owner' in h ? 'fragment' + h.edgeId : 'parent' in h ? 'node' + h.nodeId : 'graph');
  hits.sort((a,b) => b.score - a.score || key(a).localeCompare(key(b)));
  const page = hits.slice(input.offset, end);
  // Read labels and directions directly from the canonical M4 edge facets.
  const blocks = page.map((h,i) => 'owner' in h ? `
    edge${i}(func: uid(${h.source.uid})) {
      ${predicate(h.relation)} @filter(uid(${h.target.uid})) @facets(edgeId,label,direction) { nodeId: kg.nodeId }
    }` : '').join('');
  const links = blocks ? await read<Record<string, Record<string, Target[]>[]>>('{' + blocks + '}') : {};
  return {
    results: page.map((h,i) => {
      const root = graph(h);
      const doc = 'owner' in h ? fragmentDocument(decodeEdge(h.source.nodeId, h.relation,
        links['edge'+i][0][predicate(h.relation)][0]), h.source, h.target) :
        'parent' in h ? nodeDocument(h) : graphDocument(root);
      return { graphId: root.graphId, graphTitle: root.title, ...doc, score: Math.min(1, h.score) };
    }),
    nextOffset: hits.length > end ? end : null,
  };
}

@Injectable()
export class SearchIndex {
  async rebuild(userId: string) {
    const { roots } = await query<{roots: {graphId: string}[]}>(
      `{ ${readScope(userId)} roots(func:uid(g)) { graphId: kg.graphId } }`);
    for (const root of roots) await refresh(userId, root.graphId, true);
    return roots.length;
  }

  async search(userId: string, input: SearchRequest) {
    const empty = {results: [], nextOffset: null};
    if (input.kind && input.category === 'graph') return empty;
    const access = readScope(userId, input.graphId);
    for (let attempt = 0; attempt < 3; attempt++) {
      const state = await transaction(async ({ read }) => {
        const { roots } = await read<{roots: Scope[]}>(`{ ${access}
          roots(func:uid(g)) { uid graphId: kg.graphId title: kg.title description: kg.description
            revision: kg.revision stamp: kg.searchVersion }
        }`);
        if (!roots.length) return { page: empty };
        const dirty = roots.filter(g => version(g.revision) !== g.stamp);
        if (dirty.length) return { dirty };
        return { page: await results(read, roots, access, input), roots };
      });
      if (state.page) {
        // A revocation during scoring must invalidate the entire page, including pagination.
        if (state.roots) {
          const check = await query<{roots: Pick<Scope, 'uid'|'revision'>[]}>(
            `{ ${access} roots(func:uid(g)) { uid revision: kg.revision } }`);
          const current = new Map(check.roots.map(r => [r.uid, r.revision]));
          if (state.roots.some(r => current.get(r.uid) !== r.revision)) continue;
        }
        return state.page;
      }
      for (const g of state.dirty) await refresh(userId, g.graphId, false);
    }
    throw new Error('Graph changed, restart pagination');
  }
}
