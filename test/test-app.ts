import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CatalogueService } from '../src/catalogue/catalogue.service.js';
import { providerSignature } from '../src/common/provider-signature.js';
import { Channel } from '../src/generated/prisma/client.js';
import { ListingService } from '../src/listing/listing.service.js';
import { PricingService } from '../src/pricing/pricing.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

export const ADMIN = { 'x-admin-key': 'test-admin-key' };
export const WEBSITE = { 'x-website-key': 'test-website-key' };

export async function createTestApp(): Promise<INestApplication<App>> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({ logger: ['error'], rawBody: true });
  await app.init();

  await app.get(PrismaService).$executeRawUnsafe(
    'TRUNCATE "ProviderProduct", "PricingSetting", "Listing", "Order", "ProviderWebhookEvent" RESTART IDENTITY CASCADE',
  );
  await app.get(PricingService).ensureDefaults();
  await app.get(CatalogueService).syncFromProvider();
  for (const channel of Object.values(Channel)) await app.get(ListingService).rebuild(channel);
  return app;
}

export async function findVariation(app: INestApplication<App>, channel: Channel, title: string, data: string, days: string) {
  const res = await request(app.getHttpServer()).get(`/admin/listings/${channel}`).set(ADMIN).expect(200);
  const listing = (res.body as { title: string; variations: { id: number; data: string; days: string; externalSkuId: string; priceMyr: string }[] }[]).find(
    (l) => l.title === title,
  )!;
  return listing.variations.find((v) => v.data === data && v.days === days)!;
}

export function providerWebhook(
  app: INestApplication<App>,
  data: Record<string, unknown>,
  code = '0000',
  timestamp = '2026-12-11T10:00:00Z',
) {
  const body = { code, msg: code === '0000' ? 'success' : 'failed', timestamp, data };
  return request(app.getHttpServer())
    .post('/webhooks/provider')
    .send({ ...body, sign: providerSignature(body, 'test-provider-secret') });
}

export function shopeePush(app: INestApplication<App>, data: Record<string, unknown>, signingKey = 'test-shopee-key') {
  const raw = JSON.stringify({ shop_id: 1, code: 3, timestamp: 1765450000, data });
  return request(app.getHttpServer())
    .post('/webhooks/shopee')
    .set('content-type', 'application/json')
    .set('authorization', createHmac('sha256', signingKey).update(`https://test.example/webhooks/shopee|${raw}`).digest('hex'))
    .send(raw);
}

export function lazadaPush(app: INestApplication<App>, messageType: number, data: Record<string, unknown>) {
  const raw = JSON.stringify({ seller_id: '1', message_type: messageType, timestamp: 1765450000, site: 'lazada_my', data });
  return request(app.getHttpServer())
    .post('/webhooks/lazada')
    .set('content-type', 'application/json')
    .set('authorization', createHmac('sha256', 'test-lazada-secret').update(`test-lazada-app${raw}`).digest('hex'))
    .send(raw);
}
