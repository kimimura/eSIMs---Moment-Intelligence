import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type Channel, Prisma } from '../generated/prisma/client.js';
import { ListingService } from '../listing/listing.service.js';
import { OrderService } from '../order/order.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface RefundRequest {
  channel: Channel;
  externalOrderId: string;
  externalRefundId: string;
  reason?: string;
  // Defaults to whatever the buyer paid that hasn't been refunded yet.
  buyerRefundMyr?: string;
  units: 'ALL' | { esimIds: number[] } | { skus: { externalSkuId: string; quantity: number }[] };
}

const NOT_ACTIVATED = [null, 'NOTACTIVE'];

@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrderService,
    private readonly listings: ListingService,
  ) {}

  async request(input: RefundRequest) {
    const order = await this.orders.getForRefund(input.channel, input.externalOrderId);
    const existing = await this.findByExternalId(order.id, input.externalRefundId);
    if (existing) return { duplicate: true, refund: existing };

    const open = order.esims.filter((e) => e.status !== 'REFUNDED');
    let esimIds: number[];
    if (input.units === 'ALL') {
      esimIds = open.map((e) => e.id);
    } else if ('esimIds' in input.units) {
      const notOpen = input.units.esimIds.filter((id) => !open.some((e) => e.id === id));
      if (notOpen.length > 0) throw new BadRequestException(`eSIM ${notOpen.join(', ')} can't be refunded on this order`);
      esimIds = [...new Set(input.units.esimIds)];
    } else {
      const variations = await this.listings.findForOrder(input.channel, input.units.skus);
      esimIds = input.units.skus.flatMap((sku) => {
        const variationId = variations.find((v) => v.externalSkuId === sku.externalSkuId)?.id;
        // Refund eSIMs the buyer hasn't activated first: the provider is more likely to credit those back.
        const candidates = open
          .filter((e) => e.variationId === variationId)
          .sort((a, b) => Number(!NOT_ACTIVATED.includes(a.providerStatus)) - Number(!NOT_ACTIVATED.includes(b.providerStatus)) || b.id - a.id);
        if (candidates.length < sku.quantity) {
          throw new BadRequestException(`Only ${candidates.length} unit(s) of SKU ${sku.externalSkuId} are left to refund`);
        }
        return candidates.slice(0, sku.quantity).map((e) => e.id);
      });
    }
    if (esimIds.length === 0) throw new BadRequestException('Nothing is left to refund on this order');

    const refunded = await this.prisma.refund.aggregate({ where: { orderId: order.id }, _sum: { buyerRefundMyr: true } });
    const refundedSoFar = refunded._sum.buyerRefundMyr ?? new Prisma.Decimal(0);
    const buyerRefundMyr = new Prisma.Decimal(input.buyerRefundMyr ?? order.paidMyr.minus(refundedSoFar));
    if (refundedSoFar.plus(buyerRefundMyr).gt(order.paidMyr)) {
      throw new BadRequestException(
        `Refunding ${buyerRefundMyr.toFixed(2)} would exceed the ${order.paidMyr.toFixed(2)} paid (${refundedSoFar.toFixed(2)} already refunded)`,
      );
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.refund.create({
          data: {
            orderId: order.id,
            externalRefundId: input.externalRefundId,
            reason: input.reason,
            buyerRefundMyr,
            items: { create: esimIds.map((esimId) => ({ esimId })) },
          },
        });
        const marked = await this.orders.markRefunded(esimIds, tx);
        if (marked.count !== esimIds.length) throw new ConflictException('One of these eSIMs was just refunded by another request');
      });
      return { duplicate: false, refund: (await this.findByExternalId(order.id, input.externalRefundId))! };
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      const raced = await this.findByExternalId(order.id, input.externalRefundId);
      if (raced) return { duplicate: true, refund: raced };
      throw new ConflictException('One of these eSIMs is already refunded');
    }
  }

  async refundCancelledOrder(channel: Channel, externalOrderId: string) {
    try {
      return await this.request({
        channel,
        externalOrderId,
        externalRefundId: `cancel-${externalOrderId}`,
        reason: `Cancelled on ${channel}`,
        units: 'ALL',
      });
    } catch (error) {
      // Cancelled before payment (we never got it) or already fully refunded: retrying would not change anything.
      if (!(error instanceof NotFoundException || error instanceof BadRequestException)) throw error;
      this.logger.warn(`Ignored ${channel} cancellation of ${externalOrderId}: ${error.message}`);
      return null;
    }
  }

  async recordProviderCredit(refundItemId: number, creditUsd: string) {
    const item = await this.prisma.refundItem.findUnique({ where: { id: refundItemId }, select: { esimId: true } });
    if (!item) throw new NotFoundException(`Refund item ${refundItemId} not found`);
    const esim = await this.orders.getEsimCost(item.esimId);
    if (!esim.providerOrderNo || esim.failureCode) {
      throw new BadRequestException('This eSIM was never bought from the provider, so there is nothing to credit');
    }
    if (esim.costUsd.lt(creditUsd)) {
      throw new BadRequestException(`The credit can't be more than the ${esim.costUsd.toFixed(2)} USD the eSIM cost`);
    }
    await this.prisma.refundItem.update({
      where: { id: refundItemId },
      data: { providerCreditUsd: creditUsd, providerCreditedAt: new Date() },
    });
    return { id: refundItemId, esimId: item.esimId, providerCreditUsd: new Prisma.Decimal(creditUsd).toFixed(2) };
  }

  async list(filter: { awaitingProviderCredit?: boolean }) {
    const refunds = await this.prisma.refund.findMany({
      where: filter.awaitingProviderCredit ? { items: { some: { providerCreditUsd: null } } } : {},
      include: { items: { orderBy: { id: 'asc' } } },
      orderBy: { id: 'desc' },
    });
    return refunds.map((refund) => this.view(refund));
  }

  listForOrders(orderIds: number[]) {
    return this.prisma.refund.findMany({ where: { orderId: { in: orderIds } }, include: { items: true } });
  }

  private async findByExternalId(orderId: number, externalRefundId: string) {
    const refund = await this.prisma.refund.findUnique({
      where: { orderId_externalRefundId: { orderId, externalRefundId } },
      include: { items: { orderBy: { id: 'asc' } } },
    });
    return refund && this.view(refund);
  }

  private view(refund: Prisma.RefundGetPayload<{ include: { items: true } }>) {
    return {
      id: refund.id,
      orderId: refund.orderId,
      externalRefundId: refund.externalRefundId,
      reason: refund.reason,
      buyerRefundMyr: refund.buyerRefundMyr.toFixed(2),
      createdAt: refund.createdAt,
      items: refund.items.map((item) => ({
        id: item.id,
        esimId: item.esimId,
        providerCreditUsd: item.providerCreditUsd?.toFixed(2) ?? null,
        providerCreditedAt: item.providerCreditedAt,
      })),
    };
  }
}
