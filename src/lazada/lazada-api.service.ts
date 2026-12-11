import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { MarketplaceClient, MarketplaceSkuPrice } from '../common/marketplace-client.js';

const SKUS_PER_PRICE_UPDATE = 50;

// One row per unit bought, so 3 of the same SKU arrive as 3 rows.
export interface LazadaOrderItem {
  order_item_id: number;
  sku_id: string;
  paid_price: string;
}

export interface LazadaReverseOrder {
  reverse_order_id: string;
  trade_order_id: string;
  lines: { sku_id: string; refund_amount: string }[];
}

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

  getOrderItems(orderId: string): Promise<LazadaOrderItem[]> {
    return Promise.reject(new Error(`/order/items/get ${orderId}: no sandbox, mocked in tests`));
  }

  getFinanceTransactions(orderId: string): Promise<{ amount: string; fee_name: string }[]> {
    return Promise.reject(new Error(`/finance/transaction/details/get ${orderId}: no sandbox, mocked in tests`));
  }

  getReverseOrder(reverseOrderId: string): Promise<LazadaReverseOrder> {
    return Promise.reject(new Error(`/order/reverse/return/detail/list ${reverseOrderId}: no sandbox, mocked in tests`));
  }
}
