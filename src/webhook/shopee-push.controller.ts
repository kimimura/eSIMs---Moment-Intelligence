import { createHmac } from 'node:crypto';
import { Body, Controller, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { safeEqual } from '../common/safe-equal.js';
import { Prisma } from '../generated/prisma/client.js';
import { OrderService } from '../order/order.service.js';
import { RefundService } from '../refund/refund.service.js';
import { ShopeeApiService } from '../shopee/shopee-api.service.js';

const ORDER_STATUS_PUSH = 3;

const pushSchema = z.looseObject({
  code: z.number().int(),
  data: z.looseObject({ ordersn: z.string(), status: z.string() }).partial(),
});

@ApiTags('webhooks')
@Controller('webhooks/shopee')
export class ShopeePushController {
  constructor(
    private readonly shopee: ShopeeApiService,
    private readonly orders: OrderService,
    private readonly refunds: RefundService,
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Shopee push: paid orders, cancellations and returns' })
  async receive(@Req() req: RawBodyRequest<Request>, @Body({ schema: pushSchema }) body: z.infer<typeof pushSchema>) {
    const key = process.env.SHOPEE_PARTNER_KEY;
    const expected = createHmac('sha256', key ?? '')
      .update(`${process.env.SHOPEE_PUSH_URL}|${req.rawBody?.toString('utf8')}`)
      .digest('hex');
    if (!key || !safeEqual(req.header('authorization'), expected)) throw new UnauthorizedException('Invalid signature');

    const { ordersn: orderSn, status } = body.data;
    if (body.code !== ORDER_STATUS_PUSH || !orderSn) return {};

    if (status === 'READY_TO_SHIP') {
      const [detail, escrowAmount] = await Promise.all([this.shopee.getOrderDetail(orderSn), this.shopee.getEscrowAmount(orderSn)]);
      await this.orders.receive({
        channel: 'SHOPEE',
        externalOrderId: orderSn,
        items: detail.item_list.map((item) => ({
          externalSkuId: String(item.model_id),
          quantity: item.model_quantity_purchased,
          unitPriceMyr: new Prisma.Decimal(item.model_discounted_price).toFixed(2),
        })),
        payoutMyr: new Prisma.Decimal(escrowAmount).toFixed(2),
        payoutSource: 'Shopee escrow_amount (v2.payment.get_escrow_detail)',
      });
    } else if (status === 'CANCELLED') {
      await this.refunds.refundCancelledOrder('SHOPEE', orderSn);
    } else if (status === 'TO_RETURN') {
      const ret = await this.shopee.getReturnDetail(orderSn);
      await this.refunds.request({
        channel: 'SHOPEE',
        externalOrderId: orderSn,
        externalRefundId: ret.return_sn,
        reason: 'Shopee return/refund',
        buyerRefundMyr: new Prisma.Decimal(ret.refund_amount).toFixed(2),
        units: { skus: ret.item.map((item) => ({ externalSkuId: String(item.model_id), quantity: item.amount })) },
      });
    }
    return {};
  }
}
