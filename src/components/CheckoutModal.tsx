import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Banknote, CreditCard, QrCode, X } from 'lucide-react';
import {
  calculateTableFee,
  formatCurrency,
  formatCurrencyInt,
  formatDurationThai,
} from '../lib/billing.ts';
import { formatFriendlyFirestoreError } from '../lib/firebase.ts';
import type {
  PaymentMethod,
  Product,
  ShopSettings,
  TableState,
} from '../types.ts';

interface CheckoutModalProps {
  mode: 'table' | 'walkin';
  table: TableState | null;
  walkInItems: Array<{ productId: string; quantity: number }>;
  products: Product[];
  settings: ShopSettings;
  onClose: () => void;
  onConfirmTableCheckout: (payload: {
    customerName: string;
    discountAmount: number;
    discountNote: string;
    paymentMethod: PaymentMethod;
    cashReceived: number;
  }) => Promise<void>;
  onConfirmWalkInCheckout: (payload: {
    items: Array<{ productId: string; quantity: number }>;
    customerName: string;
    discountAmount: number;
    discountNote: string;
    paymentMethod: PaymentMethod;
    cashReceived: number;
  }) => Promise<void>;
}

export function CheckoutModal({
  mode,
  table,
  walkInItems,
  products,
  settings,
  onClose,
  onConfirmTableCheckout,
  onConfirmWalkInCheckout,
}: CheckoutModalProps) {
  const [snapshotNow] = useState(() => Date.now());
  const [customerName, setCustomerName] = useState(
    mode === 'table' && table?.customerNote ? table.customerNote : 'ลูกค้าทั่วไป'
  );
  const [discountAmount, setDiscountAmount] = useState('0');
  const [discountNote, setDiscountNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState('');

  const summary = useMemo(() => {
    if (mode === 'table' && table) {
      const activeElapsedMs =
        table.status === 'running' && table.startedAt !== null
          ? Math.max(0, table.accumulatedMs + (snapshotNow - table.startedAt))
          : Math.max(0, table.accumulatedMs);
      const activeFee = calculateTableFee(
        activeElapsedMs,
        table.hourlyRate,
        settings.minimumMinutes,
        settings.roundingStepBaht
      );
      const carriedFee = table.carriedRounds.reduce((s, r) => s + r.fee, 0);
      const itemsFee = table.pendingItems.reduce(
        (s, i) => s + i.unitPrice * i.quantity,
        0
      );
      return {
        title: `ปิดโต๊ะ & ชำระเงิน · ${table.name}`,
        activeElapsedMs,
        activeFee,
        carriedFee,
        tableTotal: activeFee + carriedFee,
        itemsTotal: itemsFee,
        rawTotal: Math.round((activeFee + carriedFee + itemsFee) * 100) / 100,
      };
    }

    let itemsTotal = 0;
    const resolved = walkInItems.map((entry) => {
      const prod = products.find((p) => p.id === entry.productId);
      const unitPrice = prod?.price ?? 0;
      itemsTotal += unitPrice * entry.quantity;
      return {
        name: prod?.name || 'สินค้า',
        quantity: entry.quantity,
        unitPrice,
        total: unitPrice * entry.quantity,
      };
    });
    return {
      title: 'ชำระเงิน · ขายหน้าร้าน (Walk-in)',
      activeElapsedMs: 0,
      activeFee: 0,
      carriedFee: 0,
      tableTotal: 0,
      itemsTotal,
      rawTotal: Math.round(itemsTotal * 100) / 100,
      walkInResolved: resolved,
    };
  }, [mode, table, walkInItems, products, settings, snapshotNow]);

  const rawDiscountNum = Number(discountAmount);
  const numericDiscount = Math.max(
    0,
    Math.min(
      summary.rawTotal,
      Number.isFinite(rawDiscountNum) ? Math.round(rawDiscountNum * 100) / 100 : 0
    )
  );
  const grandTotal = Math.max(0, Math.round((summary.rawTotal - numericDiscount) * 100) / 100);
  const rawCashNum = Number(cashReceivedInput);
  const parsedCash =
    cashReceivedInput.trim() === ''
      ? grandTotal
      : Number.isFinite(rawCashNum)
        ? Math.round(rawCashNum * 100) / 100
        : 0;
  const changeAmount =
    paymentMethod === 'cash'
      ? Math.max(0, Math.round((parsedCash - grandTotal) * 100) / 100)
      : 0;
  const cashInsufficient = paymentMethod === 'cash' && parsedCash + 0.001 < grandTotal;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    setError('');
    if (mode === 'table' && !table) {
      setError('ไม่พบข้อมูลโต๊ะ กรุณาปิดหน้าต่างนี้แล้วลองใหม่');
      return;
    }
    if (cashInsufficient) {
      setError('ยอดเงินที่รับมาน้อยกว่ายอดสุทธิที่ต้องชำระ');
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const payload = {
        customerName: customerName.trim() || 'ลูกค้าทั่วไป',
        discountAmount: numericDiscount,
        discountNote: discountNote.trim(),
        paymentMethod,
        cashReceived: paymentMethod === 'cash' ? Math.max(grandTotal, parsedCash) : grandTotal,
      };
      if (mode === 'table') {
        await onConfirmTableCheckout(payload);
      } else {
        await onConfirmWalkInCheckout({ items: walkInItems, ...payload });
      }
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, 'ไม่สามารถออกใบเสร็จได้ กรุณากดลองใหม่อีกครั้ง'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h3 className="font-display text-lg font-bold text-slate-900">
            {summary.title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Bill Breakdown */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 max-h-56 overflow-y-auto text-xs">
            {mode === 'table' && table && (
              <>
                {table.carriedRounds.map((r) => (
                  <div key={r.id} className="flex justify-between gap-3 text-slate-700">
                    <span>
                      รอบที่ {r.roundNumber} (ยอดค้าง · {formatDurationThai(r.durationMs)})
                      {r.note ? ` · ${r.note}` : ''}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      ฿{formatCurrency(r.fee)}
                    </span>
                  </div>
                ))}
                {summary.activeElapsedMs > 0 && (
                  <div className="flex justify-between gap-3 text-slate-700">
                    <span>
                      รอบที่ {table.currentRoundNumber} (รอบปัจจุบัน ·{' '}
                      {formatDurationThai(summary.activeElapsedMs)})
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      ฿{formatCurrency(summary.activeFee)}
                    </span>
                  </div>
                )}
                {table.pendingItems.map((item) => (
                  <div key={item.id} className="flex justify-between gap-3 text-slate-700">
                    <span>
                      {item.name} × {item.quantity}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      ฿{formatCurrency(item.unitPrice * item.quantity)}
                    </span>
                  </div>
                ))}
              </>
            )}

            {mode === 'walkin' &&
              summary.walkInResolved?.map((line, idx) => (
                <div key={idx} className="flex justify-between gap-3 text-slate-700">
                  <span>
                    {line.name} × {line.quantity}
                  </span>
                  <span className="font-mono font-semibold tabular-nums">
                    ฿{formatCurrency(line.total)}
                  </span>
                </div>
              ))}
          </div>

          {/* Customer Name & Discount */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ชื่อลูกค้า (สำหรับใบเสร็จ)
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ส่วนลด (บาท)
              </label>
              <input
                type="number"
                min={0}
                max={summary.rawTotal}
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                หมายเหตุส่วนลด
              </label>
              <input
                type="text"
                value={discountNote}
                onChange={(e) => setDiscountNote(e.target.value)}
                placeholder="เช่น สมาชิก / โปรโมชัน"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900"
              />
            </div>
          </div>

          {/* Payment Method */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-2">
              ช่องทางการชำระเงิน
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['cash', 'เงินสด', Banknote],
                  ['transfer', 'โอน / PromptPay', QrCode],
                  ['card', 'บัตร / อื่นๆ', CreditCard],
                ] as const
              ).map(([method, label, Icon]) => (
                <button
                  key={method}
                  type="button"
                  onClick={() => setPaymentMethod(method)}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                    paymentMethod === method
                      ? 'border-blue-700 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod === 'cash' && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  รับเงินสดมา (บาท)
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[grandTotal, 100, 500, 1000, 2000].map((amt, i) => (
                    <button
                      key={`${amt}-${i}`}
                      type="button"
                      onClick={() => setCashReceivedInput(String(amt))}
                      className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-mono font-medium"
                    >
                      {i === 0 ? 'พอดี' : `฿${formatCurrencyInt(amt)}`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 items-center">
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={cashReceivedInput}
                  onChange={(e) => setCashReceivedInput(e.target.value)}
                  placeholder={String(grandTotal)}
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg bg-white text-lg font-mono font-bold tabular-nums text-slate-900"
                />
                <div className="text-right">
                  <p className="text-xs text-slate-500">เงินทอน</p>
                  <p
                    className={`font-mono text-2xl font-bold tabular-nums ${
                      cashInsufficient ? 'text-red-600' : 'text-blue-700'
                    }`}
                  >
                    ฿{formatCurrency(changeAmount)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {paymentMethod === 'transfer' && settings.promptPayId && (
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center justify-between">
              <span>เลข PromptPay ร้านสำหรับตรวจสอบยอดโอน</span>
              <span className="font-mono font-bold text-sm text-slate-900">
                {settings.promptPayId}
              </span>
            </div>
          )}

          {/* Totals */}
          <div className="pt-3 border-t border-slate-200 flex items-baseline justify-between">
            <div>
              <p className="text-xs text-slate-500">
                รวมก่อนลด ฿{formatCurrency(summary.rawTotal)} · ส่วนลด ฿
                {formatCurrency(numericDiscount)}
              </p>
              <p className="text-sm font-bold text-slate-900 mt-0.5">ยอดชำระสุทธิ</p>
            </div>
            <p className="font-mono text-3xl font-bold tabular-nums text-blue-700">
              ฿{formatCurrency(grandTotal)}
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={submitting || cashInsufficient}
              className="px-6 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              {submitting ? 'กำลังบันทึกบิล...' : 'ยืนยันชำระเงินและออกใบเสร็จ'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
