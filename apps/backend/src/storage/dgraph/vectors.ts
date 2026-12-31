import { createHash } from 'node:crypto';
import { edgePassages, nodePassages, passages } from '../../models/search';
import { embed, modelVersion } from '../embeddings';
import { scoped, Ref } from './access';
import { decodeEdge, decodeNode, relations, Row, Target } from './graph';
import { decode, graphFields, nodeFields, selection } from './properties';
import { predicate } from './predicates';

export const version = (revision: string) => modelVersion + ':' + revision;
export const nodeText = 'uid nodeId: kg.nodeId kind: kg.kind label: kg.label description: kg.description';
const indexFields = 'hash: kg.vectorHash passages: kg.passages { uid }';
type Indexed = Ref & { hash?: string; passages?: Ref[] };
type Member = Indexed & Row;
type Fragment = Indexed & { edgeId: string; relation: string; source: Ref; target: Ref };
type Root = Indexed & Record<string, unknown> & { title: string; description: string; stamp?: string; members?: Member[]; fragments?: Fragment[] };

// A numeric ranking hint keeps near-identical identifiers distinguishable in DQL math.
export const fingerprint = (text: string) =>
  createHash('sha256').update(text.normalize().toLowerCase()).digest().readUIntBE(0, 6);

export async function refresh(userId: string, graphId: string, force: boolean) {
  return scoped(userId, graphId, 'read', async ({ types = [], revision }, read, commit) => {
    const { roots: [root] } = await read<{roots: Root[]}>(`
      roots(func: uid(g)) {
        uid title: kg.title description: kg.description ${indexFields} ${selection(graphFields)} stamp: kg.searchVersion
        members: ~kg.memberOf {
          ${nodeText} ${indexFields} ${selection(nodeFields)} ${relations(types, true)}
        }
        fragments: ~kg.fragmentOf {
          uid ${indexFields} edgeId: kg.edgeId relation: kg.relation
          source: kg.source { uid } target: kg.target { uid }
        }
      }`);
    if (!force && root.stamp === version(revision)) return;
    const members = new Map((root.members ?? []).map(n => [n.nodeId, n]));
    const stale = new Map((root.fragments ?? []).map(f => [f.edgeId, f]));
    // Reassert the shared conflict key. A simultaneous M4 mutation or
    // revocation must conflict with publication of this snapshot.
    const set: object[] = [{ uid: root.uid, 'kg.revision': revision, 'kg.searchVersion': version(revision) }];
    const changes: { uid: string; position: number; text: string }[] = [];
    const remove: object[] = [];
    function schedule(record: Indexed, texts: string[]) {
      const hash = createHash('sha256').update(modelVersion).update(JSON.stringify(texts)).digest('hex');
      if (!force && hash === record.hash) return;
      if (record.passages) {
        remove.push(...record.passages, { uid: record.uid, 'kg.passages': record.passages });
      } else if (record.hash) {
        // The original single-vector index stored its English embedding on the owner.
        remove.push({ uid: record.uid, 'kg.embedding': null });
      }
      const refs = texts.map((text, position) => {
        const uid = '_:p' + changes.length;
        changes.push({ uid, position, text });
        return { uid };
      });
      set.push({ uid: record.uid, 'kg.vectorHash': hash, 'kg.passages': refs });
    }
    schedule(root, passages([root.title, root.description], decode(root, graphFields)));
    for (const node of members.values()) schedule(node, nodePassages(decodeNode(node)));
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
          schedule(previous ?? { uid }, edgePassages(edge, from, to));
        }
      }
    }
    for (let i = 0; i < changes.length; i += 32) {
      const batch = changes.slice(i, i + 32);
      const vectors = await embed(batch.map(c => c.text), 'passage');
      batch.forEach(({ uid, position, text }, j) => set.push({ uid, 'dgraph.type': 'SearchPassage',
        'kg.position': position, 'kg.fingerprint': fingerprint(text), 'kg.embedding': JSON.stringify(vectors[j]) }));
    }
    for (const f of stale.values()) remove.push({ uid: f.uid }, ...(f.passages ?? []));
    await commit({ set, delete: remove });
  });
}
