import { formatCurrency, formatDateTimeThai } from './billing.ts';
import type { Receipt, ShopSettings } from '../types.ts';

const PAYMENT_LABEL: Record<Receipt['paymentMethod'], string> = {
  cash: 'เงินสด',
  transfer: 'โอนเงิน / PromptPay',
  card: 'บัตรเครดิต / เดบิต',
};

const THERMAL_BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
];

const THERMAL_BLE_WRITE_CHAR_HINTS = [
  '00002af1-0000-1000-8000-00805f9b34fb',
  '49535343-8841-43f4-a8d4-ecbe34729bb3',
  '49535343-6daa-4d02-abf6-19569aca69fe',
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  '0000ffe1-0000-1000-8000-00805f9b34fb',
  '0000fff2-0000-1000-8000-00805f9b34fb',
  '0000fff1-0000-1000-8000-00805f9b34fb',
  '0000ae01-0000-1000-8000-00805f9b34fb',
  '0000ff02-0000-1000-8000-00805f9b34fb',
  '0000ff01-0000-1000-8000-00805f9b34fb',
];

interface BleCharacteristicLike {
  uuid: string;
  properties: {
    write: boolean;
    writeWithoutResponse: boolean;
  };
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
}

interface BleServiceLike {
  uuid: string;
  getCharacteristics: () => Promise<BleCharacteristicLike[]>;
}

interface BleServerLike {
  connected: boolean;
  connect: () => Promise<BleServerLike>;
  getPrimaryServices: () => Promise<BleServiceLike[]>;
}

interface BleDeviceLike {
  name?: string;
  gatt?: BleServerLike;
}

interface NavigatorBluetoothLike {
  requestDevice: (options: {
    acceptAllDevices: boolean;
    optionalServices: string[];
  }) => Promise<BleDeviceLike>;
}

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  writable: WritableStream<Uint8Array> | null;
}

interface NavigatorSerialLike {
  requestPort: () => Promise<SerialPortLike>;
}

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
      }
      current = '';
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

export function renderReceiptCanvas(
  receipt: Receipt,
  settings: ShopSettings,
  is58mm: boolean
): HTMLCanvasElement {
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
    throw new Error('เบราว์เซอร์ไม่รองรับการสร้างรูปใบเสร็จ');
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

  addCenterText(
    (settings.shopName || 'TEMKIW ACADEMY').toUpperCase(),
    `700 ${fTitle}px sans-serif`,
    is58mm ? 26 : 32
  );
  if (settings.subtitle) {
    addCenterText(settings.subtitle, `400 ${fSub}px sans-serif`, is58mm ? 20 : 24);
  }
  if (settings.phone) {
    addCenterText(`โทร. ${settings.phone}`, `400 ${fSub}px sans-serif`, is58mm ? 20 : 24);
  }
  if (settings.taxId) {
    addCenterText(`เลขผู้เสียภาษี: ${settings.taxId}`, `400 ${fSmall}px sans-serif`, is58mm ? 20 : 24);
  }
  y += 4;
  addDashedLine();

  if (receipt.status === 'voided') {
    addCenterText(
      '*** ยกเลิกใบเสร็จ (VOIDED) ***',
      `700 ${Math.round(20 * scale)}px sans-serif`,
      is58mm ? 24 : 30
    );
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

  const bottomFeed = is58mm ? 56 : 64;
  canvas.width = width;
  canvas.height = Math.max(is58mm ? 300 : 380, y + bottomFeed);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const draw of rows) {
    draw();
  }

  return canvas;
}

export function renderReceiptPngBlob(
  receipt: Receipt,
  settings: ShopSettings,
  is58mm: boolean
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      const canvas = renderReceiptCanvas(receipt, settings, is58mm);
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('ไม่สามารถสร้างรูปใบเสร็จได้'));
          return;
        }
        resolve(blob);
      }, 'image/png');
    } catch (err) {
      reject(err instanceof Error ? err : new Error('ไม่สามารถสร้างรูปใบเสร็จได้'));
    }
  });
}

function canvasToEscPosBytes(canvas: HTMLCanvasElement): Uint8Array<ArrayBuffer> {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถอ่านภาพใบเสร็จได้');

  const width = canvas.width;
  const height = canvas.height;
  const widthBytes = Math.ceil(width / 8);
  const { data } = ctx.getImageData(0, 0, width, height);

  const chunks: number[] = [];
  // ESC @ : Initialize printer
  chunks.push(0x1b, 0x40);

  // Send raster image in 40px-tall bands so 58mm BLE UART FIFO never overflows
  const bandHeight = 40;
  for (let startY = 0; startY < height; startY += bandHeight) {
    const sliceH = Math.min(bandHeight, height - startY);
    const xL = widthBytes & 0xff;
    const xH = (widthBytes >> 8) & 0xff;
    const yL = sliceH & 0xff;
    const yH = (sliceH >> 8) & 0xff;
    // GS v 0 m xL xH yL yH
    chunks.push(0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH);

    for (let y = startY; y < startY + sliceH; y++) {
      for (let bx = 0; bx < widthBytes; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x < width) {
            const idx = (y * width + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const a = data[idx + 3];
            const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
            if (a > 128 && luminance < 165) {
              byte |= 0x80 >> bit;
            }
          }
        }
        chunks.push(byte);
      }
    }
  }

  // Feed paper past tear bar (both LF and ESC d for maximum compatibility)
  chunks.push(0x0a, 0x0a, 0x0a, 0x1b, 0x64, 0x04);
  return new Uint8Array(chunks);
}

let cachedBleDevice: BleDeviceLike | null = null;
let cachedBleCharacteristic: BleCharacteristicLike | null = null;

export function getConnectedBluetoothPrinterName(): string | null {
  if (cachedBleDevice?.gatt?.connected && cachedBleCharacteristic) {
    return cachedBleDevice.name || 'เครื่องพิมพ์บลูทูธ';
  }
  return null;
}

export function getPrinterCapabilities() {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as Record<string, unknown>) : {};
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return {
    hasBluetooth: typeof nav.bluetooth === 'object' && nav.bluetooth !== null,
    hasSerial: typeof nav.serial === 'object' && nav.serial !== null,
    isIOS,
  };
}

async function resolveBleWriteCharacteristic(device: BleDeviceLike): Promise<BleCharacteristicLike> {
  if (!device.gatt) {
    throw new Error('อุปกรณ์นี้ไม่รองรับการเชื่อมต่อ GATT บลูทูธ');
  }
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = await server.getPrimaryServices();

  const candidates: Array<{ serviceUuid: string; char: BleCharacteristicLike }> = [];
  for (const service of services) {
    try {
      const chars = await service.getCharacteristics();
      for (const c of chars) {
        if (c.properties.writeWithoutResponse || c.properties.write) {
          candidates.push({ serviceUuid: service.uuid.toLowerCase(), char: c });
        }
      }
    } catch {
      // Skip restricted service
    }
  }

  if (candidates.length === 0) {
    throw new Error('ไม่พบช่องรับคำสั่งพิมพ์ในเครื่องพิมพ์บลูทูธนี้');
  }

  const byCharHint = candidates.find((item) =>
    THERMAL_BLE_WRITE_CHAR_HINTS.includes(item.char.uuid.toLowerCase())
  );
  if (byCharHint) return byCharHint.char;

  const byThermalService = candidates.find((item) =>
    THERMAL_BLE_SERVICES.includes(item.serviceUuid)
  );
  return (byThermalService || candidates[0]).char;
}

export async function printReceiptViaBluetooth(
  receipt: Receipt,
  settings: ShopSettings,
  is58mm: boolean
): Promise<string> {
  const nav = navigator as unknown as { bluetooth?: NavigatorBluetoothLike };
  if (!nav.bluetooth) {
    throw new Error('WEB_BLUETOOTH_UNSUPPORTED');
  }

  let device = cachedBleDevice;
  let characteristic = cachedBleCharacteristic;

  try {
    if (!device || !device.gatt?.connected || !characteristic) {
      device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: THERMAL_BLE_SERVICES,
      });
      characteristic = await resolveBleWriteCharacteristic(device);
      cachedBleDevice = device;
      cachedBleCharacteristic = characteristic;
    }

    const canvas = renderReceiptCanvas(receipt, settings, is58mm);
    const escPosBytes = canvasToEscPosBytes(canvas);

    const writePacket = async (slice: Uint8Array<ArrayBuffer>) => {
      if (characteristic!.properties.writeWithoutResponse && characteristic!.writeValueWithoutResponse) {
        await characteristic!.writeValueWithoutResponse(slice);
      } else if (characteristic!.writeValueWithResponse) {
        await characteristic!.writeValueWithResponse(slice);
      } else if (characteristic!.writeValue) {
        await characteristic!.writeValue(slice);
      } else {
        throw new Error('เบราว์เซอร์ไม่รองรับการส่งข้อมูลบลูทูธ');
      }
    };

    // Strict 20-byte MTU-safe chunks with flow-control pause so 58mm BLE UART buffers never drop bytes
    const chunkSize = 20;
    let packetCount = 0;
    for (let offset = 0; offset < escPosBytes.length; offset += chunkSize) {
      const slice = escPosBytes.slice(offset, offset + chunkSize);
      await writePacket(slice);
      packetCount += 1;
      await new Promise((r) => setTimeout(r, packetCount % 16 === 0 ? 24 : 8));
    }

    return device.name || 'เครื่องพิมพ์บลูทูธ';
  } catch (err) {
    cachedBleDevice = null;
    cachedBleCharacteristic = null;
    throw err;
  }
}

export async function printReceiptViaSerial(
  receipt: Receipt,
  settings: ShopSettings,
  is58mm: boolean
): Promise<void> {
  const nav = navigator as unknown as { serial?: NavigatorSerialLike };
  if (!nav.serial) {
    throw new Error('เบราว์เซอร์นี้ไม่รองรับการพิมพ์ผ่านพอร์ต USB / COM');
  }

  const port = await nav.serial.requestPort();
  await port.open({ baudRate: 9600 });
  try {
    if (!port.writable) {
      throw new Error('ไม่สามารถเปิดช่องส่งข้อมูลของพอร์ตเครื่องพิมพ์ได้');
    }
    const writer = port.writable.getWriter();
    try {
      const canvas = renderReceiptCanvas(receipt, settings, is58mm);
      const bytes = canvasToEscPosBytes(canvas);
      const chunkSize = 512;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        await writer.write(bytes.slice(i, i + chunkSize));
        await new Promise((r) => setTimeout(r, 15));
      }
    } finally {
      writer.releaseLock();
    }
  } finally {
    await port.close().catch(() => {});
  }
}
