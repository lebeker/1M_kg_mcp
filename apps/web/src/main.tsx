import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Fields = Record<string, unknown>;
type Graph = { graphId: string; title: string; description: string };
type NodeData = { nodeId: string; kind: string; label: string; description?: string; properties: Fields };
type Edge = { edgeId: string; fromNodeId: string; toNodeId: string; type: string;
  direction: string; label: string; properties: Fields };
type Neighborhood = { nodes: NodeData[]; edges: Edge[]; nextCursor: string | null };
type Hit = { graphId: string; graphTitle: string; id: string; category: string; kinds: string[];
  score: number; evidence: { title: string; excerpt: string; nodeId?: string; relation?: string } };
type Results = { results: Hit[]; nextOffset: number | null };

const params = new URLSearchParams(location.search);
const filters = new URLSearchParams();
for (const key of ['query', 'graphId', 'category', 'kind', 'offset']) {
  const value = params.get(key)?.trim();
  if (value) filters.set(key, value);
}
const link = (extra: Record<string, string>) => '?' + new URLSearchParams({ ...Object.fromEntries(filters), ...extra });
const selected = params.get('open');
const nodeId = params.get('node');
const edgeId = params.get('edge');
const path = '/api/graphs/' + encodeURIComponent(selected ?? '');
const nodePath = (id: string) => path + '/nodes/' + encodeURIComponent(id);
const returnAnchor = selected && filters.has('query')
  ? '#' + [selected, edgeId ? 'fragment' : nodeId ? 'node' : 'graph', edgeId ?? nodeId ?? selected].join('-')
  : '';
const nodeLink = (node: string) => link({ open: selected!, node });

async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (response.status === 404 || response.status === 403) throw Error('This record is unavailable.');
  if (response.status === 409) throw Error('The graph changed. Reload to try again.');
  if (!response.ok) throw Error('Unable to load data. Check the request and graph service.');
  return response.json();
}

function useData<T>(url: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    read<T>(url, controller.signal).then(setData).catch(e => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, [url]);
  return { data, error };
}

function Status({ error }: { error: string }) {
  return error ? <p role="alert">{error} <a href={location.href}>Retry</a></p> : <p role="status">Loading…</p>;
}

function ResultsList() {
  const { data, error } = useData<Results>('/api/search?' + filters);
  const offset = Number(filters.get('offset') || 0);
  useEffect(() => {
    if (data && location.hash) {
      document.getElementById(location.hash.slice(1))?.focus();
    } else if (data && history.state?.hit) {
      document.getElementById(history.state.hit)?.focus({ preventScroll: true });
      window.scrollTo(0, history.state.top);
    }
  }, [data]);
  if (!data) return <Status error={error} />;
  return <section aria-label="Search results">
    {!data.results.length && <h2>No matches. Try another topic or broaden the filters.</h2>}
    {data.results.map(({ category, graphId, graphTitle, id, kinds, score, evidence }) => {
      const key = [graphId, category, id].join('-');
      const target: Record<string, string> = { open: graphId };
      if (evidence.nodeId) target.node = evidence.nodeId;
      if (category === 'fragment') target.edge = id;
      return <article key={key}>
        <small>{[category, ...kinds].join(' / ')} · {graphTitle}</small>
        <h2><a id={key} href={link(target)} onClick={() =>
          history.replaceState({ top: scrollY, hit: key }, '')}>{evidence.title}</a></h2>
        <p>{evidence.excerpt}</p>
        <footer>Semantic similarity {score.toFixed(2)}{evidence.relation && ' · Relationship: ' + evidence.relation}</footer>
      </article>;
    })}
    <nav>{offset > 0 && <a href={link({ offset: String(Math.max(0, offset - 10)) })}>← Previous</a>}
      {data.nextOffset !== null && <a href={link({ offset: String(data.nextOffset) })}>Next →</a>}</nav>
  </section>;
}

function Search({ graphs }: { graphs: Graph[] }) {
  return <>
    <h1>Explore your graphs</h1>
    <form>
      <label>Question or topic
        <input name="query" type="search" defaultValue={filters.get('query') ?? ''} required
          maxLength={512} placeholder="What are you looking for?" />
      </label>
      <label>Graph<select name="graphId" defaultValue={filters.get('graphId') ?? ''}>
        <option value="">All graphs</option>
        {graphs.map(g => <option key={g.graphId} value={g.graphId}>{g.title}</option>)}
      </select></label>
      <label>Show<select name="category" defaultValue={filters.get('category') ?? ''}>
        <option value="">Everything</option>
        <option value="graph">Graphs</option><option value="fragment">Fragments</option><option value="node">Nodes</option>
      </select></label>
      <label>Node kind<input name="kind" defaultValue={filters.get('kind') ?? ''} placeholder="Any kind" /></label>
      <button>Search</button>
    </form>
    {filters.has('query') ? <ResultsList /> : <section>
      <h2>Your graphs</h2>
      {!graphs.length && <p>No accessible graphs yet. Create or import a graph through MCP to start exploring.</p>}
      {graphs.map(g => <article key={g.graphId}><h2><a href={link({ open: g.graphId })}>{g.title}</a></h2>
        <p>{g.description}</p></article>)}
    </section>}
  </>;
}

function Properties({ fields }: { fields: Fields }) {
  return <dl>{Object.entries(fields).map(([key, value]) => <div key={key}>
    <dt>{key}</dt><dd>{typeof value !== 'string' ? JSON.stringify(value) :
      /^https?:\/\//i.test(value) ? <a href={value} rel="noreferrer">{value}</a> : value}</dd>
  </div>)}</dl>;
}

function Relationship({ edge, names }: { edge: Edge; names: Map<string, string> }) {
  const endpoint = (id: string) => id === nodeId ? names.get(id) :
    <a href={nodeLink(id)}>{names.get(id) ?? id}</a>;
  return <article>
    {endpoint(edge.fromNodeId)} <strong> · {edge.type} ({edge.direction}) · </strong> {endpoint(edge.toNodeId)}
    {edge.label && <p>{edge.label}</p>}
    <Properties fields={edge.properties} />
  </article>;
}

function Fragment({ id }: { id: string }) {
  const { data, error } = useData<{ edge: Edge }>(path + '/edges/' + encodeURIComponent(id));
  if (!data) return <Status error={error} />;
  if (data.edge.fromNodeId !== nodeId) return <p>This fragment has changed.</p>;
  return <Target edge={data.edge} />;
}

function Target({ edge }: { edge: Edge }) {
  const { data, error } = useData<{ node: NodeData }>(nodePath(edge.toNodeId));
  if (!data) return <Status error={error} />;
  return <><h2>Matched relationship</h2>
    <Relationship edge={edge} names={new Map([[edge.fromNodeId, 'This node'], [edge.toNodeId, data.node.label]])} />
    <p>{data.node.description}</p></>;
}

function Neighbors({ depth }: { depth: number }) {
  const [pages, setPages] = useState<Neighborhood[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  async function more() {
    setLoading(true);
    const query = new URLSearchParams({ depth: String(depth), pageSize: '30' });
    const cursor = pages.at(-1)?.nextCursor;
    if (cursor) query.set('cursor', cursor);
    try {
      const page = await read<Neighborhood>(nodePath(nodeId!) + '/neighborhood?' + query);
      setPages([...pages, page]);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }
  useEffect(() => { void more(); }, []);
  const names = new Map(pages.flatMap(p => p.nodes).map(n => [n.nodeId, n.label]));
  const edges = pages.flatMap(p => p.edges);
  if (error) return <Status error={error} />;
  return <>
    {edges.map(edge => <Relationship key={edge.edgeId} edge={edge} names={names} />)}
    {loading ? <p role="status">Loading relationships…</p> : pages.at(-1)?.nextCursor ?
      <button onClick={more}>Load more</button> : !edges.length && <p>No relationships.</p>}
  </>;
}

function NodeView({ id }: { id: string }) {
  const { data, error } = useData<{ node: NodeData }>(nodePath(id));
  const [depth, setDepth] = useState(1);
  if (!data) return <Status error={error} />;
  const { node } = data;
  return <>
    <small>{node.kind}</small><h1>{node.label}</h1><p>{node.description}</p>
    <Properties fields={node.properties} />
    {edgeId && <Fragment id={edgeId} />}
    <h2>Relationships · {depth === 1 ? 'one hop' : 'two hops'}</h2>
    <button onClick={() => setDepth(depth === 1 ? 2 : 1)}>{depth === 1 ? 'Expand to two hops' : 'Show one hop'}</button>
    <Neighbors depth={depth} key={depth} />
  </>;
}

function GraphView() {
  const { data, error } = useData<Graph & { properties: Fields; nodes: NodeData[] }>(path);
  if (!data) return <Status error={error} />;
  return <><h1>{data.title}</h1><p>{data.description}</p><Properties fields={data.properties} />
    <a href={'?graphId=' + selected}>Search this graph</a>
    <h2>Nodes</h2>
    {data.nodes.slice(0, 100).map(n => <p key={n.nodeId}><a href={nodeLink(n.nodeId)}>{n.label}</a> · {n.kind}</p>)}
    {data.nodes.length > 100 && <p>Showing the first 100 nodes. Search this graph for more.</p>}
  </>;
}

function App() {
  const { data, error } = useData<{ graphs: Graph[] }>('/api/graphs');
  const graph = data?.graphs.find(g => g.graphId === selected);
  return <main>
    <header><a href="/">Knowledge graph</a> <span>Local workspace</span></header>
    {selected && <nav><a href={link({}) + returnAnchor}>← Back to {filters.has('query') ? 'results' : 'graphs'}</a>
      {graph && nodeId && <a href={link({ open: graph.graphId })}>{graph.title}</a>}</nav>}
    {!data ? <Status error={error} /> : !selected ? <Search graphs={data.graphs} /> :
      !graph ? <p role="alert">This record is unavailable.</p> : nodeId ? <NodeView id={nodeId} /> : <GraphView />}
  </main>;
}

window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
createRoot(document.getElementById('root')!).render(<App />);
