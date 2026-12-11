export type Channel = 'WEBSITE' | 'SHOPEE' | 'LAZADA';

export interface VariationView {
  id: number;
  data: string;
  days: string;
  externalSkuId: string | null;
  priceMyr: string;
  priceOverrideMyr: string | null;
  pendingPush: boolean;
}

export interface ListingView {
  id: number;
  channel: Channel;
  title: string;
  countryCodes: string[];
  externalId: string | null;
  variations: VariationView[];
}

export interface OrderProfit {
  orderId: number;
  channel: Channel;
  externalOrderId: string;
  createdAt: string;
  units: number;
  unitsRefunded: number;
  paidMyr: string;
  receivedMyr: string;
  receivedSource: string | null;
  esimCostMyr: string;
  buyerRefundsMyr: string;
  providerCreditsMyr: string;
  profitMyr: string;
  final: boolean;
}

export interface EsimView {
  id: number;
  unitIndex: number;
  status: 'PENDING' | 'ORDERED' | 'ISSUED' | 'DELIVERED' | 'FAILED' | 'REFUNDED';
  providerStatus: string | null;
  idempotencyKey: string;
  providerOrderNo: string | null;
  failureCode: string | null;
  iccid: string | null;
  qrCode: string | null;
  costUsd: string;
  usdToMyr: string;
}

export interface OrderDetail {
  id: number;
  channel: Channel;
  externalOrderId: string;
  buyerEmail: string | null;
  paidMyr: string;
  payoutMyr: string | null;
  payoutSource: string | null;
  createdAt: string;
  items: { id: number; productCode: string; quantity: number; unitPriceMyr: string; esims: EsimView[] }[];
  profit: OrderProfit;
}

export interface RefundView {
  id: number;
  orderId: number;
  externalRefundId: string;
  reason: string | null;
  buyerRefundMyr: string;
  createdAt: string;
  items: { id: number; esimId: number; providerCreditUsd: string | null; providerCreditedAt: string | null }[];
}

export interface ChannelReport {
  channel: Channel;
  orders: number;
  units: number;
  unitsRefunded: number;
  refundRatePct: string;
  receivedMyr: string;
  esimCostMyr: string;
  buyerRefundsMyr: string;
  providerCreditsMyr: string;
  profitMyr: string;
  marginPct: string;
  provisionalOrders: number;
}

export interface PricingSettings {
  markup: string;
  usdToMyr: string;
}
