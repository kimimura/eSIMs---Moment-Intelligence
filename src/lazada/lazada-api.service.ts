import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { MarketplaceClient, MarketplaceSkuPrice } from '../common/marketplace-client.js';

const SKUS_PER_PRICE_UPDATE = 50;

// Stub: no credentials, so calls are logged and IDs are generated locally.
@Injectable()
export class LazadaApiService implements MarketplaceClient {
  private readonly logger = new Logger(LazadaApiService.name);

  publishListing(title: string, pricesMyr: string[]) {
    this.logger.log(`/product/create "${title}" with ${pricesMyr.length} SKUs`);
    return Promise.resolve({
      itemId: `lazada-item-${randomUUID()}`,
      skuIds: pricesMyr.map(() => `lazada-sku-${randomUUID()}`),
    });
  }

  updatePrices(itemId: string, prices: MarketplaceSkuPrice[]) {
    for (let i = 0; i < prices.length; i += SKUS_PER_PRICE_UPDATE) {
      this.logger.log(`/product/price_quantity/update item ${itemId}: ${prices.slice(i, i + SKUS_PER_PRICE_UPDATE).length} SKUs`);
    }
    return Promise.resolve();
  }
}
