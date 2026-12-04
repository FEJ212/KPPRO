import { Pool, PoolClient } from 'pg';
import { Customer } from '../domain/types';

type DbExecutor = Pool | PoolClient;

interface CustomerRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  created_at: Date;
}

function mapCustomer(row: CustomerRow): Customer {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    phone: row.phone,
    createdAt: row.created_at.toISOString(),
  };
}

export interface CreateCustomerInput {
  name: string;
  email: string;
  phone?: string | null;
}

/**
 * Zákazníky je zakázáno mazat (historie reklamací a záruk) — repozitář záměrně
 * neobsahuje metodu delete().
 */
export interface ICustomerRepository {
  findAll(executor?: DbExecutor): Promise<Customer[]>;
  findById(id: number, executor?: DbExecutor): Promise<Customer | null>;
  create(input: CreateCustomerInput, executor?: DbExecutor): Promise<Customer>;
}

export class CustomerRepository implements ICustomerRepository {
  constructor(private readonly pool: Pool) {}

  async findAll(executor: DbExecutor = this.pool): Promise<Customer[]> {
    const result = await executor.query<CustomerRow>(
      `SELECT id, name, email, phone, created_at
       FROM customers
       ORDER BY created_at DESC, id DESC`
    );
    return result.rows.map(mapCustomer);
  }

  async findById(id: number, executor: DbExecutor = this.pool): Promise<Customer | null> {
    const result = await executor.query<CustomerRow>(
      `SELECT id, name, email, phone, created_at
       FROM customers
       WHERE id = $1`,
      [id]
    );
    return result.rows[0] ? mapCustomer(result.rows[0]) : null;
  }

  async create(input: CreateCustomerInput, executor: DbExecutor = this.pool): Promise<Customer> {
    const result = await executor.query<CustomerRow>(
      `INSERT INTO customers (name, email, phone)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, phone, created_at`,
      [input.name, input.email, input.phone ?? null]
    );
    return mapCustomer(result.rows[0]);
  }
}
