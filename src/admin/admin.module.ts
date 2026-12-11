import { Module } from '@nestjs/common';
import { ListingModule } from '../listing/listing.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { AdminListingController } from './admin-listing.controller.js';
import { AdminPricingController } from './admin-pricing.controller.js';

@Module({
  imports: [ListingModule, PricingModule],
  controllers: [AdminPricingController, AdminListingController],
})
export class AdminModule {}
