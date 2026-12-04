import { Pool } from 'pg';
import {
  CategoryRevenueEntry,
  LowStockReportItem,
  MonthlyRevenueReport,
} from '../domain/types';

interface LowStockRow {
  product_id: string;
  product_code: string;
  product_name: string;
  min_stock_level: number;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  warehouse_quantity: number;
  total_quantity: string;
}

interface CategoryRevenueRow {
  category_id: string;
  category_name: string;
  category_slug: string;
  order_count: string;
  units_sold: string;
  revenue: string;
}

interface MonthlyNetRow {
  total_orders: string;
  total_net_revenue: string;
}

export interface IReportRepository {
  getLowStockItems(warehouseCode?: string): Promise<LowStockReportItem[]>;
  getMonthlyRevenueByCategory(monthStartIso: string, monthEndIso: string, monthLabel: string): Promise<MonthlyRevenueReport>;
}

export class ReportRepository implements IReportRepository {
  constructor(private readonly pool: Pool) {}

  /**
   * Vrátí aktivní produkty, jejichž zásoba na vybraném skladu (výchozí hlavní sklad HK)
   * klesla pod min_stock_level, včetně informace, zda lze dočerpat převodkou z jiného skladu.
   */
  async getLowStockItems(warehouseCode = 'HK'): Promise<LowStockReportItem[]> {
    const result = await this.pool.query<LowStockRow>(
      `WITH totals AS (
           SELECT product_id, COALESCE(SUM(quantity), 0) AS total_quantity
           FROM warehouse_stocks
           GROUP BY product_id
       )
       SELECT p.id AS product_id,
              p.code AS product_code,
              p.name AS product_name,
              p.min_stock_level,
              w.id AS warehouse_id,
              w.code AS warehouse_code,
              w.name AS warehouse_name,
              COALESCE(ws.quantity, 0) AS warehouse_quantity,
              COALESCE(t.total_quantity, 0) AS total_quantity
       FROM products p
       JOIN warehouses w ON w.code = $1 AND w.is_active = TRUE
       LEFT JOIN warehouse_stocks ws ON ws.product_id = p.id AND ws.warehouse_id = w.id
       LEFT JOIN totals t ON t.product_id = p.id
       WHERE p.is_active = TRUE
         AND p.min_stock_level > 0
         AND COALESCE(ws.quantity, 0) < p.min_stock_level
       ORDER BY (p.min_stock_level - COALESCE(ws.quantity, 0)) DESC, p.code ASC`,
      [warehouseCode]
    );

    return result.rows.map((row) => {
      const warehouseQuantity = Number(row.warehouse_quantity);
      const totalQuantity = Number(row.total_quantity);
      const otherWarehousesQuantity = Math.max(0, totalQuantity - warehouseQuantity);
      const deficit = Math.max(0, row.min_stock_level - warehouseQuantity);

      return {
        productId: Number(row.product_id),
        productCode: row.product_code,
        productName: row.product_name,
        minStockLevel: row.min_stock_level,
        warehouseId: Number(row.warehouse_id),
        warehouseCode: row.warehouse_code,
        warehouseName: row.warehouse_name,
        warehouseQuantity,
        totalQuantity,
        otherWarehousesQuantity,
        deficit,
        suggestedAction:
          otherWarehousesQuantity > 0 ? 'TRANSFER_FROM_OTHER_WAREHOUSE' : 'REORDER_SUPPLIER',
      };
    });
  }

  /**
   * Měsíční obrat seskupený podle kategorií (přes M:N vazbu product_categories),
   * počítaný z neměnných historických cen order_items.unit_price (bez stornovaných objednávek).
   */
  async getMonthlyRevenueByCategory(
    monthStartIso: string,
    monthEndIso: string,
    monthLabel: string
  ): Promise<MonthlyRevenueReport> {
    const [netRes, catRes] = await Promise.all([
      this.pool.query<MonthlyNetRow>(
        `SELECT COUNT(DISTINCT o.id) AS total_orders,
                COALESCE(SUM(oi.quantity * oi.unit_price), 0) AS total_net_revenue
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.status <> 'CANCELLED'
           AND o.created_at >= $1::timestamptz
           AND o.created_at < $2::timestamptz`,
        [monthStartIso, monthEndIso]
      ),
      this.pool.query<CategoryRevenueRow>(
        `WITH valid_items AS (
             SELECT oi.order_id, oi.product_id, oi.quantity, oi.unit_price
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             WHERE o.status <> 'CANCELLED'
               AND o.created_at >= $1::timestamptz
               AND o.created_at < $2::timestamptz
         )
         SELECT c.id AS category_id,
                c.name AS category_name,
                c.slug AS category_slug,
                COUNT(DISTINCT vi.order_id) AS order_count,
                COALESCE(SUM(vi.quantity), 0) AS units_sold,
                COALESCE(SUM(vi.quantity * vi.unit_price), 0) AS revenue
         FROM categories c
         LEFT JOIN product_categories pc ON pc.category_id = c.id
         LEFT JOIN valid_items vi ON vi.product_id = pc.product_id
         GROUP BY c.id, c.name, c.slug
         ORDER BY revenue DESC, c.name ASC`,
        [monthStartIso, monthEndIso]
      ),
    ]);

    const categories: CategoryRevenueEntry[] = catRes.rows.map((row) => ({
      categoryId: Number(row.category_id),
      categoryName: row.category_name,
      categorySlug: row.category_slug,
      orderCount: Number(row.order_count),
      unitsSold: Number(row.units_sold),
      revenue: Number(row.revenue),
    }));

    return {
      month: monthLabel,
      totalOrders: Number(netRes.rows[0]?.total_orders ?? 0),
      totalNetRevenue: Number(netRes.rows[0]?.total_net_revenue ?? 0),
      note: 'Produkty mohou patřit do více kategorií (M:N), součet kategorií se proto může překrývat; totalNetRevenue uvádí čistý obrat bez duplicit.',
      categories,
    };
  }
}
