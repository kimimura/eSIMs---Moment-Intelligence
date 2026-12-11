import { ConflictException, Injectable } from '@nestjs/common';
import type { Channel } from '../generated/prisma/client.js';
import { CatalogueService } from '../catalogue/catalogue.service.js';
import { PricingService } from '../pricing/pricing.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CHANNEL_RULES } from './channel-rules.js';
import { planListings } from './listing-grouping.js';

@Injectable()
export class ListingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: CatalogueService,
    private readonly pricing: PricingService,
  ) {}

  async plan(channel: Channel) {
    const [products, settings] = await Promise.all([this.catalogue.listOnSale(), this.pricing.getSettings()]);
    return planListings(
      products.map((p) => ({ ...p, priceMyr: this.pricing.defaultPriceMyr(p.netPriceUsd, settings) })),
      CHANNEL_RULES[channel],
    );
  }

  async rebuild(channel: Channel) {
    const plans = await this.plan(channel);
    await this.prisma.$transaction(async (tx) => {
      if (await tx.listing.count({ where: { channel, externalId: { not: null } } })) {
        throw new ConflictException(`${channel} listings are already published; regrouping them would orphan live items`);
      }
      await tx.listing.deleteMany({ where: { channel } });
      const listings = await tx.listing.createManyAndReturn({
        data: plans.map((plan) => ({
          channel,
          title: plan.title,
          countryCodes: plan.countryCodes,
          productType: plan.type,
          tier1Name: 'Data',
          tier2Name: 'Days',
        })),
        select: { id: true, title: true },
      });
      const listingIds = new Map(listings.map((l) => [l.title, l.id]));
      await tx.variation.createMany({
        data: plans.flatMap((plan) =>
          plan.variations.map((v) => ({
            listingId: listingIds.get(plan.title)!,
            channel,
            providerProductId: v.productId,
            tier1Value: v.data,
            tier2Value: v.days,
          })),
        ),
      });
    });
    return plans;
  }
}
