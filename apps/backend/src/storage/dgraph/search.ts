import { Injectable } from '@nestjs/common';
import { edgePassages, fragmentDocument, graphDocument, nodeDocument, nodePassages, passages, SearchRequest } from '../../models/search';
import { embed } from '../embeddings';
import { query, transaction, TransactionRead } from './client';
import { readScope, Ref } from './access';
import { decodeEdge, decodeNode, Row, Target } from './graph';
import { decode, graphFields, nodeFields, selection } from './properties';
import { predicate } from './predicates';
import { fingerprint, nodeText, refresh, version } from './vectors';

type Scope = Ref & { graphId: string; title: string; description: string; revision: string; stamp?: string };
type Member = Ref & Pick<Row, 'nodeId'|'kind'|'label'|'description'>;
type FragmentHit = { owner: Ref; edgeId: string; relation: string; source: Member; target: Member };
type Hit = Ref & { score: number; best: { position: number }[] } & (FragmentHit | (Member & { parent: Ref }) | {});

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
  return `query search($hash: int, $v: float32vector${kind ? ', $kind: string' : ''}) {
    ${access} ${members} ${fragments}
    var(func: uid(${ids.join(',')})) {
      kg.passages {
        vector as kg.embedding hash as kg.fingerprint
        similarity as math(cond(hash == $hash, 1.0, vector dot $v))
      }
      score as max(val(similarity))
    }
    hits(func: uid(score), orderdesc: val(score), first: ${limit}) @filter(ge(val(score),0.81)) {
      best: kg.passages(orderdesc: val(similarity), first: 1) { position: kg.position }
      ${selection([...nodeFields, ...graphFields])}
      ${nodeText} score: val(score) parent: kg.memberOf { uid }
      owner: kg.fragmentOf { uid } edgeId: kg.edgeId relation: kg.relation
      source: kg.source { ${nodeText} } target: kg.target { ${nodeText} }
    }
  }`;
}

async function results(read: TransactionRead, scopes: Scope[], access: string, input: SearchRequest, includeContext: boolean) {
  // For how-questions embed the topic, keeping the original for literal matches.
  const topic = input.query.endsWith('?')
    ? input.query.replace(/^(?:how (?:do|does|did)|як|как)\s+/iu, '').replace(/\?+$/, '').trimEnd()
    : input.query;
  const [vector] = await embed([topic || input.query], 'query');
  const vars: Record<string, string> = { $hash: String(fingerprint(input.query)), $v: JSON.stringify(vector) };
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
      ${predicate(h.relation)} @filter(uid(${h.target.uid})) @facets { nodeId: kg.nodeId }
    }` : '').join('');
  const links = blocks ? await read<Record<string, Record<string, Target[]>[]>>('{' + blocks + '}') : {};
  return {
    results: page.map((h,i) => {
      const root = graph(h);
      const position = h.best[0].position;
      let doc;
      if ('owner' in h) {
        const target = links['edge' + i][0][predicate(h.relation)][0];
        const edge = decodeEdge(h.source.nodeId, h.relation, target);
        doc = fragmentDocument(edge, h.source, h.target);
        if (position) doc.evidence.excerpt = edgePassages(edge, h.source, h.target)[position];
      } else if ('parent' in h) {
        doc = nodeDocument(h);
        if (position) doc.evidence.excerpt = nodePassages(decodeNode({ ...h }))[position];
      } else {
        doc = graphDocument(root);
        if (position) doc.evidence.excerpt = passages([root.title, root.description], decode({ ...h }, graphFields))[position];
      }
      const hit = { graphId: root.graphId, graphTitle: root.title, ...doc, score: Math.min(1, h.score) };
      if (!includeContext || !('parent' in h)) return hit;
      // Preserve the winning passage and give the agent context even when
      // the title wins or a late correction appears outside the excerpt.
      const description = h.description ?? '';
      return { ...hit, context: {
        descriptionStart: description.slice(0, 600),
        ...(description.length > 600 && { descriptionEnd: description.slice(Math.max(600, description.length - 600)) }),
        descriptionOmitted: description.length > 1200,
        hasProperties: Object.keys(decode({ ...h }, nodeFields)).length > 0,
      } };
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

  async search(userId: string, input: SearchRequest, includeContext = false) {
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
        return { page: await results(read, roots, access, input, includeContext), roots };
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
