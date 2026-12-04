import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { ReportService } from '../services/report.service';

const lowStockQuerySchema = z.object({
  warehouse: z.string().trim().min(1).max(32).optional(),
});

const monthlyRevenueQuerySchema = z.object({
  month: z.string().trim().optional(),
});

export class ReportController {
  constructor(private readonly reportService: ReportService) {}

  lowStock = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { warehouse } = lowStockQuerySchema.parse(req.query);
      const items = await this.reportService.getLowStockReport(warehouse);
      res.json(items);
    } catch (error) {
      next(error);
    }
  };

  monthlyRevenue = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { month } = monthlyRevenueQuerySchema.parse(req.query);
      const report = await this.reportService.getMonthlyRevenueReport(month);
      res.json(report);
    } catch (error) {
      next(error);
    }
  };
}
