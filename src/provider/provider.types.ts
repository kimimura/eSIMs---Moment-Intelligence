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
