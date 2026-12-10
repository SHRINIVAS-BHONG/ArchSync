import 'dotenv/config';

export default {
  schema: './src/config/db.schema.js',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL || 'postgresql://archsync:archsync_dev@localhost:5432/archsync',
  },
};
