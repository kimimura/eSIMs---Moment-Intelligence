import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CatalogueService } from '../src/catalogue/catalogue.service.js';
import { Channel } from '../src/generated/prisma/client.js';
import { ListingService } from '../src/listing/listing.service.js';
import { PricingService } from '../src/pricing/pricing.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

export const ADMIN = { 'x-admin-key': 'test-admin-key' };

export async function createTestApp(): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({ logger: ['error'] });
  await app.init();

  await app.get(PrismaService).$executeRawUnsafe(
    'TRUNCATE "ProviderProduct", "PricingSetting", "Listing", "Order", "ProviderWebhookEvent" RESTART IDENTITY CASCADE',
  );
  await app.get(PricingService).ensureDefaults();
  await app.get(CatalogueService).syncFromProvider();
  for (const channel of Object.values(Channel)) await app.get(ListingService).rebuild(channel);
  return app;
}
