import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { MockInstance } from 'vitest';
import type { App } from 'supertest/types.js';
import { LazadaApiService } from '../src/lazada/lazada-api.service.js';
import { ShopeeApiService } from '../src/shopee/shopee-api.service.js';
import { ADMIN, createTestApp } from './test-app.js';

interface VariationView {
  id: number;
  data: string;
  days: string;
  priceMyr: string;
  priceOverrideMyr: string | null;
  pendingPush: boolean;
}
interface ListingView {
  title: string;
  externalId: string | null;
  variations: VariationView[];
}

describe('Pricing (e2e)', () => {
  let app: INestApplication<App>;
  let shopeeUpdates: MockInstance<ShopeeApiService['updatePrices']>;
  let lazadaUpdates: MockInstance<LazadaApiService['updatePrices']>;

  const listings = async (channel: string) =>
    (await request(app.getHttpServer()).get(`/admin/listings/${channel}`).set(ADMIN).expect(200)).body as ListingView[];

  const chinaDayPass1to2 = async () => {
    const listing = (await listings('SHOPEE')).find((l) => l.title === 'China Day Pass 1GB/2GB/3GB, 1–2 Days')!;
    return { listing, oneGbOneDay: listing.variations.find((v) => v.data === '1GB/Day' && v.days === '1 Day')! };
  };

  beforeEach(async () => {
    app = await createTestApp();
    await request(app.getHttpServer()).post('/admin/listings/SHOPEE/publish').set(ADMIN).expect(201);
    await request(app.getHttpServer()).post('/admin/listings/LAZADA/publish').set(ADMIN).expect(201);
    shopeeUpdates = vi.spyOn(app.get(ShopeeApiService), 'updatePrices');
    lazadaUpdates = vi.spyOn(app.get(LazadaApiService), 'updatePrices');
  });

  afterEach(async () => {
    await app.close();
  });

  it('rejects admin calls without the admin key', async () => {
    await request(app.getHttpServer()).put('/admin/pricing').send({ markup: '2', usdToMyr: '4' }).expect(401);
  });

  it('rejects invalid pricing settings', async () => {
    await request(app.getHttpServer()).put('/admin/pricing').set(ADMIN).send({ markup: '-1', usdToMyr: '4' }).expect(400);
    await request(app.getHttpServer()).put('/admin/pricing').set(ADMIN).send({ markup: 1.5, usdToMyr: '4' }).expect(400);
  });

  it('publishes each listing once, with every price already in sync', async () => {
    const res = await request(app.getHttpServer()).post('/admin/listings/SHOPEE/publish').set(ADMIN).expect(201);
    expect(res.body).toEqual({ published: 0 });

    const shopee = await listings('SHOPEE');
    expect(shopee).toHaveLength(35);
    expect(shopee.every((l) => l.externalId !== null)).toBe(true);
    expect(shopee.flatMap((l) => l.variations).some((v) => v.pendingPush)).toBe(false);
  });

  it('pushes an override to Shopee and keeps other channels unchanged', async () => {
    const { oneGbOneDay } = await chinaDayPass1to2();
    expect(oneGbOneDay.priceMyr).toBe('6.60');

    const res = await request(app.getHttpServer())
      .put(`/admin/variations/${oneGbOneDay.id}/price`)
      .set(ADMIN)
      .send({ priceMyr: '12.34' })
      .expect(200);

    expect(res.body.push).toEqual({ pushedVariations: 1, failedItemIds: [] });
    expect(shopeeUpdates).toHaveBeenCalledTimes(1);
    expect(shopeeUpdates.mock.calls[0][1]).toEqual([{ skuId: expect.any(String), priceMyr: '12.34' }]);
    expect(lazadaUpdates).not.toHaveBeenCalled();

    const after = (await chinaDayPass1to2()).oneGbOneDay;
    expect(after).toMatchObject({ priceMyr: '12.34', priceOverrideMyr: '12.34', pendingPush: false });
  });

  it("rejects an override that would break Shopee's 7× price range, changing nothing", async () => {
    const { oneGbOneDay } = await chinaDayPass1to2();

    const res = await request(app.getHttpServer())
      .put(`/admin/variations/${oneGbOneDay.id}/price`)
      .set(ADMIN)
      .send({ priceMyr: '70.00' })
      .expect(400);

    expect(res.body.message).toContain('SHOPEE allows at most 7×');
    expect(shopeeUpdates).not.toHaveBeenCalled();
    expect((await chinaDayPass1to2()).oneGbOneDay.priceMyr).toBe('6.60');
  });

  it('clearing an override returns the variation to the default price', async () => {
    const { oneGbOneDay } = await chinaDayPass1to2();
    const put = (priceMyr: string | null) =>
      request(app.getHttpServer()).put(`/admin/variations/${oneGbOneDay.id}/price`).set(ADMIN).send({ priceMyr }).expect(200);

    await put('12.34');
    await put(null);

    expect((await chinaDayPass1to2()).oneGbOneDay).toMatchObject({ priceMyr: '6.60', priceOverrideMyr: null, pendingPush: false });
    expect(shopeeUpdates.mock.calls.at(-1)![1]).toEqual([{ skuId: expect.any(String), priceMyr: '6.60' }]);
  });

  it('re-pushes every marketplace price when the markup changes, but keeps overrides', async () => {
    const { oneGbOneDay } = await chinaDayPass1to2();
    await request(app.getHttpServer()).put(`/admin/variations/${oneGbOneDay.id}/price`).set(ADMIN).send({ priceMyr: '9.00' });
    shopeeUpdates.mockClear();

    const res = await request(app.getHttpServer())
      .put('/admin/pricing')
      .set(ADMIN)
      .send({ markup: '1.6', usdToMyr: '4.00' })
      .expect(200);

    expect(res.body.push).toEqual({
      SHOPEE: { pushedVariations: 569, failedItemIds: [] },
      LAZADA: { pushedVariations: 570, failedItemIds: [] },
    });
    expect(shopeeUpdates).toHaveBeenCalledTimes(35);
    expect(lazadaUpdates).toHaveBeenCalledTimes(16);

    const { listing, oneGbOneDay: after } = await chinaDayPass1to2();
    expect(after.priceMyr).toBe('9.00');
    expect(listing.variations.find((v) => v.data === '2GB/Day' && v.days === '1 Day')!.priceMyr).toBe('9.34');
  });

  it('keeps a failed push pending and delivers it on retry', async () => {
    const { oneGbOneDay } = await chinaDayPass1to2();
    shopeeUpdates.mockRejectedValueOnce(new Error('Shopee is down'));

    const res = await request(app.getHttpServer())
      .put(`/admin/variations/${oneGbOneDay.id}/price`)
      .set(ADMIN)
      .send({ priceMyr: '12.34' })
      .expect(200);
    expect(res.body.push.pushedVariations).toBe(0);
    expect(res.body.push.failedItemIds).toHaveLength(1);
    expect((await chinaDayPass1to2()).oneGbOneDay.pendingPush).toBe(true);

    const retry = await request(app.getHttpServer()).post('/admin/prices/SHOPEE/push').set(ADMIN).expect(201);
    expect(retry.body).toEqual({ pushedVariations: 1, failedItemIds: [] });
    expect((await chinaDayPass1to2()).oneGbOneDay.pendingPush).toBe(false);
  });

  it('applies website overrides without contacting any marketplace', async () => {
    const website = await listings('WEBSITE');
    const variation = website[0].variations[0];

    const res = await request(app.getHttpServer())
      .put(`/admin/variations/${variation.id}/price`)
      .set(ADMIN)
      .send({ priceMyr: '999.00' })
      .expect(200);

    expect(res.body.push).toBeNull();
    expect(shopeeUpdates).not.toHaveBeenCalled();
    expect(lazadaUpdates).not.toHaveBeenCalled();
    expect((await listings('WEBSITE'))[0].variations[0].priceMyr).toBe('999.00');
  });
});
