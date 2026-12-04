import { Customer } from '../domain/types';
import { NotFoundError } from '../domain/errors';
import { CreateCustomerInput, ICustomerRepository } from '../repositories/customer.repository';

/**
 * Zákazníky nelze mazat (tvrdé pravidlo klienta kvůli reklamacím a zárukám).
 */
export class CustomerService {
  constructor(private readonly customerRepo: ICustomerRepository) {}

  async listCustomers(): Promise<Customer[]> {
    return this.customerRepo.findAll();
  }

  async getCustomerById(id: number): Promise<Customer> {
    const customer = await this.customerRepo.findById(id);
    if (!customer) {
      throw new NotFoundError(`Zákazník ID ${id} neexistuje.`);
    }
    return customer;
  }

  async createCustomer(input: CreateCustomerInput): Promise<Customer> {
    return this.customerRepo.create({
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || null,
    });
  }
}
