import { Warehouse } from '../domain/types';
import { IWarehouseRepository } from '../repositories/warehouse.repository';

export class WarehouseService {
  constructor(private readonly warehouseRepo: IWarehouseRepository) {}

  async listWarehouses(): Promise<Warehouse[]> {
    return this.warehouseRepo.findAll();
  }
}
