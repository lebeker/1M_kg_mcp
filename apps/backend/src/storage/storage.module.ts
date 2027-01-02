import { Module, OnModuleInit } from '@nestjs/common';
import { SearchIndex } from './dgraph/search';
import { Postgres } from './postgres/client';
import { checkSchema } from './dgraph/client';
import { Templates } from './postgres/templates';
import { Users } from './postgres/users';
import { Widgets } from './postgres/widgets';
import { Graphs } from './dgraph/graphs';
import { Memberships } from './dgraph/memberships';
import { Nodes } from './dgraph/nodes';
import { Edges } from './dgraph/edges';

const repositories = [Templates, SearchIndex, Users, Widgets, Graphs, Memberships, Nodes, Edges];

@Module({
  providers: [Postgres, ...repositories],
  exports: repositories,
})
export class StorageModule implements OnModuleInit {
  constructor(private readonly db: Postgres) {}

  async onModuleInit() {
    const { rows } = await this.db.query(`
      SELECT to_regclass('users') IS NOT NULL AND to_regclass('widgets') IS NOT NULL
        AND to_regclass('templates') IS NOT NULL AS ready`);
    if (!rows[0].ready) throw new Error('Missing PostgreSQL schema. Run pnpm db:migrate');
    await checkSchema();
  }
}
