export type UserRole = 'owner' | 'staff';

export type TableCategory = 'standard' | 'electric' | 'vip';

export type TableStatus = 'idle' | 'running' | 'paused';

export type PaymentMethod = 'cash' | 'transfer' | 'card';

export interface CarriedRound {
  id: string;
  roundNumber: number;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  hourlyRate: number;
  fee: number;
  note?: string;
}

export interface PendingOrderItem {
  id: string;
  productId: string;
  name: string;
  category: string;
  unitPrice: number;
  quantity: number;
  addedAt: number;
  addedBy: string;
}

export interface TableState {
  id: string;
  name: string;
  category: TableCategory;
  hourlyRate: number;
  status: TableStatus;
  currentRoundNumber: number;
  startedAt: number | null;
  accumulatedMs: number;
  carriedRounds: CarriedRound[];
  pendingItems: PendingOrderItem[];
  customerNote: string;
  updatedAt: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  minStock: number;
  trackStock: boolean;
  isActive: boolean;
  updatedAt: number;
}

export type StockMovementType =
  | 'sale'
  | 'restock'
  | 'adjust'
  | 'void_return'
  | 'tab_add'
  | 'tab_remove';

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  delta: number;
  balanceAfter: number;
  type: StockMovementType;
  note: string;
  actorName: string;
  createdAt: number;
}

export interface ReceiptItemLine {
  kind: 'table_round' | 'product';
  label: string;
  detail?: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface Receipt {
  id: string;
  receiptNo: string;
  sourceType: 'table' | 'walkin';
  tableId: string | null;
  tableName: string;
  customerName: string;
  cashierName: string;
  cashierRole: UserRole;
  lines: ReceiptItemLine[];
  tableSubtotal: number;
  itemsSubtotal: number;
  discountAmount: number;
  discountNote: string;
  grandTotal: number;
  paymentMethod: PaymentMethod;
  cashReceived: number;
  changeAmount: number;
  slipVerified?: boolean;
  slipRef?: string;
  slipSender?: string;
  status: 'paid' | 'voided';
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: number;
  createdAt: number;
}

export interface StaffAccountPublic {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: number;
}

export interface ShopSettings {
  shopName: string;
  subtitle: string;
  address: string;
  phone: string;
  taxId: string;
  promptPayId: string;
  receiptFooter: string;
  minimumMinutes: number;
  roundingStepBaht: number;
}

export interface AuthBootstrapStatus {
  ownerConfigured: boolean;
  envOwnerPreset: boolean;
  staffList: Array<{ username: string; displayName: string }>;
}

export interface AuthSession {
  token: string;
  user: StaffAccountPublic;
}

export interface PosSnapshot {
  tables: TableState[];
  products: Product[];
  stockMovements: StockMovement[];
  receipts: Receipt[];
  settings: ShopSettings;
  staff: StaffAccountPublic[];
  serverTime: number;
}
