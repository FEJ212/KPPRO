import { describe, it, expect, vi } from 'vitest';
import { PoolClient } from 'pg';
import { OrderService } from '../../src/services/order.service';
import {
  InsufficientStockError,
  InvalidStateTransitionError,
  ValidationError,
} from '../../src/domain/errors';
import { IOrderRepository } from '../../src/repositories/order.repository';
import { ICustomerRepository } from '../../src/repositories/customer.repository';
import { IProductRepository } from '../../src/repositories/product.repository';
import { IWarehouseRepository } from '../../src/repositories/warehouse.repository';
import { IStockRepository } from '../../src/repositories/stock.repository';
import { IMovementRepository } from '../../src/repositories/movement.repository';
import {
  Customer,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  Warehouse,
} from '../../src/domain/types';

function createOrderFixtures(initialStocks: Record<string, number>) {
  const fakeClient = {} as PoolClient;
  const runInTransaction = async <T>(work: (client: PoolClient) => Promise<T>) => work(fakeClient);

  const customer: Customer = {
    id: 1,
    name: 'Jana Ukázková',
    email: 'jana.ukazkova@example.cz',
    phone: null,
    createdAt: '2026-12-04T12:00:00.000Z',
  };

  const products: Record<number, Product> = {
    1: {
      id: 1,
      code: 'HRC-001-MOD',
      name: 'Dřevěná káča (modrá)',
      description: null,
      purchasePrice: 45,
      sellingPrice: 120,
      minStockLevel: 15,
      isActive: true,
      createdAt: '2026-12-04T12:00:00.000Z',
      updatedAt: '2026-12-04T12:00:00.000Z',
    },
    5: {
      id: 5,
      code: 'HRC-005',
      name: 'Vláčkodráha Basic',
      description: null,
      purchasePrice: 210,
      sellingPrice: 490,
      minStockLevel: 10,
      isActive: true,
      createdAt: '2026-12-04T12:00:00.000Z',
      updatedAt: '2026-12-04T12:00:00.000Z',
    },
  };

  const warehouses: Record<number, Warehouse> = {
    1: {
      id: 1,
      code: 'HK',
      name: 'Hlavní sklad HK',
      address: null,
      isActive: true,
      createdAt: '2026-12-04T12:00:00.000Z',
    },
    2: {
      id: 2,
      code: 'TR',
      name: 'Garáž Třebechovice',
      address: null,
      isActive: true,
      createdAt: '2026-12-04T12:00:00.000Z',
    },
  };

  const stockState: Record<string, number> = { ...initialStocks };
  const orders = new Map<number, Order>();
  const orderItems = new Map<number, OrderItem[]>();
  const movements: unknown[] = [];
  let nextOrderId = 100;
  let nextItemId = 1;

  const customerRepo = {
    findById: vi.fn().mockImplementation(async (id: number) => (id === 1 ? customer : null)),
  } as unknown as ICustomerRepository;

  const productRepo = {
    findById: vi.fn().mockImplementation(async (id: number) => products[id] ?? null),
  } as unknown as IProductRepository;

  const warehouseRepo = {
    findById: vi.fn().mockImplementation(async (id: number) => warehouses[id] ?? null),
  } as unknown as IWarehouseRepository;

  const stockRepo: IStockRepository = {
    initializeForProduct: vi.fn(),
    ensureAndLock: vi.fn().mockImplementation(async (productId: number, warehouseId: number) => ({
      id: productId * 10 + warehouseId,
      productId,
      warehouseId,
      quantity: stockState[`${productId}:${warehouseId}`] ?? 0,
      updatedAt: '2026-12-04T12:00:00.000Z',
    })),
    setQuantity: vi
      .fn()
      .mockImplementation(async (productId: number, warehouseId: number, newQuantity: number) => {
        stockState[`${productId}:${warehouseId}`] = newQuantity;
        return {
          id: productId * 10 + warehouseId,
          productId,
          warehouseId,
          quantity: newQuantity,
          updatedAt: '2026-12-04T12:01:00.000Z',
        };
      }),
  };

  const movementRepo: IMovementRepository = {
    findAll: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockImplementation(async (input) => {
      const m = { id: movements.length + 1, ...input, createdAt: '2026-12-04T12:01:00.000Z' };
      movements.push(m);
      return m;
    }),
  };

  const orderRepo: IOrderRepository = {
    findAllWithItems: vi.fn(),
    findByIdWithItems: vi.fn().mockImplementation(async (id: number) => {
      const order = orders.get(id);
      if (!order) return null;
      return { ...order, items: orderItems.get(id) ?? [] };
    }),
    lockById: vi.fn().mockImplementation(async (id: number) => orders.get(id) ?? null),
    findItemsByOrderId: vi.fn().mockImplementation(async (id: number) => orderItems.get(id) ?? []),
    createOrder: vi.fn().mockImplementation(async (input) => {
      const order: Order = {
        id: nextOrderId++,
        ...input,
        createdAt: '2026-12-04T12:01:00.000Z',
        updatedAt: '2026-12-04T12:01:00.000Z',
      };
      orders.set(order.id, order);
      orderItems.set(order.id, []);
      return order;
    }),
    createOrderItem: vi.fn().mockImplementation(async (input) => {
      const item: OrderItem = {
        id: nextItemId++,
        ...input,
        lineTotal: Math.round(input.unitPrice * input.quantity * 100) / 100,
      };
      const list = orderItems.get(input.orderId) ?? [];
      list.push(item);
      orderItems.set(input.orderId, list);
      return item;
    }),
    updateStatus: vi.fn().mockImplementation(async (id: number, status: OrderStatus) => {
      const existing = orders.get(id)!;
      const updated = { ...existing, status, updatedAt: '2026-12-04T12:02:00.000Z' };
      orders.set(id, updated);
      return updated;
    }),
  };

  const service = new OrderService(
    orderRepo,
    customerRepo,
    productRepo,
    warehouseRepo,
    stockRepo,
    movementRepo,
    runInTransaction
  );

  return { service, stockState, movements, products, stockRepo, orderRepo, movementRepo };
}

describe('OrderService (unit)', () => {
  it('vytvoří multi-warehouse objednávku, okamžitě odečte zásoby a zafixuje prodejní ceny', async () => {
    const { service, stockState, movements, products } = createOrderFixtures({
      '5:1': 10,
      '5:2': 6,
    });

    const order = await service.createOrder({
      customerId: 1,
      items: [
        { productId: 5, warehouseId: 1, quantity: 3 },
        { productId: 5, warehouseId: 2, quantity: 2 },
      ],
    });

    // Změna ceníku po objednání nesmí změnit zafixovanou cenu položek
    products[5].sellingPrice = 999;

    expect(order.status).toBe('CONFIRMED');
    expect(order.totalPrice).toBe(2450); // (3 + 2) * 490
    expect(order.items).toHaveLength(2);
    expect(order.items[0].unitPrice).toBe(490);
    expect(order.items[1].unitPrice).toBe(490);
    expect(stockState['5:1']).toBe(7);
    expect(stockState['5:2']).toBe(4);
    expect(movements).toHaveLength(2);
  });

  it('sloučí duplicitní (productId, warehouseId) položky před odečtením ze skladu', async () => {
    const { service, stockState } = createOrderFixtures({ '1:1': 10 });

    const order = await service.createOrder({
      customerId: 1,
      items: [
        { productId: 1, warehouseId: 1, quantity: 2 },
        { productId: 1, warehouseId: 1, quantity: 3 },
      ],
    });

    expect(order.items).toHaveLength(1);
    expect(order.items[0].quantity).toBe(5);
    expect(order.totalPrice).toBe(600);
    expect(stockState['1:1']).toBe(5);
  });

  it('odmítne objednávku při nedostatku na libovolném skladu a neodečte ani kus', async () => {
    const { service, stockState, stockRepo, orderRepo, movementRepo } = createOrderFixtures({
      '1:1': 5,
      '5:2': 1,
    });

    await expect(
      service.createOrder({
        customerId: 1,
        items: [
          { productId: 1, warehouseId: 1, quantity: 2 }, // dostatek
          { productId: 5, warehouseId: 2, quantity: 3 }, // nedostatek!
        ],
      })
    ).rejects.toThrow(InsufficientStockError);

    expect(stockState['1:1']).toBe(5);
    expect(stockState['5:2']).toBe(1);
    expect(stockRepo.setQuantity).not.toHaveBeenCalled();
    expect(orderRepo.createOrder).not.toHaveBeenCalled();
    expect(movementRepo.create).not.toHaveBeenCalled();
  });

  it('při stornu vrátí kusy na původní sklady a zapíše ORDER_CANCEL_RETURN', async () => {
    const { service, stockState, movements } = createOrderFixtures({
      '5:1': 10,
      '5:2': 6,
    });

    const order = await service.createOrder({
      customerId: 1,
      items: [
        { productId: 5, warehouseId: 1, quantity: 3 },
        { productId: 5, warehouseId: 2, quantity: 2 },
      ],
    });

    expect(stockState['5:1']).toBe(7);
    expect(stockState['5:2']).toBe(4);

    const cancelled = await service.cancelOrder(order.id, 'Zákazník si to rozmyslel');

    expect(cancelled.status).toBe('CANCELLED');
    expect(stockState['5:1']).toBe(10);
    expect(stockState['5:2']).toBe(6);
    expect(movements).toHaveLength(4); // 2x OUTGOING_ORDER + 2x ORDER_CANCEL_RETURN
  });

  it('zakáže neplatné přechody stavů, přímé storno přes updateStatus a storno po expedici', async () => {
    const { service } = createOrderFixtures({ '1:1': 10 });

    const order = await service.createOrder({
      customerId: 1,
      items: [{ productId: 1, warehouseId: 1, quantity: 1 }],
    });

    await expect(service.updateOrderStatus(order.id, 'CANCELLED')).rejects.toThrow(
      ValidationError
    );

    const paid = await service.updateOrderStatus(order.id, 'PAID');
    expect(paid.status).toBe('PAID');

    const dispatched = await service.updateOrderStatus(order.id, 'DISPATCHED');
    expect(dispatched.status).toBe('DISPATCHED');

    await expect(service.updateOrderStatus(order.id, 'PAID')).rejects.toThrow(
      InvalidStateTransitionError
    );
    await expect(service.cancelOrder(order.id)).rejects.toThrow(InvalidStateTransitionError);
  });
});
