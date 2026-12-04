import { Category } from '../domain/types';
import { NotFoundError } from '../domain/errors';
import { CreateCategoryInput, ICategoryRepository } from '../repositories/category.repository';

export class CategoryService {
  constructor(private readonly categoryRepo: ICategoryRepository) {}

  async listCategories(): Promise<Category[]> {
    return this.categoryRepo.findAll();
  }

  async createCategory(input: CreateCategoryInput): Promise<Category> {
    if (input.parentId !== undefined && input.parentId !== null) {
      const parent = await this.categoryRepo.findById(input.parentId);
      if (!parent) {
        throw new NotFoundError(`Nadřazená kategorie ID ${input.parentId} neexistuje.`);
      }
    }
    return this.categoryRepo.create(input);
  }
}
