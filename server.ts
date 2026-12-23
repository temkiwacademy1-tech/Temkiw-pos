import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  addProductToTableTab,
  adjustProductStock,
  carryOverAndStartNewRound,
  checkoutTable,
  checkoutWalkIn,
  createStaffAccount,
  deleteProduct,
  getAuthBootstrapStatus,
  getSnapshotForRole,
  HttpError,
  loginWithCredentials,
  pauseTable,
  removeCarriedRound,
  setupInitialOwner,
  startOrResumeTable,
  transferTableSession,
  updateShopAndTableSettings,
  updateStaffAccount,
  updateTableCustomerNote,
  updateTablePendingItemQty,
  upsertProduct,
  verifySessionToken,
  voidReceipt,
} from './server/store.ts';
import {
  formatReceiptLineMessage,
  getIntegrationStatus,
  handleLineWebhookEvents,
  linePushText,
  verifyFirebaseIdToken,
  verifyLineWebhookSignature,
  verifySlipImageBuffer,
  type LineWebhookEvent,
} from './server/lineSlipService.ts';
import type { StaffAccountPublic, UserRole } from './src/types.ts';

interface AuthenticatedRequest extends Request {
  user?: StaffAccountPublic;
  firebaseAuth?: {
    uid: string;
    email: string;
    role: UserRole;
  };
  rawBody?: Buffer;
}

interface AuthedSocket extends WebSocket {
  userRole?: UserRole;
  isAlive?: boolean;
}

const PORT = 3000;
const PRIMARY_OWNER_EMAIL = 'temkiwacademy1@gmail.com';
const MAX_SLIP_BYTES = 5 * 1024 * 1024;
const ALLOWED_SLIP_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

function loadFirebaseWebConfig(): { projectId: string; firestoreDatabaseId: string } {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    return {
      projectId: String(parsed.projectId || process.env.FIREBASE_PROJECT_ID || '').trim(),
      firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim(),
    };
  } catch {
    return {
      projectId: String(process.env.FIREBASE_PROJECT_ID || '').trim(),
      firestoreDatabaseId: String(process.env.FIREBASE_DATABASE_ID || '(default)').trim(),
    };
  }
}

const firebaseWebConfig = loadFirebaseWebConfig();

async function resolveShopRoleFromFirebase(
  uid: string,
  email: string,
  idToken: string
): Promise<UserRole | null> {
  const normalized = email.toLowerCase();
  if (normalized === PRIMARY_OWNER_EMAIL) return 'owner';
  if (!firebaseWebConfig.projectId) return null;

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseWebConfig.projectId
  )}/databases/${encodeURIComponent(firebaseWebConfig.firestoreDatabaseId)}/documents`;
  const headers = { Authorization: `Bearer ${idToken}` };

  try {
    const adminResp = await fetch(`${base}/admins/${encodeURIComponent(uid)}`, { headers });
    if (adminResp.ok) return 'owner';
  } catch {
    // Continue to shopAccess check
  }

  try {
    const accessResp = await fetch(
      `${base}/shopAccess/${encodeURIComponent(normalized)}`,
      { headers }
    );
    if (!accessResp.ok) return null;
    const docJson = (await accessResp.json()) as {
      fields?: {
        isActive?: { booleanValue?: boolean };
        role?: { stringValue?: string };
      };
    };
    if (docJson.fields?.isActive?.booleanValue !== true) return null;
    return docJson.fields?.role?.stringValue === 'owner' ? 'owner' : 'staff';
  } catch {
    return null;
  }
}

function getAllowedCorsOrigins(): Set<string> {
  const raw = String(process.env.ALLOWED_CORS_ORIGINS || '').trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        (req as AuthenticatedRequest).rawBody = Buffer.from(buf);
      },
    })
  );

  const allowedOrigins = getAllowedCorsOrigins();
  if (allowedOrigins.size > 0) {
    app.use(['/api/line', '/api/slips'], (req, res, next) => {
      const origin = String(req.headers.origin || '').replace(/\/+$/, '');
      if (origin && allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        if (req.method === 'OPTIONS') {
          res.sendStatus(204);
          return;
        }
      }
      next();
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  function broadcastState() {
    wss.clients.forEach((client) => {
      const sock = client as AuthedSocket;
      if (sock.readyState === WebSocket.OPEN && sock.userRole) {
        const snapshot = getSnapshotForRole(sock.userRole);
        sock.send(JSON.stringify({ type: 'state:sync', payload: snapshot }));
      }
    });
  }

  wss.on('connection', (socket: AuthedSocket) => {
    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const user = verifySessionToken(msg.token);
          if (user) {
            socket.userRole = user.role;
            socket.send(
              JSON.stringify({
                type: 'state:sync',
                payload: getSnapshotForRole(user.role),
              })
            );
          } else {
            socket.send(JSON.stringify({ type: 'auth:error' }));
          }
        }
      } catch {
        // Ignore malformed client frames
      }
    });
  });

  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((client) => {
      const sock = client as AuthedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        return;
      }
      sock.isAlive = false;
      sock.ping();
    });
  }, 30000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const user = verifySessionToken(token);
    if (!user) {
      res.status(401).json({ error: 'กรุณาเข้าสู่ระบบใหม่' });
      return;
    }
    req.user = user;
    next();
  }

  function requireOwner(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    if (!req.user || req.user.role !== 'owner') {
      res.status(403).json({ error: 'สิทธิ์เฉพาะเจ้าของร้านเท่านั้น' });
      return;
    }
    next();
  }

  async function requireFirebaseAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' });
      return;
    }

    // Legacy local session token support
    const legacyUser = verifySessionToken(token);
    if (legacyUser) {
      req.user = legacyUser;
      req.firebaseAuth = {
        uid: legacyUser.id,
        email: legacyUser.username,
        role: legacyUser.role,
      };
      next();
      return;
    }

    const decoded = await verifyFirebaseIdToken(token);
    if (!decoded || !decoded.emailVerified || !decoded.email) {
      res.status(401).json({ error: 'เซสชัน Google หมดอายุ กรุณาเข้าสู่ระบบใหม่' });
      return;
    }

    const role = await resolveShopRoleFromFirebase(decoded.uid, decoded.email, token);
    if (!role) {
      res.status(403).json({ error: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานระบบร้าน TEMKIW ACADEMY' });
      return;
    }

    req.firebaseAuth = {
      uid: decoded.uid,
      email: decoded.email,
      role,
    };
    next();
  }

  // Auth routes
  app.get('/api/auth/bootstrap', (_req, res) => {
    res.json(getAuthBootstrapStatus());
  });

  app.post('/api/auth/setup-owner', (req, res, next) => {
    try {
      const { displayName, passcode } = req.body as {
        displayName?: string;
        passcode?: string;
      };
      const session = setupInitialOwner(displayName || '', passcode || '');
      res.status(201).json(session);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', (req, res, next) => {
    try {
      const { role, passcode, username } = req.body as {
        role?: UserRole;
        passcode?: string;
        username?: string;
      };
      const session = loginWithCredentials(
        role === 'owner' ? 'owner' : 'staff',
        passcode || '',
        username
      );
      res.json(session);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Snapshot
  app.get('/api/pos/snapshot', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(getSnapshotForRole(req.user!.role));
  });

  // Table Timer & Operations
  app.post('/api/tables/:id/start', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      startOrResumeTable(String(req.params.id));
      broadcastState();
      res.json(getSnapshotForRole(req.user!.role));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/tables/:id/pause', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      pauseTable(String(req.params.id));
      broadcastState();
      res.json(getSnapshotForRole(req.user!.role));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/tables/:id/note', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { customerNote } = req.body as { customerNote?: string };
      updateTableCustomerNote(String(req.params.id), customerNote || '');
      broadcastState();
      res.json(getSnapshotForRole(req.user!.role));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/tables/:id/carry-over', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { autoStartNewRound, note, targetTableId } = req.body as {
        autoStartNewRound?: boolean;
        note?: string;
        targetTableId?: string;
      };
      carryOverAndStartNewRound(
        String(req.params.id),
        Boolean(autoStartNewRound),
        note,
        targetTableId
      );
      broadcastState();
      res.json(getSnapshotForRole(req.user!.role));
    } catch (err) {
      next(err);
    }
  });

  app.delete(
    '/api/tables/:id/carried-rounds/:roundId',
    requireAuth,
    requireOwner,
    (req: AuthenticatedRequest, res, next) => {
      try {
        removeCarriedRound(String(req.params.id), String(req.params.roundId));
        broadcastState();
        res.json(getSnapshotForRole(req.user!.role));
      } catch (err) {
        next(err);
      }
    }
  );

  app.post('/api/tables/:id/transfer', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { toTableId } = req.body as { toTableId?: string };
      transferTableSession(String(req.params.id), toTableId || '');
      broadcastState();
      res.json(getSnapshotForRole(req.user!.role));
    } catch (err) {
      next(err);
    }
  });

  // Pending table items
  app.post('/api/tables/:id/items', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { productId, quantity } = req.body as {
        productId?: string;
        quantity?: number;
      };
      addProductToTableTab(
        String(req.params.id),
        productId || '',
        quantity ?? 1,
        req.user!.displayName
      );
      broadcastState();
      res.json(getSnapshotForRole(req.user!.role));
    } catch (err) {
      next(err);
    }
  });

  app.patch(
    '/api/tables/:id/items/:itemId',
    requireAuth,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const { quantity } = req.body as { quantity?: number };
        updateTablePendingItemQty(
          String(req.params.id),
          String(req.params.itemId),
          quantity ?? 0,
          req.user!.displayName
        );
        broadcastState();
        res.json(getSnapshotForRole(req.user!.role));
      } catch (err) {
        next(err);
      }
    }
  );

  // Checkout
  app.post('/api/tables/:id/checkout', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const receipt = checkoutTable(String(req.params.id), req.body, req.user!);
      broadcastState();
      res.status(201).json({
        receipt,
        snapshot: getSnapshotForRole(req.user!.role),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/walkin/checkout', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const { items, ...checkoutInput } = req.body;
      const receipt = checkoutWalkIn(items, checkoutInput, req.user!);
      broadcastState();
      res.status(201).json({
        receipt,
        snapshot: getSnapshotForRole(req.user!.role),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/receipts/:id/void',
    requireAuth,
    requireOwner,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const { reason } = req.body as { reason?: string };
        const receipt = voidReceipt(String(req.params.id), reason || '', req.user!);
        broadcastState();
        res.json({
          receipt,
          snapshot: getSnapshotForRole(req.user!.role),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Inventory (Owner write, all authenticated read)
  app.post('/api/products', requireAuth, requireOwner, (req: AuthenticatedRequest, res, next) => {
    try {
      const product = upsertProduct(req.body, req.user!.displayName);
      broadcastState();
      res.status(201).json({ product, snapshot: getSnapshotForRole(req.user!.role) });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/products/:id', requireAuth, requireOwner, (req: AuthenticatedRequest, res, next) => {
    try {
      const product = upsertProduct({ ...req.body, id: String(req.params.id) }, req.user!.displayName);
      broadcastState();
      res.json({ product, snapshot: getSnapshotForRole(req.user!.role) });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/products/:id', requireAuth, requireOwner, (req: AuthenticatedRequest, res, next) => {
    try {
      deleteProduct(String(req.params.id));
      broadcastState();
      res.json(getSnapshotForRole(req.user!.role));
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/products/:id/adjust-stock',
    requireAuth,
    requireOwner,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const { delta, note } = req.body as { delta?: number; note?: string };
        const product = adjustProductStock(
          String(req.params.id),
          delta ?? 0,
          note || '',
          req.user!.displayName
        );
        broadcastState();
        res.json({ product, snapshot: getSnapshotForRole(req.user!.role) });
      } catch (err) {
        next(err);
      }
    }
  );

  // Settings & Staff Management (Owner only)
  app.put('/api/settings', requireAuth, requireOwner, (req: AuthenticatedRequest, res, next) => {
    try {
      const { settings, tableRates } = req.body;
      updateShopAndTableSettings(settings || {}, tableRates || []);
      broadcastState();
      res.json(getSnapshotForRole(req.user!.role));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/staff', requireAuth, requireOwner, (req: AuthenticatedRequest, res, next) => {
    try {
      const { username, displayName, pin } = req.body as {
        username?: string;
        displayName?: string;
        pin?: string;
      };
      const staff = createStaffAccount(username || '', displayName || '', pin || '');
      broadcastState();
      res.status(201).json({ staff, snapshot: getSnapshotForRole(req.user!.role) });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/staff/:id', requireAuth, requireOwner, (req: AuthenticatedRequest, res, next) => {
    try {
      const staff = updateStaffAccount(String(req.params.id), req.body || {});
      broadcastState();
      res.json({ staff, snapshot: getSnapshotForRole(req.user!.role) });
    } catch (err) {
      next(err);
    }
  });

  // PromptPay / LINE OA / Slip Verification routes
  app.post('/api/line/webhook', (req: AuthenticatedRequest, res: Response) => {
    const secretConfigured = Boolean(String(process.env.LINE_CHANNEL_SECRET || '').trim());
    if (!secretConfigured) {
      res.status(503).json({ error: 'LINE_CHANNEL_SECRET is not configured' });
      return;
    }

    const signature = String(req.headers['x-line-signature'] || '');
    const rawBody = req.rawBody;
    if (!rawBody || !verifyLineWebhookSignature(rawBody, signature)) {
      res.status(401).json({ error: 'Invalid LINE signature' });
      return;
    }

    const events = Array.isArray((req.body as { events?: unknown })?.events)
      ? ((req.body as { events: LineWebhookEvent[] }).events)
      : [];

    // Respond 200 immediately so LINE does not retry duplicate slip verification
    res.status(200).json({ ok: true });
    if (events.length > 0) {
      void handleLineWebhookEvents(events).catch((err) => {
        console.error('Unhandled LINE webhook processing error:', err);
      });
    }
  });

  app.get('/api/line/status', requireFirebaseAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json(getIntegrationStatus());
  });

  app.post('/api/slips/verify', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = (req.body || {}) as {
        imageBase64?: unknown;
        mimeType?: unknown;
        expectedAmount?: unknown;
      };
      const rawData = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      if (!rawData) {
        res.status(400).json({ error: 'กรุณาแนบรูปสลิปโอนเงิน' });
        return;
      }

      let mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';
      let base64Payload = rawData;
      const dataUrlMatch = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(rawData);
      if (dataUrlMatch) {
        mimeType = dataUrlMatch[1].toLowerCase();
        base64Payload = dataUrlMatch[2];
      }

      if (!ALLOWED_SLIP_MIME.has(mimeType)) {
        res.status(400).json({ error: 'รองรับเฉพาะไฟล์รูป JPG, PNG หรือ WebP เท่านั้น' });
        return;
      }

      const estimatedBytes = Math.floor((base64Payload.length * 3) / 4);
      if (estimatedBytes > MAX_SLIP_BYTES + 1024) {
        res.status(413).json({ error: 'ขนาดรูปสลิปต้องไม่เกิน 5 MB' });
        return;
      }

      const imageBuffer = Buffer.from(base64Payload, 'base64');
      if (imageBuffer.length === 0 || imageBuffer.length > MAX_SLIP_BYTES) {
        res.status(400).json({ error: 'ไฟล์รูปสลิปไม่ถูกต้องหรือมีขนาดเกิน 5 MB' });
        return;
      }

      let expectedAmount: number | undefined;
      if (body.expectedAmount !== undefined && body.expectedAmount !== null && body.expectedAmount !== '') {
        const parsedAmount = Number(body.expectedAmount);
        if (!Number.isFinite(parsedAmount) || parsedAmount < 0 || parsedAmount > 10_000_000) {
          res.status(400).json({ error: 'ยอดเงินที่ต้องการตรวจสอบไม่ถูกต้อง' });
          return;
        }
        expectedAmount = parsedAmount;
      }

      const result = await verifySlipImageBuffer(imageBuffer, mimeType, expectedAmount);
      res.json(result);
    } catch (err) {
      console.error('Slip verification error:', err);
      res.status(502).json({
        ok: false,
        configured: true,
        provider: 'none',
        status: 'error',
        message: 'ไม่สามารถเชื่อมต่อบริการตรวจสลิปได้ชั่วคราว',
      });
    }
  });

  app.post('/api/line/notify-receipt', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const receipt = (req.body as { receipt?: Record<string, unknown> })?.receipt;
      if (!receipt || typeof receipt !== 'object') {
        res.status(400).json({ error: 'ไม่พบข้อมูลใบเสร็จสำหรับส่งแจ้งเตือน' });
        return;
      }

      const receiptNo = String(receipt.receiptNo || '').trim().slice(0, 60);
      const grandTotal = Number(receipt.grandTotal);
      if (!receiptNo || !Number.isFinite(grandTotal) || grandTotal < 0) {
        res.status(400).json({ error: 'ข้อมูลเลขที่บิลหรือยอดสุทธิไม่ถูกต้อง' });
        return;
      }

      const msg = formatReceiptLineMessage({
        receiptNo,
        tableName: String(receipt.tableName || '-').trim().slice(0, 80),
        customerName: String(receipt.customerName || 'ลูกค้าทั่วไป').trim().slice(0, 100),
        cashierName: String(receipt.cashierName || 'พนักงาน').trim().slice(0, 80),
        grandTotal,
        paymentMethod: String(receipt.paymentMethod || 'cash'),
        slipVerified: receipt.slipVerified === true,
        slipRef: typeof receipt.slipRef === 'string' ? receipt.slipRef.trim().slice(0, 80) : undefined,
        slipSender: typeof receipt.slipSender === 'string' ? receipt.slipSender.trim().slice(0, 100) : undefined,
      });

      const result = await linePushText(msg);
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      console.error('LINE receipt notify error:', err);
      res.status(502).json({ ok: false, error: 'ส่งข้อความแจ้งเตือนเข้า LINE OA ไม่สำเร็จ' });
    }
  });

  app.post('/api/line/test', requireFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (req.firebaseAuth?.role !== 'owner') {
      res.status(403).json({ error: 'เฉพาะเจ้าของร้านเท่านั้นที่ทดสอบส่งข้อความได้' });
      return;
    }
    try {
      const nowStr = new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' });
      const result = await linePushText(
        `✅ ทดสอบการเชื่อมต่อ LINE OA สำเร็จ\nร้าน: TEMKIW ACADEMY POS\nเวลา: ${nowStr}`
      );
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      console.error('LINE test push error:', err);
      res.status(502).json({ ok: false, error: 'ไม่สามารถเชื่อมต่อ LINE Messaging API ได้' });
    }
  });

  // Error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('Server error:', err);
    res.status(500).json({ error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TEMKIW ACADEMY POS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
