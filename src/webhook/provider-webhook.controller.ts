import { Controller, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { providerSignature } from '../common/provider-signature.js';
import { safeEqual } from '../common/safe-equal.js';
import { OrderService } from '../order/order.service.js';
import { ProviderEventService } from './provider-event.service.js';

const ORDER_CREATED = 1;
const ORDER_STATUS_CHANGED = 5;

const orderCreatedSchema = z.looseObject({
  code: z.string(),
  data: z.looseObject({
    idempotencyKey: z.uuid(),
    orderInfo: z.looseObject({ orderNo: z.string(), iccid: z.string(), qrCode: z.string() }).partial().optional(),
  }),
});
const statusChangedSchema = z.looseObject({
  data: z.looseObject({ data: z.array(z.looseObject({ orderNo: z.string(), orderStatus: z.string() })) }),
});

@ApiTags('webhooks')
@Controller('webhooks/provider')
export class ProviderWebhookController {
  constructor(
    private readonly events: ProviderEventService,
    private readonly orders: OrderService,
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'eSIM provider callback (eventType 1 = order created, 5 = order status changed)' })
  async receive(@Req() req: RawBodyRequest<Request>) {
    const payload = req.body as Record<string, unknown>;
    const secret = process.env.PROVIDER_WEBHOOK_SECRET;
    if (!secret || typeof payload.sign !== 'string' || !safeEqual(payload.sign, providerSignature(payload, secret))) {
      throw new UnauthorizedException('Invalid signature');
    }

    const eventType = Number((payload.data as { eventType?: unknown } | undefined)?.eventType ?? 0) || 0;
    await this.events.handleOnce(eventType, req.rawBody!, async () => {
      if (eventType === ORDER_CREATED) {
        const parsed = orderCreatedSchema.safeParse(payload);
        if (!parsed.success) return `Unexpected payload: ${parsed.error.message}`;
        const { code, data } = parsed.data;
        const outcome = await this.orders.applyIssueResult({
          idempotencyKey: data.idempotencyKey,
          failureCode: code === '0000' ? null : code,
          ...data.orderInfo,
        });
        return outcome === 'unknown' ? 'No eSIM matches this idempotencyKey' : null;
      }
      if (eventType === ORDER_STATUS_CHANGED) {
        const parsed = statusChangedSchema.safeParse(payload);
        if (!parsed.success) return `Unexpected payload: ${parsed.error.message}`;
        await this.orders.applyStatusChanges(parsed.data.data.data);
      }
      return null;
    });
    return { code: '0000', msg: 'success' };
  }
}
