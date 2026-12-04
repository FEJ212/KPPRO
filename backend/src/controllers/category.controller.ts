import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { CategoryService } from '../services/category.service';

const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Název kategorie je povinný').max(120),
  slug: z
    .string()
    .trim()
    .min(1, 'Slug kategorie je povinný')
    .max(120)
    .regex(/^[a-z0-9-]+$/, 'Slug může obsahovat pouze malá písmena, číslice a pomlčky'),
  parentId: z.number().int().positive().nullable().optional(),
});

export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const categories = await this.categoryService.listCategories();
      res.json(categories);
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const payload = createCategorySchema.parse(req.body);
      const created = await this.categoryService.createCategory(payload);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  };
}
