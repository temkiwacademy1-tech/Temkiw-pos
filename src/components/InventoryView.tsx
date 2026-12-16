import { useMemo, useState, type FormEvent } from 'react';
import { Edit3, PackagePlus, Search, Trash2, X } from 'lucide-react';
import { formatCurrency } from '../lib/billing.ts';
import type { Product, StockMovement, UserRole } from '../types.ts';

interface InventoryViewProps {
  products: Product[];
  stockMovements: StockMovement[];
  userRole: UserRole;
  onCreateProduct: (payload: Partial<Product>) => Promise<void>;
  onUpdateProduct: (id: string, payload: Partial<Product>) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
  onAdjustStock: (id: string, delta: number, note: string) => Promise<void>;
}

export function InventoryView({
  products,
  userRole,
  onCreateProduct,
  onUpdateProduct,
  onDeleteProduct,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ทั้งหมด');

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [formSku, setFormSku] = useState('');
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('เครื่องดื่ม');
  const [formPrice, setFormPrice] = useState('');
  const [formCost, setFormCost] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isOwner = userRole === 'owner';

  const categories = useMemo(() => {
    const s = new Set<string>(['ทั้งหมด']);
    products.forEach((p) => s.add(p.category));
    return Array.from(s);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'ทั้งหมด' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter]);

  const kpis = useMemo(() => {
    const active = products.filter((p) => p.isActive).length;
    const inactive = products.length - active;
    const catCount = new Set(products.map((p) => p.category)).size;
    return {
      total: products.length,
      active,
      inactive,
      catCount,
    };
  }, [products]);

  function openCreateModal() {
    setEditingProduct(null);
    setFormSku('');
    setFormName('');
    setFormCategory('เครื่องดื่ม');
    setFormPrice('');
    setFormCost('0');
    setFormIsActive(true);
    setFormError('');
    setProductModalOpen(true);
  }

  function openEditModal(p: Product) {
    setEditingProduct(p);
    setFormSku(p.sku);
    setFormName(p.name);
    setFormCategory(p.category);
    setFormPrice(String(p.price));
    setFormCost(String(p.cost));
    setFormIsActive(p.isActive);
    setFormError('');
    setProductModalOpen(true);
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload: Partial<Product> = {
        sku: formSku.trim(),
        name: formName.trim(),
        category: formCategory.trim(),
        price: Number(formPrice) || 0,
        cost: Number(formCost) || 0,
        trackStock: false,
        isActive: formIsActive,
      };
      if (editingProduct) {
        await onUpdateProduct(editingProduct.id, payload);
      } else {
        await onCreateProduct(payload);
      }
      setProductModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'บันทึกรายการสินค้าไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteProduct(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">รายการสินค้าและบริการทั้งหมด</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-1">
            {kpis.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">เปิดขายหน้าร้าน</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-blue-700 mt-1">
            {kpis.active}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">หมวดหมู่สินค้า</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 mt-1">
            {kpis.catCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">ปิดขายชั่วคราว</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-slate-600 mt-1">
            {kpis.inactive}
          </p>
        </div>
      </div>

      {/* Product Catalog Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              รายการสินค้าและบริการ (ไม่จำกัดสต็อก)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              เพิ่ม แก้ไข ปิดขาย หรือลบสินค้าและบริการที่ไม่ใช้ได้ทันที
            </p>
          </div>

          {isOwner && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <PackagePlus className="w-4 h-4" />
              เพิ่มสินค้า / บริการใหม่
            </button>
          )}
        </div>

        {/* Filter Toolbar */}
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อสินค้า หรือรหัส SKU..."
              className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategoryFilter(c)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === c
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">SKU</th>
                <th className="py-3 px-4">ชื่อสินค้า / บริการ</th>
                <th className="py-3 px-4">หมวดหมู่</th>
                <th className="py-3 px-4 text-right">ราคาขาย</th>
                {isOwner && <th className="py-3 px-4 text-right">ต้นทุน</th>}
                <th className="py-3 px-4">สถานะ</th>
                {isOwner && <th className="py-3 px-4 text-right">จัดการ</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td
                    colSpan={isOwner ? 7 : 5}
                    className="py-10 text-center text-xs text-slate-400"
                  >
                    ไม่พบรายการสินค้าที่ตรงกับเงื่อนไข
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500">
                      {p.sku}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{p.name}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{p.category}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900">
                      ฿{formatCurrency(p.price)}
                    </td>
                    {isOwner && (
                      <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-500">
                        ฿{formatCurrency(p.cost)}
                      </td>
                    )}
                    <td className="py-2.5 px-4 text-xs">
                      {p.isActive ? (
                        <span className="font-semibold text-blue-700">เปิดขาย</span>
                      ) : (
                        <span className="text-slate-400">ปิดขาย</span>
                      )}
                    </td>
                    {isOwner && (
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
                          >
                            <Edit3 className="w-3 h-3" />
                            แก้ไข
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateProduct(p.id, {
                                sku: p.sku,
                                name: p.name,
                                category: p.category,
                                price: p.price,
                                cost: p.cost,
                                trackStock: false,
                                isActive: !p.isActive,
                              })
                            }
                            className={`px-2.5 py-1 rounded border text-xs font-semibold ${
                              p.isActive
                                ? 'border-slate-200 text-slate-600 hover:bg-slate-50'
                                : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                            }`}
                          >
                            {p.isActive ? 'ปิดขาย' : 'เปิดขาย'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold"
                          >
                            <Trash2 className="w-3 h-3" />
                            ลบ
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Product Modal */}
      {productModalOpen && isOwner && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                {editingProduct ? `แก้ไขรายการ · ${editingProduct.name}` : 'เพิ่มสินค้า / บริการใหม่'}
              </h3>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProduct} className="p-6 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    รหัสสินค้า (SKU)
                  </label>
                  <input
                    type="text"
                    value={formSku}
                    onChange={(e) => setFormSku(e.target.value)}
                    placeholder="อัตโนมัติหากเว้นว่าง"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    หมวดหมู่
                  </label>
                  <input
                    type="text"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  ชื่อสินค้า / บริการ
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    ราคาขาย (บาท)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    ราคาทุน (บาท)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={formCost}
                    onChange={(e) => setFormCost(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              {editingProduct && (
                <div className="pt-1 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formIsActive}
                      onChange={(e) => setFormIsActive(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                    />
                    เปิดขายหน้าร้าน
                  </label>
                </div>
              )}

              {formError && (
                <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? 'กำลังบันทึก...' : 'บันทึกรายการ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && isOwner && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                ยืนยันลบรายการสินค้า / บริการ
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-700">
                ต้องการลบรายการ <strong>{deleteTarget.name}</strong> ({deleteTarget.sku}) ออกจากระบบใช่หรือไม่?
              </p>
              <p className="text-xs text-slate-500">
                ใบเสร็จเก่าและรายการที่ค้างอยู่ในบิลโต๊ะก่อนหน้านี้จะยังคงอยู่ครบถ้วน
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {deleting ? 'กำลังลบ...' : 'ยืนยันลบรายการนี้'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
