import 'dotenv/config';

const url = new URL(process.env.DATABASE_URL!);
url.pathname = '/esim_test';
process.env.DATABASE_URL = url.toString();
process.env.ADMIN_API_KEY = 'test-admin-key';
