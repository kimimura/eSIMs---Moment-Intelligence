import { Module } from '@nestjs/common';
import { LazadaApiService } from './lazada-api.service.js';

@Module({
  providers: [LazadaApiService],
  exports: [LazadaApiService],
})
export class LazadaModule {}
