import { createHash } from 'node:crypto';
import { fragmentDocument, graphDocument, nodeDocument } from '../../models/search';
import { embed, modelVersion } from '../embeddings';
import { scoped, Ref } from './access';
import { decodeEdge, relations, Row, Target } from './graph';
import { predicate } from './predicates';

export const version = (revision: string) => modelVersion + ':' + revision;
export const nodeText = 'uid nodeId: kg.nodeId kind: kg.kind label: kg.label description: kg.description';
type Indexed = Ref & { hash?: string };
type Member = Indexed & Row;
type Fragment = Indexed & { edgeId: string; relation: string; source: Ref; target: Ref };
type Root = Indexed & { title: string; description: string; stamp?: string; members?: Member[]; fragments?: Fragment[] };

// Nodes and graphs carry their own embeddings. A UID edge can't hold a
// vector facet, so only edges need an auxiliary record pointing at both ends.
export async function refresh(userId: string, graphId: string, force: boolean) {
  return scoped(userId, graphId, 'read', async ({ types = [], revision }, read, commit) => {
    const { roots: [root] } = await read<{roots: Root[]}>(`
      roots(func: uid(g)) {
        uid title: kg.title description: kg.description hash: kg.vectorHash stamp: kg.searchVersion
        members: ~kg.memberOf {
          ${nodeText} hash: kg.vectorHash ${relations(types, true, '(edgeId,label,direction)')}
        }
        fragments: ~kg.fragmentOf {
          uid hash: kg.vectorHash edgeId: kg.edgeId relation: kg.relation
          source: kg.source { uid } target: kg.target { uid }
        }
      }`);
    if (!force && root.stamp === version(revision)) return;
    const members = new Map((root.members ?? []).map(n => [n.nodeId, n]));
    const stale = new Map((root.fragments ?? []).map(f => [f.edgeId, f]));
    // Reassert the shared conflict key. A simultaneous M4 mutation or
    // revocation must conflict with publication of this snapshot.
    const set: object[] = [{ uid: root.uid, 'kg.revision': revision, 'kg.searchVersion': version(revision) }];
    const changes: { uid: string; hash: string; text: string }[] = [];
    function schedule(record: Indexed, { evidence }: {evidence: {title: string; excerpt: string}}) {
      const text = evidence.title + '. ' + evidence.excerpt;
      const hash = createHash('sha256').update(modelVersion).update(text).digest('hex');
      if (force || hash !== record.hash) changes.push({ uid: record.uid, hash, text });
    }
    schedule(root, graphDocument({ graphId, ...root }));
    // Keep M5's graph / nodes / edges batching order. Dynamic q8
    // quantization can shift scores when texts move between batches.
    for (const node of members.values()) schedule(node, nodeDocument(node));
    for (const from of members.values()) {
      for (const type of types) {
        for (const target of (from[predicate(type)] as Target[] ?? [])) {
          const edge = decodeEdge(from.nodeId, type, target);
          const to = members.get(target.nodeId)!;
          const previous = stale.get(edge.edgeId);
          stale.delete(edge.edgeId);
          const uid = previous?.uid ?? '_:f' + edge.edgeId.replaceAll('-', '');
          if (!previous || previous.relation !== type || previous.source.uid !== from.uid || previous.target.uid !== to.uid) {
            set.push({ uid, 'dgraph.type': 'SearchFragment', 'kg.fragmentOf': { uid: root.uid },
              'kg.edgeId': edge.edgeId, 'kg.relation': type, 'kg.source': { uid: from.uid }, 'kg.target': { uid: to.uid } });
          }
          schedule(previous ?? { uid }, fragmentDocument(edge, from, to));
        }
      }
    }
    for (let i = 0; i < changes.length; i += 32) {
      const batch = changes.slice(i, i + 32);
      const vectors = await embed(batch.map(c => c.text));
      batch.forEach(({ uid, hash }, j) => set.push({ uid, 'kg.vectorHash': hash, 'kg.embedding': JSON.stringify(vectors[j]) }));
    }
    await commit({ set, delete: [...stale.values()].map(({ uid }) => ({ uid })) });
  });
}
