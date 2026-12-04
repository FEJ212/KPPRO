import crypto from 'crypto';
import { PoolClient } from 'pg';
import { OrderStatus, OrderWithItems } from '../domain/types';
import {
  InsufficientStockError,
  InvalidStateTransitionError,
  NotFoundError,
  ValidationError,
} from '../domain/errors';
import { IOrderRepository } from '../repositories/order.repository';
import { ICustomerRepository } from '../repositories/customer.repository';
import { IProductRepository } from '../repositories/product.repository';
import { IWarehouseRepository } from '../repositories/warehouse.repository';
import { IStockRepository } from '../repositories/stock.repository';
import { IMovementRepository } from '../repositories/movement.repository';
import { withTransaction } from '../db/transaction';

export type TransactionRunner = <T>(work: (client: PoolClient) => Promise<T>) => Promise<T>;

export interface CreateOrderItemInput {
  productId: number;
  warehouseId: number;
  quantity: number;
}

export interface CreateOrderCommand {
  customerId: number;
  items: CreateOrderItemInput[];
  note?: string;
}

const ALLOWED_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  CONFIRMED: ['PAID', 'DISPATCHED'],
  PAID: ['DISPATCHED'],
  DISPATCHED: [],
  CANCELLED: [],
};

export class OrderService {
  constructor(
    private readonly orderRepo: IOrderRepository,
    private readonly customerRepo: ICustomerRepository,
    private readonly productRepo: IProductRepository,
    private readonly warehouseRepo: IWarehouseRepository,
    private readonly stockRepo: IStockRepository,
    private readonly movementRepo: IMovementRepository,
    private readonly runInTransaction: TransactionRunner = withTransaction
  ) {}

  async listOrders(status?: OrderStatus): Promise<OrderWithItems[]> {
    return this.orderRepo.findAllWithItems(status);
  }

  async getOrderById(id: number): Promise<OrderWithItems> {
    const order = await this.orderRepo.findByIdWithItems(id);
    if (!order) {
      throw new NotFoundError(`Objednávka ID ${id} neexistuje.`);
    }
    return order;
  }

  /**
   * Vytvoří objednávku s podporou více skladů (ADR 2), okamžitým odpisem zásob (ADR 1),
   * přísným zákazem výdeje do mínusu (ADR 3) a zafixováním historických cen.
   */
  async createOrder(command: CreateOrderCommand): Promise<OrderWithItems> {
    if (!command.items || command.items.length === 0) {
      throw new ValidationError('Objednávka musí obsahovat alespoň jednu položku.');
    }

    // Sloučení případných duplicitních dvojic (productId, warehouseId)
    const mergedMap = new Map<string, CreateOrderItemInput>();
    for (const item of command.items) {
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new ValidationError('Množství položky musí být kladné celé číslo.');
      }
      const key = `${item.productId}:${item.warehouseId}`;
      const existing = mergedMap.get(key);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        mergedMap.set(key, { ...item });
      }
    }

    // Deterministické řazení pro zamykání (brání deadlockům při souběžných objednávkách)
    const normalizedItems = Array.from(mergedMap.values()).sort(
      (a, b) => a.productId - b.productId || a.warehouseId - b.warehouseId
    );

    return this.runInTransaction(async (client) => {
      const customer = await this.customerRepo.findById(command.customerId, client);
      if (!customer) {
        throw new NotFoundError(`Zákazník ID ${command.customerId} neexistuje.`);
      }

      // 1. Ověření existence, zamčení zásob a výpočet zafixovaných cen
      const preparedLines: {
        productId: number;
        productCode: string;
        warehouseId: number;
        warehouseCode: string;
        quantity: number;
        unitPrice: number;
        currentStock: number;
      }[] = [];

      for (const item of normalizedItems) {
        const [product, warehouse] = await Promise.all([
          this.productRepo.findById(item.productId, client),
          this.warehouseRepo.findById(item.warehouseId, client),
        ]);

        if (!product) {
          throw new NotFoundError(`Produkt ID ${item.productId} neexistuje.`);
        }
        if (!product.isActive) {
          throw new ValidationError(`Produkt ${product.code} je neaktivní a nelze jej objednat.`);
        }
        if (!warehouse || !warehouse.isActive) {
          throw new NotFoundError(`Sklad ID ${item.warehouseId} neexistuje nebo je neaktivní.`);
        }

        const lockedStock = await this.stockRepo.ensureAndLock(
          item.productId,
          item.warehouseId,
          client
        );

        if (lockedStock.quantity < item.quantity) {
          throw new InsufficientStockError(
            `Nedostatek zásob produktu ${product.code} na skladu ${warehouse.code}: skladem ${lockedStock.quantity} ks, požadováno ${item.quantity} ks.`,
            {
              productId: product.id,
              productCode: product.code,
              warehouseId: warehouse.id,
              warehouseCode: warehouse.code,
              available: lockedStock.quantity,
              requested: item.quantity,
            }
          );
        }

        preparedLines.push({
          productId: product.id,
          productCode: product.code,
          warehouseId: warehouse.id,
          warehouseCode: warehouse.code,
          quantity: item.quantity,
          unitPrice: product.sellingPrice, // Neměnná historická cena v momentě prodeje
          currentStock: lockedStock.quantity,
        });
      }

      // 2. Vytvoření hlavičky objednávky
      const totalPrice =
        Math.round(
          preparedLines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0) * 100
        ) / 100;

      const orderNumber = this.generateOrderNumber();
      const order = await this.orderRepo.createOrder(
        {
          orderNumber,
          customerId: customer.id,
          status: 'CONFIRMED',
          totalPrice,
        },
        client
      );

      // 3. Zápis položek, okamžitý odpis zásob a zápis audit logu OUTGOING_ORDER
      for (const line of preparedLines) {
        await this.orderRepo.createOrderItem(
          {
            orderId: order.id,
            productId: line.productId,
            warehouseId: line.warehouseId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
          },
          client
        );

        const newQuantity = line.currentStock - line.quantity;
        const updatedStock = await this.stockRepo.setQuantity(
          line.productId,
          line.warehouseId,
          newQuantity,
          client
        );

        await this.movementRepo.create(
          {
            productId: line.productId,
            warehouseId: line.warehouseId,
            type: 'OUTGOING_ORDER',
            direction: 'OUT',
            quantity: line.quantity,
            balanceAfter: updatedStock.quantity,
            referenceOrderId: order.id,
            note: command.note?.trim() || `Okamžitý výdej pro objednávku ${order.orderNumber}`,
          },
          client
        );
      }

      const fullOrder = await this.orderRepo.findByIdWithItems(order.id, client);
      return fullOrder!;
    });
  }

  /**
   * Řízený přechod stavu objednávky (CONFIRMED -> PAID -> DISPATCHED).
   * Pro storno je nutné volat cancelOrder(), aby se bezpečně vrátily zásoby.
   */
  async updateOrderStatus(orderId: number, nextStatus: OrderStatus): Promise<OrderWithItems> {
    if (nextStatus === 'CANCELLED') {
      throw new ValidationError(
        'Pro storno objednávky použijte endpoint POST /api/orders/:id/cancel, který vrátí zásoby na sklady.'
      );
    }

    return this.runInTransaction(async (client) => {
      const order = await this.orderRepo.lockById(orderId, client);
      if (!order) {
        throw new NotFoundError(`Objednávka ID ${orderId} neexistuje.`);
      }

      const allowed = ALLOWED_STATUS_TRANSITIONS[order.status];
      if (!allowed.includes(nextStatus)) {
        throw new InvalidStateTransitionError(
          `Nelze změnit stav objednávky ${order.orderNumber} z ${order.status} na ${nextStatus}.`
        );
      }

      await this.orderRepo.updateStatus(orderId, nextStatus, client);
      const updated = await this.orderRepo.findByIdWithItems(orderId, client);
      return updated!;
    });
  }

  /**
   * Storno objednávky (ADR 5): atomicky vrátí všechny položky zpět na jejich původní sklady
   * a zapíše auditní záznamy ORDER_CANCEL_RETURN.
   */
  async cancelOrder(orderId: number, note?: string): Promise<OrderWithItems> {
    return this.runInTransaction(async (client) => {
      const order = await this.orderRepo.lockById(orderId, client);
      if (!order) {
        throw new NotFoundError(`Objednávka ID ${orderId} neexistuje.`);
      }

      if (order.status === 'CANCELLED') {
        throw new InvalidStateTransitionError(
          `Objednávka ${order.orderNumber} již byla stornována.`
        );
      }
      if (order.status === 'DISPATCHED') {
        throw new InvalidStateTransitionError(
          `Objednávku ${order.orderNumber} nelze stornovat, protože již byla vyexpedována.`
        );
      }

      const items = await this.orderRepo.findItemsByOrderId(order.id, client);
      const sortedItems = [...items].sort(
        (a, b) => a.productId - b.productId || a.warehouseId - b.warehouseId
      );

      for (const item of sortedItems) {
        const lockedStock = await this.stockRepo.ensureAndLock(
          item.productId,
          item.warehouseId,
          client
        );
        const restoredQuantity = lockedStock.quantity + item.quantity;
        const updatedStock = await this.stockRepo.setQuantity(
          item.productId,
          item.warehouseId,
          restoredQuantity,
          client
        );

        await this.movementRepo.create(
          {
            productId: item.productId,
            warehouseId: item.warehouseId,
            type: 'ORDER_CANCEL_RETURN',
            direction: 'IN',
            quantity: item.quantity,
            balanceAfter: updatedStock.quantity,
            referenceOrderId: order.id,
            note: note?.trim() || `Vrácení zásob ze stornované objednávky ${order.orderNumber}`,
          },
          client
        );
      }

      await this.orderRepo.updateStatus(order.id, 'CANCELLED', client);
      const cancelled = await this.orderRepo.findByIdWithItems(order.id, client);
      return cancelled!;
    });
  }

  private generateOrderNumber(): string {
    const year = new Date().getUTCFullYear();
    const suffix = `${Date.now().toString().slice(-5)}${crypto.randomInt(10, 99)}`;
    return `ORD-${year}-${suffix}`;
  }
}
