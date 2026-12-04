import { Pool, PoolClient } from 'pg';
import { Category } from '../domain/types';

type DbExecutor = Pool | PoolClient;

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  parent_id: string | null;
  created_at: Date;
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: Number(row.id),
    name: row.name,
    slug: row.slug,
    parentId: row.parent_id ? Number(row.parent_id) : null,
    createdAt: row.created_at.toISOString(),
  };
}

export interface CreateCategoryInput {
  name: string;
  slug: string;
  parentId?: number | null;
}

export interface ICategoryRepository {
  findAll(executor?: DbExecutor): Promise<Category[]>;
  findById(id: number, executor?: DbExecutor): Promise<Category | null>;
  findByIds(ids: number[], executor?: DbExecutor): Promise<Category[]>;
  create(input: CreateCategoryInput, executor?: DbExecutor): Promise<Category>;
}

export class CategoryRepository implements ICategoryRepository {
  constructor(private readonly pool: Pool) {}

  async findAll(executor: DbExecutor = this.pool): Promise<Category[]> {
    const result = await executor.query<CategoryRow>(
      `SELECT id, name, slug, parent_id, created_at
       FROM categories
       ORDER BY name ASC`
    );
    return result.rows.map(mapCategory);
  }

  async findById(id: number, executor: DbExecutor = this.pool): Promise<Category | null> {
    const result = await executor.query<CategoryRow>(
      `SELECT id, name, slug, parent_id, created_at
       FROM categories
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] ? mapCategory(result.rows[0]) : null;
  }

  async findByIds(ids: number[], executor: DbExecutor = this.pool): Promise<Category[]> {
    if (ids.length === 0) return [];
    const result = await executor.query<CategoryRow>(
      `SELECT id, name, slug, parent_id, created_at
       FROM categories
       WHERE id = ANY($1::bigint[])
       ORDER BY id ASC`,
      [ids]
    );
    return result.rows.map(mapCategory);
  }

  async create(input: CreateCategoryInput, executor: DbExecutor = this.pool): Promise<Category> {
    const result = await executor.query<CategoryRow>(
      `INSERT INTO categories (name, slug, parent_id)
       VALUES ($1, $2, $3)
       RETURNING id, name, slug, parent_id, created_at`,
      [input.name, input.slug, input.parentId ?? null]
    );
    return mapCategory(result.rows[0]);
  }
}
