import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';

import { z } from 'zod';
import { AdminKeyGuard } from '../common/api-key.guard.js';
import { decimalString } from '../common/schemas.js';
import { ListingService } from '../listing/listing.service.js';
import { PricingService } from '../pricing/pricing.service.js';

const pricingSettingsSchema = z.object({ markup: decimalString(4), usdToMyr: decimalString(4) });

@ApiTags('admin: pricing')
@ApiSecurity('admin')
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
