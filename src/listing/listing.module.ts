import { Module } from '@nestjs/common';
import { CatalogueModule } from '../catalogue/catalogue.module.js';
import { LazadaModule } from '../lazada/lazada.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ShopeeModule } from '../shopee/shopee.module.js';
import { ListingService } from './listing.service.js';

@Module({
  imports: [CatalogueModule, PricingModule, ShopeeModule, LazadaModule],
  providers: [ListingService],
  exports: [ListingService],
})
export class ListingModule {}
