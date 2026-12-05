/** aether-backend resources, as `/api/v1/flowt/*` returns them. Money is always in integer cents (`*_minor`). */

export interface ApiUser {
  id: string;
  name: string;
  email: string;
  status: string;
  role: string;
  has_password: boolean;
  google_linked: boolean;
  /** Linked Firebase UID when the account was imported from Firestore, if the backend exposes it. */
  firebase_uid?: string | null;
  preferences: { locale: string; timezone: string; theme: string };
}

export interface ApiApplication {
  key: string;
  name?: string;
  available?: boolean;
  active?: boolean;
  [field: string]: unknown;
}

export type ApiTransactionKind = 'income' | 'expense' | 'transfer' | 'adjustment';

export interface ApiTransaction {
  id: string;
  kind: ApiTransactionKind;
  status: 'posted' | 'voided';
  concept: string;
  amount_minor: number;
  currency: string;
  compensated_minor: number;
  net_amount_minor: number;
  compensations: { transaction_id: string; concept: string; kind: 'income' | 'expense'; amount_minor: number }[];
  occurred_at: string;
  category: { id: string; code?: string | null; label: string } | null;
  /** Only the automatic mail reader fills it; `category` stays null until the user confirms. */
  suggested_category?: { id: string; code: string | null; label: string; confidence: 'alta' | 'media' | 'baja' } | null;
  is_internal?: boolean;
  receipt?: ApiReceipt | null;
  dismissed_duplicate_ids?: string[];
  dismissed_compensation_ids?: string[];
  subscription: { id: string; name: string } | null;
  financial_account: { id: string; name: string } | null;
  original_concept: string | null;
  notes: string | null;
  source: string | null;
  tax: { kind: string | null; label: string | null; source: 'user' | 'ai' | null; user_mark: string | null; suggested: string | null };
  entries: { wallet_id: string; wallet_name: string | null; amount_minor: number }[];
  created_at: string;
  updated_at: string;
  voided_at: string | null;
}

export type ApiWalletType = 'standard' | 'primary' | 'subscriptions' | 'cash' | 'internal';
export type ApiAllocationType = 'fixed' | 'percentage' | 'remainder' | 'none';

export interface ApiWallet {
  id: string;
  name: string;
  currency: string;
  wallet_type: ApiWalletType;
  allocation_type: ApiAllocationType;
  fixed_allocation_minor: number | null;
  allocation_basis_points: number | null;
  goal_amount_minor: number | null;
  cap_at_goal: boolean;
  top_up_source_wallet_id: string | null;
  top_up_target_minor: number | null;
  extra_allocation_minor: number | null;
  extra_allocation_months: number[] | null;
  debt: { lender_wallet_id: string; lender_wallet_name: string | null; outstanding_minor: number } | null;
  debt_installment_minor: number | null;
  sort_order: number;
  is_active: boolean;
  balance_minor: number;
  created_at: string;
  updated_at: string;
}

export type ApiWalletInput = Partial<Pick<ApiWallet,
  'name' | 'wallet_type' | 'allocation_type' | 'fixed_allocation_minor' | 'allocation_basis_points' | 'goal_amount_minor'
  | 'cap_at_goal' | 'top_up_source_wallet_id' | 'top_up_target_minor' | 'extra_allocation_minor' | 'extra_allocation_months' | 'is_active'>>;

export type ApiSubscriptionFrequency = 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export interface ApiSubscription {
  id: string;
  name: string;
  total_amount_minor: number;
  user_amount_minor: number | null;
  currency: string;
  frequency: ApiSubscriptionFrequency;
  start_date: string;
  payment_day: number;
  category: string;
  color: string;
  is_active: boolean;
  cancel_effective_date: string | null;
  effectively_active: boolean;
  wallet_id: string | null;
  wallet_name: string | null;
  monthly_equivalent_minor: number;
  next_charge_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiCategory {
  id: string;
  code: string | null;
  label: string;
  kind: 'expense' | 'income' | 'both';
  is_system: boolean;
}

export interface ApiBank {
  id: string;
  name: string;
  catalog_key: string | null;
  currency: string;
  is_active: boolean;
  anchor_balance_minor: number | null;
  anchored_at: string | null;
  last_offset_minor: number | null;
  estimated_balance_minor?: number | null;
  [field: string]: unknown;
}

export interface ApiSettings {
  base_currency: string;
  period_start: number | 'payroll' | string;
  weekly_hours: number | null;
  small_purchase_threshold_minor: number;
  highlighted_figure: string | null;
  has_pin: boolean;
  pin_locked_until: string | null;
}

export type ApiBankEmailStatus = 'pending' | 'processing' | 'processed' | 'failed' | 'needs_review' | 'discarded';

export interface ApiBankEmail {
  id: string;
  gmail_account: string | null;
  gmail_message_id: string;
  gmail_thread_id: string | null;
  gmail_url: string | null;
  sender: string | null;
  subject: string | null;
  received_at: string | null;
  status: ApiBankEmailStatus;
  error_reason: string | null;
  attempts: number;
  transaction_ids: string[] | null;
  processed_at: string | null;
  created_at: string;
  updated_at: string;
  body?: string | null;
  extracted_movements?: unknown;
}

export interface ApiReceipt {
  transaction_id: string;
  merchant: string;
  total_minor: number;
  lines: { description: string; quantity: number; amount_minor: number; people: number[] }[];
  people: { name: string; is_me: boolean; amount_minor?: number; paid: boolean }[] | null;
  scanned_at: string | null;
}

/** Websocket notice: never carries amounts or concepts, only what to refetch. */
export interface ResourceChangedEvent {
  app: string;
  resource: string;
  action: string;
  ids: string[];
}
