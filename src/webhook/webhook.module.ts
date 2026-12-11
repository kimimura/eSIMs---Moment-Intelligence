import { Module } from '@nestjs/common';
import { LazadaModule } from '../lazada/lazada.module.js';
import { OrderModule } from '../order/order.module.js';
import { RefundModule } from '../refund/refund.module.js';
import { ShopeeModule } from '../shopee/shopee.module.js';
import { LazadaPushController } from './lazada-push.controller.js';
import { ProviderEventService } from './provider-event.service.js';
import { ProviderWebhookController } from './provider-webhook.controller.js';
import { ShopeePushController } from './shopee-push.controller.js';

@Module({
  imports: [OrderModule, RefundModule, ShopeeModule, LazadaModule],
  providers: [ProviderEventService],
  controllers: [ProviderWebhookController, ShopeePushController, LazadaPushController],
})
export class WebhookModule {}
