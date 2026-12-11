import { Module } from '@nestjs/common';
import { OrderModule } from '../order/order.module.js';
import { RefundModule } from '../refund/refund.module.js';
import { ProfitService } from './profit.service.js';
import { ReportService } from './report.service.js';

@Module({
  imports: [OrderModule, RefundModule],
  providers: [ProfitService, ReportService],
  exports: [ProfitService, ReportService],
})
export class ProfitModule {}
