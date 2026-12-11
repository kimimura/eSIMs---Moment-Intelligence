'use server';

import { randomInt, randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { api } from '../lib/api';
import { sendProviderEvent } from '../lib/provider';
import type { ListingView } from '../lib/types';

export interface ActionState {
  error?: string;
  ok?: string;
}

async function attempt(work: () => Promise<string>): Promise<ActionState> {
  try {
    const ok = await work();
    revalidatePath('/', 'layout');
    return { ok };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export async function placeOrder(_: ActionState, form: FormData): Promise<ActionState> {
  const variationId = Number(form.get('variationId'));
  const quantity = Number(form.get('quantity'));
  let orderId: number | undefined;
  const result = await attempt(async () => {
    const listings = await api<ListingView[]>('/admin/listings/WEBSITE');
    const variation = listings.flatMap((l) => l.variations).find((v) => v.id === variationId);
    if (!variation) throw new Error('Pick a product first');
    const cents = Math.round(Number(variation.priceMyr) * 100) * quantity;
    const placed = await api<{ order: { id: number } }>('/website/orders', {
      as: 'website',
      method: 'POST',
      body: {
        orderId: `WEB-${Date.now().toString(36).toUpperCase()}`,
        buyerEmail: String(form.get('buyerEmail')),
        items: [{ variationId, quantity }],
        paidMyr: (cents / 100).toFixed(2),
        gatewayFeeMyr: String(form.get('gatewayFeeMyr')),
      },
    });
    orderId = placed.order.id;
    return 'Order placed';
  });
  if (orderId) redirect(`/orders/${orderId}`);
  return result;
}

export async function providerIssued(_: ActionState, form: FormData) {
  return attempt(async () => {
    await sendProviderEvent({
      eventType: 1,
      businessType: 'ESIM',
      idempotencyKey: String(form.get('idempotencyKey')),
      orderInfo: {
        orderNo: String(form.get('providerOrderNo')),
        iccid: `8997${Array.from({ length: 15 }, () => randomInt(10)).join('')}`,
        qrCode: `LPA:1$rsp.provider.example$${randomUUID().replaceAll('-', '').toUpperCase()}`,
        latestActivationTime: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 19) + 'Z',
      },
    });
    return 'Provider issued the eSIM';
  });
}

export async function providerFailed(_: ActionState, form: FormData) {
  return attempt(async () => {
    await sendProviderEvent(
      { eventType: 1, businessType: 'ESIM', idempotencyKey: String(form.get('idempotencyKey')), orderInfo: { orderNo: String(form.get('providerOrderNo')) } },
      '5044',
    );
    return 'Provider reported 5044 (no card available)';
  });
}

export async function markInUse(_: ActionState, form: FormData) {
  return attempt(async () => {
    await sendProviderEvent({
      eventType: 5,
      businessType: 'ESIM',
      data: [{ orderNo: String(form.get('providerOrderNo')), orderStatus: 'INUSE', statusChangeTime: new Date().toISOString().slice(0, 19) + 'Z' }],
    });
    return 'Provider reported the eSIM in use';
  });
}

export async function refundEsim(_: ActionState, form: FormData) {
  return attempt(async () => {
    await api(`/website/orders/${String(form.get('externalOrderId'))}/refunds`, {
      as: 'website',
      method: 'POST',
      body: {
        refundId: `RF-${Date.now().toString(36).toUpperCase()}`,
        esimIds: [Number(form.get('esimId'))],
        amountMyr: String(form.get('amountMyr')),
        reason: String(form.get('reason') || '') || undefined,
      },
    });
    return 'Refunded';
  });
}

export async function recordCredit(_: ActionState, form: FormData) {
  return attempt(async () => {
    await api(`/admin/refund-items/${Number(form.get('refundItemId'))}/provider-credit`, {
      method: 'PUT',
      body: { creditUsd: String(form.get('creditUsd')) },
    });
    return 'Credit recorded';
  });
}

export async function setPrice(_: ActionState, form: FormData) {
  return attempt(async () => {
    const price = String(form.get('priceMyr')).trim();
    const res = await api<{ push: { pushedVariations: number } | null }>(`/admin/variations/${Number(form.get('variationId'))}/price`, {
      method: 'PUT',
      body: { priceMyr: price === '' ? null : price },
    });
    return res.push ? `Saved, pushed ${res.push.pushedVariations} price(s)` : 'Saved';
  });
}

export async function updatePricing(_: ActionState, form: FormData) {
  return attempt(async () => {
    const res = await api<{ push: Record<string, { pushedVariations: number }> }>('/admin/pricing', {
      method: 'PUT',
      body: { markup: String(form.get('markup')), usdToMyr: String(form.get('usdToMyr')) },
    });
    return `Saved. Pushed ${res.push.SHOPEE.pushedVariations} Shopee and ${res.push.LAZADA.pushedVariations} Lazada prices`;
  });
}

export async function publish(_: ActionState, form: FormData) {
  return attempt(async () => {
    const res = await api<{ published: number }>(`/admin/listings/${String(form.get('channel'))}/publish`, { method: 'POST' });
    return `Published ${res.published} listing(s)`;
  });
}

export async function retryStuck(_: ActionState) {
  return attempt(async () => {
    const res = await api<{ purchases: { ordered: number; stillPending: number }; deliveries: { delivered: number } }>('/admin/orders/retry', {
      method: 'POST',
    });
    return `Bought ${res.purchases.ordered}, still pending ${res.purchases.stillPending}, delivered ${res.deliveries.delivered}`;
  });
}

export async function rebuy(_: ActionState, form: FormData) {
  return attempt(async () => {
    await api(`/admin/esims/${Number(form.get('esimId'))}/rebuy`, { method: 'POST' });
    return 'Bought again with a new idempotency key';
  });
}
