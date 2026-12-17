import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Coffee,
  Minus,
  Pause,
  Play,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  calculateTableFee,
  formatCurrency,
  formatCurrencyInt,
  formatDurationHms,
  formatDurationThai,
  formatTimeShort,
} from '../lib/billing.ts';
import type {
  Product,
  ShopSettings,
  TableState,
  UserRole,
} from '../types.ts';

interface TablesWorkspaceProps {
  tables: TableState[];
  products: Product[];
  settings: ShopSettings;
  userRole: UserRole;
  onStartTable: (tableId: string) => Promise<void>;
  onPauseTable: (tableId: string) => Promise<void>;
  onUpdateTableNote: (tableId: string, note: string) => Promise<void>;
  onCarryOverRound: (
    tableId: string,
    autoStartNewRound: boolean,
    note?: string,
    targetTableId?: string
  ) => Promise<void>;
  onRemoveCarriedRound: (tableId: string, roundId: string) => Promise<void>;
  onTransferTable: (fromId: string, toId: string) => Promise<void>;
  onAddItemToTable: (tableId: string, productId: string, quantity: number) => Promise<void>;
  onUpdatePendingItemQty: (
    tableId: string,
    itemId: string,
    quantity: number
  ) => Promise<void>;
  onOpenTableCheckout: (tableId: string) => void;
}

type TableFilter = 'all' | 'standard' | 'electric' | 'vip' | 'active';

export function TablesWorkspace({
  tables,
  products,
  settings,
  userRole,
  onStartTable,
  onPauseTable,
  onUpdateTableNote,
  onCarryOverRound,
  onRemoveCarriedRound,
  onTransferTable,
  onAddItemToTable,
  onUpdatePendingItemQty,
  onOpenTableCheckout,
}: TablesWorkspaceProps) {
  const [now, setNow] = useState(() => Date.now());
  const [tableFilter, setTableFilter] = useState<TableFilter>('all');
  const [selectedTarget, setSelectedTarget] = useState<string>(tables[0]?.id || 'table-1');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ทั้งหมด');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Carry-over modal state (triggered directly from any of tables 1-6 or detail panel)
  const [carryOverTableId, setCarryOverTableId] = useState<string | null>(null);
  const [carryOverNote, setCarryOverNote] = useState('');
  const [carryOverTargetTableId, setCarryOverTargetTableId] = useState('');

  // Transfer modal state
  const [transferTargetId, setTransferTargetId] = useState('');
  const [showTransfer, setShowTransfer] = useState(false);

  // Note editing
  const [noteDraft, setNoteDraft] = useState('');

  const panelRef = useRef<HTMLDivElement | null>(null);

  function selectTargetAndScroll(targetId: string) {
    setSelectedTarget(targetId);
    if (typeof window !== 'undefined' && window.innerWidth < 1280) {
      setTimeout(() => {
        panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTarget) || tables[0] || null,
    [selectedTarget, tables]
  );

  useEffect(() => {
    if (selectedTable) {
      setNoteDraft(selectedTable.customerNote || '');
      setShowTransfer(false);
    }
  }, [selectedTable?.id, selectedTable?.customerNote]);

  const categories = useMemo(() => {
    const set = new Set<string>(['ทั้งหมด']);
    products.filter((p) => p.isActive).forEach((p) => set.add(p.category));
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isActive) return false;
      if (selectedCategory !== 'ทั้งหมด' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, selectedCategory]);

  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      if (tableFilter === 'all') return true;
      if (tableFilter === 'active') {
        return (
          t.status !== 'idle' ||
          t.accumulatedMs > 0 ||
          t.carriedRounds.length > 0 ||
          t.pendingItems.length > 0
        );
      }
      return t.category === tableFilter;
    });
  }, [tables, tableFilter]);

  const idleTablesForTransfer = useMemo(() => {
    if (!selectedTable) return [];
    return tables.filter(
      (t) =>
        t.id !== selectedTable.id &&
        t.status === 'idle' &&
        t.accumulatedMs === 0 &&
        t.carriedRounds.length === 0 &&
        t.pendingItems.length === 0
    );
  }, [tables, selectedTable]);

  function getTableStats(t: TableState) {
    const elapsedMs =
      t.status === 'running' && t.startedAt !== null
        ? Math.max(0, t.accumulatedMs + (now - t.startedAt))
        : Math.max(0, t.accumulatedMs);
    const activeFee = calculateTableFee(
      elapsedMs,
      t.hourlyRate,
      settings.minimumMinutes,
      settings.roundingStepBaht
    );
    const carriedFee = t.carriedRounds.reduce((sum, r) => sum + r.fee, 0);
    const itemsFee = t.pendingItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
    const itemsCount = t.pendingItems.reduce((sum, i) => sum + i.quantity, 0);
    return {
      elapsedMs,
      activeFee,
      carriedFee,
      itemsFee,
      itemsCount,
      grandEstimate: activeFee + carriedFee + itemsFee,
      hasOpenBalance:
        elapsedMs > 0 || t.carriedRounds.length > 0 || t.pendingItems.length > 0,
    };
  }

  async function runBusy(key: string, fn: () => Promise<void>) {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  }

  function openCarryOverModal(tableId: string) {
    setSelectedTarget(tableId);
    setCarryOverTableId(tableId);
    setCarryOverTargetTableId(tableId);
    setCarryOverNote('');
  }

  const carryOverTable = carryOverTableId
    ? tables.find((t) => t.id === carryOverTableId) || null
    : null;
  const carryOverStats = carryOverTable ? getTableStats(carryOverTable) : null;

  const selectedStats = selectedTable ? getTableStats(selectedTable) : null;

  return (
    <>
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Tables 1-6 Grid & Filter */}
      <div className="xl:col-span-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200 overflow-x-auto w-full sm:w-auto">
            {(
              [
                ['all', 'ทั้งหมด (6)'],
                ['standard', 'โต๊ะ 1–4'],
                ['electric', 'โต๊ะไฟฟ้า'],
                ['vip', 'ห้อง VIP'],
                ['active', 'มีบิลค้าง/กำลังเล่น'],
              ] as Array<[TableFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTableFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tableFilter === key
                    ? 'bg-white text-blue-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Tables Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {filteredTables.length === 0 && (
            <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-white py-10 px-4 text-center text-xs text-slate-500">
              ยังไม่มีโต๊ะในหมวดหมู่ที่เลือก
            </div>
          )}
          {filteredTables.map((table) => {
            const stats = getTableStats(table);
            const isSelected = selectedTarget === table.id;
            const statusText =
              table.status === 'running'
                ? 'กำลังจับเวลา'
                : table.status === 'paused'
                  ? 'พักเวลา'
                  : stats.hasOpenBalance
                    ? 'รอปิดบิล'
                    : 'ว่างพร้อมใช้';

            const statusColorClass =
              table.status === 'running'
                ? 'text-blue-700'
                : table.status === 'paused' || stats.hasOpenBalance
                  ? 'text-amber-700'
                  : 'text-slate-500';

            const categoryLabel =
              table.category === 'vip'
                ? 'ห้อง VIP ส่วนตัว'
                : table.category === 'electric'
                  ? 'โต๊ะพื้นอุ่นไฟฟ้า'
                  : 'โต๊ะมาตรฐาน';

            return (
              <div
                key={table.id}
                onClick={() => selectTargetAndScroll(table.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    selectTargetAndScroll(table.id);
                  }
                }}
                className={`cursor-pointer rounded-xl bg-white p-5 transition-all border text-left ${
                  isSelected
                    ? 'border-blue-700 ring-2 ring-blue-700/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-lg font-bold text-slate-900">
                        {table.name}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {categoryLabel} · {formatCurrencyInt(table.hourlyRate)} บ./ชม.
                    </p>
                  </div>
                  <span className={`text-xs font-semibold whitespace-nowrap ${statusColorClass}`}>
                    {statusText}
                  </span>
                </div>

                {/* Big Tabular Clock & Estimated Total */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-baseline justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500">
                      รอบที่ {table.currentRoundNumber}
                    </p>
                    <p
                      className={`font-mono text-2xl font-bold tabular-nums tracking-tight mt-0.5 ${
                        table.status === 'running' ? 'text-blue-700' : 'text-slate-900'
                      }`}
                    >
                      {formatDurationHms(stats.elapsedMs)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-500">ยอดรวมโดยประมาณ</p>
                    <p className="font-mono text-xl font-bold tabular-nums text-slate-900 mt-0.5">
                      ฿{formatCurrencyInt(stats.grandEstimate)}
                    </p>
                  </div>
                </div>

                {/* Unboxed Metadata Line */}
                <div className="mt-3 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                  <span>ค่าโต๊ะรอบนี้ ฿{formatCurrencyInt(stats.activeFee)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    ค้างรอบก่อน {table.carriedRounds.length} รอบ (฿
                    {formatCurrencyInt(stats.carriedFee)})
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    สินค้าค้าง {stats.itemsCount} ชิ้น (฿{formatCurrencyInt(stats.itemsFee)})
                  </span>
                </div>

                {table.customerNote && (
                  <p className="mt-2 text-xs text-slate-500 truncate">
                    ลูกค้า: {table.customerNote}
                  </p>
                )}

                {/* Quick Table Controls */}
                <div
                  className="mt-4 pt-3 border-t border-slate-100 space-y-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-2">
                    {table.status !== 'running' ? (
                      <button
                        type="button"
                        disabled={busyAction === `start-${table.id}`}
                        onClick={() =>
                          runBusy(`start-${table.id}`, () => onStartTable(table.id))
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {table.status === 'paused' ? 'เล่นต่อ' : 'เริ่มจับเวลา'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAction === `pause-${table.id}`}
                        onClick={() =>
                          runBusy(`pause-${table.id}`, () => onPauseTable(table.id))
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        พักเวลา
                      </button>
                    )}

                    {stats.hasOpenBalance && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTarget(table.id);
                          onOpenTableCheckout(table.id);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-blue-900 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <ReceiptText className="w-3.5 h-3.5" />
                        ปิดโต๊ะ
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={stats.elapsedMs <= 0}
                    onClick={() => openCarryOverModal(table.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 disabled:hover:bg-white disabled:hover:border-slate-200"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-blue-700" />
                    ค้างยอด &amp; เปิดรอบใหม่
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right: Selected Table Order & Details Panel */}
      <div
        ref={panelRef}
        className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5 xl:sticky xl:top-20 scroll-mt-14"
      >
        {selectedTable && selectedStats ? (
          <div className="space-y-4">
            {/* Header & Customer Note */}
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {selectedTable.name} · รอบที่ {selectedTable.currentRoundNumber}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {formatCurrencyInt(selectedTable.hourlyRate)} บ./ชม. · เวลาปัจจุบัน{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {formatDurationHms(selectedStats.elapsedMs)}
                  </span>{' '}
                  (฿{formatCurrencyInt(selectedStats.activeFee)})
                </p>
              </div>
              {selectedStats.hasOpenBalance && idleTablesForTransfer.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTransferTargetId(idleTablesForTransfer[0]?.id || '');
                    setShowTransfer((s) => !s);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  ย้ายโต๊ะ
                </button>
              )}
            </div>

            {showTransfer && idleTablesForTransfer.length > 0 && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2">
                <select
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-md text-xs bg-white"
                >
                  {idleTablesForTransfer.map((t) => (
                    <option key={t.id} value={t.id}>
                      ย้ายไป {t.name} ({t.hourlyRate} บ./ชม.)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!transferTargetId || busyAction === 'transfer'}
                  onClick={() =>
                    runBusy('transfer', async () => {
                      await onTransferTable(selectedTable.id, transferTargetId);
                      setSelectedTarget(transferTargetId);
                      setShowTransfer(false);
                    })
                  }
                  className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs font-semibold whitespace-nowrap"
                >
                  ยืนยันย้าย
                </button>
              </div>
            )}

            {/* Customer / Group Note */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onBlur={() => {
                  if (noteDraft.trim() !== (selectedTable.customerNote || '').trim()) {
                    onUpdateTableNote(selectedTable.id, noteDraft);
                  }
                }}
                placeholder="ชื่อลูกค้า / กลุ่มผู้เล่น (กด Enter เพื่อบันทึก)"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onUpdateTableNote(selectedTable.id, noteDraft);
                  }
                }}
                className="flex-1 px-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            {/* Timer & Carry-Over Action Row */}
            <div className="grid grid-cols-2 gap-2">
              {selectedTable.status !== 'running' ? (
                <button
                  type="button"
                  disabled={busyAction === 'panel-start'}
                  onClick={() =>
                    runBusy('panel-start', () => onStartTable(selectedTable.id))
                  }
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors"
                >
                  <Play className="w-4 h-4" />
                  {selectedTable.status === 'paused' ? 'จับเวลาต่อ' : 'เริ่มจับเวลา'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction === 'panel-pause'}
                  onClick={() =>
                    runBusy('panel-pause', () => onPauseTable(selectedTable.id))
                  }
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors"
                >
                  <Pause className="w-4 h-4" />
                  พักเวลาชั่วคราว
                </button>
              )}

              <button
                type="button"
                disabled={selectedStats.elapsedMs <= 0}
                onClick={() => openCarryOverModal(selectedTable.id)}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-300 text-slate-800 text-xs font-semibold transition-colors disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5 text-blue-700" />
                ค้างยอด &amp; เปิดรอบใหม่
              </button>
            </div>

            {/* Carried Rounds Summary */}
            {selectedTable.carriedRounds.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  ยอดค่าโต๊ะค้างจากรอบก่อน ({selectedTable.carriedRounds.length} รอบ)
                </p>
                <div className="divide-y divide-slate-100 bg-slate-50 rounded-lg border border-slate-200 px-3">
                  {selectedTable.carriedRounds.map((r) => (
                    <div
                      key={r.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800">
                          รอบที่ {r.roundNumber} · {formatDurationThai(r.durationMs)}
                          {r.note ? ` (${r.note})` : ''}
                        </p>
                        <p className="text-slate-500 tabular-nums">
                          {formatTimeShort(r.startedAt)}–{formatTimeShort(r.endedAt)} @{' '}
                          {r.hourlyRate} บ./ชม.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          ฿{formatCurrencyInt(r.fee)}
                        </span>
                        {userRole === 'owner' && (
                          <button
                            type="button"
                            title="ลบยอดค้างรอบนี้ (เฉพาะเจ้าของร้าน)"
                            onClick={() =>
                              runBusy(`rm-round-${r.id}`, () =>
                                onRemoveCarriedRound(selectedTable.id, r.id)
                              )
                            }
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Quick Catalog to add Unpaid Items */}
            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Coffee className="w-3.5 h-3.5 text-blue-700" />
                เพิ่มสินค้าลงบิลค้างชำระ (รอปิดโต๊ะ)
              </p>
              <ProductQuickCatalog
                products={filteredProducts}
                categories={categories}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onAddProduct={(prod) =>
                  runBusy(`add-${prod.id}`, () =>
                    onAddItemToTable(selectedTable.id, prod.id, 1)
                  )
                }
              />
            </div>

            {/* Unpaid Pending Items List */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  สินค้าค้างชำระรอปิดโต๊ะ ({selectedStats.itemsCount} ชิ้น)
                </span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  ฿{formatCurrencyInt(selectedStats.itemsFee)}
                </span>
              </div>

              {selectedTable.pendingItems.length === 0 ? (
                <p className="text-xs text-slate-400 py-3 text-center">
                  ยังไม่มีสินค้าค้างชำระในโต๊ะนี้
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-44 overflow-y-auto border border-slate-200 rounded-lg px-3">
                  {selectedTable.pendingItems.map((item) => (
                    <div
                      key={item.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{item.name}</p>
                        <p className="text-slate-500 tabular-nums">
                          ฿{formatCurrencyInt(item.unitPrice)} · เพิ่มโดย {item.addedBy}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            runBusy(`qty-${item.id}`, () =>
                              onUpdatePendingItemQty(
                                selectedTable.id,
                                item.id,
                                item.quantity - 1
                              )
                            )
                          }
                          className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-5 text-center font-mono font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            runBusy(`qty-${item.id}`, () =>
                              onUpdatePendingItemQty(
                                selectedTable.id,
                                item.id,
                                item.quantity + 1
                              )
                            )
                          }
                          className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <span className="w-14 text-right font-mono font-semibold tabular-nums text-slate-900">
                          ฿{formatCurrencyInt(item.unitPrice * item.quantity)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Grand Total & Checkout Button */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="space-y-1 text-xs text-slate-600 tabular-nums">
                <div className="flex justify-between">
                  <span>ค่าโต๊ะรอบปัจจุบัน + ค้างรอบก่อน</span>
                  <span className="font-mono font-medium text-slate-900">
                    ฿{formatCurrency(selectedStats.activeFee + selectedStats.carriedFee)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>สินค้าค้างชำระ</span>
                  <span className="font-mono font-medium text-slate-900">
                    ฿{formatCurrency(selectedStats.itemsFee)}
                  </span>
                </div>
                <div className="flex justify-between items-baseline pt-1 text-sm font-bold text-slate-900">
                  <span>ยอดสุทธิโดยประมาณ</span>
                  <span className="font-mono text-2xl tabular-nums text-blue-700">
                    ฿{formatCurrency(selectedStats.grandEstimate)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={!selectedStats.hasOpenBalance}
                onClick={() => onOpenTableCheckout(selectedTable.id)}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm transition-colors disabled:opacity-40"
              >
                <CheckCircle2 className="w-4 h-4" />
                ปิดโต๊ะ {selectedTable.name} &amp; ออกใบเสร็จ
              </button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500 text-center py-6">
            เลือกโต๊ะด้านบนเพื่อดูรายละเอียดและสั่งสินค้า
          </p>
        )}
      </div>
    </div>

    {/* Carry-Over & New Round Modal (Accessible directly from any of tables 1-6) */}
    {carryOverTable && carryOverStats && carryOverStats.elapsedMs > 0 && (
      <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-blue-100 shadow-2xl max-w-md w-full overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                ค้างยอด &amp; เปิดรอบใหม่ — {carryOverTable.name}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                รอบที่ {carryOverTable.currentRoundNumber} · เวลา{' '}
                {formatDurationThai(carryOverStats.elapsedMs)} · ค่าโต๊ะ{' '}
                <strong className="text-blue-700">
                  ฿{formatCurrencyInt(carryOverStats.activeFee)}
                </strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCarryOverTableId(null)}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              aria-label="ปิดหน้าต่าง"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                เลือกโต๊ะสำหรับเปิดรอบใหม่ (ค้างยอดเดิมตามไปด้วย)
              </label>
              <select
                value={carryOverTargetTableId || carryOverTable.id}
                onChange={(e) => setCarryOverTargetTableId(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm bg-white text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                {tables.map((t) => {
                  const isCurrent = t.id === carryOverTable.id;
                  const isIdle =
                    t.status === 'idle' &&
                    t.accumulatedMs === 0 &&
                    t.carriedRounds.length === 0 &&
                    t.pendingItems.length === 0;
                  const disabled = !isCurrent && !isIdle;
                  return (
                    <option key={t.id} value={t.id} disabled={disabled}>
                      {t.name} ({formatCurrencyInt(t.hourlyRate)} บ./ชม.){' '}
                      {isCurrent
                        ? '· โต๊ะเดิม'
                        : isIdle
                          ? '· ว่าง (ย้ายยอดค้างไปโต๊ะนี้)'
                          : '· ไม่ว่าง'}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                หมายเหตุรอบนี้ (ไม่บังคับ)
              </label>
              <input
                type="text"
                value={carryOverNote}
                onChange={(e) => setCarryOverNote(e.target.value)}
                placeholder="เช่น คู่ 1, คุณต้น"
                className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={busyAction === 'carry-start'}
                onClick={() =>
                  runBusy('carry-start', async () => {
                    const destId = carryOverTargetTableId || carryOverTable.id;
                    await onCarryOverRound(
                      carryOverTable.id,
                      true,
                      carryOverNote,
                      destId
                    );
                    setCarryOverTableId(null);
                    setSelectedTarget(destId);
                  })
                }
                className="py-2.5 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors"
              >
                ค้างยอด &amp; เริ่มรอบใหม่ทันที
              </button>
              <button
                type="button"
                disabled={busyAction === 'carry-idle'}
                onClick={() =>
                  runBusy('carry-idle', async () => {
                    const destId = carryOverTargetTableId || carryOverTable.id;
                    await onCarryOverRound(
                      carryOverTable.id,
                      false,
                      carryOverNote,
                      destId
                    );
                    setCarryOverTableId(null);
                    setSelectedTarget(destId);
                  })
                }
                className="py-2.5 px-3 rounded-lg bg-white border border-blue-200 hover:bg-blue-50 text-blue-900 text-xs font-semibold transition-colors"
              >
                ค้างยอด &amp; รอเริ่มรอบใหม่
              </button>
            </div>
          </div>
        </div>
      </div>
    )}
    </>
  );
}

interface ProductQuickCatalogProps {
  products: Product[];
  categories: string[];
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onAddProduct: (product: Product) => void;
}

function ProductQuickCatalog({
  products,
  categories,
  selectedCategory,
  onSelectCategory,
  searchQuery,
  onSearchChange,
  onAddProduct,
}: ProductQuickCatalogProps) {
  return (
    <div className="space-y-2.5">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="ค้นหาสินค้า เครื่องดื่ม อุปกรณ์..."
          className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
        />
      </div>

      <div className="flex items-center gap-1 overflow-x-auto pb-1">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => onSelectCategory(cat)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === cat
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:text-slate-900'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-0.5">
        {products.length === 0 ? (
          <p className="col-span-2 text-xs text-slate-400 py-4 text-center">
            ไม่พบสินค้าที่ค้นหา
          </p>
        ) : (
          products.map((prod) => (
            <button
              key={prod.id}
              type="button"
              onClick={() => onAddProduct(prod)}
              className="text-left p-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 transition-colors"
            >
              <p className="text-xs font-semibold text-slate-900 truncate">{prod.name}</p>
              <div className="mt-1 flex items-center justify-between text-xs tabular-nums">
                <span className="font-mono font-bold text-blue-700">
                  ฿{formatCurrencyInt(prod.price)}
                </span>
                <span className="text-slate-500 truncate ml-2">{prod.category}</span>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
