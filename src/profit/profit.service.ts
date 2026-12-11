import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { OrderService } from '../order/order.service.js';
import { RefundService } from '../refund/refund.service.js';

const ZERO = new Prisma.Decimal(0);

@Injectable()
export class ProfitService {
  constructor(
    private readonly orders: OrderService,
    private readonly refunds: RefundService,
  ) {}

  async forOrders(filter: { orderId?: number; from?: Date; to?: Date; take?: number }) {
    const orders = await this.orders.listForProfit(filter);
    const refunds = await this.refunds.listForOrders(orders.map((o) => o.id));

    return orders.map((order) => {
      const esims = order.items.flatMap((item) => item.esims);
      // An eSIM costs us money once the provider accepted the order and didn't fail to issue it.
      const purchased = esims.filter((e) => e.providerOrderNo !== null && e.failureCode === null);
      const own = refunds.filter((r) => r.orderId === order.id);
      const refundItems = own.flatMap((r) => r.items);

      const receivedMyr = order.payoutMyr ?? order.paidMyr;
      const esimCostMyr = purchased.reduce((sum, e) => sum.plus(e.costUsd.mul(e.usdToMyr)), ZERO);
      const buyerRefundsMyr = own.reduce((sum, r) => sum.plus(r.buyerRefundMyr), ZERO);
      const providerCreditsMyr = refundItems.reduce((sum, item) => {
        const esim = esims.find((e) => e.id === item.esimId)!;
        return sum.plus((item.providerCreditUsd ?? ZERO).mul(esim.usdToMyr));
      }, ZERO);
      const profitMyr = receivedMyr.minus(buyerRefundsMyr).minus(esimCostMyr).plus(providerCreditsMyr);
      const awaitingProviderCredit = refundItems.filter((i) => i.providerCreditUsd === null).length;

      return {
        orderId: order.id,
        channel: order.channel,
        externalOrderId: order.externalOrderId,
        createdAt: order.createdAt,
        units: esims.length,
        unitsRefunded: refundItems.length,
        paidMyr: order.paidMyr.toFixed(2),
        receivedMyr: receivedMyr.toFixed(2),
        receivedSource: order.payoutSource,
        esimCostMyr: esimCostMyr.toFixed(2),
        buyerRefundsMyr: buyerRefundsMyr.toFixed(2),
        providerCreditsMyr: providerCreditsMyr.toFixed(2),
        profitMyr: profitMyr.toFixed(2),
        // Final once the channel payout is known and every refunded eSIM has its provider credit recorded.
        final: order.payoutMyr !== null && awaitingProviderCredit === 0,
      };
    });
  }
}
