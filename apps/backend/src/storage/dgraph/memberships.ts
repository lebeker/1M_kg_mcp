import { Injectable } from '@nestjs/common';
import type { GraphMember } from '../../models/graph-member';
import { Users } from '../postgres/users';
import { grant, revoke, role } from './access';

@Injectable()
export class Memberships {
  constructor(private readonly users: Users) {}

  role = role;
  revoke = revoke;

  async grant(owner: string, member: GraphMember) {
    if (await role(owner, member.graphId) !== 'owner') throw new Error('Access denied');
    await this.users.require(member.userId);
    await grant(owner, member);
  }
}
