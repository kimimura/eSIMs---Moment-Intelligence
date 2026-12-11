import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DeliveryService } from '../delivery/delivery.service.js';
import { type Channel, type EsimStatus, Prisma } from '../generated/prisma/client.js';
import { ListingService } from '../listing/listing.service.js';
import { PricingService } from '../pricing/pricing.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ProviderApiService } from '../provider/provider-api.service.js';
import { ProviderError } from '../provider/provider.types.js';

export interface IncomingOrder {
  channel: Channel;
  externalOrderId: string;
  buyerEmail?: string;
  items: { variationId?: number; externalSkuId?: string; quantity: number; unitPriceMyr?: string }[];
  paidMyr?: string;
  payoutMyr?: string;
  payoutSource: string;
}

export interface IssueResult {
  idempotencyKey: string;
  failureCode: string | null;
  orderNo?: string;
  iccid?: string;
  qrCode?: string;
}

const VISIBLE_STATUSES: EsimStatus[] = ['ISSUED', 'DELIVERED'];

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly listings: ListingService,
    private readonly pricing: PricingService,
    private readonly provider: ProviderApiService,
    private readonly delivery: DeliveryService,
  ) {}

  async receive(input: IncomingOrder): Promise<{ duplicate: boolean; order: Awaited<ReturnType<OrderService['get']>> }> {
    const key = { channel: input.channel, externalOrderId: input.externalOrderId };
    let order = await this.prisma.order.findUnique({ where: { channel_externalOrderId: key }, select: { id: true } });
    const duplicate = order !== null;

    if (!order) {
      const [variations, settings] = await Promise.all([
        this.listings.findForOrder(input.channel, input.items),
        this.pricing.getSettings(),
      ]);
      const items = input.items.map((item) => {
        const variation = variations.find((v) =>
          item.variationId !== undefined ? v.id === item.variationId : v.externalSkuId === item.externalSkuId,
        );
        if (!variation) {
          throw new BadRequestException(`Unknown ${input.channel} variation ${item.variationId ?? item.externalSkuId}`);
        }
        return { ...item, variation, unitPriceMyr: new Prisma.Decimal(item.unitPriceMyr ?? variation.priceMyr) };
      });
      const paidMyr = items.reduce((sum, i) => sum.plus(i.unitPriceMyr.mul(i.quantity)), new Prisma.Decimal(0));
      if (input.paidMyr !== undefined && !paidMyr.equals(input.paidMyr)) {
        throw new BadRequestException(`Paid ${input.paidMyr} does not match the price total ${paidMyr.toFixed(2)}`);
      }

      try {
        order = await this.prisma.order.create({
          data: {
            ...key,
            buyerEmail: input.buyerEmail,
            paidMyr,
            payoutMyr: input.payoutMyr,
            payoutSource: input.payoutSource,
            items: {
              create: items.map((item, i) => ({
                variationId: item.variation.id,
                providerProductId: item.variation.providerProductId,
                productCode: item.variation.productCode,
                quantity: item.quantity,
                unitPriceMyr: item.unitPriceMyr,
                esims: {
                  create: Array.from({ length: item.quantity }, (_, unit) => ({
                    unitIndex: unit + 1,
                    channelOrderNo: `${input.channel}-${input.externalOrderId}-${i + 1}-${unit + 1}`,
                    idempotencyKey: randomUUID(),
                    costUsd: item.variation.costUsd,
                    usdToMyr: settings.usdToMyr,
                  })),
                },
              })),
            },
          },
          select: { id: true },
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
        return this.receive(input);
      }
    }

    // A repeated order resumes any purchase the first attempt didn't finish, reusing the same idempotency keys.
    await this.purchasePending({ orderItem: { orderId: order.id } });
    return { duplicate, order: await this.get(order.id) };
  }

  async purchasePending(where: Prisma.EsimWhereInput = {}) {
    const esims = await this.prisma.esim.findMany({
      where: { ...where, status: 'PENDING' },
      select: { id: true, channelOrderNo: true, idempotencyKey: true, orderItem: { select: { productCode: true } } },
      orderBy: { id: 'asc' },
    });

    const results: { id: number; status: EsimStatus; providerOrderNo: string | null; failureCode: string | null }[] = [];
    for (const esim of esims) {
      try {
        const { orderNo } = await this.provider.createOrder({
          productCode: esim.orderItem.productCode,
          channelOrderNo: esim.channelOrderNo,
          idempotencyKey: esim.idempotencyKey,
        });
        results.push({ id: esim.id, status: 'ORDERED', providerOrderNo: orderNo, failureCode: null });
      } catch (error) {
        if (error instanceof ProviderError && error.final) {
          results.push({ id: esim.id, status: 'FAILED', providerOrderNo: null, failureCode: error.subCode || error.code });
        } else {
          this.logger.warn(`order/create for eSIM ${esim.id} failed, will retry with the same key: ${String(error)}`);
        }
      }
    }

    if (results.length > 0) {
      await this.prisma.$executeRaw`
        UPDATE "Esim" e SET
          status = CASE WHEN e.status = 'PENDING' THEN x.status::"EsimStatus" ELSE e.status END,
          "failureCode" = CASE WHEN e.status = 'PENDING' THEN x."failureCode" ELSE e."failureCode" END,
          "providerOrderNo" = COALESCE(e."providerOrderNo", x."providerOrderNo"),
          "updatedAt" = now()
        FROM jsonb_to_recordset(${JSON.stringify(results)}::jsonb)
          AS x(id int, status text, "providerOrderNo" text, "failureCode" text)
        WHERE e.id = x.id`;
    }
    return {
      ordered: results.filter((r) => r.status === 'ORDERED').length,
      failed: results.filter((r) => r.status === 'FAILED').length,
      stillPending: esims.length - results.length,
    };
  }

  async applyIssueResult(result: IssueResult): Promise<'applied' | 'duplicate' | 'unknown'> {
    const esim = await this.prisma.esim.findUnique({ where: { idempotencyKey: result.idempotencyKey }, select: { id: true } });
    if (!esim) return 'unknown';
    const pendingIssue = { id: esim.id, status: { in: ['PENDING', 'ORDERED'] as EsimStatus[] } };

    if (result.failureCode !== null) {
      const failed = await this.prisma.esim.updateMany({
        where: pendingIssue,
        data: { status: 'FAILED', failureCode: result.failureCode, providerOrderNo: result.orderNo },
      });
      if (failed.count > 0) this.logger.error(`Provider could not issue eSIM ${esim.id}: code ${result.failureCode}`);
      return failed.count > 0 ? 'applied' : 'duplicate';
    }

    const card = { providerOrderNo: result.orderNo, iccid: result.iccid, qrCode: result.qrCode };
    const issued = await this.prisma.esim.updateMany({
      where: pendingIssue,
      data: { ...card, status: 'ISSUED', issuedAt: new Date() },
    });
    if (issued.count === 0) {
      // Refunded before it was issued: keep the ICCID for the provider refund request, but never deliver it.
      await this.prisma.esim.updateMany({ where: { id: esim.id, status: 'REFUNDED', iccid: null }, data: card });
      return 'duplicate';
    }
    await this.deliverIssued({ id: esim.id });
    return 'applied';
  }

  async applyStatusChanges(changes: { orderNo: string; orderStatus: string }[]) {
    await this.prisma.$executeRaw`
      UPDATE "Esim" e SET "providerStatus" = x."orderStatus", "updatedAt" = now()
      FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb) AS x("orderNo" text, "orderStatus" text)
      WHERE e."providerOrderNo" = x."orderNo"`;
  }

  async deliverIssued(where: Prisma.EsimWhereInput = {}) {
    const esims = await this.prisma.esim.findMany({
      where: { ...where, status: 'ISSUED' },
      select: {
        id: true,
        iccid: true,
        qrCode: true,
        orderItem: { select: { order: { select: { channel: true, externalOrderId: true, buyerEmail: true } } } },
      },
    });
    const delivered: number[] = [];
    for (const esim of esims) {
      try {
        await this.delivery.send({ ...esim.orderItem.order, iccid: esim.iccid, qrCode: esim.qrCode! });
        delivered.push(esim.id);
      } catch (error) {
        this.logger.warn(`Delivery of eSIM ${esim.id} failed, will retry: ${String(error)}`);
      }
    }
    // Only ISSUED rows move on, so an eSIM refunded during delivery stays REFUNDED.
    await this.prisma.esim.updateMany({
      where: { id: { in: delivered }, status: 'ISSUED' },
      data: { status: 'DELIVERED', deliveredAt: new Date() },
    });
    return { delivered: delivered.length, stillIssued: esims.length - delivered.length };
  }

  async rebuy(esimId: number) {
    const reset = await this.prisma.esim.updateMany({
      where: { id: esimId, status: 'FAILED' },
      data: { status: 'PENDING', idempotencyKey: randomUUID(), failureCode: null, providerOrderNo: null },
    });
    if (reset.count === 0) throw new ConflictException(`eSIM ${esimId} is not FAILED, so it can't be bought again`);
    return this.purchasePending({ id: esimId });
  }

  async get(orderId: number) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { esims: { orderBy: { unitIndex: 'asc' } } }, orderBy: { id: 'asc' } } },
    });
    if (!order) throw new NotFoundException(`Order ${orderId} not found`);
    return {
      id: order.id,
      channel: order.channel,
      externalOrderId: order.externalOrderId,
      buyerEmail: order.buyerEmail,
      paidMyr: order.paidMyr.toFixed(2),
      payoutMyr: order.payoutMyr?.toFixed(2) ?? null,
      payoutSource: order.payoutSource,
      createdAt: order.createdAt,
      items: order.items.map((item) => ({
        id: item.id,
        variationId: item.variationId,
        productCode: item.productCode,
        quantity: item.quantity,
        unitPriceMyr: item.unitPriceMyr.toFixed(2),
        esims: item.esims.map((esim) => ({
          id: esim.id,
          unitIndex: esim.unitIndex,
          status: esim.status,
          providerStatus: esim.providerStatus,
          idempotencyKey: esim.idempotencyKey,
          providerOrderNo: esim.providerOrderNo,
          failureCode: esim.failureCode,
          iccid: esim.iccid,
          qrCode: VISIBLE_STATUSES.includes(esim.status) ? esim.qrCode : null,
          costUsd: esim.costUsd.toFixed(2),
          usdToMyr: esim.usdToMyr.toFixed(4),
        })),
      })),
    };
  }

  async buyerView(channel: Channel, externalOrderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { channel_externalOrderId: { channel, externalOrderId } },
      include: { items: { include: { esims: { orderBy: { unitIndex: 'asc' } } }, orderBy: { id: 'asc' } } },
    });
    if (!order) throw new NotFoundException(`Order ${externalOrderId} not found`);
    return {
      orderId: order.externalOrderId,
      paidMyr: order.paidMyr.toFixed(2),
      items: order.items.map((item) => ({
        productCode: item.productCode,
        quantity: item.quantity,
        unitPriceMyr: item.unitPriceMyr.toFixed(2),
        esims: item.esims.map((esim) => {
          const visible = VISIBLE_STATUSES.includes(esim.status);
          return { id: esim.id, status: esim.status, iccid: visible ? esim.iccid : null, qrCode: visible ? esim.qrCode : null };
        }),
      })),
    };
  }

  async getForRefund(channel: Channel, externalOrderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { channel_externalOrderId: { channel, externalOrderId } },
      select: {
        id: true,
        paidMyr: true,
        items: { select: { variationId: true, esims: { select: { id: true, status: true, providerStatus: true } } } },
      },
    });
    if (!order) throw new NotFoundException(`${channel} order ${externalOrderId} not found`);
    return {
      id: order.id,
      paidMyr: order.paidMyr,
      esims: order.items.flatMap((item) => item.esims.map((esim) => ({ ...esim, variationId: item.variationId }))),
    };
  }

  markRefunded(esimIds: number[], tx: Prisma.TransactionClient) {
    return tx.esim.updateMany({ where: { id: { in: esimIds }, status: { not: 'REFUNDED' } }, data: { status: 'REFUNDED' } });
  }

  getEsimCost(esimId: number) {
    return this.prisma.esim.findUniqueOrThrow({
      where: { id: esimId },
      select: { costUsd: true, usdToMyr: true, providerOrderNo: true, status: true, failureCode: true },
    });
  }

  listForProfit(filter: { orderId?: number; from?: Date; to?: Date; take?: number }) {
    return this.prisma.order.findMany({
      where: { id: filter.orderId, createdAt: { gte: filter.from, lt: filter.to } },
      select: {
        id: true,
        channel: true,
        externalOrderId: true,
        createdAt: true,
        paidMyr: true,
        payoutMyr: true,
        payoutSource: true,
        items: {
          select: {
            esims: { select: { id: true, providerOrderNo: true, failureCode: true, costUsd: true, usdToMyr: true, status: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: filter.take,
    });
  }
}
