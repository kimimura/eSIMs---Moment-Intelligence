export interface MarketplaceSkuPrice {
  skuId: string;
  priceMyr: string;
}

export interface MarketplaceClient {
  publishListing(title: string, pricesMyr: string[]): Promise<{ itemId: string; skuIds: string[] }>;
  updatePrices(itemId: string, prices: MarketplaceSkuPrice[]): Promise<void>;
}
