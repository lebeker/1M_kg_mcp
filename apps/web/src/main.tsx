import { useState } from 'react';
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
  const [graph, setGraph] = useState('');
  const [id, setId] = useState('');
  const [result, setResult] = useState<Lookup>();
  const [message, setMessage] = useState('');

  async function lookup(graphId: string, nodeId: string) {
    setResult(undefined);
    setMessage('Looking up node…');
    try {
      const response = await fetch('/api/graphs/' + encodeURIComponent(graphId) + '/nodes/' + encodeURIComponent(nodeId));
      if (response.status === 404) return setMessage('Node not found in this graph.');
      if (!response.ok) throw new Error();
      setResult(await response.json());
      setMessage('');
    } catch {
      setMessage('Could not reach the graph API. Check that the backend is running.');
    }
  }

  return <main>
    <header>Knowledge graph <span>Local demo</span></header>
    <h1>Node lookup</h1>
    <form onSubmit={event => {
      event.preventDefault();
      void lookup(graph.trim(), id.trim());
    }}>
      <label>Graph UUID
        <input required value={graph} onChange={event => setGraph(event.target.value)} />
      </label>
      <label>Node UUID
        <input required value={id} onChange={event => setId(event.target.value)} />
      </label>
      <button disabled={!graph.trim() || !id.trim() || message === 'Looking up node…'}>Look up</button>
    </form>
    <small>Enter IDs from a stored graph. New installations start empty.</small>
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
