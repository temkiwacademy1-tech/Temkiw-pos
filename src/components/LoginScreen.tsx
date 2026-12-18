import { useState, type FormEvent } from 'react';
import { LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase.ts';
import { initializeFirestoreShop, PRIMARY_OWNER_EMAIL } from '../lib/firestorePos.ts';
import type { UserRole } from '../types.ts';

interface LoginScreenProps {
  firebaseUser: User | null;
  cloudRole: UserRole | null;
  authorized: boolean;
  shopInitialized: boolean;
  onRefreshAccess: () => Promise<void>;
}

export function LoginScreen({
  firebaseUser,
  cloudRole,
  authorized,
  shopInitialized,
  onRefreshAccess,
}: LoginScreenProps) {
  const [setupDisplayName, setSetupDisplayName] = useState('เจ้าของร้าน TEMKIW');
  const [setupPasscode, setSetupPasscode] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleGoogleSignIn() {
    setError('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      await onRefreshAccess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'เข้าสู่ระบบ Google ไม่สำเร็จ';
      const lower = msg.toLowerCase();
      if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
        return;
      }
      if (lower.includes('disallowed_useragent')) {
        setError(
          'Google ไม่อนุญาตให้เข้าสู่ระบบผ่านเบราว์เซอร์ภายในแอปนี้ กรุณาเปิดเว็บไซต์ด้วย Safari (บน iPhone) หรือ Chrome (บน Android / คอมพิวเตอร์) ครับ'
        );
      } else if (lower.includes('popup-blocked')) {
        setError('เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ Google กรุณาอนุญาตป๊อปอัป (Pop-ups) แล้วลองใหม่อีกครั้ง');
      } else if (lower.includes('unauthorized-domain')) {
        setError('โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication (Authorized domains)');
      } else if (lower.includes('network-request-failed')) {
        setError('เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาตรวจสอบสัญญาณเน็ตแล้วลองใหม่อีกครั้ง');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSignOut() {
    setError('');
    setLoading(true);
    try {
      await signOut(auth);
      await onRefreshAccess();
    } finally {
      setLoading(false);
    }
  }

  async function handleInitializeShop(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (setupPasscode.trim().length < 4) {
      setError('รหัส PIN เจ้าของร้านต้องมีอย่างน้อย 4 ตัวอักษร');
      return;
    }
    if (setupPasscode !== setupConfirm) {
      setError('รหัส PIN ยืนยันไม่ตรงกัน');
      return;
    }
    setLoading(true);
    try {
      await initializeFirestoreShop(setupDisplayName, setupPasscode);
      await onRefreshAccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ตั้งค่าฐานข้อมูลร้านไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl w-full mx-auto bg-white border border-blue-100 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-xs">
        {/* Left Identity & Overview Column */}
        <div className="lg:col-span-5 bg-blue-900 text-white p-8 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium tracking-wide text-blue-200">
              Point of Sale &amp; Table Operations
            </p>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white text-balance">
              TEMKIW ACADEMY
            </h1>
            <p className="mt-3 text-sm text-blue-100 leading-relaxed">
              ระบบจัดการโต๊ะสนุกเกอร์ โต๊ะ 1–4 โต๊ะไฟฟ้า ห้อง VIP ค้างยอดเปิดรอบใหม่ เมนูสินค้า และออกใบเสร็จ 80 มม. / A4 ซิงก์ข้อมูลระยะยาวผ่าน Firebase Firestore
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-blue-800 space-y-3 text-xs text-blue-100">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">สิทธิ์เจ้าของร้าน (Owner)</p>
                <p className="text-blue-200 mt-0.5">
                  คุมโต๊ะ ค้างยอด ปิดบิล จัดการสินค้า ยกเลิกบิล ตั้งค่าเรทราคา และจัดการสิทธิ์พนักงาน
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <UserCheck className="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">สิทธิ์พนักงาน (Staff)</p>
                <p className="text-blue-200 mt-0.5">
                  เปิด-พักเวลา ค้างยอดเปิดรอบใหม่ เพิ่มสินค้าค้างชำระ ปิดโต๊ะ และออกใบเสร็จ
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Auth Column */}
        <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-center">
          {!firebaseUser ? (
            <div className="space-y-6">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  เข้าสู่ระบบ TEMKIW ACADEMY POS
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  เชื่อมต่อด้วยบัญชี Google เพื่อบันทึกข้อมูลโต๊ะ รายการขาย และใบเสร็จไว้บนฐานข้อมูล Firebase อย่างถาวรข้ามอุปกรณ์
                </p>
              </div>

              <div className="p-4 rounded-lg bg-blue-50 border border-blue-100 text-xs text-blue-900 space-y-1">
                <p className="font-semibold">บัญชีที่อนุญาตให้เข้าใช้งาน:</p>
                <p>
                  • เจ้าของร้าน: <span className="font-mono font-semibold">{PRIMARY_OWNER_EMAIL}</span>
                </p>
                <p>• พนักงาน: Gmail ที่เจ้าของร้านเพิ่มสิทธิ์ไว้ในหน้าตั้งค่าระบบ</p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full py-3.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                {loading ? 'กำลังเชื่อมต่อ Google...' : 'เข้าสู่ระบบด้วย Google Account'}
              </button>
            </div>
          ) : !authorized ? (
            <div className="space-y-5">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  บัญชีนี้ยังไม่ได้รับสิทธิ์เข้าใช้งานร้าน
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  เข้าสู่ระบบอยู่ด้วย{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {firebaseUser.email}
                  </span>{' '}
                  แต่ยังไม่อยู่ในรายชื่อพนักงานที่เจ้าของร้านอนุญาต
                </p>
              </div>

              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <p>
                  • หากคุณเป็นเจ้าของร้าน กรุณาเข้าสู่ระบบด้วย{' '}
                  <span className="font-mono font-semibold">{PRIMARY_OWNER_EMAIL}</span>
                </p>
                <p>
                  • หากคุณเป็นพนักงาน กรุณาแจ้งเจ้าของร้านเพิ่มอีเมลนี้ในหน้า ตั้งค่า &amp; พนักงาน
                </p>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleSignOut}
                className="inline-flex items-center justify-center gap-2 w-full py-3 px-4 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-900 font-semibold text-sm transition-colors"
              >
                <LogOut className="w-4 h-4" />
                ออกจากระบบและเปลี่ยนบัญชี Google
              </button>
            </div>
          ) : !shopInitialized ? (
            cloudRole === 'owner' ? (
              <form onSubmit={handleInitializeShop} className="space-y-5">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900">
                    ตั้งค่าร้านบน Firebase ครั้งแรก
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    เข้าสู่ระบบสำเร็จ ({firebaseUser.email}) กรุณากำหนดรหัส PIN เจ้าของร้านเพื่อสร้างข้อมูลโต๊ะ 1–6 และเมนูเริ่มต้นลงฐานข้อมูลถาวร
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    ชื่อแสดงผลเจ้าของร้าน
                  </label>
                  <input
                    type="text"
                    value={setupDisplayName}
                    onChange={(e) => setSetupDisplayName(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      รหัส PIN เจ้าของร้าน (สลับสิทธิ์บนเครื่อง)
                    </label>
                    <input
                      type="password"
                      value={setupPasscode}
                      onChange={(e) => setSetupPasscode(e.target.value)}
                      placeholder="อย่างน้อย 4 ตัวอักษร"
                      className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      ยืนยันรหัส PIN
                    </label>
                    <input
                      type="password"
                      value={setupConfirm}
                      onChange={(e) => setSetupConfirm(e.target.value)}
                      placeholder="กรอกซ้ำอีกครั้ง"
                      className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
                      required
                    />
                  </div>
                </div>

                {error && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                    {error}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-3 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm transition-colors disabled:opacity-60"
                  >
                    {loading ? 'กำลังสร้างฐานข้อมูล...' : 'สร้างฐานข้อมูลร้านและเข้าใช้งาน'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="py-3 px-4 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
                  >
                    เปลี่ยนบัญชี
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <h2 className="font-display text-xl font-bold text-slate-900">
                  รอเจ้าของร้านเปิดใช้งานฐานข้อมูลครั้งแรก
                </h2>
                <p className="text-sm text-slate-600">
                  บัญชีเจ้าของร้าน (<span className="font-mono">{PRIMARY_OWNER_EMAIL}</span>) ยังไม่ได้สร้างข้อมูลโต๊ะ 1–6 บนฐานข้อมูล Firebase กรุณาให้เจ้าของร้านเข้าสู่ระบบก่อน 1 ครั้งครับ
                </p>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="w-4 h-4" />
                  ออกจากระบบ
                </button>
              </div>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
