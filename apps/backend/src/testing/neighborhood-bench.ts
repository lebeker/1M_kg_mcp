import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localCaller } from '../config';
import { start } from '../main';
import type { Graph } from '../models/graph';
import { Graphs } from '../storage/dgraph/graphs';

function generate(shape: 'ring' | 'tree', size: number): Graph {
  const nodes = Array.from({ length: size }, (_, i) => ({
    nodeId: randomUUID(), label: 'Topic ' + i, kind: 'topic', properties: { group: i % 10 },
  }));
  const edges: Graph['edges'] = [];
  function link(a: number, b: number, type: string) {
    edges.push({ edgeId: randomUUID(), type, label: type, direction: 'in', properties: { rank: a % 10 },
      fromNodeId: nodes[a].nodeId, toNodeId: nodes[b].nodeId });
  }
  for (let i = 0; i < size; i++) {
    if (shape === 'ring') {
      link(i, (i + 1) % size, 'next');
      link(i, (i + 2) % size, 'related');
    } else if (i) {
      const parent = Math.floor((i - 1) / 10);
      if (i % 2) link(i, parent, 'child');
      else link(parent, i, 'parent');
    }
  }
  return { graphId: randomUUID(), title: shape, description: '', properties: {}, nodes, edges };
}

async function measure(graphs: Graphs, graph: Graph, pageSize: number) {
  const { graphId, nodes, edges } = graph;
  const args = { graphId, id: nodes[0].nodeId, pageSize };
  const expectedNodes = new Map(nodes.map(n => [n.nodeId, n]));
  const expectedEdges = new Map(edges.map(e => [e.edgeId, e]));
  let cursor: string | undefined;
  let pages = 0, first = 0, total = 0;
  do {
    const start = performance.now();
    const page = await graphs.neighborhood(localCaller.userId, { ...args, cursor });
    const elapsed = performance.now() - start;
    if (!pages++) first = elapsed;
    total += elapsed;
    assert.ok(page && page.nodes.length <= pageSize && page.edges.length <= pageSize);
    assert.ok(page.nodes.length + page.edges.length);
    for (const n of page.nodes) {
      assert.deepEqual(n, expectedNodes.get(n.nodeId));
      expectedNodes.delete(n.nodeId);
    }
    for (const e of page.edges) {
      assert.deepEqual(e, expectedEdges.get(e.edgeId));
      expectedEdges.delete(e.edgeId);
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  assert.equal(expectedNodes.size + expectedEdges.size, 0);
  return { pages, first, total };
}

async function run() {
  assert.match(process.env.KG_TEST_PROJECT ?? '', /^kgtest-[a-f0-9-]{36}$/);
  const app = await start(true, 0);
  try {
    const graphs = app.get(Graphs);
    for (const [shape, size, pageSizes] of [['ring', 1000, [100, 1000]], ['tree', 10000, [1000]]] as const) {
      const graph = generate(shape, size);
      await graphs.create(localCaller.userId, graph);
      for (const pageSize of pageSizes) {
        await measure(graphs, graph, pageSize);
        const samples = [];
        for (let i = 0; i < 3; i++) samples.push(await measure(graphs, graph, pageSize));
        console.log(JSON.stringify({ shape, size, pageSize, samples }));
      }
    }
  } finally { await app.close(); }
}

void run();
