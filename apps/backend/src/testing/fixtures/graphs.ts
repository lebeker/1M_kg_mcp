import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Graph } from '../../models/graph';
import { localCaller } from '../../config';
import { Users } from '../../storage/postgres/users';
import { Graphs } from '../../storage/dgraph/graphs';
import { Memberships } from '../../storage/dgraph/memberships';

if (!/^kgtest-[a-f0-9-]{36}$/.test(process.env.KG_TEST_PROJECT ?? ''))
  throw new Error('Use pnpm test to run fixtures in an isolated database');

export const restricted = { userId: randomUUID() };
export const biology = randomUUID(), materials = randomUUID();
export const P1 = randomUUID(), P2 = randomUUID(), T1 = randomUUID(), P3 = randomUUID();

function publication(nodeId: string, label: string, description: string) {
  return { nodeId, kind: 'publication', label, description, properties: {} };
}

export const yeast: Graph = {
  graphId: biology, title: 'Biology', description: 'Yeast', properties: { version: 1 },
  nodes: [
    publication(P1, 'Replicative lifespan in budding yeast',
      'Counts the buds produced by individual yeast cells over their lifetime.'),
    publication(P2, 'Yeast fermentation temperatures',
      'Compares fermentation rates across a range of temperatures.'),
    { nodeId: T1, kind: 'topic', label: 'Cellular ageing in yeast',
      description: 'How yeast cells change as they divide.', properties: { tags: ['ageing'] } },
  ],
  edges: [{ edgeId: randomUUID(), fromNodeId: T1, toNodeId: P1, type: 'cites', label: 'citation',
    direction: 'in', properties: { confidence: 0.9 } }],
};

export async function seed(app: INestApplication) {
  await app.get(Users).register(localCaller.userId);
  await app.get(Users).register(restricted.userId);
  await app.get(Graphs).create(localCaller.userId, yeast);
  await app.get(Graphs).create(localCaller.userId, {
    graphId: materials, title: 'Materials', description: '', properties: {}, edges: [],
    nodes: [publication(P3, 'Ageing of steel components',
      'Tracks changes in steel after repeated heating and cooling.')],
  });
  await app.get(Memberships).grant(localCaller.userId, { ...restricted, graphId: biology, role: 'viewer' });
}
