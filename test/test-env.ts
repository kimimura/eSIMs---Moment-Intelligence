import 'dotenv/config';

const url = new URL(process.env.DATABASE_URL!);
url.pathname = '/esim_test';
process.env.DATABASE_URL = url.toString();
process.env.ADMIN_API_KEY = 'test-admin-key';
process.env.WEBSITE_API_KEY = 'test-website-key';
process.env.PROVIDER_WEBHOOK_SECRET = 'test-provider-secret';
process.env.SHOPEE_PARTNER_KEY = 'test-shopee-key';
process.env.SHOPEE_PUSH_URL = 'https://test.example/webhooks/shopee';
process.env.LAZADA_APP_KEY = 'test-lazada-app';
process.env.LAZADA_APP_SECRET = 'test-lazada-secret';
