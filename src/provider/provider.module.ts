import { Module } from '@nestjs/common';
import { ProviderApiService } from './provider-api.service.js';

@Module({
  providers: [ProviderApiService],
  exports: [ProviderApiService],
})
export class ProviderModule {}
