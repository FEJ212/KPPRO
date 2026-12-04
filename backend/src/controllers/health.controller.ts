import { Request, Response, NextFunction } from 'express';
import { HealthService } from '../services/health.service';

/**
 * Prezentační vrstva — bez jakéhokoliv SQL, pouze HTTP obsluha a volání servisu.
 */
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  getHealth = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const health = await this.healthService.getHealth();
      const statusCode = health.status === 'ok' ? 200 : 503;
      res.status(statusCode).json(health);
    } catch (error) {
      next(error);
    }
  };
}
