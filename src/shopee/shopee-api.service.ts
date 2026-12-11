import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { MarketplaceClient, MarketplaceSkuPrice } from '../common/marketplace-client.js';

// Stub: no credentials, so calls are logged and IDs are generated locally.
@Injectable()
export class ShopeeApiService implements MarketplaceClient {
  private readonly logger = new Logger(ShopeeApiService.name);

  publishListing(title: string, pricesMyr: string[]) {
    this.logger.log(`v2.product.add_item "${title}" with ${pricesMyr.length} models`);
    return Promise.resolve({
      itemId: `shopee-item-${randomUUID()}`,
      skuIds: pricesMyr.map(() => `shopee-model-${randomUUID()}`),
    });
  }

  updatePrices(itemId: string, prices: MarketplaceSkuPrice[]) {
    this.logger.log(`v2.product.update_price item ${itemId}: ${prices.length} models`);
    return Promise.resolve();
  }
}
