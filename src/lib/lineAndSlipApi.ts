import { auth } from './firebase.ts';
import type { Receipt } from '../types.ts';

export interface IntegrationStatusResponse {
  lineConfigured: boolean;
  lineWebhookReady: boolean;
  linePushConfigured: boolean;
  slipConfigured: boolean;
  slipProvider: 'slipok' | 'easyslip' | 'none';
  webhookPath: string;
}

export interface SlipVerifyResponse {
  ok: boolean;
  configured: boolean;
  provider: 'slipok' | 'easyslip' | 'none';
  status: 'verified' | 'mismatch' | 'duplicate' | 'invalid' | 'unconfigured' | 'error';
  message: string;
  transRef?: string;
  amount?: number;
  senderName?: string;
  receiverName?: string;
  transDate?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken().catch(() => '');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function fetchIntegrationStatus(): Promise<IntegrationStatusResponse | null> {
  try {
    const headers = await getAuthHeaders();
    const resp = await fetch('/api/line/status', { headers });
    if (!resp.ok) return null;
    return (await resp.json()) as IntegrationStatusResponse;
  } catch {
    return null;
  }
}

export async function verifySlipFile(
  file: File,
  expectedAmount: number
): Promise<SlipVerifyResponse> {
  if (file.size > 5 * 1024 * 1024) {
    return {
      ok: false,
      configured: true,
      provider: 'none',
      status: 'invalid',
      message: 'ขนาดไฟล์รูปสลิปต้องไม่เกิน 5 MB',
    };
  }

  const imageBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
    reader.readAsDataURL(file);
  });

  const headers = await getAuthHeaders();
  const resp = await fetch('/api/slips/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      imageBase64,
      mimeType: file.type || 'image/jpeg',
      expectedAmount,
    }),
  });

  const json = (await resp.json().catch(() => null)) as SlipVerifyResponse | { error?: string } | null;
  if (!resp.ok) {
    const errMsg = json && 'error' in json && json.error ? json.error : `เซิร์ฟเวอร์ตอบกลับ ${resp.status}`;
    return {
      ok: false,
      configured: false,
      provider: 'none',
      status: 'error',
      message: errMsg,
    };
  }
  return json as SlipVerifyResponse;
}

export async function notifyLineReceipt(receipt: Receipt): Promise<{ ok: boolean; error?: string }> {
  try {
    const headers = await getAuthHeaders();
    const resp = await fetch('/api/line/notify-receipt', {
      method: 'POST',
      headers,
      body: JSON.stringify({ receipt }),
    });
    const json = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!resp.ok) {
      return { ok: false, error: json.error || `HTTP ${resp.status}` };
    }
    return { ok: Boolean(json.ok), error: json.error };
  } catch {
    return { ok: false, error: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์แจ้งเตือน LINE OA ได้' };
  }
}

export async function sendLineTestNotification(): Promise<{ ok: boolean; error?: string }> {
  try {
    const headers = await getAuthHeaders();
    const resp = await fetch('/api/line/test', {
      method: 'POST',
      headers,
    });
    const json = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!resp.ok) {
      return { ok: false, error: json.error || `HTTP ${resp.status}` };
    }
    return { ok: Boolean(json.ok), error: json.error };
  } catch {
    return { ok: false, error: 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้' };
  }
}
