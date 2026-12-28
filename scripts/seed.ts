import { Pool } from 'pg';
import { checkDatabase, databaseOptions } from '../src/config/database.js';
import { seedEnv } from '../src/config/env.js';
import { reportFailure } from '../src/errors/reportFailure.js';
import { seedDemoAccounts } from './seedAccounts.js';

async function seed() {
  const env = seedEnv.parse(process.env);
  const poolConfig = databaseOptions(env);
  const pool = new Pool(poolConfig);
  try {
    await checkDatabase(pool);
    await seedDemoAccounts(pool, { admin: env.ADMIN_PASSWORD, member: env.MEMBER_PASSWORD });
    console.log('Local accounts ready. Start the API, then run npm run demo.');
  } finally {
    await pool.end();
  }
}

seed().catch((error) => reportFailure(error, 'Demo account setup'));
