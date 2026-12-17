import { useMemo, useState, type FormEvent } from 'react';
import { Ban, Printer, Search, X } from 'lucide-react';
import { formatCurrency, formatDateTimeThai } from '../lib/billing.ts';
import type { Receipt, UserRole } from '../types.ts';

interface ReceiptsHistoryViewProps {
  receipts: Receipt[];
  userRole: UserRole;
  onPrintReceipt: (receipt: Receipt) => void;
  onVoidReceipt: (receiptId: string, reason: string) => Promise<void>;
}

const PAYMENT_TEXT: Record<Receipt['paymentMethod'], string> = {
  cash: 'เงินสด',
  transfer: 'โอน / PromptPay',
  card: 'บัตร / อื่นๆ',
};

export function ReceiptsHistoryView({
  receipts,
  userRole,
  onPrintReceipt,
  onVoidReceipt,
}: ReceiptsHistoryViewProps) {
  const [range, setRange] = useState<'today' | '7d' | 'all'>('today');
  const [search, setSearch] = useState('');
  const [voidTarget, setVoidTarget] = useState<Receipt | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState('');
  const [voiding, setVoiding] = useState(false);

  const filtered = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;
    const q = search.trim().toLowerCase();

    return receipts.filter((r) => {
      if (range === 'today' && r.createdAt < startOfToday) return false;
      if (range === '7d' && r.createdAt < sevenDaysAgo) return false;
      if (!q) return true;
      return (
        r.receiptNo.toLowerCase().includes(q) ||
        r.tableName.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.cashierName.toLowerCase().includes(q)
      );
    });
  }, [receipts, range, search]);

  const kpis = useMemo(() => {
    const paid = filtered.filter((r) => r.status === 'paid');
    const netTotal = paid.reduce((s, r) => s + r.grandTotal, 0);
    const tableTotal = paid.reduce((s, r) => s + r.tableSubtotal, 0);
    const itemsTotal = paid.reduce((s, r) => s + r.itemsSubtotal, 0);
    return {
      count: paid.length,
      netTotal,
      tableTotal,
      itemsTotal,
    };
  }, [filtered]);

  async function handleVoidSubmit(e: FormEvent) {
    e.preventDefault();
    if (!voidTarget) return;
    setVoidError('');
    setVoiding(true);
    try {
      await onVoidReceipt(voidTarget.id, voidReason);
      setVoidTarget(null);
      setVoidReason('');
    } catch (err) {
      setVoidError(err instanceof Error ? err.message : 'ยกเลิกใบเสร็จไม่สำเร็จ');
    } finally {
      setVoiding(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">ยอดขายสุทธิ (บิลที่ชำระแล้ว)</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-blue-700 mt-1">
            ฿{formatCurrency(kpis.netTotal)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">รายได้ค่าโต๊ะรวม</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-1">
            ฿{formatCurrency(kpis.tableTotal)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">รายได้สินค้าและเครื่องดื่ม</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-1">
            ฿{formatCurrency(kpis.itemsTotal)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">จำนวนใบเสร็จ</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-1">
            {kpis.count}
          </p>
        </div>
      </div>

      {/* Receipts Table Card */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(
              [
                ['today', 'วันนี้'],
                ['7d', '7 วันล่าสุด'],
                ['all', 'ทั้งหมด'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  range === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[240px] flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาเลขที่บิล, โต๊ะ, ชื่อลูกค้า..."
              className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">เลขที่ใบเสร็จ</th>
                <th className="py-3 px-4">วันเวลา</th>
                <th className="py-3 px-4">โต๊ะ / แหล่งขาย</th>
                <th className="py-3 px-4">ลูกค้า</th>
                <th className="py-3 px-4">ผู้รับเงิน</th>
                <th className="py-3 px-4">ชำระโดย</th>
                <th className="py-3 px-4 text-right">ยอดสุทธิ</th>
                <th className="py-3 px-4">สถานะ</th>
                <th className="py-3 px-4 text-right">ใบเสร็จ / จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    ยังไม่มีประวัติใบเสร็จในช่วงเวลานี้
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {r.receiptNo}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {formatDateTimeThai(r.createdAt)}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{r.tableName}</td>
                    <td className="py-3 px-4 text-slate-700">{r.customerName}</td>
                    <td className="py-3 px-4 text-slate-600">{r.cashierName}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {PAYMENT_TEXT[r.paymentMethod]}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                      ฿{formatCurrency(r.grandTotal)}
                    </td>
                    <td className="py-3 px-4">
                      {r.status === 'paid' ? (
                        <span className="font-semibold text-blue-700">ชำระแล้ว</span>
                      ) : (
                        <span className="font-semibold text-red-600">
                          ยกเลิกแล้ว{r.voidReason ? ` (${r.voidReason})` : ''}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPrintReceipt(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          พิมพ์ 58 / 80mm / A4
                        </button>
                        {userRole === 'owner' && r.status === 'paid' && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoidTarget(r);
                              setVoidReason('');
                              setVoidError('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-semibold whitespace-nowrap"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            ยกเลิกบิล
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Void Receipt Modal */}
      {voidTarget && userRole === 'owner' && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                ยืนยันยกเลิกใบเสร็จ · {voidTarget.receiptNo}
              </h3>
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleVoidSubmit} className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                การยกเลิกบิลยอด <strong>฿{formatCurrency(voidTarget.grandTotal)}</strong>{' '}
                จะทำการคืนจำนวนสินค้าที่ตัดสต็อกจากบิลนี้กลับเข้าคลังสินค้าให้อัตโนมัติ
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  เหตุผลในการยกเลิก
                </label>
                <input
                  type="text"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="เช่น คิดเงินผิด / ลูกค้าเปลี่ยนวิธีชำระ"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>
              {voidError && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  {voidError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVoidTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
                >
                  ปิด
                </button>
                <button
                  type="submit"
                  disabled={voiding}
                  className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {voiding ? 'กำลังยกเลิก...' : 'ยืนยันยกเลิกบิลและคืนสต็อก'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
