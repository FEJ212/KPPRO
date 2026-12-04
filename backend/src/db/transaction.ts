import { Pool, PoolClient } from 'pg';
import { getPool } from './pool';

/**
 * Spustí předanou funkci v atomické PostgreSQL transakci (BEGIN / COMMIT / ROLLBACK).
 * Všechny zápisy zasahující zásoby, objednávky a audit log musí běžet přes tento helper.
 */
export async function withTransaction<T>(
  work: (client: PoolClient) => Promise<T>,
  pool: Pool = getPool()
): Promise<T> {
  const client = await pool.connect();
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
