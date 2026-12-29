import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { start } from '../main';
import { localCaller } from '../config';
import type { Graph } from '../models/graph';
import { Graphs } from '../storage/dgraph/graphs';
import { Nodes } from '../storage/dgraph/nodes';

function generate(size: number): Graph {
  const nodes = Array.from({ length: size }, (_, i) => ({
    nodeId: randomUUID(), kind: 'topic', label: 'Topic ' + i,
    properties: { group: i % 10 },
  }));
  const edges = nodes.flatMap(({ nodeId }, i) => ['next', 'related'].map((type, j) => ({
    edgeId: randomUUID(), fromNodeId: nodeId, toNodeId: nodes[(i + j + 1) % size].nodeId,
    type, label: type, direction: 'in' as const, properties: { rank: j },
  })));
  return { graphId: randomUUID(), title: 'Catalogue', description: '', properties: {}, nodes, edges };
}

async function median(count: number, work: (i: number) => Promise<void>) {
  const times = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    await work(i);
    times.push(performance.now() - start);
  }
  return times.sort((a,b) => a - b)[Math.floor(count / 2)].toFixed(1);
}

async function benchmark() {
  const project = process.env.KG_TEST_PROJECT!;
  assert.match(project, /^kgtest-[a-f0-9-]{36}$/);
  const app = await start(true, 0);
  try {
    const { userId } = localCaller;
    for (const size of [100, 1000, 10000]) {
      const graph = generate(size);
      const { graphId, nodes } = graph;
      const create = await median(1, () => app.get(Graphs).create(userId, graph));
      const hop = await median(11, async i => {
        assert.equal((await app.get(Nodes).findMany(userId, graphId, [nodes[i].nodeId])).get(nodes[i].nodeId)?.links.length, 2);
      });
      const edit = await median(11, i => app.get(Nodes).update(userId, graphId, { ...nodes[i], label: 'Updated ' + i }));
      const selection = new Set(nodes.slice(0, 10).map(n => n.nodeId));
      const copy = await median(3, async () => {
        const source = (await app.get(Graphs).find(userId, graphId))!;
        assert.equal(source.edges.length, size * 2);
        const selected = source.nodes.filter(n => selection.has(n.nodeId));
        assert.equal(selected.length, 10);
        const ids = new Map(selected.map(n => [n.nodeId, randomUUID()]));
        await app.get(Graphs).create(userId, {
          ...source, graphId: randomUUID(),
          nodes: selected.map(n => ({ ...n, nodeId: ids.get(n.nodeId)! })),
          edges: source.edges.filter(e => ids.has(e.fromNodeId) && ids.has(e.toNodeId)).map(e => ({
            ...e, edgeId: randomUUID(), fromNodeId: ids.get(e.fromNodeId)!, toNodeId: ids.get(e.toNodeId)!,
          })),
        });
      });
      console.log({ size, create, hop, edit, copy });
    }
    const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
    const ids = docker('compose', '-p', project, 'ps', '-q').split('\n');
    console.log(docker('stats', '--no-stream', '--format', '{{.Name}} {{.MemUsage}}', ...ids));
    for (const service of ['postgres', 'alpha', 'zero']) {
      const path = service === 'postgres' ? '/var/lib/postgresql/data' : '/dgraph';
      console.log(service, docker('compose', '-p', project, 'exec', '-T', service, 'du', '-sh', path));
    }
  } finally { await app.close(); }
}
void benchmark();
