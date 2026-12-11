import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { Channel } from '../generated/prisma/client.js';
import { CHANNEL_RULES } from '../listing/channel-rules.js';
import { ListingService } from '../listing/listing.service.js';

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
for (const channel of Object.values(Channel)) {
  const plans = await app.get(ListingService).plan(channel);
  const rules = CHANNEL_RULES[channel];
  console.log(`\n## ${channel}: ${plans.length} listings, ${plans.reduce((n, p) => n + p.variations.length, 0)} variations`);
  console.log(`Limits: ≤ ${rules.maxVariations} variations, price range ≤ ${rules.maxPriceRatio ?? '∞'}×\n`);
  console.log('| Listing | Tier 1: Data | Tier 2: Days | Variations | Price range (MYR) |');
  console.log('|---|---|---|---|---|');
  for (const p of plans) {
    const ratio = p.maxPriceMyr.div(p.minPriceMyr).toFixed(1);
    console.log(
      `| ${p.title} | ${p.dataOptions.join(', ')} | ${p.dayOptions.join(', ')} | ${p.variations.length} | ${p.minPriceMyr.toFixed(2)} – ${p.maxPriceMyr.toFixed(2)} (${ratio}×) |`,
    );
  }
}
await app.close();
