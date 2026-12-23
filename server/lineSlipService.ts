import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SlipVerificationResult {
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

export interface IntegrationStatus {
  lineConfigured: boolean;
  lineWebhookReady: boolean;
  linePushConfigured: boolean;
  slipConfigured: boolean;
  slipProvider: 'slipok' | 'easyslip' | 'none';
  webhookPath: string;
}

const MAX_SLIP_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

// Prevent duplicate slip reuse within running server lifecycle (API providers also check duplicates permanently)
const seenTransRefs = new Set<string>();

interface GoogleJwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

let cachedJwks: { keys: GoogleJwk[]; expiresAt: number } | null = null;
let cachedFirebaseProjectId: string | null = null;

function getFirebaseProjectId(): string {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    cachedFirebaseProjectId = String(parsed.projectId || '').trim();
  } catch {
    cachedFirebaseProjectId = String(process.env.FIREBASE_PROJECT_ID || '').trim();
  }
  return cachedFirebaseProjectId;
}

function getLineConfig() {
  const accessToken = String(process.env.LINE_CHANNEL_ACCESS_TOKEN || '').trim();
  const channelSecret = String(process.env.LINE_CHANNEL_SECRET || '').trim();
  const targetId = String(process.env.LINE_TARGET_ID || '').trim();
  return { accessToken, channelSecret, targetId };
}

function getSlipConfig(): {
  provider: 'slipok' | 'easyslip' | 'none';
  slipOkBranchId: string;
  slipOkApiKey: string;
  easySlipApiKey: string;
} {
  const rawProvider = String(process.env.SLIP_PROVIDER || '').trim().toLowerCase();
  const slipOkBranchId = String(process.env.SLIPOK_BRANCH_ID || '').trim();
  const slipOkApiKey = String(process.env.SLIPOK_API_KEY || '').trim();
  const easySlipApiKey = String(process.env.EASYSLIP_API_KEY || '').trim();

  if (rawProvider === 'easyslip' && easySlipApiKey) {
    return { provider: 'easyslip', slipOkBranchId, slipOkApiKey, easySlipApiKey };
  }
  if (slipOkBranchId && slipOkApiKey) {
    return { provider: 'slipok', slipOkBranchId, slipOkApiKey, easySlipApiKey };
  }
  if (easySlipApiKey) {
    return { provider: 'easyslip', slipOkBranchId, slipOkApiKey, easySlipApiKey };
  }
  return { provider: 'none', slipOkBranchId, slipOkApiKey, easySlipApiKey };
}

export function getIntegrationStatus(): IntegrationStatus {
  const line = getLineConfig();
  const slip = getSlipConfig();
  return {
    lineConfigured: Boolean(line.accessToken),
    lineWebhookReady: Boolean(line.accessToken && line.channelSecret),
    linePushConfigured: Boolean(line.accessToken && line.targetId),
    slipConfigured: slip.provider !== 'none',
    slipProvider: slip.provider,
    webhookPath: '/api/line/webhook',
  };
}

function base64UrlToBuffer(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

async function fetchGoogleJwks(): Promise<GoogleJwk[]> {
  if (cachedJwks && cachedJwks.expiresAt > Date.now()) {
    return cachedJwks.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase public keys');
  }
  const json = (await resp.json()) as { keys?: GoogleJwk[] };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  cachedJwks = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

export async function verifyFirebaseIdToken(
  token: string
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  try {
    const projectId = getFirebaseProjectId();
    if (!projectId) return null;

    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;

    const keys = await fetchGoogleJwks();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const pubKey = crypto.createPublicKey({
      key: jwk as unknown as crypto.JsonWebKey,
      format: 'jwk',
    });
    const signedData = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    const signature = base64UrlToBuffer(sigB64);
    const verified = crypto.verify('RSA-SHA256', signedData, pubKey, signature);
    if (!verified) return null;

    return {
      uid: payload.sub,
      email: String(payload.email || '').toLowerCase(),
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return null;
  }
}

export function verifyLineWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
  const { channelSecret } = getLineConfig();
  if (!channelSecret || !signatureHeader) return false;
  const expected = crypto
    .createHmac('sha256', channelSecret)
    .update(rawBody)
    .digest('base64');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signatureHeader.trim(), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export async function lineReplyText(replyToken: string, text: string): Promise<boolean> {
  const { accessToken } = getLineConfig();
  if (!accessToken || !replyToken) return false;
  const resp = await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: 'text', text: text.slice(0, 4500) }],
    }),
  });
  return resp.ok;
}

export async function linePushText(text: string, targetOverride?: string): Promise<{ ok: boolean; error?: string }> {
  const { accessToken, targetId } = getLineConfig();
  const to = String(targetOverride || targetId || '').trim();
  if (!accessToken) {
    return { ok: false, error: 'ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN บนเซิร์ฟเวอร์' };
  }
  if (!to) {
    return { ok: false, error: 'ยังไม่ได้ตั้งค่า LINE_TARGET_ID บนเซิร์ฟเวอร์' };
  }
  const resp = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      to,
      messages: [{ type: 'text', text: text.slice(0, 4500) }],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    return { ok: false, error: `LINE API ตอบกลับ ${resp.status}: ${errText.slice(0, 200)}` };
  }
  return { ok: true };
}

export async function downloadLineMessageContent(
  messageId: string
): Promise<{ buffer: Buffer; contentType: string }> {
  if (!SAFE_ID_PATTERN.test(messageId)) {
    throw new Error('รหัสข้อความ LINE ไม่ถูกต้อง');
  }
  const { accessToken } = getLineConfig();
  if (!accessToken) {
    throw new Error('ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN');
  }

  const resp = await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) {
    throw new Error(`ไม่สามารถดาวน์โหลดรูปสลิปจาก LINE ได้ (${resp.status})`);
  }
  const contentTypeRaw = (resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
  const contentType = ALLOWED_IMAGE_MIME.has(contentTypeRaw) ? contentTypeRaw : 'image/jpeg';
  const arrayBuf = await resp.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (buffer.length > MAX_SLIP_BYTES) {
    throw new Error('ขนาดรูปสลิปเกิน 5 MB');
  }
  return { buffer, contentType };
}

export async function verifySlipImageBuffer(
  imageBuffer: Buffer,
  contentType: string,
  expectedAmount?: number
): Promise<SlipVerificationResult> {
  const safeMime = ALLOWED_IMAGE_MIME.has(contentType) ? contentType : 'image/jpeg';
  if (imageBuffer.length === 0 || imageBuffer.length > MAX_SLIP_BYTES) {
    return {
      ok: false,
      configured: true,
      provider: getSlipConfig().provider,
      status: 'invalid',
      message: 'ขนาดไฟล์รูปสลิปไม่ถูกต้อง (รองรับไม่เกิน 5 MB)',
    };
  }

  const cfg = getSlipConfig();
  if (cfg.provider === 'none') {
    return {
      ok: false,
      configured: false,
      provider: 'none',
      status: 'unconfigured',
      message: 'ยังไม่ได้ตั้งค่า API Key สำหรับตรวจสลิป (SLIPOK_BRANCH_ID/SLIPOK_API_KEY หรือ EASYSLIP_API_KEY) บนเซิร์ฟเวอร์',
    };
  }

  const ext = safeMime === 'image/png' ? 'png' : safeMime === 'image/webp' ? 'webp' : 'jpg';
  const form = new FormData();
  const blob = new Blob([new Uint8Array(imageBuffer)], { type: safeMime });

  if (cfg.provider === 'slipok') {
    form.append('files', blob, `slip.${ext}`);
    form.append('log', 'true');
    if (typeof expectedAmount === 'number' && Number.isFinite(expectedAmount) && expectedAmount > 0) {
      form.append('amount', expectedAmount.toFixed(2));
    }
    const resp = await fetch(
      `https://api.slipok.com/api/line/apikey/${encodeURIComponent(cfg.slipOkBranchId)}`,
      {
        method: 'POST',
        headers: { 'x-authorization': cfg.slipOkApiKey },
        body: form,
      }
    );
    const json = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      code?: number;
      message?: string;
      data?: {
        success?: boolean;
        transRef?: string;
        amount?: number;
        transDate?: string;
        transTime?: string;
        sender?: { displayName?: string; name?: string };
        receiver?: { displayName?: string; name?: string };
      };
    };

    const data = json.data;
    const transRef = data?.transRef ? String(data.transRef) : undefined;
    if (json.code === 1012) {
      return {
        ok: false,
        configured: true,
        provider: 'slipok',
        status: 'duplicate',
        message: 'สลิปนี้เคยถูกใช้งานแล้ว (สลิปซ้ำ)',
        transRef,
      };
    }
    if (json.code === 1013) {
      return {
        ok: false,
        configured: true,
        provider: 'slipok',
        status: 'mismatch',
        message: json.message || 'ยอดเงินในสลิปไม่ตรงกับยอดที่ต้องชำระ',
        transRef,
        amount: data?.amount,
      };
    }
    if (!resp.ok || !json.success || !data) {
      return {
        ok: false,
        configured: true,
        provider: 'slipok',
        status: 'invalid',
        message: json.message || 'ไม่สามารถตรวจสอบสลิปได้ กรุณาตรวจสอบว่าภาพมี QR Code ชัดเจน',
      };
    }

    if (transRef && seenTransRefs.has(transRef)) {
      return {
        ok: false,
        configured: true,
        provider: 'slipok',
        status: 'duplicate',
        message: 'สลิปนี้ถูกตรวจสอบไปแล้วในรอบนี้ (สลิปซ้ำ)',
        transRef,
      };
    }

    const paidAmount = Number(data.amount ?? 0);
    if (
      typeof expectedAmount === 'number' &&
      Number.isFinite(expectedAmount) &&
      expectedAmount > 0 &&
      Math.abs(paidAmount - expectedAmount) > 0.01
    ) {
      return {
        ok: false,
        configured: true,
        provider: 'slipok',
        status: 'mismatch',
        message: `ยอดเงินในสลิป (${paidAmount.toFixed(2)} บ.) ไม่ตรงกับยอดบิล (${expectedAmount.toFixed(2)} บ.)`,
        transRef,
        amount: paidAmount,
        senderName: data.sender?.displayName || data.sender?.name,
        receiverName: data.receiver?.displayName || data.receiver?.name,
      };
    }

    if (transRef) seenTransRefs.add(transRef);
    return {
      ok: true,
      configured: true,
      provider: 'slipok',
      status: 'verified',
      message: 'ตรวจสอบสลิปโอนเงินสำเร็จ',
      transRef,
      amount: paidAmount,
      senderName: data.sender?.displayName || data.sender?.name || '-',
      receiverName: data.receiver?.displayName || data.receiver?.name || '-',
      transDate: [data.transDate, data.transTime].filter(Boolean).join(' '),
    };
  }

  // EasySlip provider
  form.append('file', blob, `slip.${ext}`);
  form.append('checkDuplicate', 'true');
  const resp = await fetch('https://developer.easyslip.com/api/v1/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.easySlipApiKey}` },
    body: form,
  });
  const json = (await resp.json().catch(() => ({}))) as {
    status?: number;
    message?: string;
    data?: {
      transRef?: string;
      date?: string;
      amount?: { amount?: number };
      sender?: { account?: { name?: { th?: string; en?: string } } };
      receiver?: { account?: { name?: { th?: string; en?: string } } };
    };
  };

  if (json.status === 400 || json.message === 'duplicate_slip') {
    const isDup = String(json.message || '').toLowerCase().includes('duplicate');
    return {
      ok: false,
      configured: true,
      provider: 'easyslip',
      status: isDup ? 'duplicate' : 'invalid',
      message: isDup
        ? 'สลิปนี้เคยถูกใช้งานแล้ว (สลิปซ้ำ)'
        : json.message || 'ไม่สามารถอ่านข้อมูลจากรูปสลิปนี้ได้',
    };
  }

  if (!resp.ok || !json.data) {
    return {
      ok: false,
      configured: true,
      provider: 'easyslip',
      status: 'invalid',
      message: json.message || 'ตรวจสอบสลิปไม่สำเร็จ กรุณาลองใช้รูปที่คมชัดขึ้น',
    };
  }

  const transRef = json.data.transRef ? String(json.data.transRef) : undefined;
  if (transRef && seenTransRefs.has(transRef)) {
    return {
      ok: false,
      configured: true,
      provider: 'easyslip',
      status: 'duplicate',
      message: 'สลิปนี้ถูกตรวจสอบไปแล้ว (สลิปซ้ำ)',
      transRef,
    };
  }

  const paidAmount = Number(json.data.amount?.amount ?? 0);
  const senderName =
    json.data.sender?.account?.name?.th || json.data.sender?.account?.name?.en || '-';
  const receiverName =
    json.data.receiver?.account?.name?.th || json.data.receiver?.account?.name?.en || '-';

  if (
    typeof expectedAmount === 'number' &&
    Number.isFinite(expectedAmount) &&
    expectedAmount > 0 &&
    Math.abs(paidAmount - expectedAmount) > 0.01
  ) {
    return {
      ok: false,
      configured: true,
      provider: 'easyslip',
      status: 'mismatch',
      message: `ยอดเงินในสลิป (${paidAmount.toFixed(2)} บ.) ไม่ตรงกับยอดบิล (${expectedAmount.toFixed(2)} บ.)`,
      transRef,
      amount: paidAmount,
      senderName,
      receiverName,
    };
  }

  if (transRef) seenTransRefs.add(transRef);
  return {
    ok: true,
    configured: true,
    provider: 'easyslip',
    status: 'verified',
    message: 'ตรวจสอบสลิปโอนเงินสำเร็จ',
    transRef,
    amount: paidAmount,
    senderName,
    receiverName,
    transDate: json.data.date || '',
  };
}

export function formatReceiptLineMessage(receipt: {
  receiptNo: string;
  tableName: string;
  customerName: string;
  cashierName: string;
  grandTotal: number;
  paymentMethod: string;
  slipVerified?: boolean;
  slipRef?: string;
  slipSender?: string;
}): string {
  const payText =
    receipt.paymentMethod === 'transfer'
      ? 'โอนเงิน / PromptPay'
      : receipt.paymentMethod === 'card'
        ? 'บัตร / อื่นๆ'
        : 'เงินสด';

  const lines = [
    `🧾 แจ้งเตือนชำระเงินสำเร็จ`,
    `ร้าน: TEMKIW ACADEMY`,
    `เลขที่บิล: ${receipt.receiptNo}`,
    `โต๊ะ/รายการ: ${receipt.tableName}`,
    `ลูกค้า: ${receipt.customerName}`,
    `ยอดสุทธิ: ฿${Number(receipt.grandTotal || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `ชำระโดย: ${payText}`,
  ];
  if (receipt.slipVerified) {
    lines.push(`สถานะสลิป: ✅ ตรวจสอบแล้ว`);
    if (receipt.slipSender) lines.push(`ผู้โอน: ${receipt.slipSender}`);
    if (receipt.slipRef) lines.push(`เลขอ้างอิง: ${receipt.slipRef}`);
  }
  lines.push(`พนักงาน: ${receipt.cashierName}`);
  return lines.join('\n');
}

export interface LineWebhookEvent {
  type?: string;
  replyToken?: string;
  source?: {
    type?: string;
    userId?: string;
    groupId?: string;
    roomId?: string;
  };
  message?: {
    id?: string;
    type?: string;
    text?: string;
  };
}

export async function handleLineWebhookEvents(events: LineWebhookEvent[]): Promise<void> {
  for (const event of events) {
    try {
      const sourceId = event.source?.groupId || event.source?.roomId || event.source?.userId || '';
      if (event.type === 'follow' && event.replyToken) {
        await lineReplyText(
          event.replyToken,
          'ยินดีต้อนรับสู่ TEMKIW ACADEMY ครับ\nหากโอนเงินผ่าน PromptPay แล้ว สามารถส่งรูปสลิปมาในแชทนี้ได้เลย ระบบจะตรวจสอบและตอบกลับอัตโนมัติครับ'
        );
        continue;
      }

      if (event.type === 'message' && event.message?.type === 'text' && event.replyToken) {
        const text = String(event.message.text || '').trim().toLowerCase();
        if (text === 'id' || text === 'เช็คไอดี' || text === 'myid') {
          await lineReplyText(
            event.replyToken,
            `LINE Target ID ของแชทนี้คือ:\n${sourceId || 'ไม่พบ ID'}\n\nนำไปใส่ในตัวแปร LINE_TARGET_ID บนเซิร์ฟเวอร์เพื่อรับแจ้งเตือนใบเสร็จและสลิปได้เลยครับ`
          );
        }
        continue;
      }

      if (
        event.type === 'message' &&
        event.message?.type === 'image' &&
        event.message.id &&
        event.replyToken
      ) {
        const { buffer, contentType } = await downloadLineMessageContent(event.message.id);
        const result = await verifySlipImageBuffer(buffer, contentType);

        if (result.status === 'verified') {
          const amountStr = Number(result.amount || 0).toLocaleString('th-TH', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });
          const customerReply = [
            '✅ ตรวจสอบสลิปโอนเงินสำเร็จ',
            `ยอดเงิน: ฿${amountStr}`,
            result.senderName ? `ผู้โอน: ${result.senderName}` : '',
            result.receiverName ? `ผู้รับ: ${result.receiverName}` : '',
            result.transRef ? `เลขอ้างอิง: ${result.transRef}` : '',
            result.transDate ? `วันเวลา: ${result.transDate}` : '',
            '',
            'ขอบคุณที่ใช้บริการ TEMKIW ACADEMY ครับ',
          ]
            .filter(Boolean)
            .join('\n');

          await lineReplyText(event.replyToken, customerReply);
          await linePushText(`🔔 มีลูกค้าส่งสลิปและผ่านการตรวจสอบแล้ว\n${customerReply}`);
        } else if (result.status === 'unconfigured') {
          const ackReply = [
            '🙏 ได้รับรูปสลิปโอนเงินเรียบร้อยแล้วครับ',
            'ระบบกำลังแจ้งให้พนักงาน TEMKIW ACADEMY ตรวจสอบยอดเงิน กรุณารอสักครู่นะครับ',
          ].join('\n');
          await lineReplyText(event.replyToken, ackReply);
          await linePushText(
            `📩 มีลูกค้าส่งรูปสลิปเข้ามาใน LINE OA\n(ยังไม่ได้เปิดใช้ API ตรวจสลิปอัตโนมัติ กรุณาตรวจสอบยอดในแชท LINE OA)`
          );
        } else {
          const failReply = [
            '⚠️ ได้รับรูปสลิปแล้ว แต่ระบบไม่สามารถยืนยันอัตโนมัติได้',
            `สาเหตุ: ${result.message}`,
            'กรุณาส่งรูปสลิปที่คมชัดเห็น QR Code ครบ หรือรอพนักงานตรวจสอบสักครู่นะครับ',
          ].join('\n');
          await lineReplyText(event.replyToken, failReply);
          await linePushText(
            `⚠️ พบสลิปที่ต้องตรวจสอบเพิ่มเติม\nสาเหตุ: ${result.message}${result.transRef ? `\nRef: ${result.transRef}` : ''}`
          );
        }
      }
    } catch (err) {
      console.error('LINE webhook event error:', err);
      if (event.replyToken) {
        await lineReplyText(
          event.replyToken,
          '🙏 ได้รับข้อความของคุณแล้วครับ ขณะนี้ระบบตรวจสลิปขัดข้องชั่วคราว กรุณารอพนักงานตรวจสอบสักครู่นะครับ'
        ).catch(() => {});
      }
    }
  }
}
