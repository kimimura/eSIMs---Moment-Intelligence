import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ListingService } from './listing.service.js';

@Module({
  imports: [CatalogueModule, PricingModule],
  providers: [ListingService],
  exports: [ListingService],
})
export class ListingModule {}
