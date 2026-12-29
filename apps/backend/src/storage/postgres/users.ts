import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Postgres } from './client';

const uuid = z.uuid().lowercase();

@Injectable()
export class Users {
  constructor(private readonly db: Postgres) {}

  async register(userId: string) {
    await this.db.query('INSERT INTO users (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [uuid.parse(userId)]);
  }

  async require(userId: string) {
    const result = await this.db.query('SELECT 1 FROM users WHERE user_id = $1', [uuid.parse(userId)]);
    if (!result.rowCount) throw new Error('Unknown user');
  }
}
