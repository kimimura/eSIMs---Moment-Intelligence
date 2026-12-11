import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';

import { z } from 'zod';
import { AdminKeyGuard } from '../common/api-key.guard.js';
import { decimalString } from '../common/schemas.js';
import { OrderService } from '../order/order.service.js';
import { ProfitService } from '../profit/profit.service.js';
import { RefundService } from '../refund/refund.service.js';

const refundListQuery = z.object({ awaitingProviderCredit: z.enum(['true', 'false']).optional() });
const providerCreditSchema = z.object({ creditUsd: decimalString(2, { allowZero: true }) });

@ApiTags('admin: orders & refunds')
@ApiSecurity('admin')
@Controller('admin')
@UseGuards(AdminKeyGuard)
export class AdminOrderController {
  constructor(
    private readonly orders: OrderService,
    private readonly refunds: RefundService,
    private readonly profit: ProfitService,
  ) {}

  @Get('orders')
  @ApiOperation({ summary: 'Latest 100 orders with their profit' })
  list() {
    return this.profit.forOrders({ take: 100 });
  }

  @Get('orders/:id')
  async get(@Param('id', ParseIntPipe) id: number) {
    const order = await this.orders.get(id);
    return { ...order, profit: (await this.profit.forOrders({ orderId: id }))[0] };
  }

  @Post('orders/retry')
  @ApiOperation({ summary: 'Retry provider purchases still pending and deliveries that failed (same idempotency keys)' })
  async retry() {
    return { purchases: await this.orders.purchasePending(), deliveries: await this.orders.deliverIssued() };
  }

  @Post('esims/:id/rebuy')
  @ApiOperation({ summary: 'Buy a FAILED eSIM again, with a new idempotency key' })
  rebuy(@Param('id', ParseIntPipe) id: number) {
    return this.orders.rebuy(id);
  }

  @Get('refunds')
  refundList(@Query({ schema: refundListQuery }) query: z.infer<typeof refundListQuery>) {
    return this.refunds.list({ awaitingProviderCredit: query.awaitingProviderCredit === 'true' });
  }

  @Put('refund-items/:id/provider-credit')
  @ApiOperation({ summary: 'Record what the provider credited back for a refunded eSIM (can be 0)' })
  recordProviderCredit(
    @Param('id', ParseIntPipe) id: number,
    @Body({ schema: providerCreditSchema }) body: z.infer<typeof providerCreditSchema>,
  ) {
    return this.refunds.recordProviderCredit(id, body.creditUsd);
  }
}
