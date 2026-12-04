import { LowStockReportItem, MonthlyRevenueReport } from '../domain/types';
import { ValidationError } from '../domain/errors';
import { IReportRepository } from '../repositories/report.repository';

export class ReportService {
  constructor(private readonly reportRepo: IReportRepository) {}

  async getLowStockReport(warehouseCode = 'HK'): Promise<LowStockReportItem[]> {
    return this.reportRepo.getLowStockItems(warehouseCode.trim().toUpperCase());
  }

  async getMonthlyRevenueReport(month?: string): Promise<MonthlyRevenueReport> {
    const now = new Date();
    const targetMonth =
      month ?? `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(targetMonth);
    if (!match) {
      throw new ValidationError('Parametr month musí být ve formátu YYYY-MM (např. 2026-10).');
    }

    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1; // 0..11
    const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0));
    const end = new Date(Date.UTC(year, monthIndex + 1, 1, 0, 0, 0));

    return this.reportRepo.getMonthlyRevenueByCategory(
      start.toISOString(),
      end.toISOString(),
      targetMonth
    );
  }
}
