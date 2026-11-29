import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: [
    './src/lib/db/schema.ts',
    './src/lib/db/hr_schema.ts',
    './src/lib/db/accounting_schema.ts',
    './src/lib/db/product_schema.ts',
    './src/lib/db/pos_schema.ts',
    './src/lib/db/delivery_orders_schema.ts',
    './src/lib/db/cloud_schema.ts',
  ],
  out: './drizzle-pg',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
