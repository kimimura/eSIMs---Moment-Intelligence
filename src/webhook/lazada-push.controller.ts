import { createHmac } from 'node:crypto';
import { Body, Controller, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { safeEqual } from '../common/safe-equal.js';
import { Prisma } from '../generated/prisma/client.js';
import { LazadaApiService } from '../lazada/lazada-api.service.js';
import { OrderService } from '../order/order.service.js';
import { RefundService } from '../refund/refund.service.js';

const TRADE_ORDER = 0;
const REVERSE_ORDER = 10;

const id = z.union([z.string(), z.number()]).transform(String);
const pushSchema = z.looseObject({
  message_type: z.number().int(),
  data: z.looseObject({ trade_order_id: id, order_status: z.string(), reverse_order_id: id }).partial(),
});

@ApiTags('webhooks')
@Controller('webhooks/lazada')
export class LazadaPushController {
  constructor(
    private readonly lazada: LazadaApiService,
    private readonly orders: OrderService,
    private readonly refunds: RefundService,
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Lazada push: paid orders, cancellations and reverse (refund) orders' })
  async receive(@Req() req: RawBodyRequest<Request>, @Body({ schema: pushSchema }) body: z.infer<typeof pushSchema>) {
    const secret = process.env.LAZADA_APP_SECRET;
    const expected = createHmac('sha256', secret ?? '')
      .update(`${process.env.LAZADA_APP_KEY}${req.rawBody?.toString('utf8')}`)
      .digest('hex');
    if (!secret || !safeEqual(req.header('authorization'), expected)) throw new UnauthorizedException('Invalid signature');

    const { trade_order_id: orderId, order_status: status, reverse_order_id: reverseOrderId } = body.data;

    if (body.message_type === TRADE_ORDER && orderId && status === 'pending') {
      const [rows, transactions] = await Promise.all([
        this.lazada.getOrderItems(orderId),
        this.lazada.getFinanceTransactions(orderId),
      ]);
      const items = new Map<string, { externalSkuId: string; unitPriceMyr: string; quantity: number }>();
      for (const row of rows) {
        const unitPriceMyr = new Prisma.Decimal(row.paid_price).toFixed(2);
        const item = items.get(`${row.sku_id}|${unitPriceMyr}`);
        if (item) item.quantity += 1;
        else items.set(`${row.sku_id}|${unitPriceMyr}`, { externalSkuId: row.sku_id, unitPriceMyr, quantity: 1 });
      }
      await this.orders.receive({
        channel: 'LAZADA',
        externalOrderId: orderId,
        items: [...items.values()],
        payoutMyr: transactions.reduce((sum, t) => sum.plus(t.amount), new Prisma.Decimal(0)).toFixed(2),
        payoutSource: 'Sum of Lazada finance transactions for the order (/finance/transaction/details/get)',
      });
    } else if (body.message_type === TRADE_ORDER && orderId && status === 'canceled') {
      await this.refunds.refundCancelledOrder('LAZADA', orderId);
    } else if (body.message_type === REVERSE_ORDER && reverseOrderId) {
      const reverse = await this.lazada.getReverseOrder(reverseOrderId);
      const quantities = new Map<string, number>();
      for (const line of reverse.lines) quantities.set(line.sku_id, (quantities.get(line.sku_id) ?? 0) + 1);
      await this.refunds.request({
        channel: 'LAZADA',
        externalOrderId: reverse.trade_order_id,
        externalRefundId: reverse.reverse_order_id,
        reason: 'Lazada reverse order',
        buyerRefundMyr: reverse.lines.reduce((sum, l) => sum.plus(l.refund_amount), new Prisma.Decimal(0)).toFixed(2),
        units: { skus: [...quantities].map(([externalSkuId, quantity]) => ({ externalSkuId, quantity })) },
      });
    }
    return {};
  }
}
