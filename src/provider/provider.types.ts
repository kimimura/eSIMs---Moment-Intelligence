export interface ProviderProductInfo {
  productCode: string;
  productName: string;
  productType: 'DAILY_PACK' | 'DATA_PACK';
  countryCodeList: string[];
  netPrice: number;
  usagePeriod: number;
  validityPeriod: number;
  dataLimited: 'Y' | 'N';
  dataTotal?: number;
  dataUnit?: string;
  highSpeed?: string;
  ruleDesc: string;
  activeType: string;
}

export interface ProviderProductPage {
  total: number;
  list: ProviderProductInfo[];
}

export interface ProviderCreateOrderRequest {
  productCode: string;
  channelOrderNo: string;
  idempotencyKey: string;
}

const FINAL_SUBCODES = ['4001', '4009', '4013', '5013'];

export class ProviderError extends Error {
  constructor(
    readonly code: string,
    readonly subCode = '',
  ) {
    super(`Provider error ${code}${subCode ? `/${subCode}` : ''}`);
  }

  // Everything else (timeouts, 2000, 0429, 4010 low balance, 5000/5000 still processing) is retried with the same key.
  get final() {
    return this.code === '1003' || (this.code === '5000' && FINAL_SUBCODES.includes(this.subCode));
  }
}
