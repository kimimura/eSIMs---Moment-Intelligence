import { Module } from '@nestjs/common';
import { ProviderModule } from '../provider/provider.module.js';
import { CatalogueService } from './catalogue.service.js';

@Module({
  imports: [ProviderModule],
  providers: [CatalogueService],
  exports: [CatalogueService],
})
export class CatalogueModule {}
