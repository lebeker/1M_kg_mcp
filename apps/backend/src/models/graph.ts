export interface GraphNode {
  graphId: string;
  id: string;
  type: 'topic' | 'publication';
  title: string;
  summary: string;
  links: string[];
}
