import { Module } from '@nestjs/common';
import { ListingModule } from '../listing/listing.module.js';
import { OrderModule } from '../order/order.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ProfitModule } from '../profit/profit.module.js';
import { RefundModule } from '../refund/refund.module.js';
import { AdminListingController } from './admin-listing.controller.js';
import { AdminOrderController } from './admin-order.controller.js';
import { AdminPricingController } from './admin-pricing.controller.js';
import { AdminReportController } from './admin-report.controller.js';

@Module({
  imports: [ListingModule, PricingModule, OrderModule, RefundModule, ProfitModule],
  controllers: [AdminPricingController, AdminListingController, AdminOrderController, AdminReportController],
})
export class AdminModule {}
