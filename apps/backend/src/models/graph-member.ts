export type Role = 'owner' | 'editor' | 'viewer';
export interface GraphMember {
  graphId: string;
  userId: string;
  role: Role;
}
