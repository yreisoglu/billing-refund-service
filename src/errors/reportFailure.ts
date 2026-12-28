import { ZodError } from 'zod';
import { DatabaseError } from './databaseError.js';

function failureMessage(error: unknown, stage: string) {
  if (error instanceof ZodError) {
    const names = error.issues.map((issue) => issue.path[0]).join(', ');
    return `Configuration validation failed. Check: ${names}.`;
  }

  if (!(error instanceof DatabaseError)) return `${stage} failed.`;
  if (error.operation === 'connect') return 'Database connection failed.';
  if (error.operation === 'check_schema') {
    return 'Database schema check failed. Check permissions and compare columns with schema.sql. Run npm run schema for missing tables only.';
  }
  return `Database operation failed: ${error.operation}.`;
}

export function reportFailure(error: unknown, stage: string) {
  console.error(failureMessage(error, stage));
  process.exitCode = 1;
}
