import { createElement as h, useState } from 'react';

export default function Library({ graph, widgets }) {
  const [topic, select] = useState(null);
  const papers = graph.nodes.filter(n => n.kind === 'publication' && (!topic ||
    graph.edges.some(e => e.fromNodeId === topic && e.toNodeId === n.nodeId)))
    .map(n => ({ ...n, graphId: graph.graphId, id: n.nodeId, title: n.label,
      summary: n.description ?? '', type: n.kind }));
  const button = (id, label) => h('button', {
    key: id, onClick: () => select(id), 'aria-pressed': topic === id,
  }, label);
  return h('main', null, h('h1', null, graph.title),
    h('nav', null, button(null, 'All publications'),
      graph.nodes.filter(n => n.kind === 'topic').map(n => button(n.nodeId, n.label))),
    h(widgets.Publications, { papers }));
}
