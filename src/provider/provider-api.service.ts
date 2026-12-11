import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import type { ProviderCreateOrderRequest, ProviderProductInfo, ProviderProductPage } from './provider.types.js';

// Stub: no sandbox exists, so products/list is served from the catalogue file in the brief.
@Injectable()
export class ProviderApiService {
  private readonly logger = new Logger(ProviderApiService.name);
  private catalogue?: ProviderProductInfo[];

  async listProducts(pageNum: number, pageSize: number): Promise<ProviderProductPage> {
    this.catalogue ??= JSON.parse(
      await readFile(join(process.cwd(), 'pack', 'provider-products.json'), 'utf8'),
    ).data.list as ProviderProductInfo[];
    return {
      total: this.catalogue.length,
      list: this.catalogue.slice((pageNum - 1) * pageSize, pageNum * pageSize),
    };
  }

  // Like the real endpoint, the same idempotencyKey always yields the same provider orderNo.
  createOrder(request: ProviderCreateOrderRequest) {
    this.logger.log(`order/create ${request.productCode} as ${request.channelOrderNo}`);
    const orderNo = `PV${createHash('sha256').update(request.idempotencyKey).digest('hex').slice(0, 20).toUpperCase()}`;
    return Promise.resolve({ orderNo });
  }
}
