import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Printer, Receipt as ReceiptIcon, X } from 'lucide-react';
import {
  formatCurrency,
  formatCurrencyInt,
  formatDateTimeThai,
} from '../lib/billing.ts';
import type { Receipt, ShopSettings } from '../types.ts';

export type PrintFormat = '80mm' | 'a4';

interface ReceiptPrintModalProps {
  receipt: Receipt;
  settings: ShopSettings;
  onClose: () => void;
}

const PAYMENT_LABEL: Record<Receipt['paymentMethod'], string> = {
  cash: 'เงินสด',
  transfer: 'โอนเงิน / PromptPay',
  card: 'บัตรเครดิต / เดบิต',
};

export function ReceiptPrintModal({
  receipt,
  settings,
  onClose,
}: ReceiptPrintModalProps) {
  const [format, setFormat] = useState<PrintFormat>('80mm');
  const [portalNode, setPortalNode] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let el = document.getElementById('print-receipt-root');
    if (!el) {
      el = document.createElement('div');
      el.id = 'print-receipt-root';
      document.body.appendChild(el);
    }
    setPortalNode(el);
  }, []);

  function handlePrint() {
    const styleId = 'dynamic-receipt-page-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent =
      format === '80mm'
        ? '@page { size: 80mm auto; margin: 2mm; }'
        : '@page { size: A4 portrait; margin: 12mm; }';

    setTimeout(() => {
      window.print();
    }, 60);
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full overflow-hidden my-6 flex flex-col max-h-[92vh]">
          {/* Modal Toolbar */}
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900">
                ใบเสร็จรับเงิน · {receipt.receiptNo}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                เลือกรูปแบบกระดาษ 80 มม. หรือ A4 แล้วกดสั่งพิมพ์ได้ทันที
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => setFormat('80mm')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    format === '80mm'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ReceiptIcon className="w-3.5 h-3.5" />
                  สลิป 80 มม.
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('a4')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    format === 'a4'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  ใบเสร็จ A4
                </button>
              </div>

              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                สั่งพิมพ์ ({format === '80mm' ? '80 มม.' : 'A4'})
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Preview Canvas */}
          <div className="flex-1 overflow-y-auto bg-slate-100 p-6 flex justify-center">
            {format === '80mm' ? (
              <div className="bg-white border border-slate-300 shadow-xs w-[320px] p-4 text-slate-950">
                <Thermal80mmDocument receipt={receipt} settings={settings} />
              </div>
            ) : (
              <div className="bg-white border border-slate-300 shadow-xs w-full max-w-[760px] p-10 text-slate-950">
                <FormalA4Document receipt={receipt} settings={settings} />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dedicated Print Portal */}
      {portalNode &&
        createPortal(
          format === '80mm' ? (
            <div className="print-80mm">
              <Thermal80mmDocument receipt={receipt} settings={settings} />
            </div>
          ) : (
            <div className="print-a4">
              <FormalA4Document receipt={receipt} settings={settings} />
            </div>
          ),
          portalNode
        )}
    </>
  );
}

function Thermal80mmDocument({
  receipt,
  settings,
}: {
  receipt: Receipt;
  settings: ShopSettings;
}) {
  return (
    <div className="font-sans text-[11px] leading-snug text-black">
      <div className="text-center border-b border-dashed border-black pb-2.5">
        <p className="font-display text-base font-bold tracking-tight uppercase">
          {settings.shopName}
        </p>
        {settings.subtitle && <p className="text-[10px]">{settings.subtitle}</p>}
        {settings.phone && <p className="text-[10px]">โทร. {settings.phone}</p>}
        {settings.taxId && <p className="text-[10px]">เลขผู้เสียภาษี: {settings.taxId}</p>}
      </div>

      {receipt.status === 'voided' && (
        <div className="my-2 py-1 border border-black text-center font-bold text-xs">
          *** ยกเลิกใบเสร็จ (VOIDED) ***
        </div>
      )}

      <div className="py-2 border-b border-dashed border-black space-y-0.5 text-[10px] tabular-nums">
        <div className="flex justify-between">
          <span>เลขที่บิล:</span>
          <span className="font-mono font-semibold">{receipt.receiptNo}</span>
        </div>
        <div className="flex justify-between">
          <span>วันที่:</span>
          <span>{formatDateTimeThai(receipt.createdAt)}</span>
        </div>
        <div className="flex justify-between">
          <span>โต๊ะ / ประเภท:</span>
          <span className="font-semibold">{receipt.tableName}</span>
        </div>
        <div className="flex justify-between">
          <span>ลูกค้า:</span>
          <span>{receipt.customerName}</span>
        </div>
        <div className="flex justify-between">
          <span>พนักงาน:</span>
          <span>{receipt.cashierName}</span>
        </div>
      </div>

      <div className="py-2 border-b border-dashed border-black space-y-1.5">
        {receipt.lines.map((line, idx) => (
          <div key={idx} className="space-y-0.5">
            <div className="flex justify-between gap-2">
              <span className="font-medium">
                {line.label}
                {line.kind === 'product' ? ` ×${line.quantity}` : ''}
              </span>
              <span className="font-mono font-semibold tabular-nums shrink-0">
                {formatCurrency(line.total)}
              </span>
            </div>
            {line.detail && (
              <p className="text-[10px] text-neutral-700 pl-1">{line.detail}</p>
            )}
          </div>
        ))}
      </div>

      <div className="py-2 border-b border-dashed border-black space-y-1 tabular-nums">
        {receipt.tableSubtotal > 0 && (
          <div className="flex justify-between text-[10px]">
            <span>รวมค่าโต๊ะ</span>
            <span className="font-mono">{formatCurrency(receipt.tableSubtotal)}</span>
          </div>
        )}
        {receipt.itemsSubtotal > 0 && (
          <div className="flex justify-between text-[10px]">
            <span>รวมค่าสินค้า/เครื่องดื่ม</span>
            <span className="font-mono">{formatCurrency(receipt.itemsSubtotal)}</span>
          </div>
        )}
        {receipt.discountAmount > 0 && (
          <div className="flex justify-between text-[10px]">
            <span>ส่วนลด{receipt.discountNote ? ` (${receipt.discountNote})` : ''}</span>
            <span className="font-mono">-{formatCurrency(receipt.discountAmount)}</span>
          </div>
        )}
        <div className="flex justify-between text-sm font-bold pt-1 border-t border-black">
          <span>ยอดสุทธิ</span>
          <span className="font-mono">฿{formatCurrency(receipt.grandTotal)}</span>
        </div>
      </div>

      <div className="py-2 space-y-0.5 text-[10px] tabular-nums">
        <div className="flex justify-between">
          <span>ชำระโดย:</span>
          <span>{PAYMENT_LABEL[receipt.paymentMethod]}</span>
        </div>
        {receipt.paymentMethod === 'cash' && (
          <>
            <div className="flex justify-between">
              <span>รับเงินมา:</span>
              <span className="font-mono">฿{formatCurrency(receipt.cashReceived)}</span>
            </div>
            <div className="flex justify-between">
              <span>เงินทอน:</span>
              <span className="font-mono">฿{formatCurrency(receipt.changeAmount)}</span>
            </div>
          </>
        )}
      </div>

      <div className="pt-3 border-t border-dashed border-black text-center text-[10px]">
        <p>{settings.receiptFooter}</p>
      </div>
    </div>
  );
}

function FormalA4Document({
  receipt,
  settings,
}: {
  receipt: Receipt;
  settings: ShopSettings;
}) {
  return (
    <div className="font-sans text-black space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-6 border-b-2 border-black pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {settings.shopName}
          </h1>
          {settings.subtitle && <p className="text-xs mt-0.5">{settings.subtitle}</p>}
          {settings.address && <p className="text-xs mt-1">{settings.address}</p>}
          <p className="text-xs mt-0.5">
            {settings.phone ? `โทร. ${settings.phone}` : ''}
            {settings.phone && settings.taxId ? ' · ' : ''}
            {settings.taxId ? `เลขประจำตัวผู้เสียภาษี ${settings.taxId}` : ''}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="font-display text-xl font-bold">ใบเสร็จรับเงิน</p>
          <p className="text-xs text-neutral-700">RECEIPT</p>
          {receipt.status === 'voided' && (
            <p className="mt-1 inline-block px-2 py-0.5 border border-black text-xs font-bold">
              ยกเลิกแล้ว (VOIDED)
            </p>
          )}
        </div>
      </div>

      {/* Document Meta */}
      <div className="grid grid-cols-2 gap-6 text-xs">
        <div className="space-y-1">
          <p>
            <span className="font-semibold">ลูกค้า:</span> {receipt.customerName}
          </p>
          <p>
            <span className="font-semibold">โต๊ะ / รายการ:</span> {receipt.tableName}
          </p>
          <p>
            <span className="font-semibold">ช่องทางชำระเงิน:</span>{' '}
            {PAYMENT_LABEL[receipt.paymentMethod]}
          </p>
        </div>
        <div className="space-y-1 text-right tabular-nums">
          <p>
            <span className="font-semibold">เลขที่ใบเสร็จ:</span>{' '}
            <span className="font-mono font-semibold">{receipt.receiptNo}</span>
          </p>
          <p>
            <span className="font-semibold">วันที่ / เวลา:</span>{' '}
            {formatDateTimeThai(receipt.createdAt)}
          </p>
          <p>
            <span className="font-semibold">ผู้ออกบิล:</span> {receipt.cashierName}
          </p>
        </div>
      </div>

      {/* Line Items Table */}
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-y border-black bg-neutral-100">
            <th className="py-2 px-2 text-left w-10">#</th>
            <th className="py-2 px-2 text-left">รายการ</th>
            <th className="py-2 px-2 text-right w-20">จำนวน</th>
            <th className="py-2 px-2 text-right w-28">ราคา/หน่วย</th>
            <th className="py-2 px-2 text-right w-28">จำนวนเงิน (บาท)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-300 tabular-nums">
          {receipt.lines.map((line, idx) => (
            <tr key={idx}>
              <td className="py-2 px-2 font-mono">{idx + 1}</td>
              <td className="py-2 px-2">
                <p className="font-medium">{line.label}</p>
                {line.detail && <p className="text-[11px] text-neutral-600">{line.detail}</p>}
              </td>
              <td className="py-2 px-2 text-right font-mono">
                {formatCurrencyInt(line.quantity)}
              </td>
              <td className="py-2 px-2 text-right font-mono">
                {formatCurrency(line.unitPrice)}
              </td>
              <td className="py-2 px-2 text-right font-mono font-semibold">
                {formatCurrency(line.total)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Summary Footer */}
      <div className="flex justify-end">
        <div className="w-72 space-y-1.5 text-xs tabular-nums">
          <div className="flex justify-between">
            <span>ค่าบริการโต๊ะรวม</span>
            <span className="font-mono">฿{formatCurrency(receipt.tableSubtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>ค่าสินค้า/เครื่องดื่มรวม</span>
            <span className="font-mono">฿{formatCurrency(receipt.itemsSubtotal)}</span>
          </div>
          {receipt.discountAmount > 0 && (
            <div className="flex justify-between">
              <span>ส่วนลด{receipt.discountNote ? ` (${receipt.discountNote})` : ''}</span>
              <span className="font-mono">-฿{formatCurrency(receipt.discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between border-y border-black py-2 text-sm font-bold">
            <span>ยอดเงินสุทธิ (Grand Total)</span>
            <span className="font-mono">฿{formatCurrency(receipt.grandTotal)}</span>
          </div>
          {receipt.paymentMethod === 'cash' && (
            <div className="flex justify-between text-[11px] text-neutral-700">
              <span>รับเงินสด ฿{formatCurrency(receipt.cashReceived)}</span>
              <span>เงินทอน ฿{formatCurrency(receipt.changeAmount)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Signatures */}
      <div className="pt-10 grid grid-cols-2 gap-12 text-xs text-center">
        <div>
          <div className="border-b border-black w-48 mx-auto pb-8" />
          <p className="mt-2 font-semibold">ผู้รับเงิน ({receipt.cashierName})</p>
        </div>
        <div>
          <div className="border-b border-black w-48 mx-auto pb-8" />
          <p className="mt-2 font-semibold">ผู้จ่ายเงิน ({receipt.customerName})</p>
        </div>
      </div>

      {settings.receiptFooter && (
        <p className="pt-4 border-t border-neutral-300 text-center text-xs text-neutral-700">
          {settings.receiptFooter}
        </p>
      )}
    </div>
  );
}
