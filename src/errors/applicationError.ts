type ApplicationCode =
  | 'route_not_found'
  | 'invalid_credentials'
  | 'invalid_token'
  | 'admin_required'
  | 'member_not_found'
  | 'invoice_not_found'
  | 'invoice_unpaid'
  | 'already_refunded';

export class ApplicationError extends Error {
  constructor(readonly code: ApplicationCode) {
    super(code);
    this.name = 'ApplicationError';
  }
}
