import { BadRequestException, Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';

import { z } from 'zod';
import { WebsiteKeyGuard } from '../common/api-key.guard.js';
import { decimalString } from '../common/schemas.js';
import { Prisma } from '../generated/prisma/client.js';
import { OrderService } from '../order/order.service.js';
import { RefundService } from '../refund/refund.service.js';

const externalId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'letters, digits, - or _, up to 64 characters');
const placeOrderSchema = z.object({
  orderId: externalId,
  buyerEmail: z.email(),
  items: z
    .array(z.object({ variationId: z.number().int().positive(), quantity: z.number().int().min(1).max(10) }))
    .min(1),
  paidMyr: decimalString(2),
  gatewayFeeMyr: decimalString(2, { allowZero: true }),
});
const refundSchema = z.object({
  refundId: externalId,
  esimIds: z.array(z.number().int().positive()).min(1),
  amountMyr: decimalString(2, { allowZero: true }),
  reason: z.string().max(500).optional(),
});

@ApiTags('website')
@ApiSecurity('website')
@Controller('website/orders')
@UseGuards(WebsiteKeyGuard)
export class WebsiteOrderController {
  constructor(
    private readonly orders: OrderService,
    private readonly refunds: RefundService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Place a paid website order; repeating the same orderId never buys twice' })
  place(@Body({ schema: placeOrderSchema }) body: z.infer<typeof placeOrderSchema>) {
    const payoutMyr = new Prisma.Decimal(body.paidMyr).minus(body.gatewayFeeMyr);
    if (payoutMyr.isNegative()) throw new BadRequestException('gatewayFeeMyr is larger than paidMyr');
    return this.orders.receive({
      channel: 'WEBSITE',
      externalOrderId: body.orderId,
      buyerEmail: body.buyerEmail,
      items: body.items,
      paidMyr: body.paidMyr,
      payoutMyr: payoutMyr.toFixed(2),
      payoutSource: 'Payment gateway: amount charged minus gateway fee',
    });
  }

  @Get(':orderId')
  @ApiOperation({ summary: "The buyer's view: QR codes of issued eSIMs only, never of refunded ones" })
  view(@Param('orderId', { schema: externalId }) orderId: string) {
    return this.orders.buyerView('WEBSITE', orderId);
  }

  @Post(':orderId/refunds')
  @ApiOperation({ summary: 'Refund some eSIMs of a website order; repeating the same refundId is a no-op' })
  refund(
    @Param('orderId', { schema: externalId }) orderId: string,
    @Body({ schema: refundSchema }) body: z.infer<typeof refundSchema>,
  ) {
    return this.refunds.request({
      channel: 'WEBSITE',
      externalOrderId: orderId,
      externalRefundId: body.refundId,
      reason: body.reason,
      buyerRefundMyr: body.amountMyr,
      units: { esimIds: body.esimIds },
    });
  }
}
