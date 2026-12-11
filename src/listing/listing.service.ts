import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CatalogueService } from '../catalogue/catalogue.service.js';
import type { MarketplaceClient } from '../common/marketplace-client.js';
import { type Channel, Prisma } from '../generated/prisma/client.js';
import { LazadaApiService } from '../lazada/lazada-api.service.js';
import { PricingService } from '../pricing/pricing.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ShopeeApiService } from '../shopee/shopee-api.service.js';
import { CHANNEL_RULES } from './channel-rules.js';
import { planListings } from './listing-grouping.js';

export type MarketplaceChannel = Exclude<Channel, 'WEBSITE'>;

@Injectable()
export class ListingService {
  private readonly logger = new Logger(ListingService.name);
  private readonly marketplaces: Record<MarketplaceChannel, MarketplaceClient>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogue: CatalogueService,
    private readonly pricing: PricingService,
    shopee: ShopeeApiService,
    lazada: LazadaApiService,
  ) {
    this.marketplaces = { SHOPEE: shopee, LAZADA: lazada };
  }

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

  async list(channel: Channel) {
    const [listings, variations] = await Promise.all([
      this.prisma.listing.findMany({ where: { channel }, orderBy: { id: 'asc' } }),
      this.pricedVariations({ channel }),
    ]);
    return listings.map((listing) => ({
      ...listing,
      variations: variations
        .filter((v) => v.listingId === listing.id)
        .map((v) => ({
          id: v.id,
          data: v.tier1Value,
          days: v.tier2Value,
          externalSkuId: v.externalSkuId,
          priceMyr: v.priceMyr.toFixed(2),
          priceOverrideMyr: v.priceOverrideMyr?.toFixed(2) ?? null,
          pendingPush: v.externalSkuId !== null && !v.syncedPriceMyr?.equals(v.priceMyr),
        })),
    }));
  }

  async publish(channel: MarketplaceChannel) {
    const listings = await this.prisma.listing.findMany({
      where: { channel, externalId: null },
      select: { id: true, title: true },
    });
    const variations = await this.pricedVariations({ listingId: { in: listings.map((l) => l.id) } });

    const listingIds: { id: number; externalId: string }[] = [];
    const skus: { id: number; externalSkuId: string; syncedPriceMyr: string }[] = [];
    for (const listing of listings) {
      const own = variations.filter((v) => v.listingId === listing.id);
      const { itemId, skuIds } = await this.marketplaces[channel].publishListing(
        listing.title,
        own.map((v) => v.priceMyr.toFixed(2)),
      );
      listingIds.push({ id: listing.id, externalId: itemId });
      own.forEach((v, i) => skus.push({ id: v.id, externalSkuId: skuIds[i], syncedPriceMyr: v.priceMyr.toFixed(2) }));
    }

    await this.prisma.$transaction([
      this.prisma.$executeRaw`
        UPDATE "Listing" l SET "externalId" = x."externalId"
        FROM jsonb_to_recordset(${JSON.stringify(listingIds)}::jsonb) AS x(id int, "externalId" text)
        WHERE l.id = x.id`,
      this.prisma.$executeRaw`
        UPDATE "Variation" v SET "externalSkuId" = x."externalSkuId", "syncedPriceMyr" = x."syncedPriceMyr"
        FROM jsonb_to_recordset(${JSON.stringify(skus)}::jsonb) AS x(id int, "externalSkuId" text, "syncedPriceMyr" numeric)
        WHERE v.id = x.id`,
    ]);
    return { published: listings.length };
  }

  async setPriceOverride(variationId: number, priceOverrideMyr: string | null) {
    const variation = await this.prisma.variation.findUnique({
      where: { id: variationId },
      select: { listingId: true, channel: true },
    });
    if (!variation) throw new NotFoundException(`Variation ${variationId} not found`);

    const maxRatio = CHANNEL_RULES[variation.channel].maxPriceRatio;
    if (maxRatio !== null) {
      const prices = (await this.pricedVariations({ listingId: variation.listingId })).map((v) =>
        v.id !== variationId ? v.priceMyr : priceOverrideMyr ? new Prisma.Decimal(priceOverrideMyr) : v.defaultPriceMyr,
      );
      const ratio = Prisma.Decimal.max(...prices).div(Prisma.Decimal.min(...prices));
      if (ratio.gt(maxRatio)) {
        throw new BadRequestException(
          `This price would make the listing's price range ${ratio.toFixed(1)}×; ${variation.channel} allows at most ${maxRatio}×`,
        );
      }
    }

    await this.prisma.variation.update({ where: { id: variationId }, data: { priceOverrideMyr } });
    return variation.channel;
  }

  async pushPendingPrices(channel: MarketplaceChannel) {
    const pending = (await this.pricedVariations({ channel, externalSkuId: { not: null } })).filter(
      (v) => !v.syncedPriceMyr?.equals(v.priceMyr),
    );
    const byItem = new Map<string, typeof pending>();
    for (const v of pending) {
      const group = byItem.get(v.listing.externalId!);
      if (group) group.push(v);
      else byItem.set(v.listing.externalId!, [v]);
    }

    const pushed: { id: number; priceMyr: string }[] = [];
    const failedItemIds: string[] = [];
    for (const [itemId, variations] of byItem) {
      try {
        await this.marketplaces[channel].updatePrices(
          itemId,
          variations.map((v) => ({ skuId: v.externalSkuId!, priceMyr: v.priceMyr.toFixed(2) })),
        );
        pushed.push(...variations.map((v) => ({ id: v.id, priceMyr: v.priceMyr.toFixed(2) })));
      } catch (error) {
        this.logger.warn(`${channel} price push failed for item ${itemId}, will retry: ${String(error)}`);
        failedItemIds.push(itemId);
      }
    }

    if (pushed.length > 0) {
      await this.prisma.$executeRaw`
        UPDATE "Variation" v SET "syncedPriceMyr" = x."priceMyr"
        FROM jsonb_to_recordset(${JSON.stringify(pushed)}::jsonb) AS x(id int, "priceMyr" numeric)
        WHERE v.id = x.id`;
    }
    return { pushedVariations: pushed.length, failedItemIds };
  }

  async findForOrder(channel: Channel, refs: { variationId?: number; externalSkuId?: string }[]) {
    const variations = await this.pricedVariations({
      channel,
      OR: [
        { id: { in: refs.flatMap((r) => r.variationId ?? []) } },
        { externalSkuId: { in: refs.flatMap((r) => r.externalSkuId ?? []) } },
      ],
    });
    return variations.map((v) => ({
      id: v.id,
      externalSkuId: v.externalSkuId,
      providerProductId: v.providerProductId,
      productCode: v.providerProduct.productCode,
      costUsd: v.providerProduct.netPriceUsd,
      priceMyr: v.priceMyr,
    }));
  }

  private async pricedVariations(where: Prisma.VariationWhereInput) {
    const [variations, settings] = await Promise.all([
      this.prisma.variation.findMany({
        where,
        include: { providerProduct: { select: { netPriceUsd: true, productCode: true } }, listing: { select: { externalId: true } } },
        orderBy: { id: 'asc' },
      }),
      this.pricing.getSettings(),
    ]);
    return variations.map((v) => {
      const defaultPriceMyr = this.pricing.defaultPriceMyr(v.providerProduct.netPriceUsd, settings);
      return { ...v, defaultPriceMyr, priceMyr: v.priceOverrideMyr ?? defaultPriceMyr };
    });
  }
}
