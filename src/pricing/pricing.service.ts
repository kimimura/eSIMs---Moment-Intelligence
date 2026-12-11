import { Injectable } from '@nestjs/common';
import { Prisma, type PricingSetting } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  ensureDefaults() {
    return this.prisma.pricingSetting.upsert({
      where: { id: 1 },
      create: { id: 1, markup: '1.5', usdToMyr: '4.00' },
      update: {},
    });
  }

  getSettings() {
    return this.prisma.pricingSetting.findUniqueOrThrow({ where: { id: 1 } });
  }

  updateSettings(settings: { markup: string; usdToMyr: string }) {
    return this.prisma.pricingSetting.update({ where: { id: 1 }, data: settings });
  }

  defaultPriceMyr(costUsd: Prisma.Decimal, settings: Pick<PricingSetting, 'markup' | 'usdToMyr'>) {
    return costUsd.mul(settings.markup).mul(settings.usdToMyr).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  }
}
