import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = initializeFirestore(
  app,
  { experimentalAutoDetectLongPolling: true },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFriendlyFirestoreError(
  err: unknown,
  fallback = 'เกิดข้อผิดพลาดในการบันทึกข้อมูล'
): string {
  let raw = fallback;
  let op = '';
  let path = '';
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message) as {
        error?: string;
        operationType?: string;
        path?: string | null;
      };
      raw = parsed?.error || err.message;
      op = parsed?.operationType || '';
      path = parsed?.path || '';
    } catch {
      raw = err.message || fallback;
    }
  } else if (typeof err === 'string' && err.trim()) {
    raw = err;
  }

  const tag = op || path ? ` (${[op, path].filter(Boolean).join(' · ')})` : '';
  const lower = raw.toLowerCase();
  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return `โควตาการใช้งานฐานข้อมูล Firebase ประจำวันเต็มแล้ว (จะรีเซ็ตอัตโนมัติในวันถัดไป)${tag}`;
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return `สิทธิ์การใช้งานไม่เพียงพอหรือข้อมูลไม่ถูกต้อง กรุณาออกจากระบบแล้วเข้าสู่ระบบด้วย Google ใหม่อีกครั้ง${tag}`;
  }
  if (lower.includes('unauthenticated')) {
    return `เซสชันหมดอายุ กรุณาเข้าสู่ระบบด้วย Google Account ใหม่อีกครั้ง${tag}`;
  }
  if (
    lower.includes('client is offline') ||
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('failed to get document')
  ) {
    return `การเชื่อมต่ออินเทอร์เน็ตสะดุดชั่วคราว กรุณาตรวจสอบสัญญาณเน็ตแล้วกดลองใหม่อีกครั้ง${tag}`;
  }
  if (lower.includes('aborted') || lower.includes('contention') || lower.includes('failed-precondition')) {
    return `มีหลายรายการกำลังอัปเดตพร้อมกัน กรุณากดยืนยันใหม่อีกครั้ง${tag}`;
  }
  return `${raw}${tag}`;
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
