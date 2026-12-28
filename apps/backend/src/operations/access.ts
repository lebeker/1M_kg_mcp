import type { Role } from '../models/graph-member';

export function permits(role: Role | undefined, action: 'read' | 'edit' | 'manage') {
  return role === 'owner' || (role === 'editor' && action !== 'manage') ||
    (role === 'viewer' && action === 'read');
}
