import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';

// Raw bodies are kept so webhook signatures can be checked byte for byte.
const app = await NestFactory.create(AppModule, { rawBody: true });
const config = new DocumentBuilder()
  .setTitle('eSIM back office')
  .setDescription('Listings, pricing, orders, refunds and profit for the website, Shopee and Lazada.')
  .addApiKey({ type: 'apiKey', in: 'header', name: 'x-admin-key' }, 'admin')
  .addApiKey({ type: 'apiKey', in: 'header', name: 'x-website-key' }, 'website')
  .build();
SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, config));
await app.listen(process.env.PORT ?? 3000);
