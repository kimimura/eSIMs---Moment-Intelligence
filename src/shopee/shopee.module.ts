import { Module } from '@nestjs/common';
import { ShopeeApiService } from './shopee-api.service.js';

@Module({
  providers: [ShopeeApiService],
  exports: [ShopeeApiService],
})
export class ShopeeModule {}
