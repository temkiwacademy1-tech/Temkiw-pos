import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { calculateTableFee, formatDurationThai } from '../src/lib/billing.ts';
import type {
  AuthBootstrapStatus,
  AuthSession,
  CarriedRound,
  PaymentMethod,
  PosSnapshot,
  Product,
  Receipt,
  ReceiptItemLine,
  ShopSettings,
  StaffAccountPublic,
  StockMovement,
  TableState,
  UserRole,
} from '../src/types.ts';

interface StaffAccountInternal extends StaffAccountPublic {
  pinHash: string;
}

interface PersistedDatabase {
  ownerDisplayName: string;
  ownerAuthHash: string | null;
  receiptSequenceDate: string;
  receiptSequenceCounter: number;
  settings: ShopSettings;
  tables: TableState[];
  products: Product[];
  stockMovements: StockMovement[];
  receipts: Receipt[];
  staff: StaffAccountInternal[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.resolve(DATA_DIR, 'temkiw-pos.json');
const DB_TEMP_FILE = path.resolve(DATA_DIR, 'temkiw-pos.json.tmp');

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SESSION_SECRET;
}

function getEnvOwnerPasscode(): string | null {
  const val = process.env.OWNER_PASSCODE?.trim();
  return val && val.length > 0 ? val : null;
}

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecretHash(secret: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derivedBuf = crypto.scryptSync(secret, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function createInitialTables(now: number): TableState[] {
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
      updatedAt: now,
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
      updatedAt: now,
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
      updatedAt: now,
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
      updatedAt: now,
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
      updatedAt: now,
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
      updatedAt: now,
    },
  ];
}

function createInitialProducts(now: number): Product[] {
  return [
    {
      id: 'prod-water',
      sku: 'DRK-001',
      name: 'น้ำดื่มเย็น (ขวด)',
      category: 'เครื่องดื่ม',
      price: 15,
      cost: 6,
      stock: 96,
      minStock: 24,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'prod-cola',
      sku: 'DRK-002',
      name: 'โค้ก / เป๊ปซี่ (กระป๋อง)',
      category: 'เครื่องดื่ม',
      price: 25,
      cost: 13,
      stock: 48,
      minStock: 12,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'prod-energy',
      sku: 'DRK-003',
      name: 'เครื่องดื่มชูกำลัง / เกลือแร่',
      category: 'เครื่องดื่ม',
      price: 25,
      cost: 12,
      stock: 36,
      minStock: 10,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'prod-coffee',
      sku: 'DRK-004',
      name: 'อเมริกาโน่เย็น / กาแฟสด',
      category: 'เครื่องดื่ม',
      price: 55,
      cost: 20,
      stock: 40,
      minStock: 10,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'prod-ice',
      sku: 'DRK-005',
      name: 'น้ำแข็ง (ถังเล็ก)',
      category: 'เครื่องดื่ม',
      price: 20,
      cost: 5,
      stock: 50,
      minStock: 10,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'prod-snack-1',
      sku: 'FOD-001',
      name: 'เลย์ / ขนมขบเคี้ยว',
      category: 'อาหารว่าง',
      price: 30,
      cost: 18,
      stock: 30,
      minStock: 8,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'prod-noodle',
      sku: 'FOD-002',
      name: 'มาม่าคัพ / บะหมี่ถ้วยร้อน',
      category: 'อาหารว่าง',
      price: 35,
      cost: 16,
      stock: 28,
      minStock: 8,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'prod-chalk',
      sku: 'EQP-001',
      name: 'ชอล์กฝนหัวคิว Triangle (ก้อน)',
      category: 'อุปกรณ์คิว',
      price: 45,
      cost: 22,
      stock: 24,
      minStock: 6,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'prod-glove',
      sku: 'EQP-002',
      name: 'ถุงมือสนุกเกอร์ 3 นิ้ว',
      category: 'อุปกรณ์คิว',
      price: 120,
      cost: 65,
      stock: 15,
      minStock: 5,
      trackStock: false,
      isActive: true,
      updatedAt: now,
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
      updatedAt: now,
    },
    {
      id: 'prod-tip-change',
      sku: 'SRV-002',
      name: 'บริการเปลี่ยนหัวคิว (รวมค่าแรง)',
      category: 'บริการ/เช่า',
      price: 250,
      cost: 100,
      stock: 12,
      minStock: 3,
      trackStock: false,
      isActive: true,
      updatedAt: now,
    },
  ];
}

function createDefaultDatabase(): PersistedDatabase {
  const now = Date.now();
  return {
    ownerDisplayName: 'เจ้าของร้าน TEMKIW',
    ownerAuthHash: null,
    receiptSequenceDate: '',
    receiptSequenceCounter: 0,
    settings: {
      shopName: 'TEMKIW ACADEMY',
      subtitle: 'Snooker Club & Training Academy',
      address: 'TEMKIW ACADEMY · กรุณาตั้งค่าที่อยู่ร้านในเมนูตั้งค่า',
      phone: '080-000-0000',
      taxId: '',
      promptPayId: '',
      receiptFooter: 'ขอบคุณที่ใช้บริการ TEMKIW ACADEMY · ขอให้สนุกกับการฝึกซ้อม',
      minimumMinutes: 0,
      roundingStepBaht: 1,
    },
    tables: createInitialTables(now),
    products: createInitialProducts(now),
    stockMovements: [],
    receipts: [],
    staff: [],
  };
}

function ensureDatabase(): PersistedDatabase {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DB_FILE)) {
    const fresh = createDefaultDatabase();
    saveDatabase(fresh);
    return fresh;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as PersistedDatabase;
    return parsed;
  } catch {
    const fresh = createDefaultDatabase();
    saveDatabase(fresh);
    return fresh;
  }
}

function saveDatabase(data: PersistedDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DB_TEMP_FILE, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(DB_TEMP_FILE, DB_FILE);
}

let db: PersistedDatabase = ensureDatabase();

function formatDateStamp(epochMs: number): string {
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function nextReceiptNumber(now: number): string {
  const stamp = formatDateStamp(now);
  if (db.receiptSequenceDate !== stamp) {
    db.receiptSequenceDate = stamp;
    db.receiptSequenceCounter = 1;
  } else {
    db.receiptSequenceCounter += 1;
  }
  return `TK-${stamp}-${String(db.receiptSequenceCounter).padStart(4, '0')}`;
}

interface TokenPayload {
  uid: string;
  username: string;
  displayName: string;
  role: UserRole;
  exp: number;
}

export function signSessionToken(user: StaffAccountPublic): string {
  const payload: TokenPayload = {
    uid: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): StaffAccountPublic | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  if (!timingSafeCompareStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (parsed.role === 'owner') {
      return {
        id: 'owner',
        username: 'owner',
        displayName: db.ownerDisplayName || 'เจ้าของร้าน TEMKIW',
        role: 'owner',
        isActive: true,
        createdAt: 0,
      };
    }
    const staffMember = db.staff.find((s) => s.id === parsed.uid && s.isActive);
    if (!staffMember) return null;
    return {
      id: staffMember.id,
      username: staffMember.username,
      displayName: staffMember.displayName,
      role: staffMember.role,
      isActive: staffMember.isActive,
      createdAt: staffMember.createdAt,
    };
  } catch {
    return null;
  }
}

export function getAuthBootstrapStatus(): AuthBootstrapStatus {
  const envOwnerPreset = getEnvOwnerPasscode() !== null;
  return {
    ownerConfigured: envOwnerPreset || db.ownerAuthHash !== null,
    envOwnerPreset,
    staffList: db.staff
      .filter((s) => s.isActive)
      .map((s) => ({ username: s.username, displayName: s.displayName })),
  };
}

export function setupInitialOwner(displayName: string, passcode: string): AuthSession {
  if (getEnvOwnerPasscode() !== null || db.ownerAuthHash !== null) {
    throw new HttpError(409, 'บัญชีเจ้าของร้านถูกตั้งค่าไว้แล้ว');
  }
  const cleanPasscode = passcode.trim();
  if (cleanPasscode.length < 4 || cleanPasscode.length > 64) {
    throw new HttpError(400, 'รหัสผ่านเจ้าของร้านต้องมีความยาว 4–64 ตัวอักษร');
  }
  const cleanName = displayName.trim().slice(0, 60) || 'เจ้าของร้าน TEMKIW';
  db.ownerDisplayName = cleanName;
  db.ownerAuthHash = hashSecret(cleanPasscode);
  saveDatabase(db);

  const user: StaffAccountPublic = {
    id: 'owner',
    username: 'owner',
    displayName: db.ownerDisplayName,
    role: 'owner',
    isActive: true,
    createdAt: 0,
  };
  return { token: signSessionToken(user), user };
}

export function loginWithCredentials(
  role: UserRole,
  passcode: string,
  username?: string
): AuthSession {
  const cleanPasscode = passcode.trim();
  if (!cleanPasscode) {
    throw new HttpError(400, 'กรุณากรอกรหัสผ่าน / PIN');
  }

  if (role === 'owner') {
    const envPreset = getEnvOwnerPasscode();
    let ok = false;
    if (envPreset !== null) {
      ok = timingSafeCompareStrings(cleanPasscode, envPreset);
    } else if (db.ownerAuthHash !== null) {
      ok = verifySecretHash(cleanPasscode, db.ownerAuthHash);
    } else {
      throw new HttpError(400, 'ยังไม่ได้ตั้งค่ารหัสผ่านเจ้าของร้าน');
    }
    if (!ok) {
      throw new HttpError(401, 'รหัสผ่านเจ้าของร้านไม่ถูกต้อง');
    }
    const user: StaffAccountPublic = {
      id: 'owner',
      username: 'owner',
      displayName: db.ownerDisplayName,
      role: 'owner',
      isActive: true,
      createdAt: 0,
    };
    return { token: signSessionToken(user), user };
  }

  const cleanUsername = (username || '').trim().toLowerCase();
  if (!cleanUsername) {
    throw new HttpError(400, 'กรุณาเลือกบัญชีพนักงาน');
  }
  const staffMember = db.staff.find(
    (s) => s.username.toLowerCase() === cleanUsername && s.isActive
  );
  if (!staffMember || !verifySecretHash(cleanPasscode, staffMember.pinHash)) {
    throw new HttpError(401, 'ชื่อผู้ใช้หรือ PIN พนักงานไม่ถูกต้อง');
  }
  const user: StaffAccountPublic = {
    id: staffMember.id,
    username: staffMember.username,
    displayName: staffMember.displayName,
    role: staffMember.role,
    isActive: staffMember.isActive,
    createdAt: staffMember.createdAt,
  };
  return { token: signSessionToken(user), user };
}

export function getSnapshotForRole(role: UserRole): PosSnapshot {
  return {
    tables: db.tables,
    products: db.products,
    stockMovements: db.stockMovements.slice(0, 200),
    receipts: db.receipts.slice(0, 300),
    settings: db.settings,
    staff:
      role === 'owner'
        ? db.staff.map(({ pinHash: _ignored, ...rest }) => rest)
        : [],
    serverTime: Date.now(),
  };
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function getTableOrThrow(tableId: string): TableState {
  const table = db.tables.find((t) => t.id === tableId);
  if (!table) {
    throw new HttpError(404, 'ไม่พบโต๊ะที่ระบุ');
  }
  return table;
}

export function startOrResumeTable(tableId: string): void {
  const table = getTableOrThrow(tableId);
  const now = Date.now();
  if (table.status === 'running') {
    return;
  }
  table.status = 'running';
  table.startedAt = now;
  table.updatedAt = now;
  saveDatabase(db);
}

export function pauseTable(tableId: string): void {
  const table = getTableOrThrow(tableId);
  const now = Date.now();
  if (table.status !== 'running' || table.startedAt === null) {
    return;
  }
  table.accumulatedMs += Math.max(0, now - table.startedAt);
  table.startedAt = null;
  table.status = 'paused';
  table.updatedAt = now;
  saveDatabase(db);
}

export function updateTableCustomerNote(tableId: string, customerNote: string): void {
  const table = getTableOrThrow(tableId);
  table.customerNote = customerNote.trim().slice(0, 120);
  table.updatedAt = Date.now();
  saveDatabase(db);
}

export function carryOverAndStartNewRound(
  tableId: string,
  autoStartNewRound: boolean,
  note?: string,
  targetTableId?: string
): void {
  const table = getTableOrThrow(tableId);
  const now = Date.now();
  const elapsedMs =
    table.status === 'running' && table.startedAt !== null
      ? table.accumulatedMs + Math.max(0, now - table.startedAt)
      : table.accumulatedMs;

  if (elapsedMs <= 0) {
    throw new HttpError(400, 'โต๊ะนี้ยังไม่มีเวลาเล่นสำหรับค้างยอด');
  }

  const destId = targetTableId && targetTableId.trim() ? targetTableId.trim() : tableId;
  const movingToAnotherTable = destId !== tableId;
  const destTable = movingToAnotherTable ? getTableOrThrow(destId) : table;

  if (
    movingToAnotherTable &&
    (destTable.status !== 'idle' ||
      destTable.accumulatedMs > 0 ||
      destTable.carriedRounds.length > 0 ||
      destTable.pendingItems.length > 0)
  ) {
    throw new HttpError(
      400,
      `${destTable.name} กำลังใช้งานหรือมีบิลค้างอยู่ กรุณาเลือกโต๊ะที่ว่าง`
    );
  }

  const fee = calculateTableFee(
    elapsedMs,
    table.hourlyRate,
    db.settings.minimumMinutes,
    db.settings.roundingStepBaht
  );
  const roundStartedAt =
    table.startedAt !== null ? table.startedAt - table.accumulatedMs : now - elapsedMs;

  const cleanNote = note?.trim().slice(0, 100) || '';
  const combinedNote = movingToAnotherTable
    ? cleanNote
      ? `จาก ${table.name} · ${cleanNote}`
      : `จาก ${table.name}`
    : cleanNote || undefined;

  const carried: CarriedRound = {
    id: crypto.randomUUID(),
    roundNumber: table.currentRoundNumber,
    startedAt: roundStartedAt,
    endedAt: now,
    durationMs: elapsedMs,
    hourlyRate: table.hourlyRate,
    fee,
    note: combinedNote,
  };

  if (movingToAnotherTable) {
    destTable.carriedRounds = [...table.carriedRounds, carried];
    destTable.pendingItems = [...table.pendingItems];
    destTable.customerNote = table.customerNote;
    destTable.currentRoundNumber = table.currentRoundNumber + 1;
    destTable.accumulatedMs = 0;
    destTable.startedAt = autoStartNewRound ? now : null;
    destTable.status = autoStartNewRound ? 'running' : 'idle';
    destTable.updatedAt = now;

    table.status = 'idle';
    table.currentRoundNumber = 1;
    table.startedAt = null;
    table.accumulatedMs = 0;
    table.carriedRounds = [];
    table.pendingItems = [];
    table.customerNote = '';
    table.updatedAt = now;
  } else {
    table.carriedRounds.push(carried);
    table.currentRoundNumber += 1;
    table.accumulatedMs = 0;
    table.startedAt = autoStartNewRound ? now : null;
    table.status = autoStartNewRound ? 'running' : 'idle';
    table.updatedAt = now;
  }

  saveDatabase(db);
}

export function removeCarriedRound(tableId: string, roundId: string): void {
  const table = getTableOrThrow(tableId);
  const idx = table.carriedRounds.findIndex((r) => r.id === roundId);
  if (idx === -1) {
    throw new HttpError(404, 'ไม่พบยอดค้างรอบที่ระบุ');
  }
  table.carriedRounds.splice(idx, 1);
  table.updatedAt = Date.now();
  saveDatabase(db);
}

export function transferTableSession(fromTableId: string, toTableId: string): void {
  if (fromTableId === toTableId) {
    throw new HttpError(400, 'กรุณาเลือกโต๊ะปลายทางอื่น');
  }
  const from = getTableOrThrow(fromTableId);
  const to = getTableOrThrow(toTableId);
  if (
    to.status !== 'idle' ||
    to.accumulatedMs > 0 ||
    to.carriedRounds.length > 0 ||
    to.pendingItems.length > 0
  ) {
    throw new HttpError(400, 'โต๊ะปลายทางต้องว่างอยู่เท่านั้นจึงจะย้ายโต๊ะได้');
  }
  const now = Date.now();
  to.status = from.status;
  to.currentRoundNumber = from.currentRoundNumber;
  to.startedAt = from.startedAt;
  to.accumulatedMs = from.accumulatedMs;
  to.carriedRounds = from.carriedRounds;
  to.pendingItems = from.pendingItems;
  to.customerNote = from.customerNote;
  to.updatedAt = now;

  from.status = 'idle';
  from.currentRoundNumber = 1;
  from.startedAt = null;
  from.accumulatedMs = 0;
  from.carriedRounds = [];
  from.pendingItems = [];
  from.customerNote = '';
  from.updatedAt = now;
  saveDatabase(db);
}

export function addProductToTableTab(
  tableId: string,
  productId: string,
  quantity: number,
  actorName: string
): void {
  const table = getTableOrThrow(tableId);
  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty) || qty <= 0 || qty > 100) {
    throw new HttpError(400, 'จำนวนสินค้าต้องอยู่ระหว่าง 1–100');
  }
  const product = db.products.find((p) => p.id === productId && p.isActive);
  if (!product) {
    throw new HttpError(404, 'ไม่พบสินค้านี้ในระบบ');
  }
  if (product.trackStock && product.stock < qty) {
    throw new HttpError(400, `สต็อก "${product.name}" ไม่เพียงพอ (คงเหลือ ${product.stock})`);
  }

  const now = Date.now();
  if (product.trackStock) {
    product.stock -= qty;
    product.updatedAt = now;
    db.stockMovements.unshift({
      id: crypto.randomUUID(),
      productId: product.id,
      productName: product.name,
      delta: -qty,
      balanceAfter: product.stock,
      type: 'tab_add',
      note: `เพิ่มลงบิลค้างชำระ ${table.name}`,
      actorName,
      createdAt: now,
    });
  }

  const existingItem = table.pendingItems.find((i) => i.productId === product.id);
  if (existingItem) {
    existingItem.quantity += qty;
  } else {
    table.pendingItems.push({
      id: crypto.randomUUID(),
      productId: product.id,
      name: product.name,
      category: product.category,
      unitPrice: product.price,
      quantity: qty,
      addedAt: now,
      addedBy: actorName,
    });
  }
  table.updatedAt = now;
  saveDatabase(db);
}

export function updateTablePendingItemQty(
  tableId: string,
  itemId: string,
  newQuantity: number,
  actorName: string
): void {
  const table = getTableOrThrow(tableId);
  const itemIdx = table.pendingItems.findIndex((i) => i.id === itemId);
  if (itemIdx === -1) {
    throw new HttpError(404, 'ไม่พบรายการสินค้าค้างชำระ');
  }
  const item = table.pendingItems[itemIdx];
  const targetQty = Math.floor(Number(newQuantity));
  if (!Number.isFinite(targetQty) || targetQty < 0 || targetQty > 200) {
    throw new HttpError(400, 'จำนวนสินค้าไม่ถูกต้อง');
  }

  const delta = targetQty - item.quantity;
  if (delta === 0) return;

  const now = Date.now();
  const product = db.products.find((p) => p.id === item.productId);
  if (product && product.trackStock) {
    if (delta > 0 && product.stock < delta) {
      throw new HttpError(400, `สต็อก "${product.name}" ไม่เพียงพอ (คงเหลือ ${product.stock})`);
    }
    product.stock -= delta;
    product.updatedAt = now;
    db.stockMovements.unshift({
      id: crypto.randomUUID(),
      productId: product.id,
      productName: product.name,
      delta: -delta,
      balanceAfter: product.stock,
      type: delta > 0 ? 'tab_add' : 'tab_remove',
      note:
        delta > 0
          ? `เพิ่มจำนวนในบิล ${table.name}`
          : `คืนสต็อกจากบิลค้างชำระ ${table.name}`,
      actorName,
      createdAt: now,
    });
  }

  if (targetQty <= 0) {
    table.pendingItems.splice(itemIdx, 1);
  } else {
    item.quantity = targetQty;
  }
  table.updatedAt = now;
  saveDatabase(db);
}

export interface CheckoutInput {
  customerName?: string;
  discountAmount?: number;
  discountNote?: string;
  paymentMethod: PaymentMethod;
  cashReceived?: number;
}

export function checkoutTable(
  tableId: string,
  input: CheckoutInput,
  actor: StaffAccountPublic
): Receipt {
  const table = getTableOrThrow(tableId);
  const now = Date.now();

  const activeElapsedMs =
    table.status === 'running' && table.startedAt !== null
      ? table.accumulatedMs + Math.max(0, now - table.startedAt)
      : table.accumulatedMs;

  const lines: ReceiptItemLine[] = [];
  let tableSubtotal = 0;

  for (const r of table.carriedRounds) {
    lines.push({
      kind: 'table_round',
      label: `${table.name} · รอบที่ ${r.roundNumber} (ยอดค้าง)`,
      detail: `${formatDurationThai(r.durationMs)} @ ${r.hourlyRate} บ./ชม.${r.note ? ` · ${r.note}` : ''}`,
      quantity: 1,
      unitPrice: r.fee,
      total: r.fee,
    });
    tableSubtotal += r.fee;
  }

  if (activeElapsedMs > 0) {
    const activeFee = calculateTableFee(
      activeElapsedMs,
      table.hourlyRate,
      db.settings.minimumMinutes,
      db.settings.roundingStepBaht
    );
    lines.push({
      kind: 'table_round',
      label: `${table.name} · รอบที่ ${table.currentRoundNumber}`,
      detail: `${formatDurationThai(activeElapsedMs)} @ ${table.hourlyRate} บ./ชม.`,
      quantity: 1,
      unitPrice: activeFee,
      total: activeFee,
    });
    tableSubtotal += activeFee;
  }

  let itemsSubtotal = 0;
  for (const item of table.pendingItems) {
    const lineTotal = item.unitPrice * item.quantity;
    lines.push({
      kind: 'product',
      label: item.name,
      detail: item.category,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      total: lineTotal,
    });
    itemsSubtotal += lineTotal;
  }

  if (lines.length === 0) {
    throw new HttpError(400, 'ไม่มีค่าโต๊ะหรือสินค้าค้างชำระสำหรับปิดบิล');
  }

  const rawTotal = tableSubtotal + itemsSubtotal;
  const discount = Math.max(0, Math.min(rawTotal, Number(input.discountAmount || 0)));
  const grandTotal = Math.max(0, rawTotal - discount);

  const method: PaymentMethod = ['cash', 'transfer', 'card'].includes(input.paymentMethod)
    ? input.paymentMethod
    : 'cash';
  const cashReceived =
    method === 'cash'
      ? Math.max(grandTotal, Number(input.cashReceived ?? grandTotal))
      : grandTotal;
  const changeAmount = method === 'cash' ? Math.max(0, cashReceived - grandTotal) : 0;

  const receipt: Receipt = {
    id: crypto.randomUUID(),
    receiptNo: nextReceiptNumber(now),
    sourceType: 'table',
    tableId: table.id,
    tableName: table.name,
    customerName: (input.customerName || table.customerNote || 'ลูกค้าทั่วไป').trim().slice(0, 80),
    cashierName: actor.displayName,
    cashierRole: actor.role,
    lines,
    tableSubtotal,
    itemsSubtotal,
    discountAmount: discount,
    discountNote: (input.discountNote || '').trim().slice(0, 100),
    grandTotal,
    paymentMethod: method,
    cashReceived,
    changeAmount,
    status: 'paid',
    createdAt: now,
  };

  db.receipts.unshift(receipt);

  // Reset table back to idle
  table.status = 'idle';
  table.currentRoundNumber = 1;
  table.startedAt = null;
  table.accumulatedMs = 0;
  table.carriedRounds = [];
  table.pendingItems = [];
  table.customerNote = '';
  table.updatedAt = now;

  saveDatabase(db);
  return receipt;
}

export function checkoutWalkIn(
  items: Array<{ productId: string; quantity: number }>,
  input: CheckoutInput,
  actor: StaffAccountPublic
): Receipt {
  if (!Array.isArray(items) || items.length === 0) {
    throw new HttpError(400, 'กรุณาเลือกสินค้าอย่างน้อย 1 รายการ');
  }
  const now = Date.now();
  const lines: ReceiptItemLine[] = [];
  let itemsSubtotal = 0;

  // Validate all stock before mutating
  const resolved: Array<{ product: Product; qty: number }> = [];
  for (const entry of items) {
    const qty = Math.floor(Number(entry.quantity));
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100) {
      throw new HttpError(400, 'จำนวนสินค้าไม่ถูกต้อง');
    }
    const product = db.products.find((p) => p.id === entry.productId && p.isActive);
    if (!product) {
      throw new HttpError(404, 'ไม่พบบางรายการสินค้า');
    }
    if (product.trackStock && product.stock < qty) {
      throw new HttpError(400, `สต็อก "${product.name}" ไม่เพียงพอ (คงเหลือ ${product.stock})`);
    }
    resolved.push({ product, qty });
  }

  for (const { product, qty } of resolved) {
    if (product.trackStock) {
      product.stock -= qty;
      product.updatedAt = now;
      db.stockMovements.unshift({
        id: crypto.randomUUID(),
        productId: product.id,
        productName: product.name,
        delta: -qty,
        balanceAfter: product.stock,
        type: 'sale',
        note: 'ขายหน้าร้าน (Walk-in)',
        actorName: actor.displayName,
        createdAt: now,
      });
    }
    const total = product.price * qty;
    lines.push({
      kind: 'product',
      label: product.name,
      detail: product.category,
      quantity: qty,
      unitPrice: product.price,
      total,
    });
    itemsSubtotal += total;
  }

  const discount = Math.max(0, Math.min(itemsSubtotal, Number(input.discountAmount || 0)));
  const grandTotal = Math.max(0, itemsSubtotal - discount);
  const method: PaymentMethod = ['cash', 'transfer', 'card'].includes(input.paymentMethod)
    ? input.paymentMethod
    : 'cash';
  const cashReceived =
    method === 'cash'
      ? Math.max(grandTotal, Number(input.cashReceived ?? grandTotal))
      : grandTotal;
  const changeAmount = method === 'cash' ? Math.max(0, cashReceived - grandTotal) : 0;

  const receipt: Receipt = {
    id: crypto.randomUUID(),
    receiptNo: nextReceiptNumber(now),
    sourceType: 'walkin',
    tableId: null,
    tableName: 'ขายหน้าร้าน (Walk-in)',
    customerName: (input.customerName || 'ลูกค้าทั่วไป').trim().slice(0, 80),
    cashierName: actor.displayName,
    cashierRole: actor.role,
    lines,
    tableSubtotal: 0,
    itemsSubtotal,
    discountAmount: discount,
    discountNote: (input.discountNote || '').trim().slice(0, 100),
    grandTotal,
    paymentMethod: method,
    cashReceived,
    changeAmount,
    status: 'paid',
    createdAt: now,
  };

  db.receipts.unshift(receipt);
  saveDatabase(db);
  return receipt;
}

export function voidReceipt(
  receiptId: string,
  reason: string,
  actor: StaffAccountPublic
): Receipt {
  const receipt = db.receipts.find((r) => r.id === receiptId);
  if (!receipt) {
    throw new HttpError(404, 'ไม่พบใบเสร็จที่ระบุ');
  }
  if (receipt.status === 'voided') {
    throw new HttpError(400, 'ใบเสร็จนี้ถูกยกเลิกไปแล้ว');
  }
  const now = Date.now();
  receipt.status = 'voided';
  receipt.voidReason = reason.trim().slice(0, 140) || 'ยกเลิกบิลโดยเจ้าของร้าน';
  receipt.voidedBy = actor.displayName;
  receipt.voidedAt = now;

  // Restore stock for product lines if matched by name
  for (const line of receipt.lines) {
    if (line.kind === 'product') {
      const prod = db.products.find((p) => p.name === line.label);
      if (prod && prod.trackStock) {
        prod.stock += line.quantity;
        prod.updatedAt = now;
        db.stockMovements.unshift({
          id: crypto.randomUUID(),
          productId: prod.id,
          productName: prod.name,
          delta: line.quantity,
          balanceAfter: prod.stock,
          type: 'void_return',
          note: `คืนสต็อกจากยกเลิกบิล ${receipt.receiptNo}`,
          actorName: actor.displayName,
          createdAt: now,
        });
      }
    }
  }

  saveDatabase(db);
  return receipt;
}

export function upsertProduct(
  payload: Partial<Product> & { id?: string },
  actorName: string
): Product {
  const name = (payload.name || '').trim().slice(0, 80);
  if (!name) {
    throw new HttpError(400, 'กรุณากรอกชื่อสินค้า');
  }
  const price = Number(payload.price);
  const cost = Number(payload.cost ?? 0);
  const minStock = Math.max(0, Math.floor(Number(payload.minStock ?? 0)));
  const trackStock = Boolean(payload.trackStock ?? false);
  if (!Number.isFinite(price) || price < 0) {
    throw new HttpError(400, 'ราคาขายไม่ถูกต้อง');
  }

  const now = Date.now();
  if (payload.id) {
    const existing = db.products.find((p) => p.id === payload.id);
    if (!existing) {
      throw new HttpError(404, 'ไม่พบสินค้าที่ต้องการแก้ไข');
    }
    existing.sku = (payload.sku || existing.sku).trim().slice(0, 32);
    existing.name = name;
    existing.category = (payload.category || existing.category).trim().slice(0, 40) || 'อื่นๆ';
    existing.price = price;
    existing.cost = Number.isFinite(cost) && cost >= 0 ? cost : 0;
    existing.minStock = minStock;
    existing.trackStock = trackStock;
    existing.isActive = payload.isActive ?? existing.isActive;
    existing.updatedAt = now;
    saveDatabase(db);
    return existing;
  }

  const initialStock = Math.max(0, Math.floor(Number(payload.stock ?? 0)));
  const newProduct: Product = {
    id: `prod-${crypto.randomUUID().slice(0, 8)}`,
    sku: (payload.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`).trim().slice(0, 32),
    name,
    category: (payload.category || 'เครื่องดื่ม').trim().slice(0, 40),
    price,
    cost: Number.isFinite(cost) && cost >= 0 ? cost : 0,
    stock: trackStock ? initialStock : 0,
    minStock,
    trackStock,
    isActive: true,
    updatedAt: now,
  };
  db.products.push(newProduct);
  if (trackStock && initialStock > 0) {
    db.stockMovements.unshift({
      id: crypto.randomUUID(),
      productId: newProduct.id,
      productName: newProduct.name,
      delta: initialStock,
      balanceAfter: initialStock,
      type: 'restock',
      note: 'เพิ่มสินค้าใหม่เข้าสต็อก',
      actorName,
      createdAt: now,
    });
  }
  saveDatabase(db);
  return newProduct;
}

export function deleteProduct(productId: string): void {
  const idx = db.products.findIndex((p) => p.id === productId);
  if (idx === -1) {
    throw new HttpError(404, 'ไม่พบสินค้าที่ต้องการลบ');
  }
  db.products.splice(idx, 1);
  saveDatabase(db);
}

export function adjustProductStock(
  productId: string,
  delta: number,
  note: string,
  actorName: string
): Product {
  const product = db.products.find((p) => p.id === productId);
  if (!product) {
    throw new HttpError(404, 'ไม่พบสินค้านี้');
  }
  if (!product.trackStock) {
    throw new HttpError(400, 'รายการบริการนี้ไม่ได้เปิดนับสต็อก');
  }
  const intDelta = Math.floor(Number(delta));
  if (!Number.isFinite(intDelta) || intDelta === 0) {
    throw new HttpError(400, 'จำนวนปรับสต็อกต้องไม่เป็นศูนย์');
  }
  const nextStock = product.stock + intDelta;
  if (nextStock < 0) {
    throw new HttpError(400, 'สต็อกคงเหลือไม่สามารถติดลบได้');
  }
  const now = Date.now();
  product.stock = nextStock;
  product.updatedAt = now;
  db.stockMovements.unshift({
    id: crypto.randomUUID(),
    productId: product.id,
    productName: product.name,
    delta: intDelta,
    balanceAfter: nextStock,
    type: intDelta > 0 ? 'restock' : 'adjust',
    note: note.trim().slice(0, 120) || (intDelta > 0 ? 'รับเข้าสต็อก' : 'ปรับลดสต็อก'),
    actorName,
    createdAt: now,
  });
  saveDatabase(db);
  return product;
}

export function updateShopAndTableSettings(
  settings: Partial<ShopSettings>,
  tableRates: Array<{ id: string; name?: string; hourlyRate: number }>
): void {
  if (settings.shopName !== undefined) {
    db.settings.shopName = settings.shopName.trim().slice(0, 80) || 'TEMKIW ACADEMY';
  }
  if (settings.subtitle !== undefined) {
    db.settings.subtitle = settings.subtitle.trim().slice(0, 120);
  }
  if (settings.address !== undefined) {
    db.settings.address = settings.address.trim().slice(0, 200);
  }
  if (settings.phone !== undefined) {
    db.settings.phone = settings.phone.trim().slice(0, 40);
  }
  if (settings.taxId !== undefined) {
    db.settings.taxId = settings.taxId.trim().slice(0, 40);
  }
  if (settings.promptPayId !== undefined) {
    db.settings.promptPayId = settings.promptPayId.trim().slice(0, 40);
  }
  if (settings.receiptFooter !== undefined) {
    db.settings.receiptFooter = settings.receiptFooter.trim().slice(0, 160);
  }
  if (settings.minimumMinutes !== undefined) {
    const mins = Math.max(0, Math.min(240, Math.floor(Number(settings.minimumMinutes))));
    db.settings.minimumMinutes = Number.isFinite(mins) ? mins : 0;
  }
  if (settings.roundingStepBaht !== undefined) {
    const step = [1, 5, 10].includes(Number(settings.roundingStepBaht))
      ? Number(settings.roundingStepBaht)
      : 1;
    db.settings.roundingStepBaht = step;
  }

  if (Array.isArray(tableRates)) {
    const now = Date.now();
    for (const tr of tableRates) {
      const t = db.tables.find((x) => x.id === tr.id);
      if (t) {
        const rate = Number(tr.hourlyRate);
        if (Number.isFinite(rate) && rate >= 0 && rate <= 50000) {
          t.hourlyRate = rate;
        }
        if (tr.name && tr.name.trim()) {
          t.name = tr.name.trim().slice(0, 40);
        }
        t.updatedAt = now;
      }
    }
  }
  saveDatabase(db);
}

export function createStaffAccount(
  username: string,
  displayName: string,
  pin: string
): StaffAccountPublic {
  const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  if (cleanUser.length < 2 || cleanUser.length > 32 || cleanUser === 'owner') {
    throw new HttpError(400, 'รหัสผู้ใช้ต้องเป็นตัวอักษรภาษาอังกฤษหรือตัวเลข 2–32 ตัว (ห้ามใช้ owner)');
  }
  if (db.staff.some((s) => s.username.toLowerCase() === cleanUser)) {
    throw new HttpError(409, 'มีชื่อผู้ใช้นี้อยู่แล้ว');
  }
  const cleanPin = pin.trim();
  if (cleanPin.length < 4 || cleanPin.length > 32) {
    throw new HttpError(400, 'PIN พนักงานต้องมีความยาว 4–32 ตัวอักษร');
  }
  const cleanDisplay = displayName.trim().slice(0, 60) || cleanUser;
  const now = Date.now();
  const created: StaffAccountInternal = {
    id: `staff-${crypto.randomUUID().slice(0, 8)}`,
    username: cleanUser,
    displayName: cleanDisplay,
    role: 'staff',
    isActive: true,
    createdAt: now,
    pinHash: hashSecret(cleanPin),
  };
  db.staff.push(created);
  saveDatabase(db);
  const { pinHash: _ignored, ...pub } = created;
  return pub;
}

export function updateStaffAccount(
  staffId: string,
  updates: { displayName?: string; isActive?: boolean; newPin?: string }
): StaffAccountPublic {
  const member = db.staff.find((s) => s.id === staffId);
  if (!member) {
    throw new HttpError(404, 'ไม่พบบัญชีพนักงาน');
  }
  if (updates.displayName !== undefined && updates.displayName.trim()) {
    member.displayName = updates.displayName.trim().slice(0, 60);
  }
  if (updates.isActive !== undefined) {
    member.isActive = Boolean(updates.isActive);
  }
  if (updates.newPin !== undefined && updates.newPin.trim()) {
    const cleanPin = updates.newPin.trim();
    if (cleanPin.length < 4 || cleanPin.length > 32) {
      throw new HttpError(400, 'PIN ใหม่ต้องมี 4–32 ตัวอักษร');
    }
    member.pinHash = hashSecret(cleanPin);
  }
  saveDatabase(db);
  const { pinHash: _ignored, ...pub } = member;
  return pub;
}
