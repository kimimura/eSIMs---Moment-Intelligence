import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminKeyGuard } from '../common/admin-key.guard.js';
import { positiveDecimal } from '../common/schemas.js';
import { ListingService } from '../listing/listing.service.js';
import { PricingService } from '../pricing/pricing.service.js';

const pricingSettingsSchema = z.object({ markup: positiveDecimal(4), usdToMyr: positiveDecimal(4) });

@Controller('admin/pricing')
@UseGuards(AdminKeyGuard)
export class AdminPricingController {
  constructor(
    private readonly pricing: PricingService,
    private readonly listings: ListingService,
  ) {}

  @Get()
  get() {
    return this.pricing.getSettings();
  }

  @Put()
  async update(@Body({ schema: pricingSettingsSchema }) body: z.infer<typeof pricingSettingsSchema>) {
    const settings = await this.pricing.updateSettings(body);
    return {
      settings,
      push: {
        SHOPEE: await this.listings.pushPendingPrices('SHOPEE'),
        LAZADA: await this.listings.pushPendingPrices('LAZADA'),
      },
    };
  }
}
