import type { Channel } from '../generated/prisma/client.js';

export interface ChannelRules {
  maxVariations: number;
  maxPriceRatio: number | null;
  separateUncappedDayPasses: boolean;
}

export const CHANNEL_RULES: Record<Channel, ChannelRules> = {
  SHOPEE: { maxVariations: 50, maxPriceRatio: 7, separateUncappedDayPasses: true },
  LAZADA: { maxVariations: 60, maxPriceRatio: null, separateUncappedDayPasses: true },
  WEBSITE: { maxVariations: Infinity, maxPriceRatio: null, separateUncappedDayPasses: false },
};

export const COUNTRY_NAMES: Record<string, string> = {
  CN: 'China',
  HK: 'Hong Kong',
  MO: 'Macau',
  SG: 'Singapore',
  TH: 'Thailand',
  VN: 'Vietnam',
};
