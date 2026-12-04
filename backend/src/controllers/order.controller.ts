import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { OrderService } from '../services/order.service';

const orderStatusEnum = z.enum(['CONFIRMED', 'PAID', 'DISPATCHED', 'CANCELLED']);

const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const listOrdersQuerySchema = z.object({
  status: orderStatusEnum.optional(),
});

const createOrderSchema = z.object({
  customerId: z.number().int().positive(),
  note: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        warehouseId: z.number().int().positive(),
        quantity: z.number().int().positive('Množství musí být kladné celé číslo'),
      })
    )
    .min(1, 'Objednávka musí obsahovat alespoň jednu položku'),
});

const updateStatusSchema = z.object({
  status: orderStatusEnum,
});

const cancelOrderSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { status } = listOrdersQuerySchema.parse(req.query);
      const orders = await this.orderService.listOrders(status);
      res.json(orders);
    } catch (error) {
      next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = idParamSchema.parse(req.params);
      const order = await this.orderService.getOrderById(id);
      res.json(order);
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const payload = createOrderSchema.parse(req.body);
      const created = await this.orderService.createOrder(payload);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  };

  updateStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = idParamSchema.parse(req.params);
      const { status } = updateStatusSchema.parse(req.body);
      const updated = await this.orderService.updateOrderStatus(id, status);
      res.json(updated);
    } catch (error) {
      next(error);
    }
  };

  cancel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = idParamSchema.parse(req.params);
      const { note } = cancelOrderSchema.parse(req.body ?? {});
      const cancelled = await this.orderService.cancelOrder(id, note);
      res.json(cancelled);
    } catch (error) {
      next(error);
    }
  };
}
