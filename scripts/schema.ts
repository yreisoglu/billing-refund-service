import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { databaseOptions } from '../src/config/database.js';
import { failedAt } from '../src/errors/databaseError.js';
import { reportFailure } from '../src/errors/reportFailure.js';

async function installSchema() {
  const poolConfig = databaseOptions();
  const pool = new Pool(poolConfig);
  try {
    const sql = await readFile('schema.sql', 'utf8');
    await pool.query('SELECT 1').catch(failedAt('connect'));
    await pool.query(sql).catch(failedAt('install_schema'));
    console.log('Database tables ready.');
  } finally {
    await pool.end();
  }
}

installSchema().catch((error) => reportFailure(error, 'Reading schema.sql'));
