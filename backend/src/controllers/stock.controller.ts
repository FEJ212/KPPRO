import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { StockService } from '../services/stock.service';

const movementTypeEnum = z.enum([
  'INCOMING_RECEIPT',
  'OUTGOING_ORDER',
  'ORDER_CANCEL_RETURN',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'INVENTORY_SURPLUS',
  'INVENTORY_SHORTAGE',
]);

const listMovementsQuerySchema = z.object({
  warehouseId: z.coerce.number().int().positive().optional(),
  productId: z.coerce.number().int().positive().optional(),
  type: movementTypeEnum.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

const receiveStockSchema = z.object({
  productId: z.number().int().positive(),
  warehouseId: z.number().int().positive(),
  quantity: z.number().int().positive('Množství musí být kladné celé číslo'),
  note: z.string().trim().max(500).optional(),
});

const transferStockSchema = z.object({
  productId: z.number().int().positive(),
  fromWarehouseId: z.number().int().positive(),
  toWarehouseId: z.number().int().positive(),
  quantity: z.number().int().positive('Množství musí být kladné celé číslo'),
  note: z.string().trim().max(500).optional(),
});

const inventoryAdjustmentSchema = z.object({
  productId: z.number().int().positive(),
  warehouseId: z.number().int().positive(),
  adjustmentType: z.enum(['SURPLUS', 'SHORTAGE']),
  quantity: z.number().int().positive('Množství musí být kladné celé číslo'),
  note: z.string().trim().min(3, 'Důvod inventurního rozdílu musí být uveden').max(500),
});

export class StockController {
  constructor(private readonly stockService: StockService) {}

  listMovements = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = listMovementsQuerySchema.parse(req.query);
      const movements = await this.stockService.listMovements(filters);
      res.json(movements);
    } catch (error) {
      next(error);
    }
  };

  receive = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const payload = receiveStockSchema.parse(req.body);
      const result = await this.stockService.receiveStock(payload);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  transfer = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const payload = transferStockSchema.parse(req.body);
      const result = await this.stockService.transferStock(payload);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  inventory = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const payload = inventoryAdjustmentSchema.parse(req.body);
      const result = await this.stockService.recordInventoryAdjustment(payload);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };
}
