import { PoolClient } from 'pg';
import { ProductWithDetails } from '../domain/types';
import { NotFoundError, ValidationError } from '../domain/errors';
import { ICategoryRepository } from '../repositories/category.repository';
import {
  CreateProductInput,
  IProductRepository,
  UpdateProductInput,
} from '../repositories/product.repository';
import { IWarehouseRepository } from '../repositories/warehouse.repository';
import { IStockRepository } from '../repositories/stock.repository';
import { withTransaction } from '../db/transaction';

export type TransactionRunner = <T>(work: (client: PoolClient) => Promise<T>) => Promise<T>;

export interface CreateProductCommand extends CreateProductInput {
  categoryIds?: number[];
}

export interface UpdateProductCommand extends UpdateProductInput {
  categoryIds?: number[];
}

export class ProductService {
  constructor(
    private readonly productRepo: IProductRepository,
    private readonly categoryRepo: ICategoryRepository,
    private readonly warehouseRepo: IWarehouseRepository,
    private readonly stockRepo: IStockRepository,
    private readonly runInTransaction: TransactionRunner = withTransaction
  ) {}

  async listProducts(): Promise<ProductWithDetails[]> {
    return this.productRepo.findAllWithDetails();
  }

  async getProductById(id: number): Promise<ProductWithDetails> {
    const product = await this.productRepo.findByIdWithDetails(id);
    if (!product) {
      throw new NotFoundError(`Produkt ID ${id} neexistuje.`);
    }
    return product;
  }

  async createProduct(command: CreateProductCommand): Promise<ProductWithDetails> {
    const categoryIds = Array.from(new Set(command.categoryIds ?? []));

    return this.runInTransaction(async (client) => {
      if (categoryIds.length > 0) {
        const existingCategories = await this.categoryRepo.findByIds(categoryIds, client);
        if (existingCategories.length !== categoryIds.length) {
          throw new ValidationError('Jedna nebo více zadaných kategorií neexistuje.');
        }
      }

      const created = await this.productRepo.create(
        {
          code: command.code.trim(),
          name: command.name.trim(),
          description: command.description ?? null,
          purchasePrice: command.purchasePrice,
          sellingPrice: command.sellingPrice,
          minStockLevel: command.minStockLevel,
          isActive: command.isActive ?? true,
        },
        client
      );

      if (categoryIds.length > 0) {
        await this.productRepo.replaceCategories(created.id, categoryIds, client);
      }

      const warehouses = await this.warehouseRepo.findAll(client);
      const activeWarehouseIds = warehouses.filter((w) => w.isActive).map((w) => w.id);
      await this.stockRepo.initializeForProduct(created.id, activeWarehouseIds, client);

      const detailed = await this.productRepo.findByIdWithDetails(created.id, client);
      return detailed!;
    });
  }

  async updateProduct(id: number, command: UpdateProductCommand): Promise<ProductWithDetails> {
    return this.runInTransaction(async (client) => {
      const existing = await this.productRepo.findById(id, client);
      if (!existing) {
        throw new NotFoundError(`Produkt ID ${id} neexistuje.`);
      }

      if (command.categoryIds !== undefined) {
        const uniqueCategoryIds = Array.from(new Set(command.categoryIds));
        if (uniqueCategoryIds.length > 0) {
          const existingCategories = await this.categoryRepo.findByIds(uniqueCategoryIds, client);
          if (existingCategories.length !== uniqueCategoryIds.length) {
            throw new ValidationError('Jedna nebo více zadaných kategorií neexistuje.');
          }
        }
        await this.productRepo.replaceCategories(id, uniqueCategoryIds, client);
      }

      await this.productRepo.update(
        id,
        {
          name: command.name?.trim(),
          description: command.description,
          purchasePrice: command.purchasePrice,
          sellingPrice: command.sellingPrice,
          minStockLevel: command.minStockLevel,
          isActive: command.isActive,
        },
        client
      );

      const detailed = await this.productRepo.findByIdWithDetails(id, client);
      return detailed!;
    });
  }
}
