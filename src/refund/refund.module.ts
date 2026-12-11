import { Module } from '@nestjs/common';
import { ListingModule } from '../listing/listing.module.js';
import { OrderModule } from '../order/order.module.js';
import { RefundService } from './refund.service.js';

@Module({
  imports: [OrderModule, ListingModule],
  providers: [RefundService],
  exports: [RefundService],
})
export class RefundModule {}
