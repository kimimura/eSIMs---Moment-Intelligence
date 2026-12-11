import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { AdminKeyGuard } from '../common/api-key.guard.js';
import { ReportService } from '../profit/report.service.js';

const rangeQuery = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });

@ApiTags('admin: reports')
@ApiSecurity('admin')
@Controller('admin/reports')
@UseGuards(AdminKeyGuard)
export class AdminReportController {
  constructor(private readonly reports: ReportService) {}

  @Get('profit-by-channel')
  @ApiOperation({ summary: 'Profit, margin and refund rate per channel; from inclusive, to exclusive (YYYY-MM-DD, UTC)' })
  profitByChannel(@Query({ schema: rangeQuery }) query: z.infer<typeof rangeQuery>) {
    return this.reports.profitByChannel(
      query.from ? new Date(query.from) : undefined,
      query.to ? new Date(query.to) : undefined,
    );
  }
}
