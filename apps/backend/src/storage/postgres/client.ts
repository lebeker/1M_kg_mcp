import { Pool, PoolClient } from 'pg';
import { database } from '../../config';

export class Postgres extends Pool {
  constructor() {
    super(database());
    this.on('error', error => console.error('Idle PostgreSQL connection failed', error.message));
  }

  async transaction<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await this.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy() { await this.end(); }
}
