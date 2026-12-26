import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

interface Lookup {
  userId: string;
  node: {
    graphId: string;
    id: string;
    title: string;
    type: string;
    summary: string;
    links: string[];
  };
}

function App() {
  const [graph, setGraph] = useState('biology');
  const [id, setId] = useState('P1');
  const [result, setResult] = useState<Lookup>();
  const [message, setMessage] = useState('');

  async function lookup(graphId: string, nodeId: string) {
    setResult(undefined);
    setMessage('Looking up node…');
    try {
      const response = await fetch('/api/graphs/' + graphId + '/nodes/' + encodeURIComponent(nodeId));
      if (response.status === 404) return setMessage('Node not found in this graph.');
      if (!response.ok) throw new Error();
      setResult(await response.json());
      setMessage('');
    } catch {
      setMessage('Could not reach the graph API. Check that the backend is running.');
    }
  }

  useEffect(() => { void lookup('biology', 'P1'); }, []);

  return <main>
    <header>Knowledge graph <span>Local demo</span></header>
    <h1>Node lookup</h1>
    <form onSubmit={event => {
      event.preventDefault();
      void lookup(graph, id.trim());
    }}>
      <label>Graph
        <select value={graph} onChange={event => {
          setGraph(event.target.value);
          setId(event.target.value === 'biology' ? 'P1' : 'P3');
        }}>
          <option value="biology">Biology</option>
          <option value="materials">Materials</option>
        </select>
      </label>
      <label>Node ID
        <input required value={id} onChange={event => setId(event.target.value)} />
      </label>
      <button disabled={!id.trim() || message === 'Looking up node…'}>Look up</button>
    </form>
    <small>Biology · P1, P2, T1 &nbsp; / &nbsp; Materials · P3</small>
    <section aria-live="polite">
      {message}
      {result && <article>
        <strong>{result.node.graphId} / {result.node.id} · {result.node.type}</strong>
        <h2>{result.node.title}</h2>
        <p>{result.node.summary}</p>
        {!!result.node.links.length && <p>Linked nodes · {result.node.links.join(', ')}</p>}
        <footer>Read by {result.userId}</footer>
      </article>}
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
