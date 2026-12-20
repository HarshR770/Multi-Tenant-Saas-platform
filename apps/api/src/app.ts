import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import yaml from 'js-yaml';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.routes.js';
import orgRoutes from './routes/org.routes.js';
import projectRoutes from './routes/projects.routes.js';
import taskRoutes from './routes/tasks.routes.js';
import customerRoutes from './routes/customers.routes.js';
import auditRoutes from './routes/audit.routes.js';
import billingRoutes, { stripeWebhookHandler } from './routes/billing.routes.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      // Allow Swagger UI inline scripts/styles on /api/docs
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (env.allowedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked for origin: ${origin}`));
      },
      credentials: true,
    })
  );

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  // Stripe webhook requires raw body BEFORE express.json()
  app.post(
    '/api/v1/billing/webhook',
    express.raw({ type: 'application/json' }),
    stripeWebhookHandler
  );

  app.use(express.json({ limit: '1mb' }));

  // Public health check
  app.get('/api/v1/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({ status: 'ok', database: 'connected', timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'disconnected' });
    }
  });

  // OpenAPI / Swagger Documentation
  const distOpenApi = path.resolve(__dirname, 'docs/openapi.yaml');
  const srcOpenApi = path.resolve(process.cwd(), 'src/docs/openapi.yaml');
  const openApiPath = fs.existsSync(distOpenApi) ? distOpenApi : srcOpenApi;
  if (fs.existsSync(openApiPath)) {
    const spec = yaml.load(fs.readFileSync(openApiPath, 'utf8')) as Record<string, unknown>;
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));
    app.get('/api/docs.json', (_req, res) => res.json(spec));
  }

  // API v1 Routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/organization', orgRoutes);
  app.use('/api/v1/projects', projectRoutes);
  app.use('/api/v1/tasks', taskRoutes);
  app.use('/api/v1/customers', customerRoutes);
  app.use('/api/v1', auditRoutes);
  app.use('/api/v1/billing', billingRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
