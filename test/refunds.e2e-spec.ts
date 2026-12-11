import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { MockInstance } from 'vitest';
import type { App } from 'supertest/types.js';
import { DeliveryService } from '../src/delivery/delivery.service.js';
import { LazadaApiService } from '../src/lazada/lazada-api.service.js';
import { ProviderApiService } from '../src/provider/provider-api.service.js';
import { ShopeeApiService } from '../src/shopee/shopee-api.service.js';
import { ADMIN, WEBSITE, createTestApp, findVariation, lazadaPush, providerWebhook, shopeePush } from './test-app.js';

interface EsimView {
  id: number;
  status: string;
  iccid: string | null;
  qrCode: string | null;
}
interface OrderView {
  id: number;
  items: { esims: EsimView[] }[];
  profit: Record<string, unknown>;
}
interface RefundView {
  id: number;
  buyerRefundMyr: string;
  items: { id: number; esimId: number; providerCreditUsd: string | null }[];
}

describe('Refunds, profit and report (e2e)', () => {
  let app: INestApplication<App>;
  let createOrder: MockInstance<ProviderApiService['createOrder']>;
  let deliver: MockInstance<DeliveryService['send']>;
  let websiteOneGb: { id: number };

  const issueAll = async () => {
    for (const [i, [req]] of createOrder.mock.calls.entries()) {
      await providerWebhook(app, {
        eventType: 1,
        businessType: 'ESIM',
        idempotencyKey: req.idempotencyKey,
        orderInfo: { orderNo: (await createOrder.mock.results[i].value).orderNo, iccid: `89000000000000000${i}`, qrCode: `LPA:1$rsp$${i}` },
      }).expect(200);
    }
  };

  const adminOrder = async (id: number) =>
    (await request(app.getHttpServer()).get(`/admin/orders/${id}`).set(ADMIN).expect(200)).body as OrderView;

  const firstOrderId = async () =>
    ((await request(app.getHttpServer()).get('/admin/orders').set(ADMIN).expect(200)).body as { orderId: number }[])[0].orderId;

  const websiteOrder = async (orderId: string, quantity: number) =>
    (
      await request(app.getHttpServer())
        .post('/website/orders')
        .set(WEBSITE)
        .send({
          orderId,
          buyerEmail: 'buyer@example.com',
          items: [{ variationId: websiteOneGb.id, quantity }],
          paidMyr: (6.6 * quantity).toFixed(2),
          gatewayFeeMyr: '0.00',
        })
        .expect(201)
    ).body.order as OrderView;

  const websiteRefund = (orderId: string, body: Record<string, unknown>) =>
    request(app.getHttpServer()).post(`/website/orders/${orderId}/refunds`).set(WEBSITE).send(body);

  const credit = (refundItemId: number, creditUsd: string) =>
    request(app.getHttpServer()).put(`/admin/refund-items/${refundItemId}/provider-credit`).set(ADMIN).send({ creditUsd });

  beforeEach(async () => {
    app = await createTestApp();
    await request(app.getHttpServer()).post('/admin/listings/SHOPEE/publish').set(ADMIN).expect(201);
    await request(app.getHttpServer()).post('/admin/listings/LAZADA/publish').set(ADMIN).expect(201);
    createOrder = vi.spyOn(app.get(ProviderApiService), 'createOrder');
    deliver = vi.spyOn(app.get(DeliveryService), 'send');
    websiteOneGb = await findVariation(app, 'WEBSITE', 'China Day Pass 1GB/2GB/3GB/Unlimited, 1–30 Days', '1GB/Day', '1 Day');
  });

  afterEach(async () => {
    await app.close();
  });

  it('case 1, refund before activation (website): the buyer gets it all back and the provider credits the full cost', async () => {
    const order = await websiteOrder('W-R1', 1);
    await issueAll();
    const esimId = order.items[0].esims[0].id;

    const res = await websiteRefund('W-R1', { refundId: 'R1', esimIds: [esimId], amountMyr: '6.60', reason: 'Trip cancelled' }).expect(201);
    const refund = res.body.refund as RefundView;

    const buyer = await request(app.getHttpServer()).get('/website/orders/W-R1').set(WEBSITE).expect(200);
    expect(buyer.body.items[0].esims[0]).toEqual({ id: esimId, status: 'REFUNDED', iccid: null, qrCode: null });

    const awaiting = await request(app.getHttpServer()).get('/admin/refunds?awaitingProviderCredit=true').set(ADMIN).expect(200);
    expect(awaiting.body.map((r: RefundView) => r.id)).toEqual([refund.id]);

    await credit(refund.items[0].id, '1.10').expect(200);

    const after = await request(app.getHttpServer()).get('/admin/refunds?awaitingProviderCredit=true').set(ADMIN).expect(200);
    expect(after.body).toEqual([]);
    expect((await adminOrder(order.id)).profit).toMatchObject({
      receivedMyr: '6.60',
      esimCostMyr: '4.40',
      buyerRefundsMyr: '6.60',
      providerCreditsMyr: '4.40',
      profitMyr: '0.00',
      final: true,
    });
  });

  it('case 2, refund after a few days of use (Shopee return): the provider credits only part of the cost', async () => {
    const sku = await findVariation(app, 'SHOPEE', 'China Day Pass 1GB/2GB/3GB, 1–2 Days', '1GB/Day', '1 Day');
    vi.spyOn(app.get(ShopeeApiService), 'getOrderDetail').mockResolvedValue({
      order_sn: 'SHP-R2',
      item_list: [{ model_id: Number(sku.externalSkuId), model_quantity_purchased: 1, model_discounted_price: 6.6 }],
    });
    vi.spyOn(app.get(ShopeeApiService), 'getEscrowAmount').mockResolvedValue(5.8);
    vi.spyOn(app.get(ShopeeApiService), 'getReturnDetail').mockResolvedValue({
      return_sn: 'RET-R2',
      refund_amount: 3,
      item: [{ model_id: Number(sku.externalSkuId), amount: 1 }],
    });
    await shopeePush(app, { ordersn: 'SHP-R2', status: 'READY_TO_SHIP' }).expect(200);
    await issueAll();
    const { orderNo } = await createOrder.mock.results[0].value;
    await providerWebhook(app, { eventType: 5, businessType: 'ESIM', data: [{ orderNo, orderStatus: 'INUSE' }] }).expect(200);

    await shopeePush(app, { ordersn: 'SHP-R2', status: 'TO_RETURN' }).expect(200);

    const [refund] = (await request(app.getHttpServer()).get('/admin/refunds').set(ADMIN).expect(200)).body as RefundView[];
    expect(refund.buyerRefundMyr).toBe('3.00');
    const tooMuch = await credit(refund.items[0].id, '1.11').expect(400);
    expect(tooMuch.body.message).toContain('1.10 USD');
    await credit(refund.items[0].id, '0.50').expect(200);

    const order = await adminOrder(await firstOrderId());
    expect(order.items[0].esims[0].status).toBe('REFUNDED');
    // 5.80 escrow - 3.00 to the buyer - 4.40 eSIM cost + 2.00 credited back (0.50 USD at the purchase rate of 4.00)
    expect(order.profit).toMatchObject({ receivedMyr: '5.80', buyerRefundsMyr: '3.00', providerCreditsMyr: '2.00', profitMyr: '0.40' });
  });

  it('case 3, partial refund (Lazada): 1 of 3 eSIMs is refunded and the other 2 stay active', async () => {
    const sku = await findVariation(app, 'LAZADA', 'China Day Pass 1GB/2GB/3GB, 1–30 Days', '1GB/Day', '1 Day');
    vi.spyOn(app.get(LazadaApiService), 'getOrderItems').mockResolvedValue(
      [1, 2, 3].map((n) => ({ order_item_id: n, sku_id: sku.externalSkuId, paid_price: '6.60' })),
    );
    vi.spyOn(app.get(LazadaApiService), 'getFinanceTransactions').mockResolvedValue([{ amount: '17.82', fee_name: 'Payout' }]);
    vi.spyOn(app.get(LazadaApiService), 'getReverseOrder').mockResolvedValue({
      reverse_order_id: 'REV-R3',
      trade_order_id: '8001',
      lines: [{ sku_id: sku.externalSkuId, refund_amount: '6.60' }],
    });
    await lazadaPush(app, 0, { trade_order_id: '8001', order_status: 'pending' }).expect(200);
    await issueAll();
    // The newest unit is already in use, so the refund should pick an unused one instead.
    const inUse = (await createOrder.mock.results[2].value).orderNo;
    await providerWebhook(app, { eventType: 5, businessType: 'ESIM', data: [{ orderNo: inUse, orderStatus: 'INUSE' }] }).expect(200);

    await lazadaPush(app, 10, { reverse_order_id: 'REV-R3', trade_order_id: '8001' }).expect(200);
    await lazadaPush(app, 10, { reverse_order_id: 'REV-R3', trade_order_id: '8001' }).expect(200);

    const esims = (await adminOrder(await firstOrderId())).items[0].esims;
    expect(esims.map((e) => e.status)).toEqual(['DELIVERED', 'REFUNDED', 'DELIVERED']);
    expect(esims[0].qrCode).not.toBeNull();
    expect(esims[1].qrCode).toBeNull();
    expect(esims[2].qrCode).not.toBeNull();
    const refunds = (await request(app.getHttpServer()).get('/admin/refunds').set(ADMIN).expect(200)).body as RefundView[];
    expect(refunds).toHaveLength(1);
    expect(refunds[0].buyerRefundMyr).toBe('6.60');
  });

  it('treats a repeated refund request as the same refund', async () => {
    const order = await websiteOrder('W-R4', 2);
    const esimId = order.items[0].esims[0].id;

    const first = await websiteRefund('W-R4', { refundId: 'R4', esimIds: [esimId], amountMyr: '6.60' }).expect(201);
    const again = await websiteRefund('W-R4', { refundId: 'R4', esimIds: [esimId], amountMyr: '6.60' }).expect(201);

    expect(first.body.duplicate).toBe(false);
    expect(again.body).toEqual({ duplicate: true, refund: first.body.refund });
  });

  it('refuses to refund more than was paid, or the same eSIM twice', async () => {
    const order = await websiteOrder('W-R5', 2);
    const [a, b] = order.items[0].esims.map((e) => e.id);

    const tooMuch = await websiteRefund('W-R5', { refundId: 'R5a', esimIds: [a], amountMyr: '13.21' }).expect(400);
    expect(tooMuch.body.message).toContain('would exceed the 13.20 paid');

    await websiteRefund('W-R5', { refundId: 'R5b', esimIds: [a], amountMyr: '6.60' }).expect(201);
    const twice = await websiteRefund('W-R5', { refundId: 'R5c', esimIds: [a], amountMyr: '1.00' }).expect(400);
    expect(twice.body.message).toContain(`eSIM ${a} can't be refunded`);

    const overall = await websiteRefund('W-R5', { refundId: 'R5d', esimIds: [b], amountMyr: '6.61' }).expect(400);
    expect(overall.body.message).toContain('6.60 already refunded');
  });

  it('never delivers an eSIM that was refunded before the provider issued it, but keeps its ICCID', async () => {
    const order = await websiteOrder('W-R6', 1);
    const esimId = order.items[0].esims[0].id;
    await websiteRefund('W-R6', { refundId: 'R6', esimIds: [esimId], amountMyr: '6.60' }).expect(201);

    await issueAll();

    expect(deliver).not.toHaveBeenCalled();
    expect((await adminOrder(order.id)).items[0].esims[0]).toMatchObject({ status: 'REFUNDED', iccid: '890000000000000000', qrCode: null });
  });

  it('refunds a whole Shopee order on cancellation, and ignores cancellations of orders it never received', async () => {
    const sku = await findVariation(app, 'SHOPEE', 'China Day Pass 1GB/2GB/3GB, 1–2 Days', '1GB/Day', '1 Day');
    vi.spyOn(app.get(ShopeeApiService), 'getOrderDetail').mockResolvedValue({
      order_sn: 'SHP-R7',
      item_list: [{ model_id: Number(sku.externalSkuId), model_quantity_purchased: 2, model_discounted_price: 6.6 }],
    });
    vi.spyOn(app.get(ShopeeApiService), 'getEscrowAmount').mockResolvedValue(11.6);
    await shopeePush(app, { ordersn: 'SHP-R7', status: 'READY_TO_SHIP' }).expect(200);

    await shopeePush(app, { ordersn: 'SHP-R7', status: 'CANCELLED' }).expect(200);
    await shopeePush(app, { ordersn: 'SHP-NEVER-PAID', status: 'CANCELLED' }).expect(200);

    const refunds = (await request(app.getHttpServer()).get('/admin/refunds').set(ADMIN).expect(200)).body as RefundView[];
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ buyerRefundMyr: '13.20' });
    expect(refunds[0].items).toHaveLength(2);
  });

  it('reports profit, margin and refund rate per channel', async () => {
    await websiteOrder('W-R8', 2);
    const second = await websiteOrder('W-R9', 1);
    await websiteRefund('W-R9', { refundId: 'R9', esimIds: [second.items[0].esims[0].id], amountMyr: '5.00' }).expect(201);

    const res = await request(app.getHttpServer()).get('/admin/reports/profit-by-channel').set(ADMIN).expect(200);

    const website = res.body.find((r: { channel: string }) => r.channel === 'WEBSITE');
    // Received 19.80, refunded 5.00, three eSIMs cost 13.20, no provider credit recorded yet.
    expect(website).toEqual({
      channel: 'WEBSITE',
      orders: 2,
      units: 3,
      unitsRefunded: 1,
      refundRatePct: '33.3',
      receivedMyr: '19.80',
      esimCostMyr: '13.20',
      buyerRefundsMyr: '5.00',
      providerCreditsMyr: '0.00',
      profitMyr: '1.60',
      marginPct: '8.1',
      provisionalOrders: 1,
    });
    expect(res.body.find((r: { channel: string }) => r.channel === 'SHOPEE')).toMatchObject({ orders: 0, profitMyr: '0.00' });
  });
});
