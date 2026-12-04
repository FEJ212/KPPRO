import { Pool, PoolClient } from 'pg';
import { Product, ProductStockEntry, ProductWithDetails } from '../domain/types';

type DbExecutor = Pool | PoolClient;

interface ProductRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  purchase_price: string;
  selling_price: string;
  min_stock_level: number;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

interface ProductCategoryRow {
  product_id: string;
  category_id: string;
  name: string;
  slug: string;
}

interface ProductStockRow {
  product_id: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  quantity: number;
  updated_at: Date;
}

function mapProduct(row: ProductRow): Product {
  return {
    id: Number(row.id),
    code: row.code,
    name: row.name,
    description: row.description,
    purchasePrice: Number(row.purchase_price),
    sellingPrice: Number(row.selling_price),
    minStockLevel: row.min_stock_level,
    isActive: row.is_active,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface CreateProductInput {
  code: string;
  name: string;
  description?: string | null;
  purchasePrice: number;
  sellingPrice: number;
  minStockLevel: number;
  isActive?: boolean;
}

export interface UpdateProductInput {
  name?: string;
  description?: string | null;
  purchasePrice?: number;
  sellingPrice?: number;
  minStockLevel?: number;
  isActive?: boolean;
}

export interface IProductRepository {
  findAllWithDetails(executor?: DbExecutor): Promise<ProductWithDetails[]>;
  findById(id: number, executor?: DbExecutor): Promise<Product | null>;
  findByIdWithDetails(id: number, executor?: DbExecutor): Promise<ProductWithDetails | null>;
  create(input: CreateProductInput, executor?: DbExecutor): Promise<Product>;
  update(id: number, input: UpdateProductInput, executor?: DbExecutor): Promise<Product | null>;
  replaceCategories(productId: number, categoryIds: number[], executor?: DbExecutor): Promise<void>;
}

export class ProductRepository implements IProductRepository {
  constructor(private readonly pool: Pool) {}

  async findAllWithDetails(executor: DbExecutor = this.pool): Promise<ProductWithDetails[]> {
    const productsRes = await executor.query<ProductRow>(
      `SELECT id, code, name, description, purchase_price, selling_price, min_stock_level, is_active, created_at, updated_at
       FROM products
       ORDER BY code ASC`
    );

    if (productsRes.rows.length === 0) return [];

    const productIds = productsRes.rows.map((r) => Number(r.id));
    return this.attachDetails(productsRes.rows.map(mapProduct), productIds, executor);
  }

  async findById(id: number, executor: DbExecutor = this.pool): Promise<Product | null> {
    const result = await executor.query<ProductRow>(
      `SELECT id, code, name, description, purchase_price, selling_price, min_stock_level, is_active, created_at, updated_at
       FROM products
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] ? mapProduct(result.rows[0]) : null;
  }

  async findByIdWithDetails(
    id: number,
    executor: DbExecutor = this.pool
  ): Promise<ProductWithDetails | null> {
    const product = await this.findById(id, executor);
    if (!product) return null;
    const [detailed] = await this.attachDetails([product], [product.id], executor);
    return detailed;
  }

  async create(input: CreateProductInput, executor: DbExecutor = this.pool): Promise<Product> {
    const result = await executor.query<ProductRow>(
      `INSERT INTO products (code, name, description, purchase_price, selling_price, min_stock_level, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, code, name, description, purchase_price, selling_price, min_stock_level, is_active, created_at, updated_at`,
      [
        input.code,
        input.name,
        input.description ?? null,
        input.purchasePrice,
        input.sellingPrice,
        input.minStockLevel,
        input.isActive ?? true,
      ]
    );
    return mapProduct(result.rows[0]);
  }

  async update(
    id: number,
    input: UpdateProductInput,
    executor: DbExecutor = this.pool
  ): Promise<Product | null> {
    const fields: string[] = [];
    const values: unknown[] = [];

    if (input.name !== undefined) {
      values.push(input.name);
      fields.push(`name = $${values.length}`);
    }
    if (input.description !== undefined) {
      values.push(input.description);
      fields.push(`description = $${values.length}`);
    }
    if (input.purchasePrice !== undefined) {
      values.push(input.purchasePrice);
      fields.push(`purchase_price = $${values.length}`);
    }
    if (input.sellingPrice !== undefined) {
      values.push(input.sellingPrice);
      fields.push(`selling_price = $${values.length}`);
    }
    if (input.minStockLevel !== undefined) {
      values.push(input.minStockLevel);
      fields.push(`min_stock_level = $${values.length}`);
    }
    if (input.isActive !== undefined) {
      values.push(input.isActive);
      fields.push(`is_active = $${values.length}`);
    }

    if (fields.length === 0) {
      return this.findById(id, executor);
    }

    fields.push(`updated_at = NOW()`);
    values.push(id);

    const result = await executor.query<ProductRow>(
      `UPDATE products
       SET ${fields.join(', ')}
       WHERE id = $${values.length}
       RETURNING id, code, name, description, purchase_price, selling_price, min_stock_level, is_active, created_at, updated_at`,
      values
    );
    return result.rows[0] ? mapProduct(result.rows[0]) : null;
  }

  async replaceCategories(
    productId: number,
    categoryIds: number[],
    executor: DbExecutor = this.pool
  ): Promise<void> {
    await executor.query('DELETE FROM product_categories WHERE product_id = $1', [productId]);
    if (categoryIds.length === 0) return;

    const uniqueIds = Array.from(new Set(categoryIds));
    await executor.query(
      `INSERT INTO product_categories (product_id, category_id)
       SELECT $1, unnest($2::bigint[])`,
      [productId, uniqueIds]
    );
  }

  private async attachDetails(
    products: Product[],
    productIds: number[],
    executor: DbExecutor
  ): Promise<ProductWithDetails[]> {
    const [catRes, stockRes] = await Promise.all([
      executor.query<ProductCategoryRow>(
        `SELECT pc.product_id, c.id AS category_id, c.name, c.slug
         FROM product_categories pc
         JOIN categories c ON c.id = pc.category_id
         WHERE pc.product_id = ANY($1::bigint[])
         ORDER BY c.name ASC`,
        [productIds]
      ),
      executor.query<ProductStockRow>(
        `SELECT ws.product_id, ws.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name, ws.quantity, ws.updated_at
         FROM warehouse_stocks ws
         JOIN warehouses w ON w.id = ws.warehouse_id
         WHERE ws.product_id = ANY($1::bigint[])
         ORDER BY w.id ASC`,
        [productIds]
      ),
    ]);

    const categoriesByProduct = new Map<number, { id: number; name: string; slug: string }[]>();
    for (const row of catRes.rows) {
      const pid = Number(row.product_id);
      const list = categoriesByProduct.get(pid) ?? [];
      list.push({ id: Number(row.category_id), name: row.name, slug: row.slug });
      categoriesByProduct.set(pid, list);
    }

    const stocksByProduct = new Map<number, ProductStockEntry[]>();
    for (const row of stockRes.rows) {
      const pid = Number(row.product_id);
      const list = stocksByProduct.get(pid) ?? [];
      list.push({
        warehouseId: Number(row.warehouse_id),
        warehouseCode: row.warehouse_code,
        warehouseName: row.warehouse_name,
        quantity: row.quantity,
        updatedAt: row.updated_at.toISOString(),
      });
      stocksByProduct.set(pid, list);
    }

    return products.map((p) => {
      const stocks = stocksByProduct.get(p.id) ?? [];
      const totalQuantity = stocks.reduce((sum, s) => sum + s.quantity, 0);
      return {
        ...p,
        categories: categoriesByProduct.get(p.id) ?? [],
        stocks,
        totalQuantity,
      };
    });
  }
}
