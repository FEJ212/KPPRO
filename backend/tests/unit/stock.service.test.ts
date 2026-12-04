import { describe, it, expect, vi } from 'vitest';
import { PoolClient } from 'pg';
import { StockService } from '../../src/services/stock.service';
import { InsufficientStockError, ValidationError } from '../../src/domain/errors';
import { IProductRepository } from '../../src/repositories/product.repository';
import { IWarehouseRepository } from '../../src/repositories/warehouse.repository';
import { IStockRepository } from '../../src/repositories/stock.repository';
import { IMovementRepository } from '../../src/repositories/movement.repository';
import { Product, Warehouse, WarehouseStock } from '../../src/domain/types';

function createFixtures(initialStocks: Record<number, number>) {
  const fakeClient = {} as PoolClient;
  const runInTransaction = async <T>(work: (client: PoolClient) => Promise<T>) => work(fakeClient);

  const product: Product = {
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
  };

  const warehouses: Record<number, Warehouse> = {
    1: {
      id: 1,
      code: 'HK',
      name: 'Hlavní sklad Hradec Králové',
      address: null,
      isActive: true,
      createdAt: '2026-12-04T12:00:00.000Z',
    },
    2: {
      id: 2,
      code: 'TR',
      name: 'Sezónní sklad Garáž Třebechovice',
      address: null,
      isActive: true,
      createdAt: '2026-12-04T12:00:00.000Z',
    },
  };

  const stockState: Record<number, number> = { ...initialStocks };
  const lockOrder: number[] = [];

  const productRepo = {
    findById: vi.fn().mockImplementation(async (id: number) => (id === 1 ? product : null)),
  } as unknown as IProductRepository;

  const warehouseRepo = {
    findById: vi.fn().mockImplementation(async (id: number) => warehouses[id] ?? null),
  } as unknown as IWarehouseRepository;

  const stockRepo: IStockRepository = {
    initializeForProduct: vi.fn(),
    ensureAndLock: vi.fn().mockImplementation(async (productId: number, warehouseId: number) => {
      lockOrder.push(warehouseId);
      const stock: WarehouseStock = {
        id: warehouseId,
        productId,
        warehouseId,
        quantity: stockState[warehouseId] ?? 0,
        updatedAt: '2026-12-04T12:00:00.000Z',
      };
      return stock;
    }),
    setQuantity: vi
      .fn()
      .mockImplementation(async (productId: number, warehouseId: number, newQuantity: number) => {
        stockState[warehouseId] = newQuantity;
        return {
          id: warehouseId,
          productId,
          warehouseId,
          quantity: newQuantity,
          updatedAt: '2026-12-04T12:01:00.000Z',
        };
      }),
  };

  let movementId = 1;
  const movementRepo: IMovementRepository = {
    findAll: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockImplementation(async (input) => ({
      id: movementId++,
      ...input,
      referenceOrderId: input.referenceOrderId ?? null,
      transferGroupId: input.transferGroupId ?? null,
      note: input.note ?? null,
      createdAt: '2026-12-04T12:01:00.000Z',
    })),
  };

  const service = new StockService(
    productRepo,
    warehouseRepo,
    stockRepo,
    movementRepo,
    runInTransaction
  );

  return { service, stockRepo, movementRepo, stockState, lockOrder };
}

describe('StockService (unit)', () => {
  it('receiveStock navýší stav a zapíše pohyb INCOMING_RECEIPT se směrem IN', async () => {
    const { service, stockState } = createFixtures({ 1: 6 });

    const res = await service.receiveStock({
      productId: 1,
      warehouseId: 1,
      quantity: 10,
      note: 'Dodávka od truhláře',
    });

    expect(res.stock.quantity).toBe(16);
    expect(stockState[1]).toBe(16);
    expect(res.movement.type).toBe('INCOMING_RECEIPT');
    expect(res.movement.direction).toBe('IN');
    expect(res.movement.quantity).toBe(10);
    expect(res.movement.balanceAfter).toBe(16);
  });

  it('transferStock přesune zásobu mezi sklady, zamkne v deterministickém pořadí a spáruje transferGroupId', async () => {
    const { service, stockState, lockOrder } = createFixtures({ 1: 6, 2: 35 });

    // Převod z skladu 2 (TR) do skladu 1 (HK) -> musí zamknout nejdřív 1, pak 2
    const res = await service.transferStock({
      productId: 1,
      fromWarehouseId: 2,
      toWarehouseId: 1,
      quantity: 10,
    });

    expect(lockOrder).toEqual([1, 2]);
    expect(res.fromStock.quantity).toBe(25);
    expect(res.toStock.quantity).toBe(16);
    expect(stockState[2]).toBe(25);
    expect(stockState[1]).toBe(16);
    expect(res.outMovement.type).toBe('TRANSFER_OUT');
    expect(res.outMovement.direction).toBe('OUT');
    expect(res.inMovement.type).toBe('TRANSFER_IN');
    expect(res.inMovement.direction).toBe('IN');
    expect(res.outMovement.transferGroupId).toBe(res.transferGroupId);
    expect(res.inMovement.transferGroupId).toBe(res.transferGroupId);
  });

  it('transferStock odmítne převodku při nedostatku kusů a nezmění stav', async () => {
    const { service, stockRepo, movementRepo, stockState } = createFixtures({ 1: 4, 2: 0 });

    await expect(
      service.transferStock({
        productId: 1,
        fromWarehouseId: 1,
        toWarehouseId: 2,
        quantity: 5,
      })
    ).rejects.toThrow(InsufficientStockError);

    expect(stockState[1]).toBe(4);
    expect(stockRepo.setQuantity).not.toHaveBeenCalled();
    expect(movementRepo.create).not.toHaveBeenCalled();
  });

  it('transferStock odmítne převodku na tentýž sklad', async () => {
    const { service } = createFixtures({ 1: 10 });

    await expect(
      service.transferStock({
        productId: 1,
        fromWarehouseId: 1,
        toWarehouseId: 1,
        quantity: 2,
      })
    ).rejects.toThrow(ValidationError);
  });

  it('recordInventoryAdjustment odmítne manko vedoucí do záporného stavu', async () => {
    const { service, stockRepo, movementRepo, stockState } = createFixtures({ 1: 3 });

    await expect(
      service.recordInventoryAdjustment({
        productId: 1,
        warehouseId: 1,
        adjustmentType: 'SHORTAGE',
        quantity: 4,
        note: 'Inventura garáž',
      })
    ).rejects.toThrow(InsufficientStockError);

    expect(stockState[1]).toBe(3);
    expect(stockRepo.setQuantity).not.toHaveBeenCalled();
    expect(movementRepo.create).not.toHaveBeenCalled();
  });

  it('recordInventoryAdjustment zaúčtuje přebytek i platné manko', async () => {
    const { service } = createFixtures({ 1: 5 });

    const surplus = await service.recordInventoryAdjustment({
      productId: 1,
      warehouseId: 1,
      adjustmentType: 'SURPLUS',
      quantity: 2,
      note: 'Nalezené kusy v regálu',
    });
    expect(surplus.stock.quantity).toBe(7);
    expect(surplus.movement.type).toBe('INVENTORY_SURPLUS');
    expect(surplus.movement.direction).toBe('IN');

    const shortage = await service.recordInventoryAdjustment({
      productId: 1,
      warehouseId: 1,
      adjustmentType: 'SHORTAGE',
      quantity: 3,
      note: 'Poškozené při manipulaci',
    });
    expect(shortage.stock.quantity).toBe(4);
    expect(shortage.movement.type).toBe('INVENTORY_SHORTAGE');
    expect(shortage.movement.direction).toBe('OUT');
  });
});
