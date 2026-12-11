import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ProviderEventService {
  constructor(private readonly prisma: PrismaService) {}

  // Stores the raw event, then runs the handler unless an identical delivery was already processed.
  async handleOnce(eventType: number, rawBody: Buffer, handle: () => Promise<string | null>) {
    const payloadHash = createHash('sha256').update(rawBody).digest('hex');
    const event = await this.prisma.providerWebhookEvent.upsert({
      where: { payloadHash },
      create: { eventType, payload: JSON.parse(rawBody.toString('utf8')), payloadHash },
      update: {},
    });
    if (event.processedAt) return;
    const error = await handle();
    await this.prisma.providerWebhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), error } });
  }
}
