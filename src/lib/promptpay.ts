import QRCode from 'qrcode';

function sanitizeNumericId(raw: string): string {
  return String(raw || '').replace(/\D+/g, '');
}

function tlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function isValidPromptPayId(raw: string): boolean {
  const digits = sanitizeNumericId(raw);
  return digits.length === 10 || digits.length === 13 || digits.length === 15;
}

export function formatPromptPayDisplay(raw: string): string {
  const digits = sanitizeNumericId(raw);
  if (digits.length === 10 && digits.startsWith('0')) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 13) {
    return `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`;
  }
  return raw.trim();
}

export function generatePromptPayPayload(promptPayId: string, amount?: number): string {
  const digits = sanitizeNumericId(promptPayId);
  if (!isValidPromptPayId(digits)) {
    throw new Error('รหัสพร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก เลขบัตรประชาชน/ผู้เสียภาษี 13 หลัก หรือ e-Wallet 15 หลัก');
  }

  let targetSubTag = '01';
  let targetValue = '';
  if (digits.length === 15) {
    targetSubTag = '03';
    targetValue = digits;
  } else if (digits.length === 13) {
    targetSubTag = '02';
    targetValue = digits;
  } else {
    // 10-digit Thai mobile number -> 0066 + 9 digits (drop leading 0)
    targetSubTag = '01';
    const localNine = digits.startsWith('0') ? digits.slice(1) : digits.slice(-9);
    targetValue = `0066${localNine}`;
  }

  const merchantAccountInfo = tlv('00', 'A000000677010111') + tlv(targetSubTag, targetValue);

  const hasAmount = typeof amount === 'number' && Number.isFinite(amount) && amount > 0;
  const formattedAmount = hasAmount ? amount.toFixed(2) : '';

  const parts = [
    tlv('00', '01'),
    tlv('01', hasAmount ? '12' : '11'),
    tlv('29', merchantAccountInfo),
    tlv('58', 'TH'),
    tlv('53', '764'),
  ];

  if (hasAmount) {
    parts.push(tlv('54', formattedAmount));
  }

  const base = `${parts.join('')}6304`;
  return `${base}${crc16Ccitt(base)}`;
}

export async function generatePromptPayQrDataUrl(
  promptPayId: string,
  amount?: number,
  width = 320
): Promise<string> {
  const payload = generatePromptPayPayload(promptPayId, amount);
  return QRCode.toDataURL(payload, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}
