import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiSecurity, ApiTags } from '@nestjs/swagger';

import { z } from 'zod';
import { AdminKeyGuard } from '../common/api-key.guard.js';
import { decimalString } from '../common/schemas.js';
import { Channel } from '../generated/prisma/client.js';
import { ListingService } from '../listing/listing.service.js';

const channelSchema = z.enum(Channel);
const marketplaceSchema = z.enum([Channel.SHOPEE, Channel.LAZADA]);
const priceOverrideSchema = z.object({ priceMyr: decimalString(2).nullable() });

@ApiTags('admin: listings & prices')
@ApiSecurity('admin')
@Controller('admin')
@UseGuards(AdminKeyGuard)
export class AdminListingController {
  constructor(private readonly listings: ListingService) {}

  @Get('listings/:channel')
  list(@Param('channel', { schema: channelSchema }) channel: Channel) {
    return this.listings.list(channel);
  }

  @Post('listings/:channel/publish')
  publish(@Param('channel', { schema: marketplaceSchema }) channel: z.infer<typeof marketplaceSchema>) {
    return this.listings.publish(channel);
  }

  @Put('variations/:id/price')
  async setPrice(
    @Param('id', ParseIntPipe) id: number,
    @Body({ schema: priceOverrideSchema }) body: z.infer<typeof priceOverrideSchema>,
  ) {
    const channel = await this.listings.setPriceOverride(id, body.priceMyr);
    return { push: channel === Channel.WEBSITE ? null : await this.listings.pushPendingPrices(channel) };
  }

  @Post('prices/:channel/push')
  push(@Param('channel', { schema: marketplaceSchema }) channel: z.infer<typeof marketplaceSchema>) {
    return this.listings.pushPendingPrices(channel);
  }
}
