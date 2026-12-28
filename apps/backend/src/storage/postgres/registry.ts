import type { PoolClient } from 'pg';
import type { GraphMember, Role } from '../../models/graph-member';
import { permits } from '../../operations/access';
import { Postgres } from './client';

export async function ensureUser(client: PoolClient, userId: string) {
  await client.query('INSERT INTO users VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
}

export class Registry {
  constructor(private db: Postgres) {}

  async reserve(userId: string, graphId: string, hash: string) {
    return this.db.transaction(async c => {
      await ensureUser(c, userId);
      const inserted = await c.query(
        "INSERT INTO graphs VALUES ($1,'pending',$2) ON CONFLICT DO NOTHING", [graphId, hash]);
      if (inserted.rowCount) {
        await c.query("INSERT INTO graph_members VALUES ($1,$2,'owner')", [graphId, userId]);
        return 'pending';
      }
      const { rows } = await c.query(`
        SELECT state FROM graphs JOIN graph_members USING(graph_id)
        WHERE graph_id=$1 AND user_id=$2 AND role='owner' AND creation_hash=$3`, [graphId, userId, hash]);
      if (!rows.length) throw new Error('Graph ID already in use');
      return rows[0].state;
    });
  }

  async activate(graphId: string) {
    await this.db.query("UPDATE graphs SET state='active' WHERE graph_id=$1 AND state='pending'", [graphId]);
  }

  async role(userId: string, graphId: string, client: PoolClient | Postgres = this.db): Promise<Role | undefined> {
    const { rows } = await client.query(`
      SELECT role FROM graphs JOIN graph_members USING(graph_id)
      WHERE graph_id=$1 AND user_id=$2 AND state='active' FOR SHARE OF graph_members`, [graphId, userId]);
    return rows[0]?.role;
  }

  async grant(owner: string, { graphId, userId, role }: GraphMember) {
    await this.db.transaction(async c => {
      if (role === 'owner' || !permits(await this.role(owner, graphId, c), 'manage'))
        throw new Error('Access denied');
      await ensureUser(c, userId);
      const changed = await c.query(`
        INSERT INTO graph_members VALUES ($1,$2,$3)
        ON CONFLICT (graph_id,user_id) DO UPDATE SET role=excluded.role
        WHERE graph_members.role <> 'owner'`, [graphId, userId, role]);
      if (!changed.rowCount) throw new Error('Cannot demote owner');
    });
  }
}
