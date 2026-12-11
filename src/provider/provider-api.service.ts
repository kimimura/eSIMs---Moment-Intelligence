import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { ProviderProductInfo, ProviderProductPage } from './provider.types.js';

// Stub: no sandbox exists, so products/list is served from the catalogue file in the brief.
@Injectable()
export class ProviderApiService {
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
}
