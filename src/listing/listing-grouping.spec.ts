import { readFileSync } from 'node:fs';
import { Channel, Prisma, ProductType } from '../generated/prisma/client.js';
import { PricingService } from '../pricing/pricing.service.js';
import type { ProviderProductInfo } from '../provider/provider.types.js';
import { CHANNEL_RULES } from './channel-rules.js';
import { type GroupableProduct, planListings } from './listing-grouping.js';

const pricing = new PricingService(null as never);
const settings = { markup: new Prisma.Decimal('1.5'), usdToMyr: new Prisma.Decimal('4.00') };
const catalogue: ProviderProductInfo[] = JSON.parse(readFileSync('pack/provider-products.json', 'utf8')).data.list;
const products: GroupableProduct[] = catalogue.map((p, i) => ({
  id: i + 1,
  type: p.productType,
  countryCodes: p.countryCodeList,
  dataTotalGb: p.dataLimited === 'Y' ? p.dataTotal! : null,
  dailyHighSpeed: p.highSpeed ?? null,
  usageDays: p.usagePeriod,
  priceMyr: pricing.defaultPriceMyr(new Prisma.Decimal(p.netPrice), settings),
}));

describe.each(Object.values(Channel))('%s listings', (channel) => {
  const rules = CHANNEL_RULES[channel];
  const listings = planListings(products, rules);

  it('sells every product exactly once, dropping none', () => {
    const ids = listings.flatMap((l) => l.variations.map((v) => v.productId)).sort((a, b) => a - b);
    expect(ids).toEqual(products.map((p) => p.id));
  });

  it("stays within the channel's variation and price-range limits", () => {
    for (const l of listings) {
      expect(l.variations.length).toBeLessThanOrEqual(rules.maxVariations);
      if (rules.maxPriceRatio !== null) {
        expect(l.maxPriceMyr.lte(l.minPriceMyr.mul(rules.maxPriceRatio))).toBe(true);
      }
    }
  });

  it('keeps each listing to one destination and one type, as a full Data × Days grid', () => {
    for (const l of listings) {
      const members = l.variations.map((v) => products[v.productId - 1]);
      expect(new Set(members.map((p) => `${p.countryCodes.join()}|${p.type}`)).size).toBe(1);
      expect(l.variations.length).toBe(l.dataOptions.length * l.dayOptions.length);
    }
  });

  it('never mixes unlimited day passes with capped ones on marketplaces', () => {
    if (!rules.separateUncappedDayPasses) return;
    for (const l of listings.filter((l) => l.type === ProductType.DAILY_PACK)) {
      const uncapped = l.dataOptions.map((d) => d === 'Unlimited' || d === '100GB/Day');
      expect(new Set(uncapped).size).toBe(1);
    }
  });
});

it('produces the agreed listing counts per channel', () => {
  const counts = Object.fromEntries(
    Object.values(Channel).map((c) => [c, planListings(products, CHANNEL_RULES[c]).length]),
  );
  expect(counts).toEqual({ WEBSITE: 10, SHOPEE: 35, LAZADA: 16 });
});

it('re-splits to stay within Shopee limits when a provider price jumps', () => {
  const repriced = products.map((p) => (p.id === 1 ? { ...p, priceMyr: p.priceMyr.mul(5) } : p));
  const rules = CHANNEL_RULES.SHOPEE;
  for (const l of planListings(repriced, rules)) {
    expect(l.maxPriceMyr.lte(l.minPriceMyr.mul(rules.maxPriceRatio!))).toBe(true);
  }
});
