import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { ProductService } from '../services/product.service';

const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const createProductSchema = z.object({
  code: z.string().trim().min(1, 'SKU kód produktu je povinný').max(64),
  name: z.string().trim().min(1, 'Název produktu je povinný').max(200),
  description: z.string().trim().nullable().optional(),
  purchasePrice: z.number().min(0, 'Nákupní cena nesmí být záporná'),
  sellingPrice: z.number().min(0, 'Prodejní cena nesmí být záporná'),
  minStockLevel: z.number().int().min(0, 'Minimální zásoba nesmí být záporná').default(0),
  isActive: z.boolean().optional(),
  categoryIds: z.array(z.number().int().positive()).optional(),
});

const updateProductSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().nullable().optional(),
    purchasePrice: z.number().min(0, 'Nákupní cena nesmí být záporná').optional(),
    sellingPrice: z.number().min(0, 'Prodejní cena nesmí být záporná').optional(),
    minStockLevel: z.number().int().min(0, 'Minimální zásoba nesmí být záporná').optional(),
    isActive: z.boolean().optional(),
    categoryIds: z.array(z.number().int().positive()).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Alespoň jedno pole k úpravě musí být zadáno.',
  });

export class ProductController {
  constructor(private readonly productService: ProductService) {}

  list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const products = await this.productService.listProducts();
      res.json(products);
    } catch (error) {
      next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = idParamSchema.parse(req.params);
      const product = await this.productService.getProductById(id);
      res.json(product);
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const payload = createProductSchema.parse(req.body);
      const created = await this.productService.createProduct(payload);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = idParamSchema.parse(req.params);
      const payload = updateProductSchema.parse(req.body);
      const updated = await this.productService.updateProduct(id, payload);
      res.json(updated);
    } catch (error) {
      next(error);
    }
  };
}
