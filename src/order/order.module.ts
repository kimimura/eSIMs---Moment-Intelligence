import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module.js';
import { ListingModule } from '../listing/listing.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ProviderModule } from '../provider/provider.module.js';
import { OrderService } from './order.service.js';

@Module({
  imports: [ListingModule, PricingModule, ProviderModule, DeliveryModule],
  providers: [OrderService],
  exports: [OrderService],
})
export class OrderModule {}
