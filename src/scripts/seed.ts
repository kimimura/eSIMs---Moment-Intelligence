import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { CatalogueService } from '../catalogue/catalogue.service.js';
import { Channel } from '../generated/prisma/client.js';
import { ListingService } from '../listing/listing.service.js';
import { PricingService } from '../pricing/pricing.service.js';

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
await app.get(PricingService).ensureDefaults();
console.log(`Synced ${await app.get(CatalogueService).syncFromProvider()} provider products`);
for (const channel of Object.values(Channel)) {
  const plans = await app.get(ListingService).rebuild(channel);
  console.log(`${channel}: ${plans.length} listings, ${plans.reduce((n, p) => n + p.variations.length, 0)} variations`);
}
await app.close();
