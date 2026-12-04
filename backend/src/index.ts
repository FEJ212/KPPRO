import { createApp } from './app';
import { getEnv } from './config/env';
import { closePool } from './db/pool';

const env = getEnv();
const app = createApp({ frontendDir: env.FRONTEND_DIR });

const server = app.listen(env.PORT, () => {
  console.log(`[drevenka-backend] Server běží na portu ${env.PORT} (${env.NODE_ENV})`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[drevenka-backend] Přijat signál ${signal}, ukončuji server...`);
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
