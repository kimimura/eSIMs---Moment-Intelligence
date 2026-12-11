import { randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { MarketplaceClient, MarketplaceSkuPrice } from '../common/marketplace-client.js';

export interface ShopeeOrderDetail {
  order_sn: string;
  item_list: { model_id: number; model_quantity_purchased: number; model_discounted_price: number }[];
}

export interface ShopeeReturnDetail {
  return_sn: string;
  refund_amount: number;
  item: { model_id: number; amount: number }[];
}

// Stub: no credentials, so calls are logged and IDs are generated locally.
@Injectable()
export class ShopeeApiService implements MarketplaceClient {
  private readonly logger = new Logger(ShopeeApiService.name);

  publishListing(title: string, pricesMyr: string[]) {
    this.logger.log(`v2.product.add_item "${title}" with ${pricesMyr.length} models`);
    return Promise.resolve({
      itemId: String(randomInt(1e9, 2 ** 47)),
      skuIds: pricesMyr.map(() => String(randomInt(1e9, 2 ** 47))),
    });
  }

  updatePrices(itemId: string, prices: MarketplaceSkuPrice[]) {
    this.logger.log(`v2.product.update_price item ${itemId}: ${prices.length} models`);
    return Promise.resolve();
  }

  getOrderDetail(orderSn: string): Promise<ShopeeOrderDetail> {
    return Promise.reject(new Error(`v2.order.get_order_detail ${orderSn}: no sandbox, mocked in tests`));
  }

  getEscrowAmount(orderSn: string): Promise<number> {
    return Promise.reject(new Error(`v2.payment.get_escrow_detail ${orderSn}: no sandbox, mocked in tests`));
  }

  getReturnDetail(orderSn: string): Promise<ShopeeReturnDetail> {
    return Promise.reject(new Error(`v2.returns.get_return_detail for ${orderSn}: no sandbox, mocked in tests`));
  }
}
