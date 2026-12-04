import { IHealthRepository } from '../repositories/health.repository';

export interface HealthStatus {
  status: 'ok' | 'degraded';
  service: string;
  database: 'connected' | 'disconnected';
  serverTime: string | null;
  timestamp: string;
}

/**
 * Aplikační (byznys) vrstva pro kontrolu stavu systému.
 */
export class HealthService {
  constructor(private readonly healthRepository: IHealthRepository) {}

  async getHealth(): Promise<HealthStatus> {
    const timestamp = new Date().toISOString();
    try {
      const db = await this.healthRepository.checkDatabase();
      return {
        status: 'ok',
        service: 'drevenka-backend',
        database: 'connected',
        serverTime: db.serverTime,
        timestamp,
      };
    } catch {
      return {
        status: 'degraded',
        service: 'drevenka-backend',
        database: 'disconnected',
        serverTime: null,
        timestamp,
      };
    }
  }
}
