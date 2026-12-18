import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Printer, Receipt as ReceiptIcon, Share2, X } from 'lucide-react';
import {
  formatCurrency,
  formatCurrencyInt,
  formatDateTimeThai,
} from '../lib/billing.ts';
import type { Receipt, ShopSettings } from '../types.ts';

export type PrintFormat = '58mm' | '80mm' | 'a4';

const PRINT_FORMAT_STORAGE_KEY = 'temkiw_print_format';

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

type SegmenterCtor = new (
  locale: string,
  options: { granularity: 'word' | 'grapheme' }
) => { segment: (input: string) => Iterable<{ segment: string }> };

function segmentText(text: string, granularity: 'word' | 'grapheme'): string[] {
  const Seg = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  if (typeof Seg === 'function') {
    const seg = new Seg('th', { granularity });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return granularity === 'word' ? text.split(/(\s+)/) : Array.from(text);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const tokens = segmentText(raw, 'word');
  const lines: string[] = [];
  let current = '';

  const pushSegmentByGrapheme = (segment: string) => {
    let chunk = '';
    for (const g of segmentText(segment, 'grapheme')) {
      const test = chunk + g;
      if (ctx.measureText(test).width > maxWidth && chunk) {
        lines.push(chunk);
        chunk = g;
      } else {
        chunk = test;
      }
    }
    if (chunk) current = chunk;
  };

  for (const token of tokens) {
    if (!current && /^\s+$/.test(token)) continue;
    const candidate = current + token;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current.trimEnd()) {
        lines.push(current.trimEnd());
        current = '';
      } else {
        current = '';
      }
      if (/^\s+$/.test(token)) continue;
      if (ctx.measureText(token).width <= maxWidth) {
        current = token;
      } else {
        pushSegmentByGrapheme(token);
      }
    }
  }
  if (current.trimEnd()) lines.push(current.trimEnd());
  return lines;
}

function renderReceiptPngBlob(
  receipt: Receipt,
  settings: ShopSettings,
  is58mm: boolean
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    // 384px = 48mm printable width @ 203 DPI (Gprinter AY-AN581 58mm)
    // 576px = 72mm printable width @ 203 DPI (80mm thermal)
    const width = is58mm ? 384 : 576;
    const padX = is58mm ? 10 : 20;
    const lineH = is58mm ? 23 : 28;
    const rightColReserve = is58mm ? 96 : 136;
    const scale = is58mm ? 0.78 : 1;

    const rows: Array<() => void> = [];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('เบราว์เซอร์ไม่รองรับการสร้างรูปใบเสร็จ'));
      return;
    }

    let y = is58mm ? 26 : 36;
    const usableWidth = width - padX * 2;

    const addCenterText = (text: string, font: string, gap = lineH, color = '#000000') => {
      ctx.font = font;
      const wrapped = wrapCanvasText(ctx, text, usableWidth);
      for (const lineText of wrapped) {
        const yy = y;
        rows.push(() => {
          ctx.font = font;
          ctx.fillStyle = color;
          ctx.textAlign = 'center';
          ctx.fillText(lineText, width / 2, yy);
        });
        y += gap;
      }
    };

    const addPair = (left: string, right: string, bold = false, gap = lineH) => {
      const size = Math.round((bold ? 20 : 18) * scale);
      const font = `${bold ? '700' : '400'} ${size}px sans-serif`;
      const rightFont = `${bold ? '700' : '600'} ${size}px sans-serif`;
      ctx.font = font;
      const leftMaxW = Math.max(100, usableWidth - rightColReserve);
      const wrappedLeft = wrapCanvasText(ctx, left, leftMaxW);
      const lines = wrappedLeft.length > 0 ? wrappedLeft : [''];

      lines.forEach((lineText, idx) => {
        const yy = y;
        const showRight = idx === 0;
        rows.push(() => {
          ctx.fillStyle = '#000000';
          ctx.font = font;
          ctx.textAlign = 'left';
          ctx.fillText(lineText, padX, yy);
          if (showRight) {
            ctx.font = rightFont;
            ctx.textAlign = 'right';
            ctx.fillText(right, width - padX, yy);
          }
        });
        y += gap;
      });
    };

    const addDashedLine = (gap = is58mm ? 16 : 20) => {
      const yy = y - 8;
      rows.push(() => {
        ctx.save();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(padX, yy);
        ctx.lineTo(width - padX, yy);
        ctx.stroke();
        ctx.restore();
      });
      y += gap;
    };

    const fTitle = Math.round(25 * scale);
    const fSub = Math.round(17 * scale);
    const fSmall = Math.round(16 * scale);
    const fDetail = Math.round(15 * scale);

    addCenterText((settings.shopName || 'TEMKIW ACADEMY').toUpperCase(), `700 ${fTitle}px sans-serif`, is58mm ? 26 : 32);
    if (settings.subtitle) addCenterText(settings.subtitle, `400 ${fSub}px sans-serif`, is58mm ? 20 : 24);
    if (settings.phone) addCenterText(`โทร. ${settings.phone}`, `400 ${fSub}px sans-serif`, is58mm ? 20 : 24);
    if (settings.taxId) addCenterText(`เลขผู้เสียภาษี: ${settings.taxId}`, `400 ${fSmall}px sans-serif`, is58mm ? 20 : 24);
    y += 4;
    addDashedLine();

    if (receipt.status === 'voided') {
      addCenterText('*** ยกเลิกใบเสร็จ (VOIDED) ***', `700 ${Math.round(20 * scale)}px sans-serif`, is58mm ? 24 : 30);
    }

    addPair('เลขที่บิล:', receipt.receiptNo);
    addPair('วันที่:', formatDateTimeThai(receipt.createdAt));
    addPair('โต๊ะ:', receipt.tableName);
    addPair('ลูกค้า:', receipt.customerName);
    addPair('พนักงาน:', receipt.cashierName);
    addDashedLine();

    for (const line of receipt.lines) {
      const qtySuffix = line.kind === 'product' ? ` x${line.quantity}` : '';
      addPair(`${line.label}${qtySuffix}`, formatCurrency(line.total), true, is58mm ? 22 : 26);
      if (line.detail) {
        const detailFont = `400 ${fDetail}px sans-serif`;
        ctx.font = detailFont;
        const wrappedDetail = wrapCanvasText(ctx, line.detail, usableWidth - 10);
        for (const dLine of wrappedDetail) {
          const yy = y - 2;
          rows.push(() => {
            ctx.font = detailFont;
            ctx.fillStyle = '#000000';
            ctx.textAlign = 'left';
            ctx.fillText(dLine, padX + 4, yy);
          });
          y += is58mm ? 18 : 22;
        }
      }
    }
    addDashedLine();

    if (receipt.tableSubtotal > 0) addPair('รวมค่าโต๊ะ', formatCurrency(receipt.tableSubtotal));
    if (receipt.itemsSubtotal > 0) addPair('รวมค่าสินค้า', formatCurrency(receipt.itemsSubtotal));
    if (receipt.discountAmount > 0) {
      addPair(
        `ส่วนลด${receipt.discountNote ? ` (${receipt.discountNote})` : ''}`,
        `-${formatCurrency(receipt.discountAmount)}`
      );
    }
    addPair('ยอดสุทธิ', `฿${formatCurrency(receipt.grandTotal)}`, true, is58mm ? 28 : 34);
    addDashedLine();

    addPair('ชำระโดย:', PAYMENT_LABEL[receipt.paymentMethod]);
    if (receipt.paymentMethod === 'cash') {
      addPair('รับเงินมา:', `฿${formatCurrency(receipt.cashReceived)}`);
      addPair('เงินทอน:', `฿${formatCurrency(receipt.changeAmount)}`);
    }

    if (settings.receiptFooter) {
      y += 8;
      addCenterText(settings.receiptFooter, `400 ${fSmall}px sans-serif`, is58mm ? 21 : 26);
    }

    // Extra bottom padding so thermal paper clears the tear bar without cutting off the footer
    const bottomFeed = is58mm ? 56 : 64;
    canvas.width = width;
    canvas.height = Math.max(is58mm ? 300 : 380, y + bottomFeed);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const draw of rows) {
      draw();
    }

    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('ไม่สามารถสร้างรูปใบเสร็จได้'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

export function ReceiptPrintModal({
  receipt,
  settings,
  onClose,
}: ReceiptPrintModalProps) {
  const [format, setFormat] = useState<PrintFormat>(() => {
    try {
      const saved = localStorage.getItem(PRINT_FORMAT_STORAGE_KEY);
      if (saved === '58mm' || saved === '80mm' || saved === 'a4') return saved;
    } catch {
      // Ignore storage errors
    }
    return '58mm';
  });
  const [portalNode, setPortalNode] = useState<HTMLElement | null>(null);
  const [savingImage, setSavingImage] = useState(false);
  const [exportMessage, setExportMessage] = useState('');

  function selectFormat(next: PrintFormat) {
    setFormat(next);
    try {
      localStorage.setItem(PRINT_FORMAT_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }

  useEffect(() => {
    let el = document.getElementById('print-receipt-root');
    if (!el) {
      el = document.createElement('div');
      el.id = 'print-receipt-root';
      document.body.appendChild(el);
    }
    setPortalNode(el);
  }, []);

  useEffect(() => {
    const styleId = 'dynamic-receipt-page-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent =
      format === '58mm'
        ? '@page { size: 58mm auto; margin: 0mm; }'
        : format === '80mm'
          ? '@page { size: 80mm auto; margin: 0mm; }'
          : '@page { size: A4 portrait; margin: 12mm; }';
  }, [format]);

  function handlePrint() {
    setExportMessage('');
    // Call synchronously inside user click so iOS Safari preserves gesture permission
    window.print();
  }

  function triggerBlobDownload(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function handleShareOrDownloadImage() {
    setSavingImage(true);
    setExportMessage('');
    try {
      const is58mm = format === '58mm';
      const blob = await renderReceiptPngBlob(receipt, settings, is58mm);
      const fileName = `${receipt.receiptNo || 'receipt'}-${is58mm ? '58mm' : '80mm'}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({
            files: [file],
            title: `ใบเสร็จ ${receipt.receiptNo}`,
          });
          return;
        } catch (shareErr) {
          if (shareErr instanceof Error && shareErr.name === 'AbortError') return;
          // Fall back to direct file download if Share API is blocked in webview/iframe
        }
      }

      triggerBlobDownload(blob, fileName);
      setExportMessage('ดาวน์โหลดรูปสลิปใบเสร็จแล้ว');
    } catch (err) {
      console.error('Export receipt image failed:', err);
      setExportMessage('ไม่สามารถสร้างรูปสลิปได้ กรุณาลองกดสั่งพิมพ์แทน');
    } finally {
      setSavingImage(false);
    }
  }

  const canShareFiles =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
        <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full overflow-hidden my-4 flex flex-col max-h-[92vh]">
          {/* Modal Toolbar */}
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">
                ใบเสร็จรับเงิน · {receipt.receiptNo}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {format === '58mm'
                  ? 'สำหรับ Gprinter AY-AN581 (58 มม.): บน iPhone แนะนำกด "บันทึก / แชร์สลิป (58 มม.)" ส่งเข้าแอปเครื่องพิมพ์บลูทูธ'
                  : 'รองรับสลิป 58 มม. (Gprinter AY-AN581), 80 มม., A4 และบันทึกรูปส่งต่อเข้าแอปพิมพ์บลูทูธ'}
              </p>
              {exportMessage && (
                <p className="text-xs font-medium text-blue-700 mt-1">{exportMessage}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => selectFormat('58mm')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    format === '58mm'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ReceiptIcon className="w-3.5 h-3.5" />
                  สลิป 58 มม.
                </button>
                <button
                  type="button"
                  onClick={() => selectFormat('80mm')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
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
                  onClick={() => selectFormat('a4')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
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
                disabled={savingImage}
                onClick={handleShareOrDownloadImage}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-900 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {canShareFiles ? (
                  <Share2 className="w-4 h-4" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {savingImage ? 'กำลังสร้างรูป...' : `บันทึก / แชร์สลิป (${format === '58mm' ? '58 มม.' : '80 มม.'})`}
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                สั่งพิมพ์ ({format === '58mm' ? '58 มม.' : format === '80mm' ? '80 มม.' : 'A4'})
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
          <div className="flex-1 overflow-y-auto bg-slate-100 p-4 sm:p-6 flex justify-center">
            {format === '58mm' ? (
              <div className="bg-white border border-slate-300 shadow-xs w-[240px] p-3 text-slate-950 h-fit">
                <Thermal80mmDocument receipt={receipt} settings={settings} compact />
              </div>
            ) : format === '80mm' ? (
              <div className="bg-white border border-slate-300 shadow-xs w-[320px] p-4 text-slate-950 h-fit">
                <Thermal80mmDocument receipt={receipt} settings={settings} />
              </div>
            ) : (
              <div className="bg-white border border-slate-300 shadow-xs w-full max-w-[760px] p-6 sm:p-10 text-slate-950 h-fit">
                <FormalA4Document receipt={receipt} settings={settings} />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dedicated Print Portal */}
      {portalNode &&
        createPortal(
          format === '58mm' ? (
            <div className="print-58mm">
              <Thermal80mmDocument receipt={receipt} settings={settings} compact />
            </div>
          ) : format === '80mm' ? (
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
  compact = false,
}: {
  receipt: Receipt;
  settings: ShopSettings;
  compact?: boolean;
}) {
  return (
    <div className={`font-sans leading-snug text-black ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
      <div className="text-center border-b border-dashed border-black pb-2.5">
        <p className={`font-display font-bold tracking-tight uppercase ${compact ? 'text-sm' : 'text-base'}`}>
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
        <div className="flex justify-between gap-2">
          <span className="shrink-0">เลขที่บิล:</span>
          <span className="font-mono font-semibold text-right break-all min-w-0">{receipt.receiptNo}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="shrink-0">วันที่:</span>
          <span className="text-right min-w-0">{formatDateTimeThai(receipt.createdAt)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="shrink-0">โต๊ะ / ประเภท:</span>
          <span className="font-semibold text-right break-words min-w-0">{receipt.tableName}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="shrink-0">ลูกค้า:</span>
          <span className="text-right break-words min-w-0">{receipt.customerName}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="shrink-0">พนักงาน:</span>
          <span className="text-right break-words min-w-0">{receipt.cashierName}</span>
        </div>
      </div>

      <div className="py-2 border-b border-dashed border-black space-y-1.5">
        {receipt.lines.map((line, idx) => (
          <div key={idx} className="space-y-0.5">
            <div className="flex justify-between gap-2">
              <span className="font-medium break-words min-w-0">
                {line.label}
                {line.kind === 'product' ? ` ×${line.quantity}` : ''}
              </span>
              <span className="font-mono font-semibold tabular-nums shrink-0">
                {formatCurrency(line.total)}
              </span>
            </div>
            {line.detail && (
              <p className="text-[10px] text-black pl-1 break-words">{line.detail}</p>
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
