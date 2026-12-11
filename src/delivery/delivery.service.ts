import { Injectable, Logger } from '@nestjs/common';
import type { Channel } from '../generated/prisma/client.js';

export interface DeliveryTarget {
  channel: Channel;
  externalOrderId: string;
  buyerEmail: string | null;
  iccid: string | null;
  qrCode: string;
}

// Stub: website buyers would get an email, marketplace buyers a chat message on the order.
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);

  send(target: DeliveryTarget) {
    const via = target.channel === 'WEBSITE' ? `email to ${target.buyerEmail}` : `${target.channel} order chat`;
    this.logger.log(`Delivered eSIM ${target.iccid} for ${target.channel} order ${target.externalOrderId} via ${via}`);
    return Promise.resolve();
  }
}
