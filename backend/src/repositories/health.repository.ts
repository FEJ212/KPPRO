import { Pool } from 'pg';

export interface DatabaseHealthRecord {
  serverTime: string;
}

export interface IHealthRepository {
  checkDatabase(): Promise<DatabaseHealthRecord>;
}

/**
 * Datová vrstva pro ověření dostupnosti PostgreSQL.
 */
export class HealthRepository implements IHealthRepository {
  constructor(private readonly pool: Pool) {}

  async checkDatabase(): Promise<DatabaseHealthRecord> {
    const result = await this.pool.query<{ server_time: Date }>('SELECT NOW() AS server_time');
    return {
      serverTime: result.rows[0].server_time.toISOString(),
    };
  }
}
