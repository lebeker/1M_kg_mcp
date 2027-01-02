import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { languages, locale, t } from './i18n';
import './style.css';

type Fields = Record<string, unknown>;
type Graph = { graphId: string; title: string; description: string };
type NodeData = { nodeId: string; kind: string; label: string; description?: string; properties: Fields };
type Edge = { edgeId: string; fromNodeId: string; toNodeId: string; type: string;
  direction: 'in'|'out'|'both'|'none'; label: string; properties: Fields };
type Neighborhood = { nodes: NodeData[]; edges: Edge[]; nextCursor: string | null };
type Hit = { graphId: string; graphTitle: string; id: string; category: 'graph'|'fragment'|'node'; kinds: string[];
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
const origin = params.get('hit');
const explore = (extra: Record<string, string>) => link({
  open: selected!, ...(origin && { hit: origin, top: params.get('top') ?? '0' }), ...extra,
});
const nodeLink = (node: string) => explore({ node });

async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: 'no-store' }).catch(() => { throw Error(t.failed); });
  if (response.status === 404 || response.status === 403) throw Error(t.unavailable);
  if (response.status === 409) throw Error(t.changed);
  if (!response.ok) throw Error(t.failed);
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
  return error ? <p role="alert">{error} <a href={location.href}>{t.retry}</a></p> : <p role="status">{t.loading}</p>;
}

function ResultsList() {
  const { data, error } = useData<Results>('/api/search?' + filters);
  const offset = Number(filters.get('offset') || 0);
  useEffect(() => {
    const hit = origin ?? history.state?.hit;
    if (data && hit) {
      document.getElementById(hit)?.focus({ preventScroll: true });
      window.scrollTo(0, origin ? Number(params.get('top')) : history.state.top);
    }
  }, [data]);
  if (!data) return <Status error={error} />;
  return <section aria-label={t.results}>
    {!data.results.length && <h2>{t.empty}</h2>}
    {data.results.map(({ category, graphId, graphTitle, id, kinds, score, evidence }) => {
      const key = [graphId, category, id].join('-');
      const target: Record<string, string> = { open: graphId, hit: key };
      if (evidence.nodeId) target.node = evidence.nodeId;
      if (category === 'fragment') target.edge = id;
      return <article key={key}>
        <small>{[t[category], ...kinds].join(' / ')} · {graphTitle}</small>
        <h2><a id={key} href={link(target)} onClick={event => {
          history.replaceState({ top: scrollY, hit: key }, '');
          event.currentTarget.href = link({ ...target, top: String(scrollY) });
        }}>{evidence.title}</a></h2>
        <p>{evidence.excerpt}</p>
        <footer>{t.score} {score.toFixed(2)}{evidence.relation && ' · ' + t.relation + ': ' + evidence.relation}</footer>
      </article>;
    })}
    <nav>{offset > 0 && <a href={link({ offset: String(Math.max(0, offset - 10)) })}>← {t.previous}</a>}
      {data.nextOffset !== null && <a href={link({ offset: String(data.nextOffset) })}>{t.next} →</a>}</nav>
  </section>;
}

function Search() {
  const { data, error } = useData<{ graphs: Graph[] }>('/api/graphs');
  if (!data) return <Status error={error} />;
  const { graphs } = data;
  return <>
    <h1>{t.explore}</h1>
    <form>
      <label>{t.query}
        <input name="query" type="search" defaultValue={filters.get('query') ?? ''} required
          maxLength={512} placeholder={t.placeholder} />
      </label>
      <label>{t.graph}<select name="graphId" defaultValue={filters.get('graphId') ?? ''}>
        <option value="">{t.all}</option>
        {graphs.map(g => <option key={g.graphId} value={g.graphId}>{g.title}</option>)}
      </select></label>
      <label>{t.show}<select name="category" defaultValue={filters.get('category') ?? ''}>
        <option value="">{t.everything}</option>
        <option value="graph">{t.graphs}</option><option value="fragment">{t.fragments}</option><option value="node">{t.nodes}</option>
      </select></label>
      <label>{t.kind}<input name="kind" defaultValue={filters.get('kind') ?? ''} placeholder={t.any} /></label>
      <button>{t.search}</button>
    </form>
    {filters.has('query') ? <ResultsList /> : <section>
      <h2>{t.yours}</h2>
      {!graphs.length && <p>{t.none}</p>}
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
    {endpoint(edge.fromNodeId)} <strong> · {edge.type} ({t[edge.direction === 'none' ? 'undirected' : edge.direction]}) · </strong> {endpoint(edge.toNodeId)}
    {edge.label && <p>{edge.label}</p>}
    <Properties fields={edge.properties} />
  </article>;
}

type Widget = { widgetId: string; name: string; inputs: Record<string, { description: string }> };

function Suggestions({ ids }: { ids?: string[] }) {
  const selection = { graphId: selected!, ...(ids && { nodeIds: ids }) };
  const query = new URLSearchParams({ graphId: selected!, ...(ids && { nodeIds: ids.join(',') }) });
  const { data, error } = useData<{ widgets: Widget[] }>('/api/widgets?' + query);
  return <section aria-label={t.widgets}>
    <h2>{t.widgets}</h2>
    {!data ? <Status error={error} /> : !data.widgets.length ? <p>{t.noWidgets}</p> :
      data.widgets.map(({ widgetId, name, inputs }) => <details key={widgetId}>
        <summary>{name}</summary>
        {Object.entries(inputs).map(([key, spec]) => <p key={key}>{key} · {spec.description}</p>)}
        <p>{t.display}</p>
        <code>{JSON.stringify({ widgetId, ...selection })}</code>
      </details>)}
  </section>;
}

function Fragment({ id }: { id: string }) {
  const { data, error } = useData<{ edge: Edge }>(path + '/edges/' + encodeURIComponent(id));
  if (!data) return <Status error={error} />;
  if (data.edge.fromNodeId !== nodeId) return <p>{t.moved}</p>;
  return <Target edge={data.edge} />;
}

function Target({ edge }: { edge: Edge }) {
  const { data, error } = useData<{ node: NodeData }>(nodePath(edge.toNodeId));
  if (!data) return <Status error={error} />;
  return <><h2>{t.matched}</h2>
    <Relationship edge={edge} names={new Map([[edge.fromNodeId, t.here], [edge.toNodeId, data.node.label]])} />
    <p>{data.node.description}</p>
    <Suggestions ids={[edge.fromNodeId, edge.toNodeId]} /></>;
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
    {loading ? <p role="status">{t.loadingEdges}</p> : pages.at(-1)?.nextCursor ?
      <button onClick={more}>{t.more}</button> : !edges.length && <p>{t.noEdges}</p>}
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
    {edgeId ? <Fragment id={edgeId} /> : <Suggestions ids={[id]} />}
    <h2>{t.edges} · {depth === 1 ? t.one : t.two}</h2>
    <button onClick={() => setDepth(depth === 1 ? 2 : 1)}>{depth === 1 ? t.expand : t.collapse}</button>
    <Neighbors depth={depth} key={depth} />
  </>;
}

function GraphView() {
  const offset = Number(params.get('page') ?? 0);
  const { data, error } = useData<{ title: string; description: string; nodes: Pick<NodeData, 'nodeId'|'kind'|'label'>[];
    nextOffset: number | null }>(path + '/overview?offset=' + offset);
  if (!data) return <Status error={error} />;
  return <><h1>{data.title}</h1><p>{data.description}</p>
    <a href={'?graphId=' + selected}>{t.within}</a>
    <Suggestions />
    <h2>{t.nodes}</h2>
    {data.nodes.map(n => <p key={n.nodeId}><a href={nodeLink(n.nodeId)}>{n.label}</a> · {n.kind}</p>)}
    <nav>{offset > 0 && <a href={explore({ page: String(Math.max(0, offset - 30)) })}>← {t.previous}</a>}
      {data.nextOffset !== null && <a href={explore({ page: String(data.nextOffset) })}>{t.next} →</a>}</nav>
  </>;
}

function App() {
  return <main>
    <header><a href="/">{t.home}</a> <span>{t.workspace}</span>
      <select aria-label={t.language} value={locale} onChange={event => {
        localStorage.setItem('locale', event.target.value);
        location.reload();
      }}>
        {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select></header>
    {selected && <nav><a href={link(origin ? { hit: origin, top: params.get('top') ?? '0' } : {})}>← {filters.has('query') ? t.back : t.backGraphs}</a>
      {nodeId && <a href={explore({})}>{t.graph}</a>}</nav>}
    {!selected ? <Search /> : nodeId ? <NodeView id={nodeId} /> : <GraphView />}
  </main>;
}

window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
createRoot(document.getElementById('root')!).render(<App />);
