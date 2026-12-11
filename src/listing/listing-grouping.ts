import { Prisma, ProductType } from '../generated/prisma/client.js';
import { COUNTRY_NAMES, type ChannelRules } from './channel-rules.js';

// A daily allowance this large is sold as unlimited: the provider even codes 100GB/day as "Unlimited".
const UNCAPPED_DAILY_GB = 100;

export interface GroupableProduct {
  id: number;
  type: ProductType;
  countryCodes: string[];
  dataTotalGb: number | null;
  dailyHighSpeed: string | null;
  usageDays: number;
  priceMyr: Prisma.Decimal;
}

export interface PlannedVariation {
  productId: number;
  data: string;
  days: string;
  priceMyr: Prisma.Decimal;
}

export interface PlannedListing {
  title: string;
  countryCodes: string[];
  type: ProductType;
  dataOptions: string[];
  dayOptions: string[];
  variations: PlannedVariation[];
  minPriceMyr: Prisma.Decimal;
  maxPriceMyr: Prisma.Decimal;
}

const dataGb = (p: GroupableProduct) =>
  p.dataTotalGb ?? (p.dailyHighSpeed ? Number.parseInt(p.dailyHighSpeed, 10) : Infinity);

const dataLabel = (p: GroupableProduct) =>
  p.dataTotalGb !== null ? `${p.dataTotalGb}GB` : p.dailyHighSpeed ? `${p.dailyHighSpeed}/Day` : 'Unlimited';

const daysLabel = (days: number) => (days === 1 ? '1 Day' : `${days} Days`);

export function planListings(products: GroupableProduct[], rules: ChannelRules): PlannedListing[] {
  const families = new Map<string, GroupableProduct[]>();
  const sorted = [...products].sort(
    (a, b) =>
      a.countryCodes.join().localeCompare(b.countryCodes.join()) ||
      a.type.localeCompare(b.type) ||
      dataGb(a) - dataGb(b) ||
      a.usageDays - b.usageDays,
  );
  for (const p of sorted) {
    const uncapped =
      rules.separateUncappedDayPasses && p.type === ProductType.DAILY_PACK && dataGb(p) >= UNCAPPED_DAILY_GB;
    const key = `${[...p.countryCodes].sort().join('/')}|${p.type}|${uncapped}`;
    const family = families.get(key);
    if (family) family.push(p);
    else families.set(key, [p]);
  }

  const listings: PlannedListing[] = [];
  for (const family of families.values()) {
    const sizes = [...new Set(family.map(dataGb))].sort((a, b) => a - b);
    const days = [...new Set(family.map((p) => p.usageDays))].sort((a, b) => a - b);

    let best: GroupableProduct[][] | null = null;
    // Each bit of the mask marks a cut between two neighbouring data sizes.
    for (let mask = 0; mask < 2 ** (sizes.length - 1); mask++) {
      const blocks: number[][] = [[sizes[0]]];
      sizes.slice(1).forEach((size, i) => (mask & (1 << i) ? blocks.push([size]) : blocks.at(-1)!.push(size)));

      const plan: GroupableProduct[][] = [];
      for (const block of blocks) {
        // cover[i] = fewest windows covering days[0..i), each window a contiguous run of day options.
        const cover: (GroupableProduct[][] | null)[] = [[]];
        for (let end = 1; end <= days.length; end++) {
          cover[end] = null;
          for (let start = 0; start < end; start++) {
            const prev = cover[start];
            if (!prev || (cover[end] && cover[end]!.length <= prev.length + 1)) continue;
            const grid = family.filter(
              (p) => block.includes(dataGb(p)) && p.usageDays >= days[start] && p.usageDays <= days[end - 1],
            );
            const prices = grid.map((p) => p.priceMyr);
            if (grid.length > rules.maxVariations) continue;
            if (
              rules.maxPriceRatio !== null &&
              Prisma.Decimal.max(...prices).gt(Prisma.Decimal.min(...prices).mul(rules.maxPriceRatio))
            ) {
              continue;
            }
            cover[end] = [...prev, grid];
          }
        }
        if (!cover[days.length]) break;
        plan.push(...cover[days.length]!);
      }
      const coversFamily = plan.reduce((n, grid) => n + grid.length, 0) === family.length;
      if (coversFamily && (!best || plan.length < best.length)) best = plan;
    }

    for (const grid of best!) {
      grid.sort((a, b) => dataGb(a) - dataGb(b) || a.usageDays - b.usageDays);
      const dataOptions = [...new Set(grid.map(dataLabel))];
      const titleSizes = [...new Set(grid.map((p) => dataLabel(p).replace('/Day', '')))];
      const dayNumbers = [...new Set(grid.map((p) => p.usageDays))].sort((a, b) => a - b);
      const first = grid[0];
      const country = first.countryCodes.map((code) => COUNTRY_NAMES[code] ?? code).join(' & ');
      const dataPart =
        titleSizes.length <= 4 ? titleSizes.join('/') : `${titleSizes[0]}–${titleSizes.at(-1)}`;
      const dayPart =
        dayNumbers.length === 1 ? daysLabel(dayNumbers[0]) : `${dayNumbers[0]}–${daysLabel(dayNumbers.at(-1)!)}`;
      const prices = grid.map((p) => p.priceMyr);
      listings.push({
        title: `${country} ${first.type === ProductType.DAILY_PACK ? 'Day Pass' : 'Data Plan'} ${dataPart}, ${dayPart}`,
        countryCodes: first.countryCodes,
        type: first.type,
        dataOptions,
        dayOptions: dayNumbers.map(daysLabel),
        variations: grid.map((p) => ({
          productId: p.id,
          data: dataLabel(p),
          days: daysLabel(p.usageDays),
          priceMyr: p.priceMyr,
        })),
        minPriceMyr: Prisma.Decimal.min(...prices),
        maxPriceMyr: Prisma.Decimal.max(...prices),
      });
    }
  }
  return listings;
}
