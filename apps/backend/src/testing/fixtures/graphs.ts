import { randomUUID } from 'node:crypto';
import type { Graph } from '../../models/graph';
import { localCaller } from '../../config';
import { Storage } from '../../storage/storage';

if (!/^kgtest-[a-f0-9-]{36}$/.test(process.env.KG_TEST_PROJECT ?? ''))
  throw new Error('Use pnpm test to run fixtures in an isolated database');

export const restricted = { userId: randomUUID() };
export const biology = randomUUID(), materials = randomUUID();
export const P1 = randomUUID(), P2 = randomUUID(), T1 = randomUUID(), P3 = randomUUID();

function publication(nodeId: string, externalId: string, label: string, description: string) {
  return { nodeId, kind: 'publication', externalId, label, description, properties: {} };
}

export const yeast: Graph = {
  graphId: biology, title: 'Biology', description: 'Yeast', properties: { version: 1 },
  nodes: [
    publication(P1, 'P1', 'Replicative lifespan in budding yeast',
      'Counts the buds produced by individual yeast cells over their lifetime.'),
    publication(P2, 'P2', 'Yeast fermentation temperatures',
      'Compares fermentation rates across a range of temperatures.'),
    { nodeId: T1, externalId: 'T1', kind: 'topic', label: 'Cellular ageing in yeast',
      description: 'How yeast cells change as they divide.', properties: { tags: ['ageing'] } },
  ],
  edges: [{ edgeId: randomUUID(), fromNodeId: T1, toNodeId: P1, type: 'cites', label: 'citation',
    direction: 'in', properties: { confidence: 0.9 } }],
};

export async function seed(store: Storage) {
  await store.registerUser(localCaller.userId);
  await store.registerUser(restricted.userId);
  await store.createGraph(localCaller.userId, yeast);
  await store.createGraph(localCaller.userId, {
    graphId: materials, title: 'Materials', description: '', properties: {}, edges: [],
    nodes: [publication(P3, 'P3', 'Ageing of steel components',
      'Tracks changes in steel after repeated heating and cooling.')],
  });
  await store.grant(localCaller.userId, { ...restricted, graphId: biology, role: 'viewer' });
}
