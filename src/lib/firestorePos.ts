import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { calculateTableFee, formatDurationThai } from './billing.ts';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  CarriedRound,
  PaymentMethod,
  Product,
  Receipt,
  ReceiptItemLine,
  ShopSettings,
  StaffAccountPublic,
  TableState,
  UserRole,
} from '../types.ts';

export const SHOP_ID = 'temkiw-academy';
export const PRIMARY_OWNER_EMAIL = 'temkiwacademy1@gmail.com';

const TABLE_ORDER = [
  'table-1',
  'table-2',
  'table-3',
  'table-4',
  'table-electric',
  'table-vip',
];

export interface ShopAccessEntry {
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
}

function getUidOrThrow(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('กรุณาเข้าสู่ระบบด้วย Google Account ก่อนทำรายการ');
  }
  return uid;
}

function randomId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
}

export async function hashPinWeb(pin: string): Promise<string> {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const salt = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const encoded = new TextEncoder().encode(`${salt}:${pin.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const hashHex = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  return `${salt}:${hashHex}`;
}

export async function verifyPinWeb(pin: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expected] = parts;
  if (!salt || !expected) return false;
  const encoded = new TextEncoder().encode(`${salt}:${pin.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const actualHex = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  return actualHex === expected;
}

function formatDateStamp(epochMs: number): string {
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function defaultTablesSeed(now: number): Array<Omit<TableState, 'updatedAt'> & { updatedAtMs: number }> {
  return [
    {
      id: 'table-1',
      name: 'โต๊ะ 1',
      category: 'standard',
      hourlyRate: 120,
      status: 'idle',
      currentRoundNumber: 1,
      startedAt: null,
      accumulatedMs: 0,
      carriedRounds: [],
      pendingItems: [],
      customerNote: '',
      updatedAtMs: now,
    },
    {
      id: 'table-2',
      name: 'โต๊ะ 2',
      category: 'standard',
      hourlyRate: 120,
      status: 'idle',
      currentRoundNumber: 1,
      startedAt: null,
      accumulatedMs: 0,
      carriedRounds: [],
      pendingItems: [],
      customerNote: '',
      updatedAtMs: now,
    },
    {
      id: 'table-3',
      name: 'โต๊ะ 3',
      category: 'standard',
      hourlyRate: 120,
      status: 'idle',
      currentRoundNumber: 1,
      startedAt: null,
      accumulatedMs: 0,
      carriedRounds: [],
      pendingItems: [],
      customerNote: '',
      updatedAtMs: now,
    },
    {
      id: 'table-4',
      name: 'โต๊ะ 4',
      category: 'standard',
      hourlyRate: 120,
      status: 'idle',
      currentRoundNumber: 1,
      startedAt: null,
      accumulatedMs: 0,
      carriedRounds: [],
      pendingItems: [],
      customerNote: '',
      updatedAtMs: now,
    },
    {
      id: 'table-electric',
      name: 'โต๊ะไฟฟ้า',
      category: 'electric',
      hourlyRate: 180,
      status: 'idle',
      currentRoundNumber: 1,
      startedAt: null,
      accumulatedMs: 0,
      carriedRounds: [],
      pendingItems: [],
      customerNote: '',
      updatedAtMs: now,
    },
    {
      id: 'table-vip',
      name: 'ห้อง VIP',
      category: 'vip',
      hourlyRate: 300,
      status: 'idle',
      currentRoundNumber: 1,
      startedAt: null,
      accumulatedMs: 0,
      carriedRounds: [],
      pendingItems: [],
      customerNote: '',
      updatedAtMs: now,
    },
  ];
}

function defaultProductsSeed(now: number): Array<Omit<Product, 'updatedAt'> & { updatedAtMs: number }> {
  return [
    {
      id: 'prod-water',
      sku: 'DRK-001',
      name: 'น้ำดื่มเย็น (ขวด)',
      category: 'เครื่องดื่ม',
      price: 15,
      cost: 6,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-cola',
      sku: 'DRK-002',
      name: 'โค้ก / เป๊ปซี่ (กระป๋อง)',
      category: 'เครื่องดื่ม',
      price: 25,
      cost: 13,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-energy',
      sku: 'DRK-003',
      name: 'เครื่องดื่มชูกำลัง / เกลือแร่',
      category: 'เครื่องดื่ม',
      price: 25,
      cost: 12,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-coffee',
      sku: 'DRK-004',
      name: 'อเมริกาโน่เย็น / กาแฟสด',
      category: 'เครื่องดื่ม',
      price: 55,
      cost: 20,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-ice',
      sku: 'DRK-005',
      name: 'น้ำแข็ง (ถังเล็ก)',
      category: 'เครื่องดื่ม',
      price: 20,
      cost: 5,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-snack-1',
      sku: 'FOD-001',
      name: 'เลย์ / ขนมขบเคี้ยว',
      category: 'อาหารว่าง',
      price: 30,
      cost: 18,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-noodle',
      sku: 'FOD-002',
      name: 'มาม่าคัพ / บะหมี่ถ้วยร้อน',
      category: 'อาหารว่าง',
      price: 35,
      cost: 16,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-chalk',
      sku: 'EQP-001',
      name: 'ชอล์กฝนหัวคิว Triangle (ก้อน)',
      category: 'อุปกรณ์คิว',
      price: 45,
      cost: 22,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-glove',
      sku: 'EQP-002',
      name: 'ถุงมือสนุกเกอร์ 3 นิ้ว',
      category: 'อุปกรณ์คิว',
      price: 120,
      cost: 65,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-cue-rent',
      sku: 'SRV-001',
      name: 'เช่าไม้คิวโปรประจำรอบ',
      category: 'บริการ/เช่า',
      price: 60,
      cost: 0,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
    {
      id: 'prod-tip-change',
      sku: 'SRV-002',
      name: 'บริการเปลี่ยนหัวคิว (รวมค่าแรง)',
      category: 'บริการ/เช่า',
      price: 250,
      cost: 100,
      stock: 0,
      minStock: 0,
      trackStock: false,
      isActive: true,
      updatedAtMs: now,
    },
  ];
}

export async function resolveCloudAccess(
  uid: string,
  email: string | null,
  emailVerified: boolean
): Promise<{
  authorized: boolean;
  cloudRole: UserRole | null;
  displayName: string;
  shopInitialized: boolean;
}> {
  if (!email || !emailVerified) {
    return { authorized: false, cloudRole: null, displayName: '', shopInitialized: false };
  }
  const normalizedEmail = email.toLowerCase();
  let cloudRole: UserRole | null = null;
  let displayName = auth.currentUser?.displayName || normalizedEmail;

  if (normalizedEmail === PRIMARY_OWNER_EMAIL) {
    cloudRole = 'owner';
  } else {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists()) {
        cloudRole = 'owner';
      }
    } catch {
      // Not an admin, check shopAccess next
    }
    if (!cloudRole) {
      try {
        const accessSnap = await getDoc(doc(db, 'shopAccess', normalizedEmail));
        if (accessSnap.exists()) {
          const data = accessSnap.data() as ShopAccessEntry;
          if (data.isActive) {
            cloudRole = data.role === 'owner' ? 'owner' : 'staff';
            if (data.displayName) displayName = data.displayName;
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `shopAccess/${normalizedEmail}`);
      }
    }
  }

  if (!cloudRole) {
    return { authorized: false, cloudRole: null, displayName, shopInitialized: false };
  }

  let shopInitialized = false;
  try {
    const settingsSnap = await getDoc(doc(db, 'shopSettings', 'main'));
    shopInitialized = settingsSnap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'shopSettings/main');
  }

  return { authorized: true, cloudRole, displayName, shopInitialized };
}

export async function initializeFirestoreShop(
  ownerDisplayName: string,
  ownerPin: string
): Promise<void> {
  const uid = getUidOrThrow();
  const cleanName = ownerDisplayName.trim().slice(0, 80) || 'เจ้าของร้าน TEMKIW';
  const cleanPin = ownerPin.trim();
  if (cleanPin.length < 4 || cleanPin.length > 64) {
    throw new Error('รหัส PIN เจ้าของร้านต้องมีความยาว 4–64 ตัวอักษร');
  }

  const existing = await getDoc(doc(db, 'shopSettings', 'main'));
  if (existing.exists()) {
    return;
  }

  const now = Date.now();
  const pinHash = await hashPinWeb(cleanPin);
  const batch = writeBatch(db);

  batch.set(doc(db, 'shopSettings', 'main'), {
    shopId: SHOP_ID,
    shopName: 'TEMKIW ACADEMY',
    subtitle: 'Snooker Club & Training Academy',
    address: 'TEMKIW ACADEMY · กรุณาตั้งค่าที่อยู่ร้านในเมนูตั้งค่า',
    phone: '080-000-0000',
    taxId: '',
    promptPayId: '',
    receiptFooter: 'ขอบคุณที่ใช้บริการ TEMKIW ACADEMY · ขอให้สนุกกับการฝึกซ้อม',
    minimumMinutes: 0,
    roundingStepBaht: 1,
    ownerDisplayName: cleanName,
    receiptSequenceDate: '',
    receiptSequenceCounter: 0,
    updatedByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'ownerSecurity', 'pin'), {
    shopId: SHOP_ID,
    ownerDisplayName: cleanName,
    pinHash,
    updatedByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const t of defaultTablesSeed(now)) {
    batch.set(doc(db, 'tables', t.id), {
      shopId: SHOP_ID,
      ...t,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const p of defaultProductsSeed(now)) {
    batch.set(doc(db, 'products', p.id), {
      shopId: SHOP_ID,
      ...p,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'shopSettings/main');
  }
}

export async function verifyOwnerTerminalPin(pin: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'ownerSecurity', 'pin'));
    if (!snap.exists()) return false;
    const data = snap.data() as { pinHash?: string };
    if (!data.pinHash) return false;
    return verifyPinWeb(pin, data.pinHash);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'ownerSecurity/pin');
  }
}

export async function updateOwnerTerminalPin(newPin: string): Promise<void> {
  const uid = getUidOrThrow();
  const cleanPin = newPin.trim();
  if (cleanPin.length < 4 || cleanPin.length > 64) {
    throw new Error('รหัส PIN ใหม่ต้องมี 4–64 ตัวอักษร');
  }
  const pinHash = await hashPinWeb(cleanPin);
  try {
    await updateDoc(doc(db, 'ownerSecurity', 'pin'), {
      pinHash,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'ownerSecurity/pin');
  }
}

export function subscribePosData(
  cloudRole: UserRole,
  handlers: {
    onSettings: (settings: ShopSettings, ownerDisplayName: string) => void;
    onTables: (tables: TableState[]) => void;
    onProducts: (products: Product[]) => void;
    onReceipts: (receipts: Receipt[]) => void;
    onStaff: (staff: StaffAccountPublic[]) => void;
    onAccessList: (list: ShopAccessEntry[]) => void;
    onError: (err: Error) => void;
  }
): () => void {
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'shopSettings', 'main'),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        handlers.onSettings(
          {
            shopName: String(d.shopName || 'TEMKIW ACADEMY'),
            subtitle: String(d.subtitle || ''),
            address: String(d.address || ''),
            phone: String(d.phone || ''),
            taxId: String(d.taxId || ''),
            promptPayId: String(d.promptPayId || ''),
            receiptFooter: String(d.receiptFooter || ''),
            minimumMinutes: Number(d.minimumMinutes || 0),
            roundingStepBaht: Number(d.roundingStepBaht || 1),
          },
          String(d.ownerDisplayName || 'เจ้าของร้าน TEMKIW')
        );
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, 'shopSettings/main');
        } catch (wrapped) {
          handlers.onError(wrapped as Error);
        }
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'tables'), where('shopId', '==', SHOP_ID), limit(20)),
      (snap) => {
        const list: TableState[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            name: String(d.name || ''),
            category: (d.category || 'standard') as TableState['category'],
            hourlyRate: Number(d.hourlyRate || 0),
            status: (d.status || 'idle') as TableState['status'],
            currentRoundNumber: Number(d.currentRoundNumber || 1),
            startedAt: d.startedAt === null || d.startedAt === undefined ? null : Number(d.startedAt),
            accumulatedMs: Number(d.accumulatedMs || 0),
            carriedRounds: Array.isArray(d.carriedRounds) ? (d.carriedRounds as CarriedRound[]) : [],
            pendingItems: Array.isArray(d.pendingItems) ? d.pendingItems : [],
            customerNote: String(d.customerNote || ''),
            updatedAt: Number(d.updatedAtMs || Date.now()),
          };
        });
        list.sort((a, b) => {
          const ia = TABLE_ORDER.indexOf(a.id);
          const ib = TABLE_ORDER.indexOf(b.id);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
        handlers.onTables(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'tables');
        } catch (wrapped) {
          handlers.onError(wrapped as Error);
        }
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'products'), where('shopId', '==', SHOP_ID), limit(200)),
      (snap) => {
        const list: Product[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            sku: String(d.sku || ''),
            name: String(d.name || ''),
            category: String(d.category || ''),
            price: Number(d.price || 0),
            cost: Number(d.cost || 0),
            stock: Number(d.stock || 0),
            minStock: Number(d.minStock || 0),
            trackStock: Boolean(d.trackStock ?? false),
            isActive: Boolean(d.isActive ?? true),
            updatedAt: Number(d.updatedAtMs || Date.now()),
          };
        });
        list.sort((a, b) => a.category.localeCompare(b.category, 'th') || a.name.localeCompare(b.name, 'th'));
        handlers.onProducts(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'products');
        } catch (wrapped) {
          handlers.onError(wrapped as Error);
        }
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'receipts'), where('shopId', '==', SHOP_ID), limit(200)),
      (snap) => {
        const list: Receipt[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            receiptNo: String(d.receiptNo || ''),
            sourceType: (d.sourceType || 'table') as Receipt['sourceType'],
            tableId: d.tableId === null || d.tableId === undefined ? null : String(d.tableId),
            tableName: String(d.tableName || ''),
            customerName: String(d.customerName || ''),
            cashierName: String(d.cashierName || ''),
            cashierRole: (d.cashierRole || 'staff') as UserRole,
            lines: Array.isArray(d.lines) ? d.lines : [],
            tableSubtotal: Number(d.tableSubtotal || 0),
            itemsSubtotal: Number(d.itemsSubtotal || 0),
            discountAmount: Number(d.discountAmount || 0),
            discountNote: String(d.discountNote || ''),
            grandTotal: Number(d.grandTotal || 0),
            paymentMethod: (d.paymentMethod || 'cash') as PaymentMethod,
            cashReceived: Number(d.cashReceived || 0),
            changeAmount: Number(d.changeAmount || 0),
            ...(d.slipVerified === true ? { slipVerified: true } : {}),
            ...(d.slipRef ? { slipRef: String(d.slipRef) } : {}),
            ...(d.slipSender ? { slipSender: String(d.slipSender) } : {}),
            status: (d.status || 'paid') as Receipt['status'],
            ...(d.voidReason ? { voidReason: String(d.voidReason) } : {}),
            ...(d.voidedBy ? { voidedBy: String(d.voidedBy) } : {}),
            ...(d.voidedAtMs ? { voidedAt: Number(d.voidedAtMs) } : {}),
            createdAt: Number(d.createdAtMs || Date.now()),
          };
        });
        list.sort((a, b) => b.createdAt - a.createdAt);
        handlers.onReceipts(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'receipts');
        } catch (wrapped) {
          handlers.onError(wrapped as Error);
        }
      }
    )
  );

  if (cloudRole === 'owner') {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'staffMembers'), where('shopId', '==', SHOP_ID), limit(50)),
        (snap) => {
          const list: StaffAccountPublic[] = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: String(d.id || docSnap.id),
              username: String(d.username || ''),
              displayName: String(d.displayName || ''),
              role: 'staff',
              isActive: Boolean(d.isActive ?? true),
              createdAt: Number(d.createdAtMs || Date.now()),
            };
          });
          list.sort((a, b) => a.createdAt - b.createdAt);
          handlers.onStaff(list);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'staffMembers');
          } catch (wrapped) {
            handlers.onError(wrapped as Error);
          }
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'shopAccess'), where('role', 'in', ['staff', 'owner']), limit(50)),
        (snap) => {
          const list: ShopAccessEntry[] = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              email: String(d.email || docSnap.id),
              displayName: String(d.displayName || ''),
              role: d.role === 'owner' ? 'owner' : 'staff',
              isActive: Boolean(d.isActive ?? true),
            };
          });
          handlers.onAccessList(list);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'shopAccess');
          } catch (wrapped) {
            handlers.onError(wrapped as Error);
          }
        }
      )
    );
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function verifyStaffPinLogin(
  username: string,
  pin: string
): Promise<StaffAccountPublic> {
  const cleanUser = username.trim().toLowerCase();
  const snap = await getDoc(doc(db, 'staffMembers', `staff-${cleanUser}`));
  if (!snap.exists()) {
    throw new Error('ไม่พบบัญชีพนักงานนี้');
  }
  const d = snap.data() as {
    id: string;
    username: string;
    displayName: string;
    isActive: boolean;
    pinHash: string;
    createdAtMs: number;
  };
  if (!d.isActive) {
    throw new Error('บัญชีพนักงานนี้ถูกระงับการใช้งาน');
  }
  const ok = await verifyPinWeb(pin, d.pinHash);
  if (!ok) {
    throw new Error('รหัส PIN พนักงานไม่ถูกต้อง');
  }
  return {
    id: d.id,
    username: d.username,
    displayName: d.displayName,
    role: 'staff',
    isActive: d.isActive,
    createdAt: d.createdAtMs,
  };
}

export const firestorePosApi = {
  async startTable(tableId: string): Promise<void> {
    const ref = doc(db, 'tables', tableId);
    const now = Date.now();
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('ไม่พบโต๊ะที่ระบุ');
        const d = snap.data();
        if (d.status === 'running') return;
        tx.update(ref, {
          status: 'running',
          startedAt: now,
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${tableId}`);
    }
  },

  async pauseTable(tableId: string): Promise<void> {
    const ref = doc(db, 'tables', tableId);
    const now = Date.now();
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('ไม่พบโต๊ะที่ระบุ');
        const d = snap.data();
        if (d.status !== 'running' || d.startedAt === null || d.startedAt === undefined) return;
        const added = Math.max(0, now - Number(d.startedAt));
        tx.update(ref, {
          accumulatedMs: Number(d.accumulatedMs || 0) + added,
          startedAt: null,
          status: 'paused',
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${tableId}`);
    }
  },

  async updateTableNote(tableId: string, customerNote: string): Promise<void> {
    const ref = doc(db, 'tables', tableId);
    try {
      await updateDoc(ref, {
        customerNote: customerNote.trim().slice(0, 120),
        updatedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${tableId}`);
    }
  },

  async carryOverRound(
    tableId: string,
    autoStartNewRound: boolean,
    note?: string,
    targetTableId?: string,
    settings?: ShopSettings
  ): Promise<void> {
    const destId = targetTableId && targetTableId.trim() ? targetTableId.trim() : tableId;
    const movingToAnotherTable = destId !== tableId;
    const srcRef = doc(db, 'tables', tableId);
    const destRef = doc(db, 'tables', destId);
    const settingsRef = doc(db, 'shopSettings', 'main');
    const now = Date.now();

    try {
      await runTransaction(db, async (tx) => {
        const srcSnap = await tx.get(srcRef);
        if (!srcSnap.exists()) throw new Error('ไม่พบโต๊ะที่ระบุ');
        const src = srcSnap.data();
        const destSnap = movingToAnotherTable ? await tx.get(destRef) : null;
        if (movingToAnotherTable && (!destSnap || !destSnap.exists())) {
          throw new Error('ไม่พบโต๊ะปลายทาง');
        }

        let minMins = settings?.minimumMinutes ?? 0;
        let roundStep = settings?.roundingStepBaht ?? 1;
        if (!settings) {
          const sSnap = await tx.get(settingsRef);
          if (sSnap.exists()) {
            minMins = Number(sSnap.data().minimumMinutes || 0);
            roundStep = Number(sSnap.data().roundingStepBaht || 1);
          }
        }

        const accMs = Number(src.accumulatedMs || 0);
        const startedAt =
          src.startedAt === null || src.startedAt === undefined ? null : Number(src.startedAt);
        const elapsedMs =
          src.status === 'running' && startedAt !== null
            ? accMs + Math.max(0, now - startedAt)
            : accMs;

        if (elapsedMs <= 0) {
          throw new Error('โต๊ะนี้ยังไม่มีเวลาเล่นสำหรับค้างยอด');
        }

        const dest = destSnap?.data();
        if (
          movingToAnotherTable &&
          dest &&
          (dest.status !== 'idle' ||
            Number(dest.accumulatedMs || 0) > 0 ||
            (Array.isArray(dest.carriedRounds) && dest.carriedRounds.length > 0) ||
            (Array.isArray(dest.pendingItems) && dest.pendingItems.length > 0))
        ) {
          throw new Error(`${String(dest.name)} กำลังใช้งานหรือมีบิลค้างอยู่ กรุณาเลือกโต๊ะที่ว่าง`);
        }

        const hourlyRate = Number(src.hourlyRate || 0);
        const roundNumber = Number(src.currentRoundNumber || 1);
        const fee = calculateTableFee(elapsedMs, hourlyRate, minMins, roundStep);
        const roundStartedAt = startedAt !== null ? startedAt - accMs : now - elapsedMs;
        const cleanNote = note?.trim().slice(0, 100) || '';
        const combinedNote = movingToAnotherTable
          ? cleanNote
            ? `จาก ${String(src.name)} · ${cleanNote}`
            : `จาก ${String(src.name)}`
          : cleanNote;

        const carried: CarriedRound = {
          id: randomId('rnd'),
          roundNumber,
          startedAt: roundStartedAt,
          endedAt: now,
          durationMs: elapsedMs,
          hourlyRate,
          fee,
          ...(combinedNote ? { note: combinedNote } : {}),
        };

        const existingCarried = Array.isArray(src.carriedRounds)
          ? (src.carriedRounds as CarriedRound[])
          : [];
        const existingItems = Array.isArray(src.pendingItems) ? src.pendingItems : [];

        if (movingToAnotherTable) {
          tx.update(destRef, {
            carriedRounds: [...existingCarried, carried].slice(0, 40),
            pendingItems: existingItems.slice(0, 80),
            customerNote: String(src.customerNote || ''),
            currentRoundNumber: roundNumber + 1,
            accumulatedMs: 0,
            startedAt: autoStartNewRound ? now : null,
            status: autoStartNewRound ? 'running' : 'idle',
            updatedAtMs: now,
            updatedAt: serverTimestamp(),
          });

          tx.update(srcRef, {
            status: 'idle',
            currentRoundNumber: 1,
            startedAt: null,
            accumulatedMs: 0,
            carriedRounds: [],
            pendingItems: [],
            customerNote: '',
            updatedAtMs: now,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.update(srcRef, {
            carriedRounds: [...existingCarried, carried].slice(0, 40),
            currentRoundNumber: roundNumber + 1,
            accumulatedMs: 0,
            startedAt: autoStartNewRound ? now : null,
            status: autoStartNewRound ? 'running' : 'idle',
            updatedAtMs: now,
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${tableId}`);
    }
  },

  async removeCarriedRound(tableId: string, roundId: string): Promise<void> {
    const ref = doc(db, 'tables', tableId);
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('ไม่พบโต๊ะที่ระบุ');
        const list = Array.isArray(snap.data().carriedRounds)
          ? (snap.data().carriedRounds as CarriedRound[])
          : [];
        const next = list.filter((r) => r.id !== roundId);
        tx.update(ref, {
          carriedRounds: next,
          updatedAtMs: Date.now(),
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${tableId}`);
    }
  },

  async transferTable(fromId: string, toId: string): Promise<void> {
    if (fromId === toId) throw new Error('กรุณาเลือกโต๊ะปลายทางอื่น');
    const fromRef = doc(db, 'tables', fromId);
    const toRef = doc(db, 'tables', toId);
    const now = Date.now();
    try {
      await runTransaction(db, async (tx) => {
        const fromSnap = await tx.get(fromRef);
        const toSnap = await tx.get(toRef);
        if (!fromSnap.exists() || !toSnap.exists()) throw new Error('ไม่พบโต๊ะที่ระบุ');
        const from = fromSnap.data();
        const to = toSnap.data();
        if (
          to.status !== 'idle' ||
          Number(to.accumulatedMs || 0) > 0 ||
          (Array.isArray(to.carriedRounds) && to.carriedRounds.length > 0) ||
          (Array.isArray(to.pendingItems) && to.pendingItems.length > 0)
        ) {
          throw new Error('โต๊ะปลายทางต้องว่างอยู่เท่านั้นจึงจะย้ายโต๊ะได้');
        }
        tx.update(toRef, {
          status: from.status,
          currentRoundNumber: Number(from.currentRoundNumber || 1),
          startedAt: from.startedAt ?? null,
          accumulatedMs: Number(from.accumulatedMs || 0),
          carriedRounds: Array.isArray(from.carriedRounds) ? from.carriedRounds : [],
          pendingItems: Array.isArray(from.pendingItems) ? from.pendingItems : [],
          customerNote: String(from.customerNote || ''),
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        });
        tx.update(fromRef, {
          status: 'idle',
          currentRoundNumber: 1,
          startedAt: null,
          accumulatedMs: 0,
          carriedRounds: [],
          pendingItems: [],
          customerNote: '',
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${fromId}`);
    }
  },

  async addItemToTable(
    tableId: string,
    product: Product,
    quantity: number,
    actorName: string
  ): Promise<void> {
    const qty = Math.floor(Number(quantity));
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100) {
      throw new Error('จำนวนสินค้าต้องอยู่ระหว่าง 1–100');
    }
    const ref = doc(db, 'tables', tableId);
    const now = Date.now();
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('ไม่พบโต๊ะที่ระบุ');
        const items = Array.isArray(snap.data().pendingItems)
          ? ([...snap.data().pendingItems] as TableState['pendingItems'])
          : [];
        const existingIdx = items.findIndex((i) => i.productId === product.id);
        if (existingIdx !== -1) {
          items[existingIdx] = {
            ...items[existingIdx],
            quantity: items[existingIdx].quantity + qty,
          };
        } else {
          items.push({
            id: randomId('item'),
            productId: product.id,
            name: product.name,
            category: product.category,
            unitPrice: product.price,
            quantity: qty,
            addedAt: now,
            addedBy: actorName,
          });
        }
        tx.update(ref, {
          pendingItems: items.slice(0, 80),
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${tableId}`);
    }
  },

  async updatePendingItemQty(
    tableId: string,
    itemId: string,
    newQuantity: number
  ): Promise<void> {
    const targetQty = Math.floor(Number(newQuantity));
    if (!Number.isFinite(targetQty) || targetQty < 0 || targetQty > 200) {
      throw new Error('จำนวนสินค้าไม่ถูกต้อง');
    }
    const ref = doc(db, 'tables', tableId);
    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('ไม่พบโต๊ะที่ระบุ');
        const items = Array.isArray(snap.data().pendingItems)
          ? ([...snap.data().pendingItems] as TableState['pendingItems'])
          : [];
        const next =
          targetQty <= 0
            ? items.filter((i) => i.id !== itemId)
            : items.map((i) => (i.id === itemId ? { ...i, quantity: targetQty } : i));
        tx.update(ref, {
          pendingItems: next,
          updatedAtMs: Date.now(),
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tables/${tableId}`);
    }
  },

  async checkoutTable(
    tableId: string,
    payload: {
      customerName: string;
      discountAmount: number;
      discountNote: string;
      paymentMethod: PaymentMethod;
      cashReceived: number;
      slipVerified?: boolean;
      slipRef?: string;
      slipSender?: string;
    },
    actor: { displayName: string; role: UserRole },
    fallbackContext?: { table?: TableState | null; settings?: ShopSettings | null }
  ): Promise<Receipt> {
    const uid = getUidOrThrow();
    const tableRef = doc(db, 'tables', tableId);
    const settingsRef = doc(db, 'shopSettings', 'main');
    const receiptId = randomId('rec');
    const receiptRef = doc(db, 'receipts', receiptId);
    const now = Date.now();

    const safeNonNeg = (v: unknown, fallback = 0): number => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : fallback;
    };

    const buildReceiptFromSnapshots = (
      tableData: {
        name: unknown;
        hourlyRate: unknown;
        status: unknown;
        currentRoundNumber: unknown;
        startedAt: unknown;
        accumulatedMs: unknown;
        carriedRounds: unknown;
        pendingItems: unknown;
        customerNote: unknown;
      },
      settingsData: {
        minimumMinutes: unknown;
        roundingStepBaht: unknown;
        receiptSequenceDate?: unknown;
        receiptSequenceCounter?: unknown;
      },
      useTimestampSeqFallback: boolean
    ) => {
      const accMs = safeNonNeg(tableData.accumulatedMs, 0);
      const startedAtRaw = tableData.startedAt;
      const startedAt =
        startedAtRaw === null || startedAtRaw === undefined || !Number.isFinite(Number(startedAtRaw))
          ? null
          : Number(startedAtRaw);

      let activeElapsedMs =
        tableData.status === 'running' && startedAt !== null
          ? accMs + Math.max(0, now - startedAt)
          : accMs;

      const carriedRounds = Array.isArray(tableData.carriedRounds)
        ? (tableData.carriedRounds as CarriedRound[])
        : [];
      const pendingItems = Array.isArray(tableData.pendingItems)
        ? (tableData.pendingItems as TableState['pendingItems'])
        : [];

      // Guard against slight clock skew when another device started a running table
      if (
        tableData.status === 'running' &&
        activeElapsedMs <= 0 &&
        carriedRounds.length === 0 &&
        pendingItems.length === 0
      ) {
        activeElapsedMs = 1000;
      }

      const hourlyRate = safeNonNeg(tableData.hourlyRate, 0);
      const minMins = safeNonNeg(settingsData.minimumMinutes, 0);
      const roundStepRaw = Number(settingsData.roundingStepBaht || 1);
      const roundStep = [1, 5, 10].includes(roundStepRaw) ? roundStepRaw : 1;
      const tableName = String(tableData.name || tableId).trim().slice(0, 80) || 'โต๊ะสนุกเกอร์';

      const lines: ReceiptItemLine[] = [];
      let tableSubtotal = 0;

      for (const r of carriedRounds) {
        const fee = safeNonNeg(r.fee, 0);
        const dur = safeNonNeg(r.durationMs, 0);
        const rRate = safeNonNeg(r.hourlyRate, hourlyRate);
        const rNum = Math.max(1, Math.floor(safeNonNeg(r.roundNumber, 1)));
        lines.push({
          kind: 'table_round',
          label: `${tableName} · รอบที่ ${rNum} (ยอดค้าง)`.slice(0, 120),
          detail: `${formatDurationThai(dur)} @ ${rRate} บ./ชม.${r.note ? ` · ${String(r.note).slice(0, 60)}` : ''}`,
          quantity: 1,
          unitPrice: fee,
          total: fee,
        });
        tableSubtotal += fee;
      }

      if (activeElapsedMs > 0) {
        const activeFee = calculateTableFee(activeElapsedMs, hourlyRate, minMins, roundStep);
        const curRound = Math.max(1, Math.floor(safeNonNeg(tableData.currentRoundNumber, 1)));
        lines.push({
          kind: 'table_round',
          label: `${tableName} · รอบที่ ${curRound}`.slice(0, 120),
          detail: `${formatDurationThai(activeElapsedMs)} @ ${hourlyRate} บ./ชม.`,
          quantity: 1,
          unitPrice: activeFee,
          total: activeFee,
        });
        tableSubtotal += activeFee;
      }

      let itemsSubtotal = 0;
      for (const item of pendingItems) {
        const unitPrice = safeNonNeg(item.unitPrice, 0);
        const quantity = Math.max(1, Math.floor(safeNonNeg(item.quantity, 1)));
        const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
        lines.push({
          kind: 'product',
          label: String(item.name || 'สินค้า').trim().slice(0, 120) || 'สินค้า',
          detail: String(item.category || '').trim().slice(0, 80),
          quantity,
          unitPrice,
          total: lineTotal,
        });
        itemsSubtotal += lineTotal;
      }

      if (lines.length === 0) {
        throw new Error('ไม่มีค่าโต๊ะหรือสินค้าค้างชำระสำหรับปิดบิล');
      }

      const rawTotal = Math.round((tableSubtotal + itemsSubtotal) * 100) / 100;
      const requestedDiscount = safeNonNeg(payload.discountAmount, 0);
      const discountAmount = Math.max(0, Math.min(rawTotal, requestedDiscount));
      const grandTotal = Math.max(0, Math.round((rawTotal - discountAmount) * 100) / 100);
      const paymentMethod: PaymentMethod = ['cash', 'transfer', 'card'].includes(
        payload.paymentMethod
      )
        ? payload.paymentMethod
        : 'cash';

      const requestedCash = safeNonNeg(payload.cashReceived, grandTotal);
      const cashReceived =
        paymentMethod === 'cash' ? Math.max(grandTotal, requestedCash) : grandTotal;
      const changeAmount =
        paymentMethod === 'cash'
          ? Math.max(0, Math.round((cashReceived - grandTotal) * 100) / 100)
          : 0;

      const stamp = formatDateStamp(now);
      const nextCounter =
        String(settingsData.receiptSequenceDate || '') === stamp
          ? Math.min(999999, Math.max(1, Math.floor(safeNonNeg(settingsData.receiptSequenceCounter, 0)) + 1))
          : 1;

      const d = new Date(now);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      const receiptNo = useTimestampSeqFallback
        ? `TK-${stamp}-${hh}${mm}${ss}`.slice(0, 40)
        : `TK-${stamp}-${String(nextCounter).padStart(4, '0')}`.slice(0, 40);

      const customerName =
        String(payload.customerName || tableData.customerNote || 'ลูกค้าทั่วไป')
          .trim()
          .slice(0, 100) || 'ลูกค้าทั่วไป';
      const discountNote = String(payload.discountNote || '').trim().slice(0, 120);
      const cashierName = String(actor.displayName || '').trim().slice(0, 80) || 'พนักงาน';
      const cashierRole: UserRole = actor.role === 'owner' ? 'owner' : 'staff';

      const slipVerified = paymentMethod === 'transfer' && payload.slipVerified === true;
      const slipRef =
        paymentMethod === 'transfer' && payload.slipRef
          ? String(payload.slipRef).trim().slice(0, 80)
          : '';
      const slipSender =
        paymentMethod === 'transfer' && payload.slipSender
          ? String(payload.slipSender).trim().slice(0, 100)
          : '';

      return {
        stamp,
        nextCounter,
        receiptDoc: {
          shopId: SHOP_ID,
          id: receiptId,
          receiptNo,
          sourceType: 'table' as const,
          tableId,
          tableName,
          customerName,
          cashierName,
          cashierRole,
          cashierUid: uid,
          lines: lines.slice(0, 100),
          tableSubtotal,
          itemsSubtotal,
          discountAmount,
          discountNote,
          grandTotal,
          paymentMethod,
          cashReceived,
          changeAmount,
          ...(slipVerified ? { slipVerified: true } : {}),
          ...(slipRef ? { slipRef } : {}),
          ...(slipSender ? { slipSender } : {}),
          status: 'paid' as const,
          createdAtMs: now,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        receiptObj: {
          id: receiptId,
          receiptNo,
          sourceType: 'table' as const,
          tableId,
          tableName,
          customerName,
          cashierName,
          cashierRole,
          lines: lines.slice(0, 100),
          tableSubtotal,
          itemsSubtotal,
          discountAmount,
          discountNote,
          grandTotal,
          paymentMethod,
          cashReceived,
          changeAmount,
          ...(slipVerified ? { slipVerified: true } : {}),
          ...(slipRef ? { slipRef } : {}),
          ...(slipSender ? { slipSender } : {}),
          status: 'paid' as const,
          createdAt: now,
        } satisfies Receipt,
      };
    };

    const isTransientFirestoreErr = (err: unknown): boolean => {
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      return (
        msg.includes('aborted') ||
        msg.includes('unavailable') ||
        msg.includes('deadline-exceeded') ||
        msg.includes('failed-precondition') ||
        msg.includes('client is offline') ||
        msg.includes('failed to get document') ||
        msg.includes('internal') ||
        msg.includes('network')
      );
    };

    let lastError: unknown = null;

    // Primary path: atomic transaction on table + receipt (shopSettings is read-only here so it never blocks checkout)
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await runTransaction(db, async (tx) => {
          const tableSnap = await tx.get(tableRef);
          const settingsSnap = await tx.get(settingsRef);
          if (!tableSnap.exists()) throw new Error('ไม่พบโต๊ะที่ระบุ');
          if (!settingsSnap.exists()) throw new Error('ไม่พบข้อมูลตั้งค่าร้าน');

          const built = buildReceiptFromSnapshots(
            tableSnap.data() as Parameters<typeof buildReceiptFromSnapshots>[0],
            settingsSnap.data() as Parameters<typeof buildReceiptFromSnapshots>[1],
            false
          );

          tx.set(receiptRef, built.receiptDoc);

          tx.update(tableRef, {
            status: 'idle',
            currentRoundNumber: 1,
            startedAt: null,
            accumulatedMs: 0,
            carriedRounds: [],
            pendingItems: [],
            customerNote: '',
            updatedAtMs: now,
            updatedAt: serverTimestamp(),
          });

          return built;
        });

        // Best-effort non-blocking sequence bump (never fails receipt creation)
        void updateDoc(settingsRef, {
          receiptSequenceDate: result.stamp,
          receiptSequenceCounter: result.nextCounter,
          updatedByUid: uid,
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        return result.receiptObj;
      } catch (err) {
        lastError = err;
        // Stop immediately on logical validation errors (e.g. empty bill) or permission errors
        if (!isTransientFirestoreErr(err)) {
          break;
        }
        await new Promise((r) => setTimeout(r, 180 * (attempt + 1)));
      }
    }

    // Fallback path: if runTransaction failed due to transient network/contention,
    // commit receipt + table reset atomically via writeBatch without locking shopSettings/main
    if (isTransientFirestoreErr(lastError) && fallbackContext?.table && fallbackContext?.settings) {
      try {
        const built = buildReceiptFromSnapshots(
          fallbackContext.table,
          fallbackContext.settings,
          true
        );
        const batch = writeBatch(db);
        batch.set(receiptRef, built.receiptDoc);
        batch.update(tableRef, {
          status: 'idle',
          currentRoundNumber: 1,
          startedAt: null,
          accumulatedMs: 0,
          carriedRounds: [],
          pendingItems: [],
          customerNote: '',
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        return built.receiptObj;
      } catch (batchErr) {
        handleFirestoreError(batchErr, OperationType.WRITE, `receipts/${receiptId}`);
      }
    }

    if (
      lastError instanceof Error &&
      (lastError.message.includes('ไม่มีค่าโต๊ะ') ||
        lastError.message.includes('ไม่พบโต๊ะ') ||
        lastError.message.includes('ไม่พบข้อมูลตั้งค่าร้าน'))
    ) {
      throw lastError;
    }

    handleFirestoreError(lastError, OperationType.WRITE, `receipts/${receiptId}`);
  },

  async voidReceipt(
    receiptId: string,
    reason: string,
    actorName: string
  ): Promise<void> {
    const ref = doc(db, 'receipts', receiptId);
    const now = Date.now();
    try {
      await updateDoc(ref, {
        status: 'voided',
        voidReason: reason.trim().slice(0, 160) || 'ยกเลิกบิลโดยเจ้าของร้าน',
        voidedBy: actorName.slice(0, 80),
        voidedAtMs: now,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `receipts/${receiptId}`);
    }
  },

  async createProduct(payload: Partial<Product>): Promise<void> {
    const name = (payload.name || '').trim().slice(0, 100);
    if (!name) throw new Error('กรุณากรอกชื่อสินค้าหรือบริการ');
    const price = Number(payload.price);
    if (!Number.isFinite(price) || price < 0) throw new Error('ราคาขายไม่ถูกต้อง');
    const id = randomId('prod');
    const now = Date.now();
    try {
      await setDoc(doc(db, 'products', id), {
        shopId: SHOP_ID,
        id,
        sku: (payload.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`).trim().slice(0, 40),
        name,
        category: (payload.category || 'เครื่องดื่ม').trim().slice(0, 50) || 'อื่นๆ',
        price,
        cost: Math.max(0, Number(payload.cost ?? 0) || 0),
        stock: 0,
        minStock: 0,
        trackStock: false,
        isActive: true,
        updatedAtMs: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `products/${id}`);
    }
  },

  async updateProduct(id: string, payload: Partial<Product>): Promise<void> {
    const ref = doc(db, 'products', id);
    const now = Date.now();
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('ไม่พบสินค้าที่ต้องการแก้ไข');
      const cur = snap.data();
      const nextName =
        payload.name !== undefined ? payload.name.trim().slice(0, 100) : String(cur.name);
      if (!nextName) throw new Error('กรุณากรอกชื่อสินค้าหรือบริการ');
      await updateDoc(ref, {
        sku: payload.sku !== undefined ? payload.sku.trim().slice(0, 40) : String(cur.sku),
        name: nextName,
        category:
          payload.category !== undefined
            ? payload.category.trim().slice(0, 50) || 'อื่นๆ'
            : String(cur.category),
        price:
          payload.price !== undefined ? Math.max(0, Number(payload.price)) : Number(cur.price),
        cost:
          payload.cost !== undefined ? Math.max(0, Number(payload.cost)) : Number(cur.cost),
        stock: Number(cur.stock || 0),
        minStock: Number(cur.minStock || 0),
        trackStock: false,
        isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : Boolean(cur.isActive),
        updatedAtMs: now,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${id}`);
    }
  },

  async deleteProduct(id: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'products', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${id}`);
    }
  },

  async saveSettings(
    nextSettings: Partial<ShopSettings>,
    tableRates: Array<{ id: string; name?: string; hourlyRate: number }>
  ): Promise<void> {
    const uid = getUidOrThrow();
    const settingsRef = doc(db, 'shopSettings', 'main');
    const now = Date.now();
    try {
      const snap = await getDoc(settingsRef);
      if (!snap.exists()) throw new Error('ไม่พบข้อมูลตั้งค่าร้าน');
      const cur = snap.data();

      const batch = writeBatch(db);
      batch.update(settingsRef, {
        shopName:
          (nextSettings.shopName ?? String(cur.shopName)).trim().slice(0, 80) ||
          'TEMKIW ACADEMY',
        subtitle: (nextSettings.subtitle ?? String(cur.subtitle)).trim().slice(0, 120),
        address: (nextSettings.address ?? String(cur.address)).trim().slice(0, 200),
        phone: (nextSettings.phone ?? String(cur.phone)).trim().slice(0, 40),
        taxId: (nextSettings.taxId ?? String(cur.taxId)).trim().slice(0, 40),
        promptPayId: (nextSettings.promptPayId ?? String(cur.promptPayId)).trim().slice(0, 40),
        receiptFooter: (nextSettings.receiptFooter ?? String(cur.receiptFooter))
          .trim()
          .slice(0, 160),
        minimumMinutes: Math.max(
          0,
          Math.min(240, Math.floor(Number(nextSettings.minimumMinutes ?? cur.minimumMinutes)))
        ),
        roundingStepBaht: [1, 5, 10].includes(
          Number(nextSettings.roundingStepBaht ?? cur.roundingStepBaht)
        )
          ? Number(nextSettings.roundingStepBaht ?? cur.roundingStepBaht)
          : 1,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });

      for (const tr of tableRates) {
        const tRef = doc(db, 'tables', tr.id);
        const rate = Number(tr.hourlyRate);
        const updates: Record<string, unknown> = {
          updatedAtMs: now,
          updatedAt: serverTimestamp(),
        };
        if (Number.isFinite(rate) && rate >= 0 && rate <= 50000) {
          updates.hourlyRate = rate;
        }
        if (tr.name && tr.name.trim()) {
          updates.name = tr.name.trim().slice(0, 60);
        }
        batch.update(tRef, updates);
      }

      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'shopSettings/main');
    }
  },

  async createStaff(username: string, displayName: string, pin: string): Promise<void> {
    const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
    if (cleanUser.length < 2 || cleanUser.length > 32 || cleanUser === 'owner') {
      throw new Error('รหัสผู้ใช้ต้องเป็นตัวอักษรภาษาอังกฤษหรือตัวเลข 2–32 ตัว (ห้ามใช้ owner)');
    }
    const cleanPin = pin.trim();
    if (cleanPin.length < 4 || cleanPin.length > 32) {
      throw new Error('PIN พนักงานต้องมีความยาว 4–32 ตัวอักษร');
    }
    const staffId = `staff-${cleanUser}`;
    const existing = await getDoc(doc(db, 'staffMembers', staffId));
    if (existing.exists()) {
      throw new Error('มีชื่อผู้ใช้นี้อยู่แล้ว');
    }
    const pinHash = await hashPinWeb(cleanPin);
    const now = Date.now();
    try {
      await setDoc(doc(db, 'staffMembers', staffId), {
        shopId: SHOP_ID,
        id: staffId,
        username: cleanUser,
        displayName: displayName.trim().slice(0, 80) || cleanUser,
        role: 'staff',
        isActive: true,
        pinHash,
        createdAtMs: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `staffMembers/${staffId}`);
    }
  },

  async updateStaff(
    staffId: string,
    updates: { displayName?: string; isActive?: boolean; newPin?: string }
  ): Promise<void> {
    const ref = doc(db, 'staffMembers', staffId);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('ไม่พบบัญชีพนักงาน');
      const cur = snap.data();
      let nextPinHash = String(cur.pinHash);
      if (updates.newPin && updates.newPin.trim()) {
        const cleanPin = updates.newPin.trim();
        if (cleanPin.length < 4 || cleanPin.length > 32) {
          throw new Error('PIN ใหม่ต้องมี 4–32 ตัวอักษร');
        }
        nextPinHash = await hashPinWeb(cleanPin);
      }
      await updateDoc(ref, {
        displayName:
          updates.displayName !== undefined && updates.displayName.trim()
            ? updates.displayName.trim().slice(0, 80)
            : String(cur.displayName),
        isActive:
          updates.isActive !== undefined ? Boolean(updates.isActive) : Boolean(cur.isActive),
        pinHash: nextPinHash,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `staffMembers/${staffId}`);
    }
  },

  async addGoogleAccess(email: string, displayName: string): Promise<void> {
    const uid = getUidOrThrow();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length > 160 || !/^[a-zA-Z0-9_.+\-@]+$/.test(cleanEmail)) {
      throw new Error('รูปแบบอีเมล Google ไม่ถูกต้อง');
    }
    if (cleanEmail === PRIMARY_OWNER_EMAIL) {
      throw new Error('อีเมลเจ้าของร้านมีสิทธิ์อัตโนมัติอยู่แล้ว');
    }
    try {
      await setDoc(doc(db, 'shopAccess', cleanEmail), {
        email: cleanEmail,
        displayName: displayName.trim().slice(0, 80) || cleanEmail,
        role: 'staff',
        isActive: true,
        addedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shopAccess/${cleanEmail}`);
    }
  },

  async toggleGoogleAccess(email: string, isActive: boolean): Promise<void> {
    const uid = getUidOrThrow();
    try {
      await updateDoc(doc(db, 'shopAccess', email), {
        isActive,
        addedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shopAccess/${email}`);
    }
  },

  async deleteGoogleAccess(email: string): Promise<void> {
    try {
      await deleteDoc(doc(db, 'shopAccess', email));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shopAccess/${email}`);
    }
  },
};
