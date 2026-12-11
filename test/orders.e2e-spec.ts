import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { MockInstance } from 'vitest';
import type { App } from 'supertest/types.js';
import { DeliveryService } from '../src/delivery/delivery.service.js';
import { LazadaApiService } from '../src/lazada/lazada-api.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ProviderApiService } from '../src/provider/provider-api.service.js';
import { ProviderError } from '../src/provider/provider.types.js';
import { ShopeeApiService } from '../src/shopee/shopee-api.service.js';
import { ADMIN, WEBSITE, createTestApp, findVariation, lazadaPush, providerWebhook, shopeePush } from './test-app.js';

interface EsimView {
  id: number;
  status: string;
  providerStatus: string | null;
  failureCode: string | null;
  iccid: string | null;
  qrCode: string | null;
}
interface OrderView {
  id: number;
  paidMyr: string;
  payoutMyr: string | null;
  items: { quantity: number; unitPriceMyr: string; esims: EsimView[] }[];
}

const SUCCESS = { code: '0000', msg: 'success' };

describe('Orders (e2e)', () => {
  let app: INestApplication<App>;
  let createOrder: MockInstance<ProviderApiService['createOrder']>;
  let deliver: MockInstance<DeliveryService['send']>;
  let oneGb: { id: number; priceMyr: string };
  let twoGb: { id: number; priceMyr: string };

  const placeWebsiteOrder = (orderId: string, items: { variationId: number; quantity: number }[], paidMyr: string) =>
    request(app.getHttpServer())
      .post('/website/orders')
      .set(WEBSITE)
      .send({ orderId, buyerEmail: 'buyer@example.com', items, paidMyr, gatewayFeeMyr: '0.50' });

  const adminOrder = async (id: number) =>
    (await request(app.getHttpServer()).get(`/admin/orders/${id}`).set(ADMIN).expect(200)).body as OrderView;

  const issued = (idempotencyKey: string, n: number) => ({
    eventType: 1,
    businessType: 'ESIM',
    idempotencyKey,
    orderInfo: {
      orderNo: `PV-TEST-${n}`,
      iccid: `899725023000011119${n}`,
      qrCode: `LPA:1$rsp.provider.example$CODE${n}`,
      orderType: 'DAILY',
    },
  });

  beforeEach(async () => {
    app = await createTestApp();
    await request(app.getHttpServer()).post('/admin/listings/SHOPEE/publish').set(ADMIN).expect(201);
    await request(app.getHttpServer()).post('/admin/listings/LAZADA/publish').set(ADMIN).expect(201);
    createOrder = vi.spyOn(app.get(ProviderApiService), 'createOrder');
    deliver = vi.spyOn(app.get(DeliveryService), 'send');
    oneGb = await findVariation(app, 'WEBSITE', 'China Day Pass 1GB/2GB/3GB/Unlimited, 1–30 Days', '1GB/Day', '1 Day');
    twoGb = await findVariation(app, 'WEBSITE', 'China Day Pass 1GB/2GB/3GB/Unlimited, 1–30 Days', '2GB/Day', '1 Day');
  });

  afterEach(async () => {
    await app.close();
  });

  describe('website orders', () => {
    it('buys one eSIM per unit, each with its own idempotency key', async () => {
      const res = await placeWebsiteOrder('W-1', [{ variationId: oneGb.id, quantity: 2 }, { variationId: twoGb.id, quantity: 1 }], '21.96').expect(201);

      expect(oneGb.priceMyr).toBe('6.60');
      expect(twoGb.priceMyr).toBe('8.76');
      expect(res.body.duplicate).toBe(false);
      const order = res.body.order as OrderView;
      expect(order).toMatchObject({ paidMyr: '21.96', payoutMyr: '21.46' });
      expect(order.items.map((i) => i.esims.length)).toEqual([2, 1]);
      expect(order.items.flatMap((i) => i.esims).every((e) => e.status === 'ORDERED')).toBe(true);

      expect(createOrder).toHaveBeenCalledTimes(3);
      const requests = createOrder.mock.calls.map(([r]) => r);
      expect(new Set(requests.map((r) => r.idempotencyKey)).size).toBe(3);
      expect(requests.map((r) => r.channelOrderNo)).toEqual(['WEBSITE-W-1-1-1', 'WEBSITE-W-1-1-2', 'WEBSITE-W-1-2-1']);
    });

    it('treats the same order arriving twice, even at the same moment, as one order', async () => {
      const [a, b] = await Promise.all([
        placeWebsiteOrder('W-2', [{ variationId: oneGb.id, quantity: 2 }], '13.20'),
        placeWebsiteOrder('W-2', [{ variationId: oneGb.id, quantity: 2 }], '13.20'),
      ]);
      const again = await placeWebsiteOrder('W-2', [{ variationId: oneGb.id, quantity: 2 }], '13.20').expect(201);

      expect([a.status, b.status]).toEqual([201, 201]);
      expect([a.body.duplicate, b.body.duplicate].filter(Boolean)).toHaveLength(1);
      expect(again.body.duplicate).toBe(true);
      expect(await app.get(PrismaService).esim.count()).toBe(2);
      // Any repeated provider call reused an existing key, so the provider can't sell a third eSIM.
      expect(new Set(createOrder.mock.calls.map(([r]) => r.idempotencyKey)).size).toBe(2);
    });

    it('rejects a paid amount that does not match the current prices', async () => {
      const res = await placeWebsiteOrder('W-3', [{ variationId: oneGb.id, quantity: 1 }], '1.00').expect(400);
      expect(res.body.message).toContain('does not match the price total 6.60');
      expect(await app.get(PrismaService).order.count()).toBe(0);
    });

    it('rejects calls without the website key', async () => {
      await request(app.getHttpServer()).post('/website/orders').send({}).expect(401);
      await request(app.getHttpServer()).post('/website/orders').set(ADMIN).send({}).expect(401);
    });
  });

  describe('buying from the provider', () => {
    it('retries a timed-out purchase with the same idempotency key', async () => {
      createOrder.mockRejectedValueOnce(new Error('socket timeout'));
      const res = await placeWebsiteOrder('W-4', [{ variationId: oneGb.id, quantity: 1 }], '6.60').expect(201);
      expect(res.body.order.items[0].esims[0].status).toBe('PENDING');

      const retry = await request(app.getHttpServer()).post('/admin/orders/retry').set(ADMIN).expect(201);

      expect(retry.body.purchases).toEqual({ ordered: 1, failed: 0, stillPending: 0 });
      expect(createOrder).toHaveBeenCalledTimes(2);
      expect(createOrder.mock.calls[1][0].idempotencyKey).toBe(createOrder.mock.calls[0][0].idempotencyKey);
      expect((await adminOrder(res.body.order.id)).items[0].esims[0].status).toBe('ORDERED');
    });

    it('marks a definite rejection as FAILED and can buy it again with a new key', async () => {
      createOrder.mockRejectedValueOnce(new ProviderError('5000', '4013'));
      const res = await placeWebsiteOrder('W-5', [{ variationId: oneGb.id, quantity: 1 }], '6.60').expect(201);
      const esim = res.body.order.items[0].esims[0] as EsimView;
      expect(esim).toMatchObject({ status: 'FAILED', failureCode: '4013' });

      const rebuy = await request(app.getHttpServer()).post(`/admin/esims/${esim.id}/rebuy`).set(ADMIN).expect(201);

      expect(rebuy.body).toEqual({ ordered: 1, failed: 0, stillPending: 0 });
      expect(createOrder.mock.calls[1][0].idempotencyKey).not.toBe(createOrder.mock.calls[0][0].idempotencyKey);
      await request(app.getHttpServer()).post(`/admin/esims/${esim.id}/rebuy`).set(ADMIN).expect(409);
    });
  });

  describe('provider webhook', () => {
    it('issues and delivers the eSIM once, however often the webhook arrives', async () => {
      const res = await placeWebsiteOrder('W-6', [{ variationId: oneGb.id, quantity: 1 }], '6.60').expect(201);
      const key = createOrder.mock.calls[0][0].idempotencyKey;

      const first = await providerWebhook(app, issued(key, 1)).expect(200);
      const sameBytes = await providerWebhook(app, issued(key, 1)).expect(200);
      expect(await app.get(PrismaService).providerWebhookEvent.count()).toBe(1);
      // Retries can also come re-signed with a new timestamp, so the eSIM status must stop them too.
      const resent = await Promise.all([
        providerWebhook(app, issued(key, 1), '0000', '2026-12-11T10:00:05Z'),
        providerWebhook(app, issued(key, 1), '0000', '2026-12-11T10:00:10Z'),
      ]);

      expect([first, sameBytes, ...resent].map((r) => r.body)).toEqual([SUCCESS, SUCCESS, SUCCESS, SUCCESS]);
      expect(deliver).toHaveBeenCalledTimes(1);
      expect(deliver.mock.calls[0][0]).toMatchObject({ channel: 'WEBSITE', buyerEmail: 'buyer@example.com', qrCode: 'LPA:1$rsp.provider.example$CODE1' });
      expect((await adminOrder(res.body.order.id)).items[0].esims[0]).toMatchObject({ status: 'DELIVERED', iccid: '8997250230000111191' });

      const buyer = await request(app.getHttpServer()).get('/website/orders/W-6').set(WEBSITE).expect(200);
      expect(buyer.body.items[0].esims[0]).toMatchObject({ status: 'DELIVERED', qrCode: 'LPA:1$rsp.provider.example$CODE1' });
    });

    it('records a failed issue and delivers nothing', async () => {
      const res = await placeWebsiteOrder('W-7', [{ variationId: oneGb.id, quantity: 1 }], '6.60').expect(201);
      const key = createOrder.mock.calls[0][0].idempotencyKey;

      await providerWebhook(app, { eventType: 1, businessType: 'ESIM', idempotencyKey: key, orderInfo: { orderNo: 'PV-X' } }, '5044').expect(200);

      expect((await adminOrder(res.body.order.id)).items[0].esims[0]).toMatchObject({ status: 'FAILED', failureCode: '5044', qrCode: null });
      expect(deliver).not.toHaveBeenCalled();
    });

    it('rejects a webhook whose signature does not match', async () => {
      const res = await placeWebsiteOrder('W-8', [{ variationId: oneGb.id, quantity: 1 }], '6.60').expect(201);
      const body = { code: '0000', msg: 'success', data: issued(createOrder.mock.calls[0][0].idempotencyKey, 1), sign: 'forged' };

      await request(app.getHttpServer()).post('/webhooks/provider').send(body).expect(401);

      expect((await adminOrder(res.body.order.id)).items[0].esims[0].status).toBe('ORDERED');
      expect(await app.get(PrismaService).providerWebhookEvent.count()).toBe(0);
    });

    it('acknowledges an event for an unknown eSIM and keeps it for review', async () => {
      const res = await providerWebhook(app, issued('6f1c2b8e-1d2a-4c3b-9e8f-0a1b2c3d4e5f', 1)).expect(200);

      expect(res.body).toEqual(SUCCESS);
      expect((await app.get(PrismaService).providerWebhookEvent.findFirstOrThrow()).error).toBe('No eSIM matches this idempotencyKey');
    });

    it('records order status changes (eventType 5)', async () => {
      const res = await placeWebsiteOrder('W-9', [{ variationId: oneGb.id, quantity: 1 }], '6.60').expect(201);
      const { orderNo } = await createOrder.mock.results[0].value;

      await providerWebhook(app, { eventType: 5, businessType: 'ESIM', data: [{ orderNo, orderStatus: 'INUSE', statusChangeTime: '2026-12-11T10:30:00Z' }] }).expect(200);

      expect((await adminOrder(res.body.order.id)).items[0].esims[0].providerStatus).toBe('INUSE');
    });
  });

  describe('marketplace orders', () => {
    it('creates a Shopee order from the paid-order push, once', async () => {
      const sku = await findVariation(app, 'SHOPEE', 'China Day Pass 1GB/2GB/3GB, 1–2 Days', '1GB/Day', '1 Day');
      vi.spyOn(app.get(ShopeeApiService), 'getOrderDetail').mockResolvedValue({
        order_sn: 'SHP-1',
        item_list: [{ model_id: Number(sku.externalSkuId), model_quantity_purchased: 2, model_discounted_price: 7.5 }],
      });
      vi.spyOn(app.get(ShopeeApiService), 'getEscrowAmount').mockResolvedValue(12.9);

      await shopeePush(app, { ordersn: 'SHP-1', status: 'READY_TO_SHIP' }).expect(200);
      await shopeePush(app, { ordersn: 'SHP-1', status: 'READY_TO_SHIP' }).expect(200);

      const orders = await app.get(PrismaService).order.findMany({ include: { items: { include: { esims: true } } } });
      expect(orders).toHaveLength(1);
      expect(orders[0]).toMatchObject({ channel: 'SHOPEE', externalOrderId: 'SHP-1' });
      expect(orders[0].paidMyr.toFixed(2)).toBe('15.00');
      expect(orders[0].payoutMyr?.toFixed(2)).toBe('12.90');
      expect(orders[0].items[0].esims).toHaveLength(2);
      expect(createOrder).toHaveBeenCalledTimes(2);
    });

    it('rejects a Shopee push with a bad signature', async () => {
      await shopeePush(app, { ordersn: 'SHP-2', status: 'READY_TO_SHIP' }, 'wrong-key').expect(401);
      expect(await app.get(PrismaService).order.count()).toBe(0);
    });

    it('groups Lazada one-row-per-unit items and takes the payout from finance transactions', async () => {
      const oneGbSku = await findVariation(app, 'LAZADA', 'China Day Pass 1GB/2GB/3GB, 1–30 Days', '1GB/Day', '1 Day');
      const twoGbSku = await findVariation(app, 'LAZADA', 'China Day Pass 1GB/2GB/3GB, 1–30 Days', '2GB/Day', '1 Day');
      vi.spyOn(app.get(LazadaApiService), 'getOrderItems').mockResolvedValue([
        { order_item_id: 1, sku_id: oneGbSku.externalSkuId, paid_price: '10.00' },
        { order_item_id: 2, sku_id: oneGbSku.externalSkuId, paid_price: '10.00' },
        { order_item_id: 3, sku_id: oneGbSku.externalSkuId, paid_price: '10.00' },
        { order_item_id: 4, sku_id: twoGbSku.externalSkuId, paid_price: '5.00' },
      ]);
      vi.spyOn(app.get(LazadaApiService), 'getFinanceTransactions').mockResolvedValue([
        { amount: '35.00', fee_name: 'Item Price Credit' },
        { amount: '-3.50', fee_name: 'Commission' },
      ]);

      await lazadaPush(app, 0, { trade_order_id: 7001, order_status: 'pending' }).expect(200);

      const order = await app.get(PrismaService).order.findFirstOrThrow({ include: { items: { orderBy: { id: 'asc' } } } });
      expect(order.externalOrderId).toBe('7001');
      expect(order.items.map((i) => [i.quantity, i.unitPriceMyr.toFixed(2)])).toEqual([[3, '10.00'], [1, '5.00']]);
      expect(order.paidMyr.toFixed(2)).toBe('35.00');
      expect(order.payoutMyr?.toFixed(2)).toBe('31.50');
      expect(createOrder).toHaveBeenCalledTimes(4);
    });
  });
});
