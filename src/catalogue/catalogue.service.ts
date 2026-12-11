import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProviderApiService } from '../provider/provider-api.service.js';
import type { ProviderProductInfo } from '../provider/provider.types.js';

const PAGE_SIZE = 100;

@Injectable()
export class CatalogueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providerApi: ProviderApiService,
  ) {}

  async syncFromProvider(): Promise<number> {
    const products: ProviderProductInfo[] = [];
    for (let page = 1; ; page++) {
      const { total, list } = await this.providerApi.listProducts(page, PAGE_SIZE);
      products.push(...list);
      if (list.length === 0 || products.length >= total) break;
    }

    await this.prisma.$transaction([
      this.prisma.$executeRaw`
        INSERT INTO "ProviderProduct" ("productCode", "name", "type", "countryCodes", "netPriceUsd", "usageDays",
          "validityDays", "dataTotalGb", "dailyHighSpeed", "ruleDesc", "activeType", "onSale", "syncedAt")
        SELECT x."productCode", x."productName", x."productType"::"ProductType", x."countryCodeList", x."netPrice",
          x."usagePeriod", x."validityPeriod", CASE WHEN x."dataLimited" = 'Y' THEN x."dataTotal" END, x."highSpeed",
          x."ruleDesc", x."activeType", true, now()
        FROM jsonb_to_recordset(${JSON.stringify(products)}::jsonb) AS x("productCode" text, "productName" text,
          "productType" text, "countryCodeList" text[], "netPrice" numeric, "usagePeriod" int, "validityPeriod" int,
          "dataLimited" text, "dataTotal" int, "highSpeed" text, "ruleDesc" text, "activeType" text)
        ON CONFLICT ("productCode") DO UPDATE SET
          "name" = EXCLUDED."name", "type" = EXCLUDED."type", "countryCodes" = EXCLUDED."countryCodes",
          "netPriceUsd" = EXCLUDED."netPriceUsd", "usageDays" = EXCLUDED."usageDays",
          "validityDays" = EXCLUDED."validityDays", "dataTotalGb" = EXCLUDED."dataTotalGb",
          "dailyHighSpeed" = EXCLUDED."dailyHighSpeed", "ruleDesc" = EXCLUDED."ruleDesc",
          "activeType" = EXCLUDED."activeType", "onSale" = true, "syncedAt" = now()`,
      this.prisma.providerProduct.updateMany({
        where: { productCode: { notIn: products.map((p) => p.productCode) } },
        data: { onSale: false },
      }),
    ]);
    return products.length;
  }

  listOnSale() {
    return this.prisma.providerProduct.findMany({ where: { onSale: true } });
  }
}
