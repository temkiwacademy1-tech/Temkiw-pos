import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Mail,
  MessageCircle,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { ShopAccessEntry } from '../lib/firestorePos.ts';
import {
  fetchIntegrationStatus,
  sendLineTestNotification,
  type IntegrationStatusResponse,
} from '../lib/lineAndSlipApi.ts';
import { formatPromptPayDisplay, isValidPromptPayId } from '../lib/promptpay.ts';
import type { ShopSettings, StaffAccountPublic, TableState } from '../types.ts';

interface SettingsViewProps {
  settings: ShopSettings;
  tables: TableState[];
  staff: StaffAccountPublic[];
  accessList: ShopAccessEntry[];
  onSaveSettings: (
    settings: Partial<ShopSettings>,
    tableRates: Array<{ id: string; name?: string; hourlyRate: number }>
  ) => Promise<void>;
  onCreateStaff: (username: string, displayName: string, pin: string) => Promise<void>;
  onUpdateStaff: (
    staffId: string,
    updates: { displayName?: string; isActive?: boolean; newPin?: string }
  ) => Promise<void>;
  onAddGoogleAccess: (email: string, displayName: string) => Promise<void>;
  onToggleGoogleAccess: (email: string, isActive: boolean) => Promise<void>;
  onDeleteGoogleAccess: (email: string) => Promise<void>;
  onUpdateOwnerPin: (newPin: string) => Promise<void>;
}

export function SettingsView({
  settings,
  tables,
  staff,
  accessList,
  onSaveSettings,
  onCreateStaff,
  onUpdateStaff,
  onAddGoogleAccess,
  onToggleGoogleAccess,
  onDeleteGoogleAccess,
  onUpdateOwnerPin,
}: SettingsViewProps) {
  const [formSettings, setFormSettings] = useState<ShopSettings>(settings);
  const [tableInputs, setTableInputs] = useState<
    Array<{ id: string; name: string; hourlyRate: string }>
  >(() =>
    tables.map((t) => ({
      id: t.id,
      name: t.name,
      hourlyRate: String(t.hourlyRate),
    }))
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  // Staff PIN Profile Form (for shared shop terminal switching)
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPin, setNewPin] = useState('');
  const [staffError, setStaffError] = useState('');
  const [creatingStaff, setCreatingStaff] = useState(false);

  // Authorized Google Email Form (for staff login from their own device)
  const [googleEmail, setGoogleEmail] = useState('');
  const [googleName, setGoogleName] = useState('');
  const [accessError, setAccessError] = useState('');
  const [addingAccess, setAddingAccess] = useState(false);

  // Owner Terminal PIN update
  const [ownerPin, setOwnerPin] = useState('');
  const [ownerPinMsg, setOwnerPinMsg] = useState('');
  const [savingOwnerPin, setSavingOwnerPin] = useState(false);

  // Reset PIN inline state
  const [resetPinId, setResetPinId] = useState<string | null>(null);
  const [resetPinValue, setResetPinValue] = useState('');

  // LINE OA & Slip Verification Integration Status
  const [integrationStatus, setIntegrationStatus] =
    useState<IntegrationStatusResponse | null>(null);
  const [loadingIntegration, setLoadingIntegration] = useState(false);
  const [testingLine, setTestingLine] = useState(false);
  const [lineTestMsg, setLineTestMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/line/webhook`
      : '/api/line/webhook';

  async function loadIntegrationStatus() {
    setLoadingIntegration(true);
    try {
      const status = await fetchIntegrationStatus();
      setIntegrationStatus(status);
    } finally {
      setLoadingIntegration(false);
    }
  }

  useEffect(() => {
    void loadIntegrationStatus();
  }, []);

  useEffect(() => {
    setFormSettings(settings);
  }, [settings]);

  useEffect(() => {
    setTableInputs(
      tables.map((t) => ({
        id: t.id,
        name: t.name,
        hourlyRate: String(t.hourlyRate),
      }))
    );
  }, [tables]);

  async function handleSaveAll(e: FormEvent) {
    e.preventDefault();
    setSettingsError('');
    setSavedBanner(false);
    setSavingSettings(true);
    try {
      await onSaveSettings(
        formSettings,
        tableInputs.map((t) => ({
          id: t.id,
          name: t.name,
          hourlyRate: Number(t.hourlyRate) || 0,
        }))
      );
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 3000);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'บันทึกการตั้งค่าไม่สำเร็จ');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    setStaffError('');
    setCreatingStaff(true);
    try {
      await onCreateStaff(newUsername, newDisplayName, newPin);
      setNewUsername('');
      setNewDisplayName('');
      setNewPin('');
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'เพิ่มบัญชีพนักงานไม่สำเร็จ');
    } finally {
      setCreatingStaff(false);
    }
  }

  async function handleAddGoogleAccess(e: FormEvent) {
    e.preventDefault();
    setAccessError('');
    setAddingAccess(true);
    try {
      await onAddGoogleAccess(googleEmail, googleName);
      setGoogleEmail('');
      setGoogleName('');
    } catch (err) {
      setAccessError(err instanceof Error ? err.message : 'เพิ่มอีเมลพนักงานไม่สำเร็จ');
    } finally {
      setAddingAccess(false);
    }
  }

  async function handleOwnerPinSave(e: FormEvent) {
    e.preventDefault();
    setOwnerPinMsg('');
    setSavingOwnerPin(true);
    try {
      await onUpdateOwnerPin(ownerPin);
      setOwnerPin('');
      setOwnerPinMsg('เปลี่ยนรหัส PIN เจ้าของร้านแล้ว');
      setTimeout(() => setOwnerPinMsg(''), 3000);
    } catch (err) {
      setOwnerPinMsg(err instanceof Error ? err.message : 'เปลี่ยนรหัส PIN ไม่สำเร็จ');
    } finally {
      setSavingOwnerPin(false);
    }
  }

  async function handleCopyWebhook() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      setLineTestMsg({
        ok: false,
        text: 'คัดลอกอัตโนมัติไม่ได้ กรุณาเลือกคัดลอกลิงก์ Webhook ด้วยตนเอง',
      });
    }
  }

  async function handleTestLinePush() {
    setTestingLine(true);
    setLineTestMsg(null);
    try {
      const res = await sendLineTestNotification();
      if (res.ok) {
        setLineTestMsg({
          ok: true,
          text: 'ส่งข้อความทดสอบเข้า LINE OA เรียบร้อยแล้ว',
        });
      } else {
        setLineTestMsg({
          ok: false,
          text: res.error || 'ยังไม่สามารถส่งข้อความได้ กรุณาตรวจค่าตัวแปรบนเซิร์ฟเวอร์',
        });
      }
    } finally {
      setTestingLine(false);
    }
  }

  const promptPayOk = isValidPromptPayId(formSettings.promptPayId);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Table Rates, Shop Receipt Config & LINE OA Status */}
      <div className="xl:col-span-7 space-y-6">
      <form
        onSubmit={handleSaveAll}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              ตั้งค่าอัตราค่าโต๊ะและข้อมูลร้านบนใบเสร็จ
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              เปลี่ยนแปลงผลทันทีกับทุกเครื่องที่ซิงก์อยู่ในระบบ Firebase
            </p>
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {savedBanner ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            {savingSettings ? 'กำลังบันทึก...' : savedBanner ? 'บันทึกแล้ว' : 'บันทึกการตั้งค่า'}
          </button>
        </div>

        {/* Table Rates */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">
            อัตราค่าบริการรายชั่วโมง (โต๊ะ 1–4 / โต๊ะไฟฟ้า / ห้อง VIP)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {tableInputs.map((t, idx) => (
              <div
                key={t.id}
                className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-2"
              >
                <input
                  type="text"
                  value={t.name}
                  onChange={(e) => {
                    const next = [...tableInputs];
                    next[idx] = { ...t, name: e.target.value };
                    setTableInputs(next);
                  }}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-xs font-semibold text-slate-900"
                />
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    step="10"
                    value={t.hourlyRate}
                    onChange={(e) => {
                      const next = [...tableInputs];
                      next[idx] = { ...t, hourlyRate: e.target.value };
                      setTableInputs(next);
                    }}
                    className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-md bg-white text-sm font-mono font-bold tabular-nums text-slate-900"
                  />
                  <span className="text-xs text-slate-600 shrink-0">บาท / ชม.</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Time Calculation Rules */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              คิดค่าบริการขั้นต่ำ (นาที)
            </label>
            <input
              type="number"
              min={0}
              max={240}
              value={formSettings.minimumMinutes}
              onChange={(e) =>
                setFormSettings({
                  ...formSettings,
                  minimumMinutes: Number(e.target.value) || 0,
                })
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              ใส่ 0 เพื่อคิดตามนาทีจริงตั้งแต่นาทีแรก
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              ปัดเศษค่าโต๊ะขึ้นเป็นขั้น (บาท)
            </label>
            <select
              value={formSettings.roundingStepBaht}
              onChange={(e) =>
                setFormSettings({
                  ...formSettings,
                  roundingStepBaht: Number(e.target.value),
                })
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value={1}>1 บาท (ตามจริง)</option>
              <option value={5}>ปัดขึ้นทุก 5 บาท</option>
              <option value={10}>ปัดขึ้นทุก 10 บาท</option>
            </select>
          </div>
        </div>

        {/* Receipt Header Info */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <h3 className="text-sm font-semibold text-slate-800">
            ข้อมูลร้านบนใบเสร็จ (80 มม. และ A4)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                ชื่อร้าน
              </label>
              <input
                type="text"
                value={formSettings.shopName}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, shopName: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                คำบรรยายรอง
              </label>
              <input
                type="text"
                value={formSettings.subtitle}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, subtitle: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                เบอร์โทรศัพท์
              </label>
              <input
                type="text"
                value={formSettings.phone}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, phone: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                เลขประจำตัวผู้เสียภาษี (ถ้ามี)
              </label>
              <input
                type="text"
                value={formSettings.taxId}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, taxId: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                รหัส PromptPay ร้าน (สร้าง QR สแกนจ่ายยอดตรง)
              </label>
              <input
                type="text"
                value={formSettings.promptPayId}
                onChange={(e) =>
                  setFormSettings({ ...formSettings, promptPayId: e.target.value })
                }
                placeholder="เบอร์มือถือ 10 หลัก หรือ บัตรประชาชน 13 หลัก"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
              />
              {formSettings.promptPayId.trim() && (
                <p
                  className={`text-[11px] mt-1 ${
                    promptPayOk ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {promptPayOk
                    ? `พร้อมสร้าง QR PromptPay: ${formatPromptPayDisplay(formSettings.promptPayId)}`
                    : 'กรุณากรอกเบอร์มือถือ 10 หลัก เลขบัตรประชาชน/ภาษี 13 หลัก หรือ e-Wallet 15 หลัก'}
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              ที่อยู่ร้าน (แสดงบนใบเสร็จ A4)
            </label>
            <input
              type="text"
              value={formSettings.address}
              onChange={(e) =>
                setFormSettings({ ...formSettings, address: e.target.value })
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              ข้อความท้ายใบเสร็จ
            </label>
            <input
              type="text"
              value={formSettings.receiptFooter}
              onChange={(e) =>
                setFormSettings({ ...formSettings, receiptFooter: e.target.value })
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>

        {settingsError && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
            {settingsError}
          </p>
        )}
      </form>

      {/* PromptPay · LINE OA · Slip Verification Status */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-blue-700" />
              พร้อมเพย์ · แจ้งเตือน LINE OA · ตรวจสอบสลิปอัตโนมัติ
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              คีย์ลับและรหัสเชื่อมต่อถูกเก็บไว้ฝั่งเซิร์ฟเวอร์เท่านั้น เพื่อความปลอดภัยของร้าน
            </p>
          </div>
          <button
            type="button"
            disabled={loadingIntegration}
            onClick={() => void loadIntegrationStatus()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingIntegration ? 'animate-spin' : ''}`} />
            รีเฟรชสถานะ
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <span className="text-slate-700">PromptPay QR Code</span>
            <span className={promptPayOk ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
              {promptPayOk ? 'พร้อมใช้งาน' : 'ยังไม่กรอกเลข'}
            </span>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <span className="text-slate-700">LINE OA รับสลิป &amp; ตอบกลับอัตโนมัติ</span>
            <span className={integrationStatus?.lineWebhookReady ? 'font-semibold text-emerald-700' : 'font-semibold text-slate-500'}>
              {integrationStatus === null
                ? 'ไม่พบเซิร์ฟเวอร์'
                : integrationStatus.lineWebhookReady
                  ? 'เชื่อมต่อแล้ว'
                  : 'รอตั้งค่า'}
            </span>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <span className="text-slate-700">LINE OA แจ้งเตือนบิลให้ร้าน</span>
            <span className={integrationStatus?.linePushConfigured ? 'font-semibold text-emerald-700' : 'font-semibold text-slate-500'}>
              {integrationStatus === null
                ? 'ไม่พบเซิร์ฟเวอร์'
                : integrationStatus.linePushConfigured
                  ? 'เชื่อมต่อแล้ว'
                  : 'รอตั้งค่า'}
            </span>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <span className="text-slate-700">ตรวจสลิปอัตโนมัติ</span>
            <span className={integrationStatus?.slipConfigured ? 'font-semibold text-emerald-700' : 'font-semibold text-slate-500'}>
              {integrationStatus === null
                ? 'ไม่พบเซิร์ฟเวอร์'
                : integrationStatus.slipConfigured
                  ? `เปิดใช้ (${integrationStatus.slipProvider === 'slipok' ? 'SlipOK' : 'EasySlip'})`
                  : 'รอตั้งค่า API'}
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700">
            Webhook URL สำหรับนำไปวางใน LINE Developers Console
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={webhookUrl}
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono text-slate-800"
            />
            <button
              type="button"
              onClick={() => void handleCopyWebhook()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0"
            >
              {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedWebhook ? 'คัดลอกแล้ว' : 'คัดลอก'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={testingLine}
            onClick={() => void handleTestLinePush()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {testingLine ? 'กำลังส่ง...' : 'ทดสอบส่งข้อความ LINE'}
          </button>
          {lineTestMsg && (
            <span className={`text-xs font-medium ${lineTestMsg.ok ? 'text-emerald-700' : 'text-red-600'}`}>
              {lineTestMsg.text}
            </span>
          )}
        </div>

        <ol className="text-xs text-slate-600 space-y-1.5 list-decimal list-inside bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <li>
            สร้าง Messaging API Channel ใน LINE Developers Console แล้วนำ{' '}
            <span className="font-mono text-slate-800">LINE_CHANNEL_ACCESS_TOKEN</span> และ{' '}
            <span className="font-mono text-slate-800">LINE_CHANNEL_SECRET</span> ไปตั้งค่าใน Environment Variables ของเซิร์ฟเวอร์ (เช่น Render)
          </li>
          <li>
            นำ Webhook URL ด้านบนไปวางและเปิด Use webhook จากนั้นเพิ่มบอทเข้าแชท/กลุ่มร้านแล้วพิมพ์คำว่า{' '}
            <span className="font-semibold text-slate-800">id</span> เพื่อรับค่า{' '}
            <span className="font-mono text-slate-800">LINE_TARGET_ID</span> มาใส่บนเซิร์ฟเวอร์
          </li>
          <li>
            หากต้องการตรวจสลิปอัตโนมัติ ให้สมัคร SlipOK หรือ EasySlip แล้วตั้งค่า{' '}
            <span className="font-mono text-slate-800">SLIPOK_BRANCH_ID</span> +{' '}
            <span className="font-mono text-slate-800">SLIPOK_API_KEY</span> (หรือ{' '}
            <span className="font-mono text-slate-800">EASYSLIP_API_KEY</span>) บนเซิร์ฟเวอร์
          </li>
        </ol>
      </div>
      </div>

      {/* Right: Google Staff Access, Terminal Staff PINs & Owner PIN */}
      <div className="xl:col-span-5 space-y-6">
        {/* Authorized Staff Gmail Accounts */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Mail className="w-4 h-4 text-blue-700" />
              อนุญาต Gmail พนักงานเข้าใช้งานจากเครื่องอื่น
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              เพิ่มอีเมล Google ของพนักงานเพื่อให้เข้าสู่ระบบในสิทธิ์พนักงานจากมือถือหรือเครื่องอื่นได้
            </p>
          </div>

          <form onSubmit={handleAddGoogleAccess} className="space-y-2.5 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <input
              type="email"
              value={googleEmail}
              onChange={(e) => setGoogleEmail(e.target.value)}
              placeholder="อีเมล Google พนักงาน (เช่น staff@gmail.com)"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-mono"
              required
            />
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={googleName}
                onChange={(e) => setGoogleName(e.target.value)}
                placeholder="ชื่อเล่นพนักงาน"
                className="flex-1 px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                required
              />
              <button
                type="submit"
                disabled={addingAccess}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              >
                {addingAccess ? 'กำลังเพิ่ม...' : 'เพิ่ม Gmail'}
              </button>
            </div>
            {accessError && <p className="text-xs text-red-600">{accessError}</p>}
          </form>

          {accessList.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-3">
              ยังไม่มี Gmail พนักงานเพิ่มเติม (เฉพาะเจ้าของร้านเข้าใช้งานได้)
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {accessList.map((entry) => (
                <div key={entry.email} className="p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {entry.displayName}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 truncate">
                      {entry.email} · {entry.isActive ? 'ใช้งานได้' : 'ระงับ'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleGoogleAccess(entry.email, !entry.isActive)}
                      className="px-2.5 py-1 rounded border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {entry.isActive ? 'ระงับ' : 'เปิดใช้'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteGoogleAccess(entry.email)}
                      className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50"
                      title="ลบสิทธิ์อีเมลนี้"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Shared Terminal PIN Staff Management & Owner PIN */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <h2 className="font-display text-base font-bold text-slate-900">
              โปรไฟล์พนักงานบนเครื่องร้าน (PIN สลับสิทธิ์)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ใช้สำหรับสลับโหมดหน้าเครื่องร้านเป็นพนักงาน แล้วล็อกการตั้งค่า/ยกเลิกบิลด้วย PIN เจ้าของร้าน
            </p>
          </div>

          <form onSubmit={handleOwnerPinSave} className="p-3.5 rounded-lg bg-blue-50/70 border border-blue-100 space-y-2">
            <p className="text-xs font-semibold text-blue-900 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
              เปลี่ยนรหัส PIN เจ้าของร้าน (สำหรับปลดล็อกโหมดเจ้าของร้าน)
            </p>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={ownerPin}
                onChange={(e) => setOwnerPin(e.target.value)}
                placeholder="PIN เจ้าของร้านใหม่ (อย่างน้อย 4 ตัว)"
                className="flex-1 px-3 py-2 border border-blue-200 rounded-lg bg-white text-xs font-mono"
                required
              />
              <button
                type="submit"
                disabled={savingOwnerPin}
                className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              >
                {savingOwnerPin ? 'บันทึก...' : 'บันทึก PIN'}
              </button>
            </div>
            {ownerPinMsg && <p className="text-xs text-blue-800">{ownerPinMsg}</p>}
          </form>

          <form onSubmit={handleCreateStaff} className="space-y-3 p-4 rounded-lg bg-slate-50 border border-slate-200">
            <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5 text-blue-700" />
              เพิ่มโปรไฟล์พนักงาน (PIN)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="รหัสผู้ใช้ (เช่น staff01)"
                className="px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-mono"
                required
              />
              <input
                type="text"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="ชื่อพนักงาน (เช่น น้องเอ)"
                className="px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs"
                required
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="ตั้งรหัส PIN อย่างน้อย 4 ตัว"
                className="flex-1 px-3 py-2 border border-slate-300 rounded-lg bg-white text-xs font-mono"
                required
              />
              <button
                type="submit"
                disabled={creatingStaff}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
              >
                {creatingStaff ? 'กำลังเพิ่ม...' : 'เพิ่มพนักงาน'}
              </button>
            </div>
            {staffError && <p className="text-xs text-red-600">{staffError}</p>}
          </form>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {staff.length === 0 ? (
              <p className="p-5 text-center text-xs text-slate-400">
                ยังไม่มีโปรไฟล์พนักงาน PIN บนเครื่อง
              </p>
            ) : (
              staff.map((member) => (
                <div key={member.id} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {member.displayName}
                      </p>
                      <p className="text-xs text-slate-500 font-mono">
                        @{member.username} ·{' '}
                        <span
                          className={
                            member.isActive ? 'text-blue-700 font-sans' : 'text-red-600 font-sans'
                          }
                        >
                          {member.isActive ? 'เปิดใช้งาน' : 'ระงับสิทธิ์'}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setResetPinId(resetPinId === member.id ? null : member.id);
                          setResetPinValue('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <KeyRound className="w-3 h-3" />
                        เปลี่ยน PIN
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStaff(member.id, { isActive: !member.isActive })
                        }
                        className={`px-2.5 py-1 rounded border text-xs font-semibold ${
                          member.isActive
                            ? 'border-red-200 text-red-700 hover:bg-red-50'
                            : 'border-blue-200 text-blue-700 hover:bg-blue-50'
                        }`}
                      >
                        {member.isActive ? 'ระงับ' : 'เปิดใช้'}
                      </button>
                    </div>
                  </div>

                  {resetPinId === member.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="password"
                        value={resetPinValue}
                        onChange={(e) => setResetPinValue(e.target.value)}
                        placeholder="PIN ใหม่อย่างน้อย 4 ตัว"
                        className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded text-xs font-mono"
                      />
                      <button
                        type="button"
                        disabled={resetPinValue.trim().length < 4}
                        onClick={async () => {
                          await onUpdateStaff(member.id, { newPin: resetPinValue });
                          setResetPinId(null);
                          setResetPinValue('');
                        }}
                        className="px-3 py-1.5 rounded bg-blue-700 text-white text-xs font-semibold disabled:opacity-40"
                      >
                        บันทึก PIN
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
