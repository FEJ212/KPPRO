import { Pool, PoolClient } from 'pg';
import { WarehouseStock } from '../domain/types';

type DbExecutor = Pool | PoolClient;

interface WarehouseStockRow {
  id: string;
  product_id: string;
  warehouse_id: string;
  quantity: number;
  updated_at: Date;
}

function mapStock(row: WarehouseStockRow): WarehouseStock {
  return {
    id: Number(row.id),
    productId: Number(row.product_id),
    warehouseId: Number(row.warehouse_id),
    quantity: row.quantity,
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface IStockRepository {
  initializeForProduct(productId: number, warehouseIds: number[], executor?: DbExecutor): Promise<void>;
  ensureAndLock(productId: number, warehouseId: number, client: PoolClient): Promise<WarehouseStock>;
  setQuantity(productId: number, warehouseId: number, newQuantity: number, client: PoolClient): Promise<WarehouseStock>;
}

export class StockRepository implements IStockRepository {
  constructor(private readonly pool: Pool) {}

  async initializeForProduct(
    productId: number,
    warehouseIds: number[],
    executor: DbExecutor = this.pool
  ): Promise<void> {
    if (warehouseIds.length === 0) return;
    await executor.query(
      `INSERT INTO warehouse_stocks (product_id, warehouse_id, quantity)
       SELECT $1, unnest($2::bigint[]), 0
       ON CONFLICT (product_id, warehouse_id) DO NOTHING`,
      [productId, warehouseIds]
    );
  }

  /**
   * Zajistí existenci řádku v warehouse_stocks a zamkne jej přes SELECT ... FOR UPDATE
   * pro bezpečnou transakční manipulaci bez souběhových chyb (race conditions).
   */
  async ensureAndLock(
    productId: number,
    warehouseId: number,
    client: PoolClient
  ): Promise<WarehouseStock> {
    await client.query(
      `INSERT INTO warehouse_stocks (product_id, warehouse_id, quantity)
       VALUES ($1, $2, 0)
       ON CONFLICT (product_id, warehouse_id) DO NOTHING`,
      [productId, warehouseId]
    );

    const result = await client.query<WarehouseStockRow>(
      `SELECT id, product_id, warehouse_id, quantity, updated_at
       FROM warehouse_stocks
       WHERE product_id = $1 AND warehouse_id = $2
       FOR UPDATE`,
      [productId, warehouseId]
    );

    return mapStock(result.rows[0]);
  }

  async setQuantity(
    productId: number,
    warehouseId: number,
    newQuantity: number,
    client: PoolClient
  ): Promise<WarehouseStock> {
    const result = await client.query<WarehouseStockRow>(
      `UPDATE warehouse_stocks
       SET quantity = $3, updated_at = NOW()
       WHERE product_id = $1 AND warehouse_id = $2
       RETURNING id, product_id, warehouse_id, quantity, updated_at`,
      [productId, warehouseId, newQuantity]
    );
    return mapStock(result.rows[0]);
  }
}
