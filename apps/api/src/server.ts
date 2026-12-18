import { createApp } from './app.js';
import { env } from './config/env.js';
import { startUsageResetScheduler } from './jobs/usageResetWorker.js';

const app = createApp();

void startUsageResetScheduler();

app.listen(env.port, () => {
  console.log(`Zentra API running on http://localhost:${env.port}`);
  console.log(`Swagger UI available at http://localhost:${env.port}/api/docs`);
});
