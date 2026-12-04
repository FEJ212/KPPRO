import crypto from 'crypto';
import { PoolClient } from 'pg';
import { StockMovement, WarehouseStock } from '../domain/types';
import { InsufficientStockError, NotFoundError, ValidationError } from '../domain/errors';
import { IProductRepository } from '../repositories/product.repository';
import { IWarehouseRepository } from '../repositories/warehouse.repository';
import { IStockRepository } from '../repositories/stock.repository';
import { IMovementRepository, MovementFilters } from '../repositories/movement.repository';
import { withTransaction } from '../db/transaction';

export type TransactionRunner = <T>(work: (client: PoolClient) => Promise<T>) => Promise<T>;

export interface ReceiveStockCommand {
  productId: number;
  warehouseId: number;
  quantity: number;
  note?: string;
}

export interface TransferStockCommand {
  productId: number;
  fromWarehouseId: number;
  toWarehouseId: number;
  quantity: number;
  note?: string;
}

export interface InventoryAdjustmentCommand {
  productId: number;
  warehouseId: number;
  adjustmentType: 'SURPLUS' | 'SHORTAGE';
  quantity: number;
  note: string;
}

export interface StockOperationResult {
  stock: WarehouseStock;
  movement: StockMovement;
}

export interface TransferOperationResult {
  transferGroupId: string;
  fromStock: WarehouseStock;
  toStock: WarehouseStock;
  outMovement: StockMovement;
  inMovement: StockMovement;
}

export class StockService {
  constructor(
    private readonly productRepo: IProductRepository,
    private readonly warehouseRepo: IWarehouseRepository,
    private readonly stockRepo: IStockRepository,
    private readonly movementRepo: IMovementRepository,
    private readonly runInTransaction: TransactionRunner = withTransaction
  ) {}

  async listMovements(filters: MovementFilters = {}): Promise<StockMovement[]> {
    return this.movementRepo.findAll(filters);
  }

  async receiveStock(command: ReceiveStockCommand): Promise<StockOperationResult> {
    if (!Number.isInteger(command.quantity) || command.quantity <= 0) {
      throw new ValidationError('Množství k naskladnění musí být kladné celé číslo.');
    }

    return this.runInTransaction(async (client) => {
      await this.assertProductAndWarehouseExist(command.productId, command.warehouseId, client);

      const locked = await this.stockRepo.ensureAndLock(
        command.productId,
        command.warehouseId,
        client
      );
      const newQuantity = locked.quantity + command.quantity;
      const updatedStock = await this.stockRepo.setQuantity(
        command.productId,
        command.warehouseId,
        newQuantity,
        client
      );

      const movement = await this.movementRepo.create(
        {
          productId: command.productId,
          warehouseId: command.warehouseId,
          type: 'INCOMING_RECEIPT',
          direction: 'IN',
          quantity: command.quantity,
          balanceAfter: updatedStock.quantity,
          note: command.note?.trim() || 'Příjem zboží na sklad',
        },
        client
      );

      return { stock: updatedStock, movement };
    });
  }

  async transferStock(command: TransferStockCommand): Promise<TransferOperationResult> {
    if (!Number.isInteger(command.quantity) || command.quantity <= 0) {
      throw new ValidationError('Převáděné množství musí být kladné celé číslo.');
    }
    if (command.fromWarehouseId === command.toWarehouseId) {
      throw new ValidationError('Zdrojový a cílový sklad převodky musí být rozdílné.');
    }

    return this.runInTransaction(async (client) => {
      const product = await this.productRepo.findById(command.productId, client);
      if (!product) {
        throw new NotFoundError(`Produkt ID ${command.productId} neexistuje.`);
      }

      const [fromWarehouse, toWarehouse] = await Promise.all([
        this.warehouseRepo.findById(command.fromWarehouseId, client),
        this.warehouseRepo.findById(command.toWarehouseId, client),
      ]);
      if (!fromWarehouse) {
        throw new NotFoundError(`Zdrojový sklad ID ${command.fromWarehouseId} neexistuje.`);
      }
      if (!toWarehouse) {
        throw new NotFoundError(`Cílový sklad ID ${command.toWarehouseId} neexistuje.`);
      }

      // Zamykání v deterministickém pořadí ID brání deadlocku při souběžných opačných převodkách
      const [firstWhId, secondWhId] =
        command.fromWarehouseId < command.toWarehouseId
          ? [command.fromWarehouseId, command.toWarehouseId]
          : [command.toWarehouseId, command.fromWarehouseId];

      const firstLocked = await this.stockRepo.ensureAndLock(command.productId, firstWhId, client);
      const secondLocked = await this.stockRepo.ensureAndLock(command.productId, secondWhId, client);

      const sourceLocked =
        firstLocked.warehouseId === command.fromWarehouseId ? firstLocked : secondLocked;
      const targetLocked =
        firstLocked.warehouseId === command.toWarehouseId ? firstLocked : secondLocked;

      if (sourceLocked.quantity < command.quantity) {
        throw new InsufficientStockError(
          `Nedostatečná zásoba produktu ${product.code} na skladu ${fromWarehouse.code}: k dispozici ${sourceLocked.quantity} ks, požadováno ${command.quantity} ks.`,
          {
            productId: product.id,
            warehouseId: fromWarehouse.id,
            available: sourceLocked.quantity,
            requested: command.quantity,
          }
        );
      }

      const transferGroupId = crypto.randomUUID();
      const updatedFrom = await this.stockRepo.setQuantity(
        command.productId,
        command.fromWarehouseId,
        sourceLocked.quantity - command.quantity,
        client
      );
      const updatedTo = await this.stockRepo.setQuantity(
        command.productId,
        command.toWarehouseId,
        targetLocked.quantity + command.quantity,
        client
      );

      const noteText = command.note?.trim();
      const outMovement = await this.movementRepo.create(
        {
          productId: command.productId,
          warehouseId: command.fromWarehouseId,
          type: 'TRANSFER_OUT',
          direction: 'OUT',
          quantity: command.quantity,
          balanceAfter: updatedFrom.quantity,
          transferGroupId,
          note: noteText || `Převodka do skladu ${toWarehouse.code}`,
        },
        client
      );

      const inMovement = await this.movementRepo.create(
        {
          productId: command.productId,
          warehouseId: command.toWarehouseId,
          type: 'TRANSFER_IN',
          direction: 'IN',
          quantity: command.quantity,
          balanceAfter: updatedTo.quantity,
          transferGroupId,
          note: noteText || `Příjem převodkou ze skladu ${fromWarehouse.code}`,
        },
        client
      );

      return {
        transferGroupId,
        fromStock: updatedFrom,
        toStock: updatedTo,
        outMovement,
        inMovement,
      };
    });
  }

  async recordInventoryAdjustment(
    command: InventoryAdjustmentCommand
  ): Promise<StockOperationResult> {
    if (!Number.isInteger(command.quantity) || command.quantity <= 0) {
      throw new ValidationError('Množství inventurního rozdílu musí být kladné celé číslo.');
    }

    return this.runInTransaction(async (client) => {
      const { product, warehouse } = await this.assertProductAndWarehouseExist(
        command.productId,
        command.warehouseId,
        client
      );

      const locked = await this.stockRepo.ensureAndLock(
        command.productId,
        command.warehouseId,
        client
      );

      if (command.adjustmentType === 'SHORTAGE' && locked.quantity < command.quantity) {
        throw new InsufficientStockError(
          `Nelze zaúčtovat inventurní manko ${command.quantity} ks pro ${product.code} na skladu ${warehouse.code} (aktuální stav je pouze ${locked.quantity} ks; záporný stav je zakázán).`,
          {
            productId: product.id,
            warehouseId: warehouse.id,
            available: locked.quantity,
            requested: command.quantity,
          }
        );
      }

      const newQuantity =
        command.adjustmentType === 'SURPLUS'
          ? locked.quantity + command.quantity
          : locked.quantity - command.quantity;

      const updatedStock = await this.stockRepo.setQuantity(
        command.productId,
        command.warehouseId,
        newQuantity,
        client
      );

      const movement = await this.movementRepo.create(
        {
          productId: command.productId,
          warehouseId: command.warehouseId,
          type: command.adjustmentType === 'SURPLUS' ? 'INVENTORY_SURPLUS' : 'INVENTORY_SHORTAGE',
          direction: command.adjustmentType === 'SURPLUS' ? 'IN' : 'OUT',
          quantity: command.quantity,
          balanceAfter: updatedStock.quantity,
          note: command.note.trim(),
        },
        client
      );

      return { stock: updatedStock, movement };
    });
  }

  private async assertProductAndWarehouseExist(
    productId: number,
    warehouseId: number,
    client: PoolClient
  ) {
    const [product, warehouse] = await Promise.all([
      this.productRepo.findById(productId, client),
      this.warehouseRepo.findById(warehouseId, client),
    ]);
    if (!product) {
      throw new NotFoundError(`Produkt ID ${productId} neexistuje.`);
    }
    if (!warehouse) {
      throw new NotFoundError(`Sklad ID ${warehouseId} neexistuje.`);
    }
    return { product, warehouse };
  }
}
