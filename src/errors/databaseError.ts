type DatabaseOperation =
  | 'connect'
  | 'check_schema'
  | 'install_schema'
  | 'read_credentials'
  | 'read_role'
  | 'insert_invoice'
  | 'read_invoice'
  | 'begin'
  | 'lock_invoice'
  | 'insert_refund'
  | 'update_invoice'
  | 'commit'
  | 'rollback'
  | 'seed_accounts';

export class DatabaseError extends Error {
  constructor(
    readonly operation: DatabaseOperation,
    cause?: unknown,
    readonly originalOperation?: DatabaseOperation,
  ) {
    super(operation, { cause });
    this.name = 'DatabaseError';
  }
}

export function failedAt(operation: DatabaseOperation) {
  return (cause: unknown): never => {
    throw new DatabaseError(operation, cause);
  };
}
