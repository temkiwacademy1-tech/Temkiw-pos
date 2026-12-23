import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  Download,
  Loader2,
  QrCode,
  Share2,
  Upload,
  X,
} from 'lucide-react';
import {
  calculateTableFee,
  formatCurrency,
  formatCurrencyInt,
  formatDurationThai,
} from '../lib/billing.ts';
import { formatFriendlyFirestoreError } from '../lib/firebase.ts';
import { verifySlipFile, type SlipVerifyResponse } from '../lib/lineAndSlipApi.ts';
import {
  formatPromptPayDisplay,
  generatePromptPayQrDataUrl,
  isValidPromptPayId,
} from '../lib/promptpay.ts';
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
    slipVerified?: boolean;
    slipRef?: string;
    slipSender?: string;
    sendLineAlert?: boolean;
  }) => Promise<void>;
  onConfirmWalkInCheckout: (payload: {
    items: Array<{ productId: string; quantity: number }>;
    customerName: string;
    discountAmount: number;
    discountNote: string;
    paymentMethod: PaymentMethod;
    cashReceived: number;
    slipVerified?: boolean;
    slipRef?: string;
    slipSender?: string;
    sendLineAlert?: boolean;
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
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const [verifyingSlip, setVerifyingSlip] = useState(false);
  const [slipResult, setSlipResult] = useState<SlipVerifyResponse | null>(null);
  const [slipVerifiedAmount, setSlipVerifiedAmount] = useState<number | null>(null);
  const [sendLineAlert, setSendLineAlert] = useState(true);
  const slipFileInputRef = useRef<HTMLInputElement | null>(null);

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
  const promptPayValid = isValidPromptPayId(settings.promptPayId);

  useEffect(() => {
    if (paymentMethod !== 'transfer' || !promptPayValid) {
      setQrDataUrl('');
      setQrError('');
      return;
    }
    let cancelled = false;
    generatePromptPayQrDataUrl(settings.promptPayId, grandTotal, 320)
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
          setQrError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setQrDataUrl('');
          setQrError(err instanceof Error ? err.message : 'ไม่สามารถสร้าง QR พร้อมเพย์ได้');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [paymentMethod, promptPayValid, settings.promptPayId, grandTotal]);

  useEffect(() => {
    if (
      slipResult?.status === 'verified' &&
      slipVerifiedAmount !== null &&
      Math.abs(slipVerifiedAmount - grandTotal) > 0.01
    ) {
      setSlipResult(null);
      setSlipVerifiedAmount(null);
    }
  }, [grandTotal, slipResult, slipVerifiedAmount]);

  async function handleSlipFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVerifyingSlip(true);
    setError('');
    try {
      const res = await verifySlipFile(file, grandTotal);
      setSlipResult(res);
      setSlipVerifiedAmount(res.status === 'verified' ? grandTotal : null);
    } catch (err) {
      setSlipResult({
        ok: false,
        configured: false,
        provider: 'none',
        status: 'error',
        message: err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบสลิปได้',
      });
      setSlipVerifiedAmount(null);
    } finally {
      setVerifyingSlip(false);
    }
  }

  async function handleSaveOrShareQr(modeAction: 'download' | 'share') {
    if (!qrDataUrl) return;
    const fileName = `promptpay-${grandTotal.toFixed(2)}.png`;
    try {
      const resp = await fetch(qrDataUrl);
      const blob = await resp.blob();
      if (modeAction === 'share') {
        const file = new File([blob], fileName, { type: 'image/png' });
        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [file] })
        ) {
          await navigator.share({
            files: [file],
            title: `PromptPay QR ฿${formatCurrency(grandTotal)}`,
          });
          return;
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError('ไม่สามารถบันทึกรูป QR ได้ กรุณาลองอีกครั้ง');
    }
  }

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
      const isSlipVerified =
        paymentMethod === 'transfer' &&
        slipResult?.status === 'verified' &&
        slipVerifiedAmount !== null &&
        Math.abs(slipVerifiedAmount - grandTotal) <= 0.01;
      const payload = {
        customerName: customerName.trim() || 'ลูกค้าทั่วไป',
        discountAmount: numericDiscount,
        discountNote: discountNote.trim(),
        paymentMethod,
        cashReceived: paymentMethod === 'cash' ? Math.max(grandTotal, parsedCash) : grandTotal,
        ...(isSlipVerified
          ? {
              slipVerified: true,
              ...(slipResult.transRef ? { slipRef: slipResult.transRef } : {}),
              ...(slipResult.senderName ? { slipSender: slipResult.senderName } : {}),
            }
          : {}),
        sendLineAlert,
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

          {paymentMethod === 'transfer' && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
              {promptPayValid ? (
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="bg-white border border-slate-200 rounded-lg p-2.5 shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt="PromptPay QR Code"
                        className="w-40 h-40 object-contain"
                      />
                    ) : (
                      <div className="w-40 h-40 flex items-center justify-center text-xs text-slate-400">
                        {qrError || 'กำลังสร้าง QR...'}
                      </div>
                    )}
                  </div>
                  <div className="flex-1 w-full space-y-2 text-center sm:text-left">
                    <p className="text-xs font-semibold text-blue-800 uppercase tracking-wide">
                      PromptPay QR · สแกนจ่ายยอดตรง
                    </p>
                    <p className="font-mono text-2xl font-bold tabular-nums text-slate-900">
                      ฿{formatCurrency(grandTotal)}
                    </p>
                    <p className="text-xs text-slate-600 font-mono">
                      พร้อมเพย์: {formatPromptPayDisplay(settings.promptPayId)}
                    </p>
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                      <button
                        type="button"
                        disabled={!qrDataUrl}
                        onClick={() => void handleSaveOrShareQr('share')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        แชร์ QR
                      </button>
                      <button
                        type="button"
                        disabled={!qrDataUrl}
                        onClick={() => void handleSaveOrShareQr('download')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        บันทึกรูป QR
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <p className="font-semibold">ยังไม่ได้ตั้งค่าเลขพร้อมเพย์ (PromptPay)</p>
                    <p className="mt-0.5 text-amber-800">
                      กรุณาไปที่เมนู &quot;ตั้งค่า &amp; พนักงาน&quot; แล้วกรอกเบอร์มือถือ 10 หลัก เลขบัตรประชาชน 13 หลัก หรือ e-Wallet 15 หลัก เพื่อสร้าง QR Code รับเงินอัตโนมัติ
                    </p>
                  </div>
                </div>
              )}

              {/* Slip Verification Upload */}
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-800">
                      ตรวจสอบสลิปโอนเงิน
                    </p>
                    <p className="text-[11px] text-slate-500">
                      แนบรูปสลิปเพื่อตรวจยอดจริง ป้องกันสลิปซ้ำ และบันทึกลงใบเสร็จ
                    </p>
                  </div>
                  <input
                    ref={slipFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/*"
                    onChange={(e) => void handleSlipFileChange(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={verifyingSlip}
                    onClick={() => slipFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold disabled:opacity-50"
                  >
                    {verifyingSlip ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {verifyingSlip ? 'กำลังตรวจสอบ...' : 'อัปโหลดรูปสลิป'}
                  </button>
                </div>

                {slipResult && (
                  <div
                    className={`p-3 rounded-lg border text-xs space-y-1 ${
                      slipResult.status === 'verified'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : slipResult.status === 'unconfigured'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-red-50 border-red-200 text-red-800'
                    }`}
                  >
                    <p className="font-semibold flex items-center gap-1.5">
                      {slipResult.status === 'verified' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      {slipResult.message}
                    </p>
                    {slipResult.amount !== undefined && (
                      <p className="font-mono">
                        ยอดในสลิป: ฿{formatCurrency(slipResult.amount)}
                      </p>
                    )}
                    {slipResult.senderName && (
                      <p>ผู้โอน: {slipResult.senderName}</p>
                    )}
                    {slipResult.transRef && (
                      <p className="font-mono break-all">
                        เลขอ้างอิง: {slipResult.transRef}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* LINE OA Notification Toggle */}
          <label className="flex items-center gap-2 text-xs text-slate-700 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={sendLineAlert}
              onChange={(e) => setSendLineAlert(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>ส่งแจ้งเตือนสรุปใบเสร็จนี้เข้า LINE OA อัตโนมัติ (เมื่อตั้งค่าบนเซิร์ฟเวอร์แล้ว)</span>
          </label>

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
