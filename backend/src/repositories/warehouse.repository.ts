import { Pool, PoolClient } from 'pg';
import { Warehouse } from '../domain/types';

type DbExecutor = Pool | PoolClient;

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  address: string | null;
  is_active: boolean;
  created_at: Date;
}

function mapWarehouse(row: WarehouseRow): Warehouse {
  return {
    id: Number(row.id),
    code: row.code,
    name: row.name,
    address: row.address,
    isActive: row.is_active,
    createdAt: row.created_at.toISOString(),
  };
}

export interface IWarehouseRepository {
  findAll(executor?: DbExecutor): Promise<Warehouse[]>;
  findById(id: number, executor?: DbExecutor): Promise<Warehouse | null>;
  findByCode(code: string, executor?: DbExecutor): Promise<Warehouse | null>;
}

export class WarehouseRepository implements IWarehouseRepository {
  constructor(private readonly pool: Pool) {}

  async findAll(executor: DbExecutor = this.pool): Promise<Warehouse[]> {
    const result = await executor.query<WarehouseRow>(
      `SELECT id, code, name, address, is_active, created_at
       FROM warehouses
       ORDER BY id ASC`
    );
    return result.rows.map(mapWarehouse);
  }

  async findById(id: number, executor: DbExecutor = this.pool): Promise<Warehouse | null> {
    const result = await executor.query<WarehouseRow>(
      `SELECT id, code, name, address, is_active, created_at
       FROM warehouses
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] ? mapWarehouse(result.rows[0]) : null;
  }

  async findByCode(code: string, executor: DbExecutor = this.pool): Promise<Warehouse | null> {
    const result = await executor.query<WarehouseRow>(
      `SELECT id, code, name, address, is_active, created_at
       FROM warehouses
       WHERE code = $1`,
      [code]
    );
    return result.rows[0] ? mapWarehouse(result.rows[0]) : null;
  }
}
