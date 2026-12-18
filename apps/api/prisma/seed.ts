import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export const DEFAULT_PLANS = [
  {
    code: 'FREE',
    name: 'Free',
    priceInrMonthly: 0,
    seatLimit: 3,
    projectLimit: 2,
    apiRequestLimit: 1000,
    entitlements: ['CORE_WORKSPACE'],
    stripePriceId: null,
  },
  {
    code: 'STARTER',
    name: 'Starter',
    priceInrMonthly: 499,
    seatLimit: 10,
    projectLimit: 20,
    apiRequestLimit: 10000,
    entitlements: ['CORE_WORKSPACE', 'PRIORITY_SUPPORT'],
    stripePriceId: process.env.STRIPE_PRICE_STARTER || 'price_starter_placeholder',
  },
  {
    code: 'PROFESSIONAL',
    name: 'Professional',
    priceInrMonthly: 999,
    seatLimit: 50,
    projectLimit: null, // Unlimited projects
    apiRequestLimit: 100000,
    entitlements: ['CORE_WORKSPACE', 'PRIORITY_SUPPORT', 'ADVANCED_ANALYTICS'],
    stripePriceId: process.env.STRIPE_PRICE_PROFESSIONAL || 'price_professional_placeholder',
  },
];

async function main() {
  for (const plan of DEFAULT_PLANS) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        priceInrMonthly: plan.priceInrMonthly,
        seatLimit: plan.seatLimit,
        projectLimit: plan.projectLimit,
        apiRequestLimit: plan.apiRequestLimit,
        entitlements: plan.entitlements,
        stripePriceId: plan.stripePriceId,
      },
      create: plan,
    });
  }
  console.log('Seeded subscription plans: FREE, STARTER, PROFESSIONAL');
}

main()
  .catch((err) => {
    console.error('Error seeding database:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
