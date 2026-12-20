import dotenv from 'dotenv';

dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://flowsuite:flowsuite_dev_password@localhost:5432/flowsuite?schema=public',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  appUrl: (process.env.APP_URL || 'http://localhost:5173')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, ''),
  allowedOrigins: (process.env.APP_URL || 'http://localhost:5173')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  apiUrl: (process.env.API_URL || 'http://localhost:4000').trim().replace(/\/+$/, ''),
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || 'dev_access_secret_change_me_in_production_32chars',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || 'dev_refresh_secret_change_me_in_production_32chars',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || 'sk_test_placeholder',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || 'whsec_placeholder',
  stripePriceStarter: process.env.STRIPE_PRICE_STARTER || 'price_starter_placeholder',
  stripePriceProfessional:
    process.env.STRIPE_PRICE_PROFESSIONAL || 'price_professional_placeholder',
  stripeMockMode: process.env.STRIPE_MOCK_MODE === 'true',
};

if (
  env.nodeEnv === 'production' &&
  (env.jwtAccessSecret.includes('change_me') || env.jwtRefreshSecret.includes('change_me'))
) {
  console.warn(
    'SECURITY WARNING: Default JWT signing secrets detected in production. Set JWT_ACCESS_SECRET and JWT_REFRESH_SECRET env vars.'
  );
}
