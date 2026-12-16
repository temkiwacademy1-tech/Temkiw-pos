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
import type { StaffAccountPublic, UserRole } from './src/types.ts';

interface AuthenticatedRequest extends Request {
  user?: StaffAccountPublic;
}

interface AuthedSocket extends WebSocket {
  userRole?: UserRole;
  isAlive?: boolean;
}

const PORT = 3000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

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
