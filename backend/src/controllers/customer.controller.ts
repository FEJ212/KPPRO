import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { CustomerService } from '../services/customer.service';

const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

const createCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Jméno zákazníka je povinné').max(200),
  email: z.string().trim().email('Neplatný e-mail').max(255),
  phone: z.string().trim().max(40).nullable().optional(),
});

/**
 * Zákazníky nelze mazat — záměrně chybí DELETE endpoint.
 */
export class CustomerController {
  constructor(private readonly customerService: CustomerService) {}

  list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const customers = await this.customerService.listCustomers();
      res.json(customers);
    } catch (error) {
      next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = idParamSchema.parse(req.params);
      const customer = await this.customerService.getCustomerById(id);
      res.json(customer);
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const payload = createCustomerSchema.parse(req.body);
      const created = await this.customerService.createCustomer(payload);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  };
}
