import type { User } from '../models/user';
import type { CandidateRequest, Widget } from '../models/widget';
import type { SearchIndex } from '../storage/dgraph/search';

type Page = Awaited<ReturnType<SearchIndex['search']>>;

type Hit = Page['results'][number];
type Candidate = Hit & { roleMatch?: Hit };
type InputPage = {
  spec: Widget['inputs'][string]; query: string; candidates: Candidate[]; nextOffset: number | null;
};

// Keep the M5 page for each role independent. A graph with a strong title
// match may turn out to be unsuitable once the agent reads the evidence.
export async function findCandidates(search: SearchIndex, caller: User, inputs: Widget['inputs'],
  { widgetId, graphId, subject, offset, pageSize }: CandidateRequest) {
  const pages = new Map<string, Page>();
  const groups: [string, InputPage][] = [];
  const missingInputs: string[] = [];
  let nextOffset: number | null = null;
  for (const [name, spec] of Object.entries(inputs)) {
    const kind = 'nodeType' in spec ? spec.nodeType : undefined;
    const description = spec.description.slice(0, 512);
    const query = kind && subject ? subject + ' ' + description : subject ?? description;
    const key = JSON.stringify([kind, query]);
    let page = pages.get(key);
    if (!page) {
      page = await search.search(caller.userId, {
        query, graphId, offset, pageSize, ...(kind && { kind, category: 'node' }),
      }, true);
      pages.set(key, page);
    }
    if (page.nextOffset !== null) nextOffset = page.nextOffset;

    // A graph can have separate subject and description matches. Check the
    // description inside each candidate scope without loading the graph.
    const candidates: Candidate[] = [];
    const seen = new Set<string>();
    for (const hit of page.results) {
      if (kind) {
        candidates.push(hit);
        continue;
      }
      if (seen.has(hit.graphId)) continue;
      seen.add(hit.graphId);
      if (!subject) candidates.push(hit);
      else {
        const { results: [roleMatch] } = await search.search(caller.userId, {
          query: description, graphId: hit.graphId, offset: 0, pageSize: 1,
        });
        if (roleMatch) candidates.push({ ...hit, roleMatch });
      }
    }
    if (!offset && !candidates.length && page.nextOffset === null) missingInputs.push(name);
    groups.push([name, { spec, query, candidates, nextOffset: page.nextOffset }]);
  }
  return { widgetId, subject, inputs: Object.fromEntries(groups), missingInputs, nextOffset };
}
