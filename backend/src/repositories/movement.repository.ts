import { Pool, PoolClient } from 'pg';
import { MovementDirection, StockMovement, StockMovementType } from '../domain/types';

type DbExecutor = Pool | PoolClient;

interface MovementRow {
  id: string;
  product_id: string;
  product_code?: string;
  product_name?: string;
  warehouse_id: string;
  warehouse_code?: string;
  warehouse_name?: string;
  type: StockMovementType;
  direction: MovementDirection;
  quantity: number;
  balance_after: number;
  reference_order_id: string | null;
  transfer_group_id: string | null;
  note: string | null;
  created_at: Date;
}

function mapMovement(row: MovementRow): StockMovement {
  return {
    id: Number(row.id),
    productId: Number(row.product_id),
    ...(row.product_code !== undefined ? { productCode: row.product_code } : {}),
    ...(row.product_name !== undefined ? { productName: row.product_name } : {}),
    warehouseId: Number(row.warehouse_id),
    ...(row.warehouse_code !== undefined ? { warehouseCode: row.warehouse_code } : {}),
    ...(row.warehouse_name !== undefined ? { warehouseName: row.warehouse_name } : {}),
    type: row.type,
    direction: row.direction,
    quantity: row.quantity,
    balanceAfter: row.balance_after,
    referenceOrderId: row.reference_order_id ? Number(row.reference_order_id) : null,
    transferGroupId: row.transfer_group_id,
    note: row.note,
    createdAt: row.created_at.toISOString(),
  };
}

export interface CreateMovementInput {
  productId: number;
  warehouseId: number;
  type: StockMovementType;
  direction: MovementDirection;
  quantity: number;
  balanceAfter: number;
  referenceOrderId?: number | null;
  transferGroupId?: string | null;
  note?: string | null;
}

export interface MovementFilters {
  warehouseId?: number;
  productId?: number;
  type?: StockMovementType;
  limit?: number;
}

export interface IMovementRepository {
  create(input: CreateMovementInput, client: PoolClient): Promise<StockMovement>;
  findAll(filters?: MovementFilters, executor?: DbExecutor): Promise<StockMovement[]>;
}

export class MovementRepository implements IMovementRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: CreateMovementInput, client: PoolClient): Promise<StockMovement> {
    const result = await client.query<MovementRow>(
      `INSERT INTO stock_movements (
          product_id, warehouse_id, type, direction, quantity, balance_after,
          reference_order_id, transfer_group_id, note
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, product_id, warehouse_id, type, direction, quantity, balance_after,
                 reference_order_id, transfer_group_id, note, created_at`,
      [
        input.productId,
        input.warehouseId,
        input.type,
        input.direction,
        input.quantity,
        input.balanceAfter,
        input.referenceOrderId ?? null,
        input.transferGroupId ?? null,
        input.note ?? null,
      ]
    );
    return mapMovement(result.rows[0]);
  }

  async findAll(
    filters: MovementFilters = {},
    executor: DbExecutor = this.pool
  ): Promise<StockMovement[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (filters.warehouseId !== undefined) {
      values.push(filters.warehouseId);
      conditions.push(`sm.warehouse_id = $${values.length}`);
    }
    if (filters.productId !== undefined) {
      values.push(filters.productId);
      conditions.push(`sm.product_id = $${values.length}`);
    }
    if (filters.type !== undefined) {
      values.push(filters.type);
      conditions.push(`sm.type = $${values.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
    values.push(limit);

    const result = await executor.query<MovementRow>(
      `SELECT sm.id, sm.product_id, p.code AS product_code, p.name AS product_name,
              sm.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              sm.type, sm.direction, sm.quantity, sm.balance_after,
              sm.reference_order_id, sm.transfer_group_id, sm.note, sm.created_at
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       JOIN warehouses w ON w.id = sm.warehouse_id
       ${whereClause}
       ORDER BY sm.created_at DESC, sm.id DESC
       LIMIT $${values.length}`,
      values
    );

    return result.rows.map(mapMovement);
  }
}
