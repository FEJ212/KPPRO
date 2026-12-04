import { Request, Response, NextFunction } from 'express';
import { WarehouseService } from '../services/warehouse.service';

export class WarehouseController {
  constructor(private readonly warehouseService: WarehouseService) {}

  list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const warehouses = await this.warehouseService.listWarehouses();
      res.json(warehouses);
    } catch (error) {
      next(error);
    }
  };
}
