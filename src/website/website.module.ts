import { Module } from '@nestjs/common';
import { OrderModule } from '../order/order.module.js';
import { RefundModule } from '../refund/refund.module.js';
import { WebsiteOrderController } from './website-order.controller.js';

@Module({
  imports: [OrderModule, RefundModule],
  controllers: [WebsiteOrderController],
})
export class WebsiteModule {}
