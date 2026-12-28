export type Actor = { id: string; role: 'member' | 'admin' };

export type Invoice = {
  id: string;
  member_id: string;
  amount_cents: number;
  status: 'pending' | 'paid' | 'refunded';
};

export type RefundEntry = { invoice_id: string; created_by: string; amount_cents: number };
export type RefundReceipt = {
  id: string;
  invoice_id: string;
  amount_cents: number;
  created_at: Date;
};
