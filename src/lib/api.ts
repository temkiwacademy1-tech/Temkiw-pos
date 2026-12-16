import type {
  AuthBootstrapStatus,
  AuthSession,
  PaymentMethod,
  PosSnapshot,
  Product,
  Receipt,
  ShopSettings,
  StaffAccountPublic,
  UserRole,
} from '../types.ts';

let memoryToken: string | null = null;

export function setMemoryAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getMemoryAuthToken(): string | null {
  return memoryToken;
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `คำขอไม่สำเร็จ (${res.status})`);
  }
  return data as T;
}

export const posApi = {
  getBootstrap: () => requestJson<AuthBootstrapStatus>('/api/auth/bootstrap'),

  setupOwner: (displayName: string, passcode: string) =>
    requestJson<AuthSession>('/api/auth/setup-owner', {
      method: 'POST',
      body: JSON.stringify({ displayName, passcode }),
    }),

  login: (role: UserRole, passcode: string, username?: string) =>
    requestJson<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ role, passcode, username }),
    }),

  getSnapshot: () => requestJson<PosSnapshot>('/api/pos/snapshot'),

  startTable: (tableId: string) =>
    requestJson<PosSnapshot>(`/api/tables/${encodeURIComponent(tableId)}/start`, {
      method: 'POST',
    }),

  pauseTable: (tableId: string) =>
    requestJson<PosSnapshot>(`/api/tables/${encodeURIComponent(tableId)}/pause`, {
      method: 'POST',
    }),

  updateTableNote: (tableId: string, customerNote: string) =>
    requestJson<PosSnapshot>(`/api/tables/${encodeURIComponent(tableId)}/note`, {
      method: 'POST',
      body: JSON.stringify({ customerNote }),
    }),

  carryOverRound: (
    tableId: string,
    autoStartNewRound: boolean,
    note?: string,
    targetTableId?: string
  ) =>
    requestJson<PosSnapshot>(`/api/tables/${encodeURIComponent(tableId)}/carry-over`, {
      method: 'POST',
      body: JSON.stringify({ autoStartNewRound, note, targetTableId }),
    }),

  removeCarriedRound: (tableId: string, roundId: string) =>
    requestJson<PosSnapshot>(
      `/api/tables/${encodeURIComponent(tableId)}/carried-rounds/${encodeURIComponent(roundId)}`,
      { method: 'DELETE' }
    ),

  transferTable: (fromTableId: string, toTableId: string) =>
    requestJson<PosSnapshot>(`/api/tables/${encodeURIComponent(fromTableId)}/transfer`, {
      method: 'POST',
      body: JSON.stringify({ toTableId }),
    }),

  addItemToTable: (tableId: string, productId: string, quantity: number) =>
    requestJson<PosSnapshot>(`/api/tables/${encodeURIComponent(tableId)}/items`, {
      method: 'POST',
      body: JSON.stringify({ productId, quantity }),
    }),

  updatePendingItemQty: (tableId: string, itemId: string, quantity: number) =>
    requestJson<PosSnapshot>(
      `/api/tables/${encodeURIComponent(tableId)}/items/${encodeURIComponent(itemId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      }
    ),

  checkoutTable: (
    tableId: string,
    payload: {
      customerName: string;
      discountAmount: number;
      discountNote: string;
      paymentMethod: PaymentMethod;
      cashReceived: number;
    }
  ) =>
    requestJson<{ receipt: Receipt; snapshot: PosSnapshot }>(
      `/api/tables/${encodeURIComponent(tableId)}/checkout`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  checkoutWalkIn: (payload: {
    items: Array<{ productId: string; quantity: number }>;
    customerName: string;
    discountAmount: number;
    discountNote: string;
    paymentMethod: PaymentMethod;
    cashReceived: number;
  }) =>
    requestJson<{ receipt: Receipt; snapshot: PosSnapshot }>('/api/walkin/checkout', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  voidReceipt: (receiptId: string, reason: string) =>
    requestJson<{ receipt: Receipt; snapshot: PosSnapshot }>(
      `/api/receipts/${encodeURIComponent(receiptId)}/void`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  createProduct: (payload: Partial<Product>) =>
    requestJson<{ product: Product; snapshot: PosSnapshot }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProduct: (id: string, payload: Partial<Product>) =>
    requestJson<{ product: Product; snapshot: PosSnapshot }>(
      `/api/products/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  deleteProduct: (id: string) =>
    requestJson<PosSnapshot>(`/api/products/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  adjustStock: (id: string, delta: number, note: string) =>
    requestJson<{ product: Product; snapshot: PosSnapshot }>(
      `/api/products/${encodeURIComponent(id)}/adjust-stock`,
      {
        method: 'POST',
        body: JSON.stringify({ delta, note }),
      }
    ),

  updateSettings: (
    settings: Partial<ShopSettings>,
    tableRates: Array<{ id: string; name?: string; hourlyRate: number }>
  ) =>
    requestJson<PosSnapshot>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings, tableRates }),
    }),

  createStaff: (username: string, displayName: string, pin: string) =>
    requestJson<{ staff: StaffAccountPublic; snapshot: PosSnapshot }>('/api/staff', {
      method: 'POST',
      body: JSON.stringify({ username, displayName, pin }),
    }),

  updateStaff: (
    staffId: string,
    updates: { displayName?: string; isActive?: boolean; newPin?: string }
  ) =>
    requestJson<{ staff: StaffAccountPublic; snapshot: PosSnapshot }>(
      `/api/staff/${encodeURIComponent(staffId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      }
    ),
};
