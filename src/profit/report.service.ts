import { Injectable } from '@nestjs/common';
import { Channel, Prisma } from '../generated/prisma/client.js';
import { ProfitService } from './profit.service.js';

const MONEY = ['receivedMyr', 'esimCostMyr', 'buyerRefundsMyr', 'providerCreditsMyr', 'profitMyr'] as const;

@Injectable()
export class ReportService {
  constructor(private readonly profit: ProfitService) {}

  async profitByChannel(from?: Date, to?: Date) {
    const orders = await this.profit.forOrders({ from, to });
    return Object.values(Channel).map((channel) => {
      const own = orders.filter((o) => o.channel === channel);
      const money = Object.fromEntries(MONEY.map((field) => [field, new Prisma.Decimal(0)])) as Record<
        (typeof MONEY)[number],
        Prisma.Decimal
      >;
      let units = 0;
      let unitsRefunded = 0;
      for (const order of own) {
        for (const field of MONEY) money[field] = money[field].plus(order[field]);
        units += order.units;
        unitsRefunded += order.unitsRefunded;
      }
      return {
        channel,
        orders: own.length,
        units,
        unitsRefunded,
        refundRatePct: units ? ((unitsRefunded / units) * 100).toFixed(1) : '0.0',
        ...Object.fromEntries(MONEY.map((field) => [field, money[field].toFixed(2)])),
        marginPct: money.receivedMyr.isZero() ? '0.0' : money.profitMyr.div(money.receivedMyr).mul(100).toFixed(1),
        provisionalOrders: own.filter((o) => !o.final).length,
      };
    });
  }
}
