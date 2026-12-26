export const CALLER = Symbol('Caller');

export interface Caller {
  userId: string;
  grants: readonly { graphId: string; permission: 'read' }[];
}
