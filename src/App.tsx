import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Cloud,
  KeyRound,
  LayoutGrid,
  LogOut,
  Package,
  ReceiptText,
  Settings,
  X,
} from 'lucide-react';
import { CheckoutModal } from './components/CheckoutModal.tsx';
import { InventoryView } from './components/InventoryView.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';
import { ReceiptPrintModal } from './components/ReceiptPrintModal.tsx';
import { ReceiptsHistoryView } from './components/ReceiptsHistoryView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TablesWorkspace } from './components/TablesWorkspace.tsx';
import { auth, formatFriendlyFirestoreError, testConnection } from './lib/firebase.ts';
import {
  firestorePosApi,
  resolveCloudAccess,
  subscribePosData,
  updateOwnerTerminalPin,
  verifyOwnerTerminalPin,
  verifyStaffPinLogin,
  type ShopAccessEntry,
} from './lib/firestorePos.ts';
import { notifyLineReceipt } from './lib/lineAndSlipApi.ts';
import type {
  PaymentMethod,
  Product,
  Receipt,
  ShopSettings,
  StaffAccountPublic,
  TableState,
  UserRole,
} from './types.ts';

type ActiveTab = 'pos' | 'inventory' | 'receipts' | 'settings';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [cloudRole, setCloudRole] = useState<UserRole | null>(null);
  const [cloudDisplayName, setCloudDisplayName] = useState('');
  const [shopInitialized, setShopInitialized] = useState(false);

  // Terminal active role (Owner can switch shared device to Staff mode and unlock via PIN)
  const [terminalStaffOverride, setTerminalStaffOverride] =
    useState<StaffAccountPublic | null>(null);
  const [roleSwitchOpen, setRoleSwitchOpen] = useState(false);
  const [switchMode, setSwitchMode] = useState<'to-staff' | 'to-owner'>('to-staff');
  const [switchStaffUsername, setSwitchStaffUsername] = useState('');
  const [switchPin, setSwitchPin] = useState('');
  const [switchError, setSwitchError] = useState('');
  const [switchingRole, setSwitchingRole] = useState(false);

  // Live Firestore Data
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [ownerDisplayName, setOwnerDisplayName] = useState('เจ้าของร้าน TEMKIW');
  const [tables, setTables] = useState<TableState[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [staff, setStaff] = useState<StaffAccountPublic[]>([]);
  const [accessList, setAccessList] = useState<ShopAccessEntry[]>([]);
  const [tablesLoaded, setTablesLoaded] = useState(false);
  const [dataSynced, setDataSynced] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('pos');
  const [toastError, setToastError] = useState('');
  const [checkoutTableId, setCheckoutTableId] = useState<string | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<Receipt | null>(null);

  const showError = useCallback((err: unknown) => {
    const message = formatFriendlyFirestoreError(err, 'เกิดข้อผิดพลาด');
    setToastError(message);
    setTimeout(() => {
      setToastError((prev) => (prev === message ? '' : prev));
    }, 6000);
  }, []);

  const refreshAccessState = useCallback(
    async (userOverride?: User | null) => {
      const targetUser = userOverride !== undefined ? userOverride : auth.currentUser;
      if (!targetUser) {
        setAuthorized(false);
        setCloudRole(null);
        setCloudDisplayName('');
        setShopInitialized(false);
        setTerminalStaffOverride(null);
        return;
      }
      try {
        const res = await resolveCloudAccess(
          targetUser.uid,
          targetUser.email,
          targetUser.emailVerified
        );
        setAuthorized(res.authorized);
        setCloudRole(res.cloudRole);
        setCloudDisplayName(res.displayName);
        setShopInitialized(res.shopInitialized);
      } catch (err) {
        showError(err);
      }
    },
    [showError]
  );

  // Startup connection check & Auth Readiness Gate
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await refreshAccessState(user);
      setAuthReady(true);
    });
    return unsub;
  }, [refreshAccessState]);

  // Real-time Firestore Subscriptions (gated on authReady + authorized + shopInitialized)
  useEffect(() => {
    if (!authReady || !firebaseUser || !authorized || !shopInitialized || !cloudRole) {
      setDataSynced(false);
      setTablesLoaded(false);
      setSettings(null);
      setTables([]);
      setProducts([]);
      setReceipts([]);
      setStaff([]);
      setAccessList([]);
      return;
    }

    const unsubscribe = subscribePosData(cloudRole, {
      onSettings: (nextSettings, ownerName) => {
        setSettings(nextSettings);
        setOwnerDisplayName(ownerName);
        setDataSynced(true);
      },
      onTables: (nextTables) => {
        setTables(nextTables);
        setTablesLoaded(true);
      },
      onProducts: (nextProducts) => setProducts(nextProducts),
      onReceipts: (nextReceipts) => setReceipts(nextReceipts),
      onStaff: (nextStaff) => setStaff(nextStaff),
      onAccessList: (nextAccess) => setAccessList(nextAccess),
      onError: (err) => showError(err),
    });

    return unsubscribe;
  }, [authReady, firebaseUser, authorized, shopInitialized, cloudRole, showError]);

  const effectiveRole: UserRole =
    cloudRole === 'owner' && !terminalStaffOverride ? 'owner' : 'staff';
  const effectiveDisplayName =
    terminalStaffOverride?.displayName ||
    (cloudRole === 'owner' ? ownerDisplayName : cloudDisplayName) ||
    'พนักงาน';

  useEffect(() => {
    if (effectiveRole !== 'owner' && activeTab === 'settings') {
      setActiveTab('pos');
    }
  }, [effectiveRole, activeTab]);

  async function handleLogout() {
    setCheckoutTableId(null);
    setActiveReceipt(null);
    setTerminalStaffOverride(null);
    await signOut(auth);
  }

  async function runAction<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      showError(err);
      throw err;
    }
  }

  function openRoleSwitch() {
    if (cloudRole !== 'owner') return;
    setSwitchError('');
    setSwitchPin('');
    if (terminalStaffOverride) {
      setSwitchMode('to-owner');
    } else {
      setSwitchMode('to-staff');
      setSwitchStaffUsername(staff.find((s) => s.isActive)?.username || '');
    }
    setRoleSwitchOpen(true);
  }

  async function handleRoleSwitchSubmit(e: FormEvent) {
    e.preventDefault();
    setSwitchError('');
    setSwitchingRole(true);
    try {
      if (switchMode === 'to-staff') {
        if (!switchStaffUsername) {
          throw new Error('กรุณาเลือกบัญชีพนักงาน');
        }
        const member = await verifyStaffPinLogin(switchStaffUsername, switchPin);
        setTerminalStaffOverride(member);
        setActiveTab('pos');
        setRoleSwitchOpen(false);
      } else {
        const ok = await verifyOwnerTerminalPin(switchPin);
        if (!ok) {
          throw new Error('รหัส PIN เจ้าของร้านไม่ถูกต้อง');
        }
        setTerminalStaffOverride(null);
        setRoleSwitchOpen(false);
      }
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'สลับสิทธิ์ไม่สำเร็จ');
    } finally {
      setSwitchingRole(false);
    }
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        กำลังเชื่อมต่อระบบ Firebase TEMKIW ACADEMY POS...
      </div>
    );
  }

  if (!firebaseUser || !authorized || !shopInitialized || !cloudRole) {
    return (
      <LoginScreen
        firebaseUser={firebaseUser}
        cloudRole={cloudRole}
        authorized={authorized}
        shopInitialized={shopInitialized}
        onRefreshAccess={() => refreshAccessState()}
      />
    );
  }

  const checkoutTable =
    checkoutTableId ? tables.find((t) => t.id === checkoutTableId) || null : null;

  return (
    <div id="app-shell" className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Mobile Compact Brand Bar */}
      <div className="md:hidden bg-blue-900 text-white px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-display text-base font-extrabold tracking-tight whitespace-nowrap">
            TEMKIW ACADEMY
          </span>
          <Cloud
            className={`w-3.5 h-3.5 shrink-0 ${dataSynced ? 'text-blue-200' : 'text-amber-300'}`}
            aria-label={dataSynced ? 'ซิงก์ Firebase แล้ว' : 'กำลังซิงก์'}
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {cloudRole === 'owner' ? (
            <button
              type="button"
              onClick={openRoleSwitch}
              className="text-[11px] px-2 py-1 rounded bg-blue-800 hover:bg-blue-700 text-blue-100 whitespace-nowrap"
            >
              {effectiveRole === 'owner' ? 'เจ้าของร้าน' : `พนักงาน (${effectiveDisplayName})`}
            </button>
          ) : (
            <span className="text-[11px] text-blue-100 whitespace-nowrap">พนักงาน</span>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-blue-800 hover:bg-blue-700 text-xs font-semibold text-white whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            ออก
          </button>
        </div>
      </div>

      {/* Mobile Sticky Top Tab Strip */}
      <nav
        aria-label="เมนูหลักบนมือถือ"
        className={`md:hidden sticky top-0 z-30 bg-white border-b border-blue-100 grid ${
          effectiveRole === 'owner' ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        <button
          type="button"
          onClick={() => setActiveTab('pos')}
          className={`min-h-[48px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold border-b-2 transition-colors ${
            activeTab === 'pos'
              ? 'border-blue-700 bg-blue-50/70 text-blue-800'
              : 'border-transparent text-slate-600'
          }`}
        >
          <LayoutGrid className="w-4 h-4" />
          <span className="whitespace-nowrap">โต๊ะ / POS</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('inventory')}
          className={`min-h-[48px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold border-b-2 transition-colors ${
            activeTab === 'inventory'
              ? 'border-blue-700 bg-blue-50/70 text-blue-800'
              : 'border-transparent text-slate-600'
          }`}
        >
          <Package className="w-4 h-4" />
          <span className="whitespace-nowrap">สินค้า</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('receipts')}
          className={`min-h-[48px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold border-b-2 transition-colors ${
            activeTab === 'receipts'
              ? 'border-blue-700 bg-blue-50/70 text-blue-800'
              : 'border-transparent text-slate-600'
          }`}
        >
          <ReceiptText className="w-4 h-4" />
          <span className="whitespace-nowrap">ใบเสร็จ</span>
        </button>
        {effectiveRole === 'owner' && (
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`min-h-[48px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold border-b-2 transition-colors ${
              activeTab === 'settings'
                ? 'border-blue-700 bg-blue-50/70 text-blue-800'
                : 'border-transparent text-slate-600'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span className="whitespace-nowrap">ตั้งค่า</span>
          </button>
        )}
      </nav>

      {/* Desktop 3-Zone Top Bar */}
      <header className="hidden md:block sticky top-0 z-30 bg-white border-b border-blue-100">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-extrabold tracking-tight text-blue-900 whitespace-nowrap shrink-0">
            TEMKIW ACADEMY
          </span>

          <nav className="flex items-center gap-6 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('pos')}
              className={`py-4 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'pos'
                  ? 'border-blue-700 text-blue-800'
                  : 'border-transparent text-slate-600 hover:text-blue-900'
              }`}
            >
              โต๊ะ 1–6
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('inventory')}
              className={`py-4 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'inventory'
                  ? 'border-blue-700 text-blue-800'
                  : 'border-transparent text-slate-600 hover:text-blue-900'
              }`}
            >
              รายการสินค้า
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('receipts')}
              className={`py-4 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'receipts'
                  ? 'border-blue-700 text-blue-800'
                  : 'border-transparent text-slate-600 hover:text-blue-900'
              }`}
            >
              ประวัติใบเสร็จ
            </button>
            {effectiveRole === 'owner' && (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className={`py-4 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'settings'
                    ? 'border-blue-700 text-blue-800'
                    : 'border-transparent text-slate-600 hover:text-blue-900'
                }`}
              >
                ตั้งค่า &amp; พนักงาน
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap">
              <Cloud
                className={`w-3.5 h-3.5 ${dataSynced ? 'text-blue-700' : 'text-amber-600'}`}
                aria-label="Firebase Firestore"
              />
              <span className="font-semibold text-slate-900">{effectiveDisplayName}</span>
              <span aria-hidden="true">·</span>
              <span>{effectiveRole === 'owner' ? 'เจ้าของร้าน' : 'พนักงาน'}</span>
            </div>

            {cloudRole === 'owner' && (
              <button
                type="button"
                onClick={openRoleSwitch}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {effectiveRole === 'owner' ? 'สลับเป็นพนักงาน' : 'ปลดล็อกเจ้าของร้าน'}
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-xs font-semibold text-blue-900 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              ออกจากระบบ
            </button>
          </div>
        </div>
      </header>

      {/* Error Toast */}
      {toastError && (
        <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 flex items-center justify-between">
            <span>{toastError}</span>
            <button
              type="button"
              onClick={() => setToastError('')}
              className="text-xs font-semibold underline ml-4"
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {!settings || !tablesLoaded ? (
          <div className="py-16 text-center text-sm text-slate-500">
            กำลังซิงก์ข้อมูลโต๊ะและใบเสร็จจาก Firebase Firestore...
          </div>
        ) : (
          <>
            {activeTab === 'pos' && (
              <TablesWorkspace
                tables={tables}
                products={products}
                settings={settings}
                userRole={effectiveRole}
                onStartTable={(id) => runAction(() => firestorePosApi.startTable(id))}
                onPauseTable={(id) => runAction(() => firestorePosApi.pauseTable(id))}
                onUpdateTableNote={(id, note) =>
                  runAction(() => firestorePosApi.updateTableNote(id, note))
                }
                onCarryOverRound={(id, autoStart, note, targetTableId) =>
                  runAction(() =>
                    firestorePosApi.carryOverRound(id, autoStart, note, targetTableId, settings)
                  )
                }
                onRemoveCarriedRound={(tableId, roundId) =>
                  runAction(() => firestorePosApi.removeCarriedRound(tableId, roundId))
                }
                onTransferTable={(fromId, toId) =>
                  runAction(() => firestorePosApi.transferTable(fromId, toId))
                }
                onAddItemToTable={(tableId, prodId, qty) => {
                  const prod = products.find((p) => p.id === prodId);
                  if (!prod) return Promise.resolve();
                  return runAction(() =>
                    firestorePosApi.addItemToTable(tableId, prod, qty, effectiveDisplayName)
                  );
                }}
                onUpdatePendingItemQty={(tableId, itemId, qty) =>
                  runAction(() =>
                    firestorePosApi.updatePendingItemQty(tableId, itemId, qty)
                  )
                }
                onOpenTableCheckout={(tableId) => setCheckoutTableId(tableId)}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryView
                products={products}
                stockMovements={[]}
                userRole={effectiveRole}
                onCreateProduct={(payload: Partial<Product>) =>
                  runAction(() => firestorePosApi.createProduct(payload))
                }
                onUpdateProduct={(id: string, payload: Partial<Product>) =>
                  runAction(() => firestorePosApi.updateProduct(id, payload))
                }
                onDeleteProduct={(id: string) =>
                  runAction(() => firestorePosApi.deleteProduct(id))
                }
                onAdjustStock={async () => {}}
              />
            )}

            {activeTab === 'receipts' && (
              <ReceiptsHistoryView
                receipts={receipts}
                userRole={effectiveRole}
                onPrintReceipt={(r) => setActiveReceipt(r)}
                onVoidReceipt={(id, reason) =>
                  runAction(() =>
                    firestorePosApi.voidReceipt(id, reason, effectiveDisplayName)
                  )
                }
              />
            )}

            {activeTab === 'settings' && effectiveRole === 'owner' && (
              <SettingsView
                settings={settings}
                tables={tables}
                staff={staff}
                accessList={accessList}
                onSaveSettings={(nextSettings, tableRates) =>
                  runAction(() => firestorePosApi.saveSettings(nextSettings, tableRates))
                }
                onCreateStaff={(username, displayName, pin) =>
                  runAction(() => firestorePosApi.createStaff(username, displayName, pin))
                }
                onUpdateStaff={(id, updates) =>
                  runAction(() => firestorePosApi.updateStaff(id, updates))
                }
                onAddGoogleAccess={(email, displayName) =>
                  runAction(() => firestorePosApi.addGoogleAccess(email, displayName))
                }
                onToggleGoogleAccess={(email, isActive) =>
                  runAction(() => firestorePosApi.toggleGoogleAccess(email, isActive))
                }
                onDeleteGoogleAccess={(email) =>
                  runAction(() => firestorePosApi.deleteGoogleAccess(email))
                }
                onUpdateOwnerPin={(newPin) =>
                  runAction(() => updateOwnerTerminalPin(newPin))
                }
              />
            )}
          </>
        )}
      </main>

      {/* Checkout Modal */}
      {checkoutTableId && settings && (
        <CheckoutModal
          mode="table"
          table={checkoutTable}
          walkInItems={[]}
          products={products}
          settings={settings}
          onClose={() => setCheckoutTableId(null)}
          onConfirmTableCheckout={async (payload: {
            customerName: string;
            discountAmount: number;
            discountNote: string;
            paymentMethod: PaymentMethod;
            cashReceived: number;
            slipVerified?: boolean;
            slipRef?: string;
            slipSender?: string;
            sendLineAlert?: boolean;
          }) => {
            const receipt = await runAction(() =>
              firestorePosApi.checkoutTable(
                checkoutTableId,
                payload,
                {
                  displayName: effectiveDisplayName,
                  role: effectiveRole,
                },
                { table: checkoutTable, settings }
              )
            );
            setCheckoutTableId(null);
            setActiveReceipt(receipt);
            if (payload.sendLineAlert) {
              void notifyLineReceipt(receipt).catch(() => {});
            }
          }}
          onConfirmWalkInCheckout={async () => {}}
        />
      )}

      {/* Receipt Print Modal (80mm & A4) */}
      {activeReceipt && settings && (
        <ReceiptPrintModal
          receipt={activeReceipt}
          settings={settings}
          onClose={() => setActiveReceipt(null)}
        />
      )}

      {/* Role Switch Modal for Owner */}
      {roleSwitchOpen && cloudRole === 'owner' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleRoleSwitchSubmit}
            className="bg-white rounded-2xl border border-blue-100 shadow-2xl max-w-sm w-full overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                {switchMode === 'to-staff'
                  ? 'สลับเป็นโหมดพนักงาน'
                  : 'ปลดล็อกสิทธิ์เจ้าของร้าน'}
              </h3>
              <button
                type="button"
                onClick={() => setRoleSwitchOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {switchMode === 'to-staff' ? (
                staff.filter((s) => s.isActive).length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    ยังไม่มีโปรไฟล์พนักงาน PIN กรุณาสร้างในเมนู ตั้งค่า &amp; พนักงาน ก่อนครับ
                  </p>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      เลือกพนักงาน
                    </label>
                    <select
                      value={switchStaffUsername}
                      onChange={(e) => setSwitchStaffUsername(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    >
                      {staff
                        .filter((s) => s.isActive)
                        .map((s) => (
                          <option key={s.id} value={s.username}>
                            {s.displayName} (@{s.username})
                          </option>
                        ))}
                    </select>
                  </div>
                )
              ) : (
                <p className="text-xs text-slate-600">
                  กรอกรหัส PIN เจ้าของร้านเพื่อกลับมาจัดการเมนู ยกเลิกบิล และตั้งค่าระบบ
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  รหัส PIN
                </label>
                <input
                  type="password"
                  value={switchPin}
                  onChange={(e) => setSwitchPin(e.target.value)}
                  placeholder="กรอกรหัส PIN"
                  autoFocus
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                  required
                />
              </div>

              {switchError && <p className="text-xs text-red-600">{switchError}</p>}

              <button
                type="submit"
                disabled={
                  switchingRole ||
                  (switchMode === 'to-staff' &&
                    staff.filter((s) => s.isActive).length === 0)
                }
                className="w-full py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {switchingRole ? 'กำลังตรวจสอบ...' : 'ยืนยัน'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
