import { Pool, PoolClient } from 'pg';
import { Order, OrderItem, OrderStatus, OrderWithItems } from '../domain/types';

type DbExecutor = Pool | PoolClient;

interface OrderRow {
  id: string;
  order_number: string;
  customer_id: string;
  customer_name?: string;
  customer_email?: string;
  status: OrderStatus;
  total_price: string;
  created_at: Date;
  updated_at: Date;
}

interface OrderItemRow {
  id: string;
  order_id: string;
  product_id: string;
  product_code?: string;
  product_name?: string;
  warehouse_id: string;
  warehouse_code?: string;
  warehouse_name?: string;
  quantity: number;
  unit_price: string;
}

function mapOrder(row: OrderRow): Order {
  return {
    id: Number(row.id),
    orderNumber: row.order_number,
    customerId: Number(row.customer_id),
    ...(row.customer_name !== undefined ? { customerName: row.customer_name } : {}),
    ...(row.customer_email !== undefined ? { customerEmail: row.customer_email } : {}),
    status: row.status,
    totalPrice: Number(row.total_price),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function mapOrderItem(row: OrderItemRow): OrderItem {
  const unitPrice = Number(row.unit_price);
  return {
    id: Number(row.id),
    orderId: Number(row.order_id),
    productId: Number(row.product_id),
    ...(row.product_code !== undefined ? { productCode: row.product_code } : {}),
    ...(row.product_name !== undefined ? { productName: row.product_name } : {}),
    warehouseId: Number(row.warehouse_id),
    ...(row.warehouse_code !== undefined ? { warehouseCode: row.warehouse_code } : {}),
    ...(row.warehouse_name !== undefined ? { warehouseName: row.warehouse_name } : {}),
    quantity: row.quantity,
    unitPrice,
    lineTotal: Math.round(unitPrice * row.quantity * 100) / 100,
  };
}

export interface CreateOrderRecordInput {
  orderNumber: string;
  customerId: number;
  status: OrderStatus;
  totalPrice: number;
}

export interface CreateOrderItemRecordInput {
  orderId: number;
  productId: number;
  warehouseId: number;
  quantity: number;
  unitPrice: number;
}

export interface IOrderRepository {
  findAllWithItems(status?: OrderStatus, executor?: DbExecutor): Promise<OrderWithItems[]>;
  findByIdWithItems(id: number, executor?: DbExecutor): Promise<OrderWithItems | null>;
  lockById(id: number, client: PoolClient): Promise<Order | null>;
  findItemsByOrderId(orderId: number, executor?: DbExecutor): Promise<OrderItem[]>;
  createOrder(input: CreateOrderRecordInput, client: PoolClient): Promise<Order>;
  createOrderItem(input: CreateOrderItemRecordInput, client: PoolClient): Promise<OrderItem>;
  updateStatus(id: number, status: OrderStatus, client: PoolClient): Promise<Order>;
}

export class OrderRepository implements IOrderRepository {
  constructor(private readonly pool: Pool) {}

  async findAllWithItems(
    status?: OrderStatus,
    executor: DbExecutor = this.pool
  ): Promise<OrderWithItems[]> {
    const values: unknown[] = [];
    let whereClause = '';
    if (status) {
      values.push(status);
      whereClause = 'WHERE o.status = $1';
    }

    const ordersRes = await executor.query<OrderRow>(
      `SELECT o.id, o.order_number, o.customer_id, c.name AS customer_name, c.email AS customer_email,
              o.status, o.total_price, o.created_at, o.updated_at
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       ${whereClause}
       ORDER BY o.created_at DESC, o.id DESC`,
      values
    );

    if (ordersRes.rows.length === 0) return [];

    const orders = ordersRes.rows.map(mapOrder);
    return this.attachItems(orders, executor);
  }

  async findByIdWithItems(
    id: number,
    executor: DbExecutor = this.pool
  ): Promise<OrderWithItems | null> {
    const orderRes = await executor.query<OrderRow>(
      `SELECT o.id, o.order_number, o.customer_id, c.name AS customer_name, c.email AS customer_email,
              o.status, o.total_price, o.created_at, o.updated_at
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       WHERE o.id = $1`,
      [id]
    );

    if (!orderRes.rows[0]) return null;
    const [detailed] = await this.attachItems([mapOrder(orderRes.rows[0])], executor);
    return detailed;
  }

  async lockById(id: number, client: PoolClient): Promise<Order | null> {
    const result = await client.query<OrderRow>(
      `SELECT id, order_number, customer_id, status, total_price, created_at, updated_at
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );
    return result.rows[0] ? mapOrder(result.rows[0]) : null;
  }

  async findItemsByOrderId(orderId: number, executor: DbExecutor = this.pool): Promise<OrderItem[]> {
    const result = await executor.query<OrderItemRow>(
      `SELECT oi.id, oi.order_id, oi.product_id, p.code AS product_code, p.name AS product_name,
              oi.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              oi.quantity, oi.unit_price
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
       JOIN warehouses w ON w.id = oi.warehouse_id
       WHERE oi.order_id = $1
       ORDER BY oi.id ASC`,
      [orderId]
    );
    return result.rows.map(mapOrderItem);
  }

  async createOrder(input: CreateOrderRecordInput, client: PoolClient): Promise<Order> {
    const result = await client.query<OrderRow>(
      `INSERT INTO orders (order_number, customer_id, status, total_price)
       VALUES ($1, $2, $3, $4)
       RETURNING id, order_number, customer_id, status, total_price, created_at, updated_at`,
      [input.orderNumber, input.customerId, input.status, input.totalPrice]
    );
    return mapOrder(result.rows[0]);
  }

  async createOrderItem(
    input: CreateOrderItemRecordInput,
    client: PoolClient
  ): Promise<OrderItem> {
    const result = await client.query<OrderItemRow>(
      `INSERT INTO order_items (order_id, product_id, warehouse_id, quantity, unit_price)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, order_id, product_id, warehouse_id, quantity, unit_price`,
      [input.orderId, input.productId, input.warehouseId, input.quantity, input.unitPrice]
    );
    return mapOrderItem(result.rows[0]);
  }

  async updateStatus(id: number, status: OrderStatus, client: PoolClient): Promise<Order> {
    const result = await client.query<OrderRow>(
      `UPDATE orders
       SET status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, order_number, customer_id, status, total_price, created_at, updated_at`,
      [id, status]
    );
    return mapOrder(result.rows[0]);
  }

  private async attachItems(
    orders: Order[],
    executor: DbExecutor
  ): Promise<OrderWithItems[]> {
    const orderIds = orders.map((o) => o.id);
    const itemsRes = await executor.query<OrderItemRow>(
      `SELECT oi.id, oi.order_id, oi.product_id, p.code AS product_code, p.name AS product_name,
              oi.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              oi.quantity, oi.unit_price
       FROM order_items oi
       JOIN products p ON p.id = oi.product_id
       JOIN warehouses w ON w.id = oi.warehouse_id
       WHERE oi.order_id = ANY($1::bigint[])
       ORDER BY oi.id ASC`,
      [orderIds]
    );

    const itemsByOrder = new Map<number, OrderItem[]>();
    for (const row of itemsRes.rows) {
      const item = mapOrderItem(row);
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push(item);
      itemsByOrder.set(item.orderId, list);
    }

    return orders.map((o) => ({
      ...o,
      items: itemsByOrder.get(o.id) ?? [],
    }));
  }
}
