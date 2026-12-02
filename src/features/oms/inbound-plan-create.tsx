'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Plus, Search, Trash2, X, ChevronDown } from 'lucide-react';
import { useOms } from './provider';
import type { OmsSnapshot } from './types';
import { planSourceDocuments, sourceAvailable, sourceDocumentConflict, sourceMatchesInboundReason, type SourceDocument } from './inbound-plan-sources';
import {
  inboundReasonLabels, inboundPlanTypes,
  type InboundPlan, type InboundPlanOrigin, type InboundReason,
  type ReplenishmentDestinationType, type ReplenishmentLine,
  type ReplenishmentSourceType,
} from './replenishment';
import { useShellState } from '@/components/providers/shell-state-provider';
import { warehouses } from '@/lib/mock-data/warehouses';
import { merchants } from '@/lib/tenant-context';
import { cn } from '@/lib/utils';

// ─── 样式 ─────────────────────────────────────────────────────────────────────

const input = 'h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--foreground)] outline-none transition focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--focus-ring)]';
const tdInput = 'h-8 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px] outline-none transition focus:border-[var(--primary)]';

// ─── 商品目录 ─────────────────────────────────────────────────────────────────

const products = [
  { sku: 'WEP-BLK-001', name: 'Wireless Earbuds Pro · 午夜黑',      variantId: 'var_001_1', channelSku: 'NW-WEP-BLK-US', asin: 'B0C8NW4P21', fnsku: 'X004NWEP01' },
  { sku: 'WEP-WHT-001', name: 'Wireless Earbuds Pro · 珍珠白',      variantId: 'var_001_2', channelSku: 'NW-WEP-WHT-US', asin: 'B0C8NW4P22', fnsku: 'X004NWEP02' },
  { sku: 'WEP-BLU-001', name: 'Wireless Earbuds Pro · 星空蓝',      variantId: 'var_001_3', channelSku: 'NW-WEP-BLU-US', asin: 'B0C8NW4P24', fnsku: 'X004NWEP03' },
  { sku: 'TP-BLK-STD',  name: 'Transit Pack · 黑色标准版',          variantId: 'var_002_1', channelSku: 'NW-TP-BLK-STD',  asin: 'B0C8NW4P23', fnsku: 'X004NWTP01' },
  { sku: 'TP-BLK-MINI', name: 'Transit Pack · 黑色迷你版',          variantId: 'var_002_2', channelSku: 'NW-TP-BLK-MINI', asin: 'B0C8NW4P25', fnsku: 'X004NWTP02' },
  { sku: 'TP-GRY-STD',  name: 'Transit Pack · 深灰标准版',          variantId: 'var_002_3', channelSku: 'NW-TP-GRY-STD',  asin: 'B0C8NW4P26', fnsku: 'X004NWTP03' },
  { sku: 'TP-OLV-STD',  name: 'Transit Pack · 橄榄绿标准版',        variantId: 'var_002_5', channelSku: 'NW-TP-OLV-STD',  asin: 'B0C8NW4P28', fnsku: 'X004NWTP05' },
  { sku: 'DC16-BLK',    name: 'Dock Case iPhone 16 · 石墨黑',       variantId: 'var_003_1', channelSku: 'NW-DC16-BLK-US', asin: 'B0C9DC1600', fnsku: 'X004DC1601' },
  { sku: 'DC16-WHT',    name: 'Dock Case iPhone 16 · 月白',         variantId: 'var_003_2', channelSku: 'NW-DC16-WHT-US', asin: 'B0C9DC1601', fnsku: 'X004DC1602' },
  { sku: 'DC16-ONG',    name: 'Dock Case iPhone 16 · 沙漠橙',       variantId: 'var_003_3', channelSku: 'NW-DC16-ONG-US', asin: 'B0C9DC1602', fnsku: 'X004DC1603' },
  { sku: 'DC16-BLU',    name: 'Dock Case iPhone 16 · 深海蓝',       variantId: 'var_003_4', channelSku: 'NW-DC16-BLU-US', asin: 'B0C9DC1603', fnsku: 'X004DC1604' },
  { sku: 'HL-LED-400',  name: 'Headlamp LED 400',                   variantId: 'hl_001',   channelSku: '', asin: '', fnsku: '' },
  { sku: 'SWB-SIL-M',  name: 'Smart Watch Band · 银色 M',           variantId: 'swb_001',  channelSku: '', asin: '', fnsku: '' },
  { sku: 'FAK-DLX-01', name: 'First Aid Kit Deluxe',                variantId: 'fak_001',  channelSku: '', asin: '', fnsku: '' },
  { sku: 'PC-CLR-IP15', name: 'Phone Case Clear iPhone 15',         variantId: 'pc_001',   channelSku: '', asin: '', fnsku: '' },
  { sku: 'UC-2M-WHT',  name: 'USB-C Cable 2m · 白色',               variantId: 'uc_001',   channelSku: '', asin: '', fnsku: '' },
  { sku: 'SP-TG-IP15', name: 'Screen Protector iPhone 15',          variantId: 'sp_001',   channelSku: '', asin: '', fnsku: '' },
  { sku: 'CD-MG-WHT',  name: 'Charging Dock MagSafe · 白色',        variantId: 'cd_001',   channelSku: '', asin: '', fnsku: '' },
];

// ─── 收货仓库选项（OMS + 平台，收货仓库第一）────────────────────────────────

type DestOption = {
  id: string;
  name: string;
  destinationType: ReplenishmentDestinationType;
  address: string;
  country: string;
  connectionId?: string;
  site?: string;
  warehouseId?: string;
};

const makeDestOptions = (): DestOption[] => [
  ...warehouses.filter(w => w.active).map(w => ({
    id: w.id, name: `${w.code} · ${w.name}`, destinationType: 'oms_warehouse' as ReplenishmentDestinationType,
    address: w.address, country: w.country, warehouseId: w.id,
  })),
  { id: 'plt-amz-us', name: 'Amazon FBA · 美国站 (US)', destinationType: 'amazon_fba', address: '由 Amazon 分仓分配', country: 'US', connectionId: 'amz-northwind-seller-na', site: 'US' },
  { id: 'plt-amz-ca', name: 'Amazon FBA · 加拿大站 (CA)', destinationType: 'amazon_fba', address: '由 Amazon 分仓分配', country: 'CA', connectionId: 'amz-northwind-seller-na', site: 'CA' },
  { id: 'plt-amz-uk', name: 'Amazon FBA · 英国站 (UK)', destinationType: 'amazon_fba', address: '由 Amazon 分仓分配', country: 'GB', connectionId: 'amz-northwind-seller-eu', site: 'UK' },
  { id: 'plt-tiktok-us', name: 'TikTok FBT · 美国站 (US)', destinationType: 'tiktok_fulfillment', address: '由 TikTok 分仓分配', country: 'US', connectionId: 'tiktok-seller-us', site: 'US' },
  { id: 'plt-walmart-us', name: 'Walmart WFS · 美国站 (US)', destinationType: 'walmart_fc', address: '由 Walmart 分仓分配', country: 'US', connectionId: 'wmt-northwind-us', site: 'US' },
];

// ─── 发货仓库选项（从发货仓库配置派生 sourceType）────────────────────────────

type SourceOption = { id: string; name: string; address: string; city: string; country: string; type: ReplenishmentSourceType };

const externalSources: SourceOption[] = [
  { id: 'supplier-techparts', name: 'TechParts Supplier', address: '88 Baoan Industrial Road, Shenzhen', city: 'Shenzhen', country: 'CN', type: 'supplier' },
  { id: 'supplier-gz', name: 'Guangzhou Electronics', address: '18 Huangpu Avenue, Guangzhou', city: 'Guangzhou', country: 'CN', type: 'supplier' },
  { id: 'retailer-acme', name: 'Acme Retailer DC', address: '500 Commerce Way, Newark, NJ', city: 'Newark', country: 'US', type: 'retailer' },
];

// ─── 子组件 ───────────────────────────────────────────────────────────────────

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-soft)]">
      <div className="border-b border-[var(--border-subtle)] px-5 py-3">
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-[12px] text-[var(--muted)]">{hint}</p>}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-[12px] font-medium text-[var(--muted)]">
        {label}{required && <span className="ml-0.5 text-[var(--danger)]">*</span>}
        <div className="mt-1">{children}</div>
      </label>
      {hint && <p className="mt-1 text-[11px] text-[var(--muted)]">{hint}</p>}
    </div>
  );
}

// ─── 商品搜索下拉（用于映射弹窗）────────────────────────────────────────────

type SuggestionItem = { value: string; label: string; sub?: string };

function ComboInput({ value, onChange, suggestions, placeholder }: {
  value: string; onChange: (v: string) => void; suggestions: SuggestionItem[]; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const filtered = useMemo(() =>
    value.trim()
      ? suggestions.filter(s => `${s.value} ${s.label}`.toLowerCase().includes(value.toLowerCase())).slice(0, 20)
      : suggestions.slice(0, 20)
  , [value, suggestions]);

  return (
    <div className="relative">
      <input
        value={value}
        onChange={e => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 160)}
        placeholder={placeholder}
        className={input}
      />
      {open && filtered.length > 0 && (
        <div className="absolute z-[70] mt-1 w-full overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-xl" style={{ maxHeight: 200 }}>
          <div className="overflow-y-auto" style={{ maxHeight: 200 }}>
            {filtered.map(s => (
              <button key={s.value} type="button"
                className="w-full px-3 py-2 text-left hover:bg-[var(--surface-subtle)]"
                onMouseDown={e => e.preventDefault()}
                onClick={() => { onChange(s.value); setOpen(false); }}>
                <div className="text-[12px] font-medium">{s.value}</div>
                {s.label && <div className="text-[11px] text-[var(--muted)]">{s.label}{s.sub ? ` · ${s.sub}` : ''}</div>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── 映射弹窗（双栏：左侧商品搜索，右侧 SKU 字段）────────────────────────────

function MappingDialog({ line, destType, onClose, onSave }: {
  line: ReplenishmentLine;
  destType: ReplenishmentDestinationType;
  onClose: () => void;
  onSave: (patch: Partial<ReplenishmentLine>) => void;
}) {
  const [query, setQuery] = useState('');
  const isPlatform = ['amazon_fba', 'walmart_fc', 'tiktok_fulfillment'].includes(destType);
  const isFba = destType === 'amazon_fba';

  // Field states
  const [platformSku, setPlatformSku] = useState(line.channelSku ?? line.msku ?? '');
  const [asin, setAsin] = useState(line.asin ?? '');
  const [fnsku, setFnsku] = useState(line.fnsku ?? '');
  const [warehouseSku, setWarehouseSku] = useState(line.sourceSku ?? line.sku);
  const [prepOwner, setPrepOwner] = useState<'seller' | 'amazon'>('seller');
  const [labelOwner, setLabelOwner] = useState<'seller' | 'amazon'>('seller');

  const filtered = useMemo(() =>
    query ? products.filter(p => `${p.sku} ${p.name} ${p.channelSku} ${p.asin}`.toLowerCase().includes(query.toLowerCase())) : products
  , [query]);

  const selectProduct = (p: typeof products[0]) => {
    if (p.channelSku) setPlatformSku(p.channelSku);
    if (p.asin) setAsin(p.asin);
    if (p.fnsku) setFnsku(p.fnsku);
    setWarehouseSku(p.sku);
  };

  const platformSkuSuggestions = products.filter(p => p.channelSku).map(p => ({ value: p.channelSku, label: p.sku, sub: p.name }));
  const warehouseSkuSuggestions = products.map(p => ({ value: p.sku, label: p.name }));

  const canSave = isPlatform ? (platformSku.trim() && warehouseSku.trim()) : warehouseSku.trim();

  const platformSkuLabel = destType === 'amazon_fba' ? 'MSKU（Merchant SKU）' : destType === 'walmart_fc' ? 'Seller SKU' : destType === 'tiktok_fulfillment' ? 'FBT Goods ID' : '目标仓库SKU';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="flex w-full max-w-[720px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl" style={{ height: 520 }} onClick={e => e.stopPropagation()}>
        {/* 左侧：商品搜索 */}
        <div className="flex w-[260px] shrink-0 flex-col border-r border-[var(--border)]">
          <div className="border-b border-[var(--border-subtle)] p-3">
            <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5">
              <Search className="size-3.5 shrink-0 text-[var(--muted)]" />
              <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索商品" className="w-full bg-transparent text-[12px] outline-none" />
              {query && <button type="button" onClick={() => setQuery('')}><X className="size-3 text-[var(--muted)]" /></button>}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {filtered.map(p => (
              <button key={p.sku} type="button" onClick={() => selectProduct(p)}
                className={cn('w-full px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-subtle)]', p.sku === line.sku && 'bg-[var(--primary-soft)]')}>
                <div className="text-[12px] font-medium">{p.sku}</div>
                <div className="mt-0.5 text-[11px] text-[var(--muted)]">{p.name}</div>
              </button>
            ))}
          </div>
        </div>

        {/* 右侧：映射字段 */}
        <div className="flex flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
            <div>
              <h2 className="text-[15px] font-semibold">维护 SKU 映射</h2>
              <p className="mt-0.5 text-[12px] text-[var(--muted)]">{line.sku} · {products.find(p => p.sku === line.sku)?.name}</p>
            </div>
            <button type="button" onClick={onClose} className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)]"><X className="size-4" /></button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-4 p-5">
            <div className="rounded-lg bg-[var(--surface-subtle)] px-3 py-2 text-[12px]">
              OMS SKU：<span className="font-medium">{line.sku}</span>
              <span className="ml-3 text-[var(--muted)]">{products.find(p => p.sku === line.sku)?.name}</span>
            </div>

            {isPlatform ? (
              <>
                <Field label={platformSkuLabel} required>
                  <ComboInput value={platformSku} onChange={setPlatformSku} suggestions={platformSkuSuggestions} placeholder="输入或搜索" />
                </Field>
                {isFba && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="ASIN">
                      <input className={input} value={asin} onChange={e => setAsin(e.target.value)} placeholder="B0C8NW4P21" />
                    </Field>
                    <Field label="FNSKU / 条码">
                      <input className={input} value={fnsku} onChange={e => setFnsku(e.target.value)} placeholder="X004NWEP01" />
                    </Field>
                  </div>
                )}
                {isFba && (
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="贴标责任方">
                      <select className={input} value={labelOwner} onChange={e => setLabelOwner(e.target.value as 'seller' | 'amazon')}>
                        <option value="seller">Seller</option>
                        <option value="amazon">Amazon</option>
                      </select>
                    </Field>
                    <Field label="预处理责任方">
                      <select className={input} value={prepOwner} onChange={e => setPrepOwner(e.target.value as 'seller' | 'amazon')}>
                        <option value="seller">Seller</option>
                        <option value="amazon">Amazon</option>
                      </select>
                    </Field>
                  </div>
                )}
              </>
            ) : (
              <Field label="目标仓库SKU">
                <ComboInput value={platformSku} onChange={setPlatformSku} suggestions={warehouseSkuSuggestions} placeholder="目标仓内商品编码" />
              </Field>
            )}

            <Field label="发货仓库SKU" required>
              <ComboInput value={warehouseSku} onChange={setWarehouseSku} suggestions={warehouseSkuSuggestions} placeholder="发货仓库的商品编码" />
            </Field>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--border)] px-5 py-3.5">
            <button type="button" onClick={onClose} className="h-8 rounded-lg border border-[var(--border)] px-3 text-[13px] text-[var(--foreground)] hover:bg-[var(--surface-subtle)]">取消</button>
            <button type="button" disabled={!canSave} onClick={() => {
              onSave({ channelSku: platformSku.trim() || undefined, destinationSku: platformSku.trim() || undefined, msku: isFba ? platformSku.trim() : undefined, sourceSku: warehouseSku.trim(), asin: asin.trim() || undefined, fnsku: fnsku.trim() || undefined, prepOwnership: isFba ? prepOwner : undefined, labelOwnership: isFba ? labelOwner : undefined });
              onClose();
            }} className="h-8 rounded-lg bg-[var(--primary)] px-4 text-[13px] font-semibold text-white disabled:opacity-40">保存映射</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── 添加商品弹窗 ─────────────────────────────────────────────────────────────

function ProductPicker({ open, selectedSkus, destType, onClose, onConfirm }: {
  open: boolean; selectedSkus: Set<string>; destType: ReplenishmentDestinationType;
  onClose: () => void; onConfirm: (skus: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());
  const terms = query.split(/[\n,，\s]+/).map(v => v.trim().toLowerCase()).filter(Boolean);
  const filtered = products.filter(p => terms.length === 0 || terms.some(t => `${p.sku} ${p.name} ${p.channelSku} ${p.asin}`.toLowerCase().includes(t)));
  const selectable = filtered.filter(p => !selectedSkus.has(p.sku));
  const allSelected = selectable.length > 0 && selectable.every(p => pending.has(p.sku));
  if (!open) return null;
  const toggle = (sku: string) => setPending(prev => { const n = new Set(prev); n.has(sku) ? n.delete(sku) : n.add(sku); return n; });
  const toggleAll = () => setPending(prev => { const n = new Set(prev); selectable.forEach(p => allSelected ? n.delete(p.sku) : n.add(p.sku)); return n; });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="flex max-h-[82vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold">添加商品</h2>
            <p className="mt-1 text-[12px] text-[var(--muted)]">支持搜索 SKU、商品名、MSKU、ASIN；多个关键词可换行或逗号分隔。</p>
          </div>
          <button type="button" onClick={onClose}><X className="size-4 text-[var(--muted)]" /></button>
        </div>
        <div className="border-b border-[var(--border-subtle)] px-5 py-3">
          <div className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2">
            <Search className="mt-1 size-4 shrink-0 text-[var(--muted)]" />
            <textarea autoFocus rows={2} value={query} onChange={e => setQuery(e.target.value)} placeholder="SKU、商品名、MSKU…" className="w-full resize-none bg-transparent text-[13px] outline-none" />
          </div>
        </div>
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-5 py-2.5 text-[12px]">
          <label className="flex items-center gap-2"><input type="checkbox" checked={allSelected} onChange={toggleAll} />全选</label>
          <span className="text-[var(--muted)]">{filtered.length} 项 · 已选 {pending.size}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {filtered.map(p => {
            const added = selectedSkus.has(p.sku);
            const checked = added || pending.has(p.sku);
            return (
              <label key={p.sku} className={cn('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-3 hover:bg-[var(--surface-subtle)]', added && 'opacity-50 cursor-not-allowed')}>
                <input type="checkbox" disabled={added} checked={checked} onChange={() => toggle(p.sku)} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium">{p.sku} · {p.name}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                    {destType === 'amazon_fba' ? `MSKU: ${p.channelSku || '—'} · ASIN: ${p.asin || '—'}` : `平台SKU: ${p.channelSku || '—'}`}
                  </div>
                </div>
                {added && <span className="text-[11px] text-[var(--muted)]">已添加</span>}
              </label>
            );
          })}
        </div>
        <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-3">
          <span className="text-[12px] text-[var(--muted)]">已添加商品不会重复加入</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="h-8 rounded-lg border border-[var(--border)] px-3 text-[12px]">取消</button>
            <button type="button" disabled={!pending.size} onClick={() => { onConfirm([...pending]); setPending(new Set()); setQuery(''); }} className="h-8 rounded-lg bg-[var(--primary)] px-4 text-[12px] font-semibold text-white disabled:opacity-40">添加 {pending.size || ''} 个</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── 主表单 ───────────────────────────────────────────────────────────────────

function sourceOutboundOrders(snapshot: OmsSnapshot | undefined, source: SourceDocument | undefined) {
  if (!source || !snapshot) return [];
  if (source.document.type === 'inbound_order') {
    return snapshot.outboundOrdersV2?.filter(order => order.inboundOrderId === source.document.id ||
      order.dispatchBatches?.some(batch => batch.inboundOrderId === source.document.id)) ?? [];
  }
  if (source.document.type !== 'transfer_order') return [];
  const transfer = snapshot.transferOrders?.find(order => order.id === source.document.id);
  if (!transfer) return [];
  const plans = snapshot.outboundPlans?.filter(plan => source.parentPlan?.outboundPlanIds.includes(plan.id));
  const ids = transfer.outboundOrderId ? [transfer.outboundOrderId] : plans?.flatMap(plan => plan.outboundOrderIds);
  return snapshot.outboundOrdersV2?.filter(order => ids?.includes(order.id)) ?? [];
}

function sourceInboundNumbers(snapshot: OmsSnapshot | undefined, outbounds: ReturnType<typeof sourceOutboundOrders>) {
  const ids = new Set(outbounds.flatMap(order => [order.inboundOrderId, ...(order.dispatchBatches ?? []).map(batch => batch.inboundOrderId)]));
  return snapshot?.inboundOrders?.filter(order => ids.has(order.id)).map(order => order.number).join('、');
}

type SourcePickerRow = {
  outboundNumber?: string;
  inboundNumber?: string;
  upstreamTransferNumber?: string;
  primaryNumber?: string;
  source: SourceDocument;
  label: string;
  shipFrom: string;
  shipFromWarehouse?: string;
  shipTo: string;
  shipToWarehouse?: string;
  available: { id: string; sku: string; quantity: number }[];
};

function SourceDocumentPicker({ rows, selected, onClose, onConfirm }: {
  rows: SourcePickerRow[];
  selected: SourceDocument[];
  onClose: () => void;
  onConfirm: (documents: SourceDocument[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<string[]>([]);
  const shipFromLabel = (row: SourcePickerRow) => [row.shipFromWarehouse, row.shipFrom].filter(Boolean).join(' · ');
  const [shipFromFilter, setShipFromFilter] = useState(() => {
    const linked = rows.find(row => row.source.document.id === selected[0]?.document.id);
    const hasOtherCompatibleOrigins = linked && rows.some(row => shipFromLabel(row) !== shipFromLabel(linked) &&
      row.source.document.type === 'transfer_order' && !sourceDocumentConflict(linked.source, row.source));
    return linked && !hasOtherCompatibleOrigins ? shipFromLabel(linked) : '';
  });
  const shipFromOptions = [...new Set(rows.map(shipFromLabel))];
  const term = query.trim().toLowerCase();
  const visibleRows = rows.filter(row =>
    (!shipFromFilter || shipFromLabel(row) === shipFromFilter) &&
    [row.primaryNumber, row.source.document.number, row.outboundNumber, row.inboundNumber, row.upstreamTransferNumber, row.shipFromWarehouse, row.shipFrom, row.shipToWarehouse, row.shipTo, ...row.available.map(line => line.sku)].join(' ').toLowerCase().includes(term));
  const pending = rows.filter(row => checked.includes(row.source.document.id)).map(row => row.source);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div role="dialog" aria-modal="true" aria-labelledby="source-picker-title"
        onKeyDown={event => { if (event.key === 'Escape') onClose(); }}
        className="flex max-h-[85vh] w-full max-w-[1120px] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] px-5 py-4">
          <h2 id="source-picker-title" className="text-base font-semibold">选择来源单据</h2>
          <button type="button" aria-label="关闭选单" onClick={onClose}><X className="size-4" /></button>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-5 py-3">
          <Search className="size-4 shrink-0 text-[var(--muted)]" />
          <input autoFocus value={query} onChange={event => setQuery(event.target.value)} aria-label="搜索来源单据"
            placeholder="搜索单号、城市、地址或 SKU" className={cn(input, 'max-w-md')} />
          <select className={cn(input, 'max-w-md')} aria-label="发货地筛选" value={shipFromFilter}
            onChange={event => setShipFromFilter(event.target.value)}>
            <option value="">全部发货地</option>
            {shipFromOptions.map(option => <option key={option} value={option}>{option}</option>)}
          </select>
        </div>
        <div className="min-h-0 overflow-auto border-y border-[var(--border-subtle)]">
          <table className="w-full min-w-[880px] text-left text-[13px]">
            <thead className="sticky top-0 bg-[var(--surface-subtle)] text-xs text-[var(--muted)]">
              <tr>{['选择', '单据', '发货地', '收货地', '预计发货 / 到仓', '可安排数量'].map(column => <th key={column} scope="col" className="px-4 py-3 font-medium">{column}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {visibleRows.map(row => {
                const id = row.source.document.id;
                const displayNumber = row.primaryNumber ?? row.source.document.number;
                const added = selected.some(item => item.document.id === id);
                const active = checked.includes(id);
                const conflict = !added && !active ? [...selected, ...pending]
                  .map(item => sourceDocumentConflict(item, row.source)).find(Boolean) : undefined;
                const quantity = row.available.reduce((sum, line) => sum + line.quantity, 0);
                return <tr key={id} className={cn((added || active) && 'bg-[var(--primary-soft)]')}>
                  <td className="px-4 py-3 align-top">
                    <input type="checkbox" aria-label={'选择 ' + displayNumber} checked={added || active}
                      disabled={added || quantity === 0 || !!conflict}
                      onChange={event => setChecked(ids => event.target.checked ? [...ids, id] : ids.filter(value => value !== id))} />
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="whitespace-nowrap font-medium">{displayNumber}</div>
                    <div className="mt-0.5 text-xs text-[var(--muted)]">{row.label}{added ? ' · 已关联' : ''}</div>
                    {row.outboundNumber && <div className="mt-0.5 text-xs text-[var(--muted)]">原出库单 · {row.outboundNumber}</div>}
                    {row.inboundNumber && <div className="mt-0.5 text-xs font-medium">已建入库单 · {row.inboundNumber}</div>}
                    {!row.primaryNumber && row.upstreamTransferNumber && <div className="mt-0.5 text-xs text-[var(--muted)]">来源调拨单 · {row.upstreamTransferNumber}</div>}
                    {conflict && <div className="mt-1 max-w-52 text-xs text-[var(--danger)]">{conflict}</div>}
                  </td>
                  <td className="max-w-56 px-4 py-3 align-top">
                    {row.shipFromWarehouse && <div className="mb-0.5 font-medium">{row.shipFromWarehouse}</div>}
                    <div className={cn(row.shipFromWarehouse && 'text-xs text-[var(--muted)]')}>{row.shipFrom}</div>
                  </td>
                  <td className="max-w-56 px-4 py-3 align-top">
                    {row.shipToWarehouse && <div className="mb-0.5 font-medium">{row.shipToWarehouse}</div>}
                    <div className={cn(row.shipToWarehouse && 'text-xs text-[var(--muted)]')}>{row.shipTo}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 align-top tabular-nums">
                    <div>{row.source.plannedShipDate ?? '—'}</div>
                    <div className="mt-0.5 text-[var(--muted)]">{row.source.plannedArrivalDate ?? '—'}</div>
                  </td>
                  <td className="px-4 py-3 align-top tabular-nums">
                    <div className="font-medium">{quantity} 件</div>
                    {row.available.map(line => <div key={line.id} className="whitespace-nowrap text-xs text-[var(--muted)]">{line.sku} · {line.quantity} 件</div>)}
                  </td>
                </tr>;
              })}
              {!visibleRows.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-[var(--muted)]">没有符合条件的单据</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <span className="text-xs text-[var(--muted)]">本次选中 {pending.length} 张</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[var(--border)] px-4 text-sm">取消</button>
            <button type="button" disabled={!pending.length} onClick={() => onConfirm(pending)} className="h-9 rounded-lg bg-[var(--primary)] px-4 text-sm font-medium text-white disabled:opacity-40">确认关联</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function InboundPlanCreate() {
  const { merchantScope } = useShellState();
  const { executeReplenishment, snapshots } = useOms();

  const skusParam = useSearchParams().get('skus');
  const router = useRouter();

  // 目标/来源仓库选项
  const destOptions = useMemo(() => makeDestOptions(), []);
  const sourceWarehouses = useMemo(() => warehouses.filter(w => w.active).map(w => ({ id: w.id, name: `${w.code} · ${w.name}`, address: w.address, city: w.city, country: w.country, type: 'own_warehouse' as ReplenishmentSourceType })), []);
  const allSourceOptions: SourceOption[] = useMemo(() => [...sourceWarehouses, ...externalSources], [sourceWarehouses]);

  // 表单状态
  const [number] = useState(() => {
    const d = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
    return `IP-${d}-${suffix}`;
  });
  const [inboundReason, setInboundReason] = useState<InboundReason | ''>('');
  const [selectedDocuments, setSelectedDocuments] = useState<SourceDocument[]>([]);
  const [origin, setOrigin] = useState<InboundPlanOrigin>('standalone');
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [merchantChoice, setMerchantChoice] = useState('');
  const merchantId = merchantScope === 'all'
    ? merchantChoice || snapshots.find(item => item.purchaseOrders?.length || item.transferOrders?.length || item.inboundOrders?.length)?.merchantId || snapshots[0]?.merchantId
    : merchantScope;
  const [manualDraft, setManualDraft] = useState<{
    lines: ReplenishmentLine[];
    destinationId: string;
    reason: InboundReason | '';
    shipFrom: typeof customShipFrom;
    editingShipFrom: boolean;
    plannedShip?: string;
    arrival?: string;
  }>();
  const [reference, setReference] = useState('');
  const [destWarehouseId, setDestWarehouseId] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [arrival, setArrival] = useState<string>();
  const [plannedShip, setPlannedShip] = useState<string>();
  const [note, setNote] = useState('');
  // FBA 分仓方式
  const [shipmentMode, setShipmentMode] = useState<'box_first' | 'placement_first'>('box_first');
  // WFS 退货地址
  const [returnAddr, setReturnAddr] = useState({ name: '', address1: '', city: '', state: '', zip: '', country: 'US' });
  // 供应商/Retailer 自定义发货地址
  const [customShipFrom, setCustomShipFrom] = useState({ name: '', phone: '', address1: '', city: '', country: '' });
  const [editingShipFrom, setEditingShipFrom] = useState(false);

  // 商品明细
  const [lines, setLines] = useState<ReplenishmentLine[]>(() => {
    if (!skusParam) return [];
    return skusParam.split(',').flatMap(item => {
      const [rawSku, qtyStr] = item.split(':');
      const sku = rawSku?.trim(); const qty = parseInt(qtyStr) || 1;
      const p = products.find(x => x.sku === sku);
      if (!p) return [];
      return [{ id: `new:${p.sku}`, sku: p.sku, omsVariantId: p.variantId, channelSku: p.channelSku, asin: p.asin, fnsku: p.fnsku, sourceSku: p.sku, quantity: qty, unit: '件' as const, cartonQuantity: 0 }] satisfies ReplenishmentLine[];
    });
  });
  const [selectedRows, setSelectedRows] = useState<Set<string>>(new Set());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mappingLineId, setMappingLineId] = useState<string | null>(null);

  // 批量操作
  const [bulkQty, setBulkQty] = useState('');
  const [bulkUnit, setBulkUnit] = useState('');
  const [bulkCarton, setBulkCarton] = useState('');
  const [bulkLot, setBulkLot] = useState('');
  const [bulkExpiry, setBulkExpiry] = useState('');
  const [bulkGtin, setBulkGtin] = useState('');
  const [bulkArrival, setBulkArrival] = useState('');

  const [error, setError] = useState('');
  const [selectionNotice, setSelectionNotice] = useState('');
  const [success, setSuccess] = useState(false);

  function destinationFor(doc: SourceDocument) {
    const destinationKey = doc.destinationId?.replace('platform-amazon-fba-', 'plt-amz-')
      .replace('platform-tiktok-', 'plt-tiktok-').replace('platform-walmart-', 'plt-walmart-');
    return destOptions.find(item => item.id === destinationKey || item.name.startsWith(destinationKey + ' · ')) ??
      destOptions.find(item => item.connectionId && item.connectionId === doc.parentPlan?.connectionId && item.site === doc.parentPlan?.site);
  }

  const firstDocument = selectedDocuments[0];
  const linkedDestination = selectedDocuments.map(destinationFor).find(Boolean);
  const selectedDest = linkedDestination ?? destOptions.find(item => item.id === destWarehouseId);
  const destType = selectedDest?.destinationType ?? 'oms_warehouse';
  const isFba = destType === 'amazon_fba';
  const isWfs = destType === 'walmart_fc';
  const isFbt = destType === 'tiktok_fulfillment';
  const isPlatform = isFba || isWfs || isFbt;

  const linkedSource = selectedDocuments.find(item => item.shipFromId);
  const linkedSourceId = linkedSource?.shipFromId;
  const linkedWarehouseIds = !isPlatform && (inboundReason === 'transfer' || inboundReason === 'warehouse_relocation')
    ? [...new Set(selectedDocuments.flatMap(doc => doc.shipFromId ? [doc.shipFromId] : []))] : [];
  const multipleShipFrom = linkedWarehouseIds.length > 1;
  const existingFixedInbound = !isPlatform && selectedDocuments.length > 0 && selectedDocuments.every(doc => doc.document.type === 'inbound_order');
  const returnSource = firstDocument ? firstDocument.document.type === 'return' : inboundReason === 'return';
  const warehouseOnly = firstDocument?.document.type === 'transfer_order' ||
    (!firstDocument && (inboundReason === 'transfer' || inboundReason === 'warehouse_relocation'));
  const supplierOnly = selectedDocuments.some(doc => doc.document.type === 'purchase_order') || (!firstDocument && inboundReason === 'purchase_receipt');
  const availableSources = warehouseOnly ? sourceWarehouses :
    supplierOnly ? externalSources.filter(item => item.type === 'supplier') : allSourceOptions;
  const sourceOption = (linkedSourceId ? allSourceOptions : availableSources)
    .find(item => item.id === (linkedSourceId ?? sourceId));
  const requiresShipFromSelection = !existingFixedInbound && !returnSource && !linkedSourceId;
  const isExternalSource = !existingFixedInbound && !warehouseOnly &&
    (returnSource || supplierOnly || !!(linkedSourceId && !sourceOption) || sourceOption?.type === 'supplier' || sourceOption?.type === 'retailer');
  const sourceName = returnSource ? '退货寄件方' : sourceOption?.name ?? linkedSourceId;
  const masterAddress = !returnSource && sourceOption ?
    { name: sourceOption.name, address1: sourceOption.address, city: sourceOption.city, country: sourceOption.country } : undefined;
  const defaultAddress = warehouseOnly || !isExternalSource ? masterAddress :
    (linkedSource?.parentPlan?.sourceAddress ?? masterAddress);
  const sourceAddress = existingFixedInbound || multipleShipFrom ? undefined : isExternalSource && customShipFrom.address1.trim()
    ? { ...customShipFrom, name: customShipFrom.name.trim() || defaultAddress?.name || sourceName || '' }
    : defaultAddress;

  const snapshot = snapshots.find(s => s.merchantId === merchantId);
  const sourceDocuments = origin === 'linked' && snapshot && inboundReason && selectedDest
    ? planSourceDocuments(snapshot).filter(doc => sourceMatchesInboundReason(doc, inboundReason) && destinationFor(doc)?.id === selectedDest.id)
    : [];
  const sourceLabels = { purchase_order: '采购单', transfer_order: '调拨单', return: '售后退货单', inbound_order: '已有入库单', replenishment: '补货计划', manual: '手工单' };
  const pickerRows: SourcePickerRow[] = sourcePickerOpen && snapshot ? sourceDocuments.map(source => {
    const outbounds = sourceOutboundOrders(snapshot, source);
    const shipFromId = source.shipFromId ?? outbounds[0]?.sourceWarehouseId;
    const party = allSourceOptions.find(item => item.id === shipFromId);
    const address = source.parentPlan?.sourceAddress;
    const target = destinationFor(source);
    const shipFromWarehouse = warehouses.find(item => item.id === shipFromId || item.code === shipFromId);
    const targetWarehouse = warehouses.find(item => item.id === target?.warehouseId);
    const upstreamTransferNumber = source.document.type === 'inbound_order' ? snapshot.transferOrders?.filter(transfer =>
      outbounds.some(outbound => outbound.id === transfer.outboundOrderId)
    ).map(transfer => transfer.number).join('、') : undefined;
    const primaryNumber = inboundReason === 'purchase_receipt' ? source.purchaseOrderNumbers?.join('、')
      : (inboundReason === 'transfer' || inboundReason === 'warehouse_relocation') ? upstreamTransferNumber : undefined;
    return {
      source,
      label: primaryNumber ? (inboundReason === 'purchase_receipt' ? '采购单 · 沿用已有入库单' : '调拨单 · 沿用已有入库单') : source.document.type === 'inbound_order' && outbounds.length ? '已有入库单（沿用）' : sourceLabels[source.document.type],
      primaryNumber,
      outboundNumber: outbounds.map(order => order.number).join('、'),
      inboundNumber: primaryNumber ? source.document.number : source.document.type === 'transfer_order' ? sourceInboundNumbers(snapshot, outbounds) : undefined,
      upstreamTransferNumber,
      shipFromWarehouse: shipFromWarehouse?.name,
      shipToWarehouse: targetWarehouse?.name,
      shipFrom: [address?.city ?? shipFromWarehouse?.city ?? party?.city, address?.address1 ?? shipFromWarehouse?.address ?? party?.address].filter(Boolean).join(' · ') ||
        (source.document.type === 'return' ? '寄件地址待补充' : '发货地址未提供'),
      shipTo: [targetWarehouse?.city, target?.address].filter(Boolean).join(' · ') || '收货地址未提供',
      available: source.lines.map(line => ({ id: line.id, sku: line.sku, quantity: sourceAvailable(snapshot, source, line) })),
    };
  }) : [];
  const sourceShipDates = [...new Set(selectedDocuments.flatMap(doc => doc.plannedShipDate ? [doc.plannedShipDate] : []))];
  const sourceArrivalDates = [...new Set(selectedDocuments.flatMap(doc => doc.plannedArrivalDate ? [doc.plannedArrivalDate] : []))];
  const effectiveShipDate = plannedShip ?? (sourceShipDates.length === 1 ? sourceShipDates[0] : '');
  const effectiveArrivalDate = arrival ?? (sourceArrivalDates.length === 1 ? sourceArrivalDates[0] : '');

  function addDocuments(documents: SourceDocument[]) {
    if (!snapshot || !documents.length || documents.some(doc => !sourceDocuments.some(item => item.document.id === doc.document.id))) return;
    setError('');
    const combined = [...selectedDocuments];
    for (const doc of documents) {
      for (const selected of combined) {
        const conflict = sourceDocumentConflict(selected, doc);
        if (conflict) { setError(conflict); return; }
      }
      combined.push(doc);
    }
    const imported = documents.flatMap(doc => doc.lines.flatMap(line => {
      const quantity = sourceAvailable(snapshot, doc, line);
      if (!quantity) return [];
      const catalogItem = products.find(item => item.sku === line.sku);
      return [{
        ...line, id: JSON.stringify([doc.document.type, doc.document.id, line.id]),
        omsVariantId: line.omsVariantId || catalogItem?.variantId || '',
        channelSku: line.channelSku || catalogItem?.channelSku,
        quantity, source: { type: doc.document.type, documentId: doc.document.id, lineId: line.id },
      }];
    }));
    if (!imported.length) { setError('该单据没有可安排的商品'); return; }
    if (!selectedDocuments.length) {
      setManualDraft({ lines, destinationId: destWarehouseId, reason: inboundReason, shipFrom: customShipFrom, editingShipFrom, plannedShip, arrival });
      setPlannedShip(undefined);
      setArrival(undefined);
      const [doc] = documents;

      setCustomShipFrom({ name: '', phone: '', address1: '', city: '', country: '' });
      setEditingShipFrom(doc.document.type === 'return' || !!(doc.shipFromId && !allSourceOptions.some(item => item.id === doc.shipFromId)));
    }
    setSelectedDocuments(combined);
    setSelectedRows(new Set());
    setLines(previous => [...(selectedDocuments.length ? previous : []), ...imported]);
    setSourcePickerOpen(false);
  }
  const selectedSkus = new Set(lines.map(l => l.sku));
  const totalQty = lines.reduce((s, l) => s + l.quantity, 0);
  function updateDocuments(remaining: SourceDocument[]) {
    setSelectedDocuments(remaining);
    setSelectedRows(new Set());
    setError('');
    if (remaining.length || !manualDraft) {
      setLines(previous => previous.filter(line => line.source && remaining.some(item => item.document.id === line.source?.documentId)));
      return;
    }
    setLines(manualDraft.lines);
    setDestWarehouseId(manualDraft.destinationId);
    setInboundReason(manualDraft.reason);
    setCustomShipFrom(manualDraft.shipFrom);
    setEditingShipFrom(manualDraft.editingShipFrom);
    setPlannedShip(manualDraft.plannedShip);
    setArrival(manualDraft.arrival);
    setManualDraft(undefined);
  }

  function reconcileSources(matches: (document: SourceDocument) => boolean) {
    const remaining = selectedDocuments.filter(matches);
    const removed = selectedDocuments.filter(doc => !remaining.includes(doc));
    if (removed.length) updateDocuments(remaining);
    setSelectionNotice(removed.length ? '已移除与新条件不匹配的单据及明细：' + removed.map(doc => doc.document.number).join('、') : '');
    setError('');
    return remaining;
  }

  // 改点2：提交成功后跳详情
  useEffect(() => {
    if (!success) return;
    const snap = snapshots.find(s => s.merchantId === merchantId);
    if (!snap) return;
    // 按 createdAt 降序取最新那条，避免相同编号的历史计划干扰跳转
    const matches = (snap.inboundPlansV2 ?? []).filter(p => p.number === number);
    const created = matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (created) router.push('/dashboard/inbound-plans/' + encodeURIComponent(created.id));
  }, [success, snapshots, merchantId, number, router]);

  const updateLine = (id: string, patch: Partial<ReplenishmentLine>) =>
    setLines(prev => prev.map(l => l.id === id ? { ...l, ...patch } : l));

  const applyBulk = (patch: Partial<ReplenishmentLine>) =>
    setLines(prev => prev.map(l => selectedRows.has(l.id) ? { ...l, ...patch } : l));

  const addProducts = (skus: string[]) => {
    const additions = skus.map(sku => products.find(p => p.sku === sku)).filter(Boolean).map(p => ({
      id: `new:${p!.sku}`, sku: p!.sku, omsVariantId: p!.variantId, channelSku: p!.channelSku, destinationSku: p!.channelSku,
      msku: p!.channelSku || undefined, asin: p!.asin || undefined, fnsku: p!.fnsku || undefined, sourceSku: p!.sku,
      quantity: 1, unit: '件', cartonQuantity: 0, prepOwnership: isFba ? 'seller' as const : undefined, labelOwnership: isFba ? 'seller' as const : undefined,
    } satisfies ReplenishmentLine));
    setLines(prev => [...prev, ...additions.filter(l => !prev.some(x => x.sku === l.sku))]);
    setPickerOpen(false);
  };

  const submit = async (asDraft: boolean) => {
    setError('');
    if (!merchantId) return setError('请选择具体商户');
    if (!inboundReason) return setError('请选择入库类型');
    if (origin === 'linked' && !selectedDocuments.length) return setError('请关联至少一张来源单据');
    if (!selectedDest) return setError('请选择收货目标');
    if (requiresShipFromSelection && !sourceOption) return setError(warehouseOnly ? '请选择发货仓库' : supplierOnly ? '请选择供应商' : '请选择发货方');
    if (warehouseOnly && !sourceOption) return setError('来源单据的发货仓不可用');
    if (!existingFixedInbound && !multipleShipFrom && (!sourceAddress?.address1.trim() || !sourceAddress.country.trim())) return setError('请补齐发货地址和国家或地区');
    if (!lines.length) return setError('请至少添加一条商品明细');
    if (sourceShipDates.length > 1 && !effectiveShipDate) return setError('来源单据的预计发货日期不同，请填写本次计划发货日期');
    if (sourceArrivalDates.length > 1 && !effectiveArrivalDate) return setError('来源单据的预计到仓日期不同，请填写本次预计到仓日期');
    if (effectiveShipDate && effectiveArrivalDate && effectiveArrivalDate < effectiveShipDate) return setError('预计到仓日期不能早于计划发货日期');
    if (lines.some(l => l.quantity < 1)) return setError('商品数量必须 ≥ 1');
    if (isPlatform && lines.some(l => !(l.channelSku ?? l.msku ?? l.fbtGoodsId)?.trim())) return setError(`平台目标必须先维护 ${isFba ? 'MSKU' : isWfs ? 'Seller SKU' : 'FBT Goods ID'}`);
    if (isWfs && lines.some(l => !l.gtin?.trim())) return setError('Walmart WFS 目标每行必须填写 GTIN');
    if (isWfs && (!returnAddr.address1.trim() || !returnAddr.city.trim())) return setError('Walmart WFS 目标必须填写退货地址');

    const targetAddress = selectedDest.warehouseId
      ? { name: selectedDest.name, address1: selectedDest.address, city: '', country: selectedDest.country }
      : { name: selectedDest.name, address1: '', city: '', country: selectedDest.country, pendingExternalConfirmation: true };

    const plan: Omit<InboundPlan, keyof import('./types').Entity | 'status' | 'createdAt'> = {
      number, inboundReason, origin, sourceType: returnSource ? 'retailer' : sourceOption?.type ?? (isExternalSource ? 'supplier' : 'own_warehouse'),
      sourceLabel: multipleShipFrom ? '多仓发货' : sourceAddress?.name || (existingFixedInbound ? '已有入库单' : sourceName),
      sourcePartyId: multipleShipFrom ? undefined : linkedSourceId ?? (returnSource || existingFixedInbound ? undefined : sourceOption?.id),
      sourceAddressId: multipleShipFrom || (isExternalSource && customShipFrom.address1.trim()) ? undefined : sourceOption?.id,
      sourceWarehouseId: multipleShipFrom || isExternalSource || existingFixedInbound ? undefined : sourceOption?.id,
      sourceWarehouseIds: multipleShipFrom ? linkedWarehouseIds : undefined,
      sourceAddress, destinationAddress: targetAddress,
      destinationType: destType, connectionId: selectedDest.connectionId, site: selectedDest.site,
      destinationWarehouseId: selectedDest.warehouseId,
      sourceDoc: firstDocument?.document,
      sourceDocuments: selectedDocuments.map(item => item.document),
      sourceReference: reference.trim() || undefined,
      note: note.trim() || undefined,
      returnAddress: isWfs ? { name: returnAddr.name, address1: returnAddr.address1, city: returnAddr.city, state: returnAddr.state, zip: returnAddr.zip, country: returnAddr.country } : undefined,
      shipmentMode: isFba ? shipmentMode : undefined,
      plannedShipDate: effectiveShipDate || undefined,
      plannedArrivalDate: effectiveArrivalDate || undefined,
      lines, allocationIds: [], inboundOrderIds: [], outboundPlanIds: [],
    };

    try {
      await executeReplenishment(merchantId, { type: 'inbound_create', plan, submit: !asDraft });
      setSuccess(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '创建失败');
    }
  };

  if (success) {
    return (
      <div className="mx-auto max-w-[720px] pt-8" role="status">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center shadow-[var(--shadow-soft)]">
          <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
          <h2 className="mt-4 text-xl font-semibold">入库计划已创建</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">正在跳转到计划详情…</p>
        </div>
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-[1360px] space-y-5 pb-12 pt-5 lg:pt-6">
      <Link href="/dashboard/inbound-plans" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--muted)] hover:text-[var(--foreground)]">
        <ArrowLeft className="size-3.5" />返回入库计划
      </Link>
      <header className="space-y-1.5">
        <h1 className="text-[22px] font-semibold tracking-tight">新建入库计划</h1>
        <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          <span className="text-[var(--muted)]">入库计划编号</span>
          <span className="font-medium tabular-nums">{number}</span>
        </div>
      </header>
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700">{error}</div>}

      <div className="space-y-5">
        <Section title="计划信息">
          {selectionNotice && <p role="status" className="mb-3 rounded-lg bg-[var(--surface-subtle)] px-3 py-2 text-[13px] text-[var(--muted)]">{selectionNotice}</p>}
          <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="入库类型" required>
              <select className={input} value={inboundReason} onChange={event => {
                const next = event.target.value as InboundReason | '';
                const remaining = reconcileSources(doc => !!next && sourceMatchesInboundReason(doc, next));
                setInboundReason(next);
                if (!remaining.length) {
                  setSourceId('');
                  setCustomShipFrom({ name: '', phone: '', address1: '', city: '', country: '' });
                  setEditingShipFrom(false);
                }
              }}>
                  <option value="">选择入库类型</option>
                  {inboundPlanTypes.map(value =>
                    <option key={value} value={value}>{inboundReasonLabels[value]}</option>)}
              </select>
            </Field>
            <Field label="计划来源" required>
              <select className={input} value={origin} onChange={event => {
                const next = event.target.value as InboundPlanOrigin;
                if (next === 'standalone' && selectedDocuments.length) updateDocuments([]);
                setOrigin(next);
                setError('');
              }}>
                <option value="standalone">无来源单据</option>
                <option value="linked">关联已有单据</option>
              </select>
            </Field>
            <Field label="外部参考号"><input className={input} value={reference} onChange={e => setReference(e.target.value)} /></Field>
          </div>

          <div className="mt-4 grid gap-x-4 gap-y-3 sm:grid-cols-2">
            <Field label="收货目标" required hint={selectedDest ? (isPlatform ? "实际收货仓由平台分配。" : selectedDest.address) : undefined}>
              <select className={input} value={selectedDest?.id ?? ''} onChange={event => {
                const next = event.target.value;
                reconcileSources(doc => destinationFor(doc)?.id === next);
                setDestWarehouseId(next);
              }}>
                <option value="">选择仓库或平台站点</option>
                <optgroup label="仓库">
                  {destOptions.filter(d => d.destinationType === 'oms_warehouse').map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </optgroup>
                <optgroup label="Amazon FBA">
                  {destOptions.filter(d => d.destinationType === 'amazon_fba').map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </optgroup>
                <optgroup label="TikTok FBT">
                  {destOptions.filter(d => d.destinationType === 'tiktok_fulfillment').map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </optgroup>
                <optgroup label="Walmart WFS">
                  {destOptions.filter(d => d.destinationType === 'walmart_fc').map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </optgroup>
              </select>
            </Field>
            {(origin === 'standalone' || selectedDocuments.length > 0) && (
              <div className="min-w-0">
                <Field label={warehouseOnly ? '发货仓库' : supplierOnly ? '供应商' : '发货方'} required={requiresShipFromSelection} hint={!isExternalSource ? sourceAddress?.address1 : undefined}>
                  {multipleShipFrom ? <ul className="space-y-1 py-1 text-[13px]">{linkedWarehouseIds.map(id => {
                    const warehouse = warehouses.find(item => item.id === id);
                    return <li key={id}>{warehouse?.name ?? id}<span className="block text-xs text-[var(--muted)]">{warehouse?.address}</span></li>;
                  })}</ul> : existingFixedInbound ? <p className="py-2 text-[13px]">沿用原入库单</p> :
                    !requiresShipFromSelection ? <p className="py-2 text-[13px] font-medium">{sourceName}</p> :
                    <select className={input} value={sourceId} disabled={!inboundReason} onChange={event => {
                      setSourceId(event.target.value);
                      setCustomShipFrom({ name: '', phone: '', address1: '', city: '', country: '' });
                      setEditingShipFrom(false);
                    }}>
                      <option value="">{warehouseOnly ? '选择发货仓库' : supplierOnly ? '选择供应商' : '选择仓库或发货方'}</option>
                      {availableSources.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>}
                </Field>
                {isExternalSource && (!requiresShipFromSelection || sourceOption) && (
                  <div className="mt-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-[12px] font-medium text-[var(--muted)]">实际发货地址</span>
                      {defaultAddress && <button type="button" onClick={() => {
                        if (!editingShipFrom && !customShipFrom.address1) {
                          setCustomShipFrom({ name: defaultAddress.name, phone: '', address1: defaultAddress.address1, city: defaultAddress.city, country: defaultAddress.country });
                        }
                        setEditingShipFrom(value => !value);
                      }} className="text-[12px] text-[var(--primary)] hover:underline">
                        {editingShipFrom ? '收起' : '修改地址'}
                      </button>}
                    </div>
                    {!editingShipFrom && defaultAddress ? (
                      <div className="mt-1 break-words text-[12px] leading-relaxed text-[var(--muted)]">
                        {sourceAddress?.address1} · {sourceAddress?.country}
                      </div>
                    ) : (
                      <div className="mt-2 grid gap-2 rounded-lg border border-[var(--border)] p-3 sm:grid-cols-2">
                        <Field label={returnSource ? "寄件人" : "发货方名称"}>
                          <input className={input} value={customShipFrom.name} onChange={e => setCustomShipFrom(a => ({ ...a, name: e.target.value }))} placeholder={sourceName} />
                        </Field>
                        <Field label="联系电话">
                          <input className={input} value={customShipFrom.phone} onChange={e => setCustomShipFrom(a => ({ ...a, phone: e.target.value }))} placeholder="+86 138..." />
                        </Field>
                        <Field label="街道地址" required>
                          <input className={input} value={customShipFrom.address1} onChange={e => setCustomShipFrom(a => ({ ...a, address1: e.target.value }))} placeholder={defaultAddress?.address1} />
                        </Field>
                        <Field label="城市">
                          <input className={input} value={customShipFrom.city} onChange={e => setCustomShipFrom(a => ({ ...a, city: e.target.value }))} placeholder={defaultAddress?.city} />
                        </Field>
                        <Field label="国家/地区">
                          <select className={input} value={customShipFrom.country} onChange={e => setCustomShipFrom(a => ({ ...a, country: e.target.value }))}>
                            <option value="">选择国家或地区</option>
                            <option value="CN">中国 (CN)</option>
                            <option value="US">美国 (US)</option>
                            <option value="GB">英国 (GB)</option>
                            <option value="JP">日本 (JP)</option>
                          </select>
                        </Field>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {(origin === 'linked' || isFba) && (
          <div className="mt-4 grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {origin === 'linked' && merchantScope === 'all' && snapshots.length > 1 && (
                <div>
                  <Field label="单据所属商家" required>
                    <select className={input} value={merchantId ?? ''} onChange={event => {
                      if (selectedDocuments.length) updateDocuments([]);
                      setMerchantChoice(event.target.value);
                    }}>
                      {snapshots.map(item => <option key={item.merchantId} value={item.merchantId}>{merchants.find(merchant => merchant.id === item.merchantId)?.name ?? item.merchantId}</option>)}
                    </select>
                  </Field>
                </div>
              )}
            {origin === 'linked' && (
              <div className="min-w-0">
                <Field label="来源单据" required hint={selectedDest && inboundReason && !sourceDocuments.length ? '该收货目标下暂无匹配单据。' : undefined}>
                  <button type="button" className={cn(input, 'text-left font-medium hover:bg-[var(--surface-subtle)] disabled:opacity-50')}
                    disabled={!sourceDocuments.length} onClick={() => setSourcePickerOpen(true)}>
                    {!inboundReason ? '请先选择入库类型' : !selectedDest ? '请先选择收货目标' : selectedDocuments.length ? '继续关联单据' : '选择单据'}
                  </button>
                </Field>
                {selectedDocuments.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {selectedDocuments.map(({ document }) => (
                      <button key={document.id} type="button" aria-label={'移除 ' + document.number}
                        onClick={() => updateDocuments(selectedDocuments.filter(item => item.document.id !== document.id))}
                        className="rounded border border-[var(--border)] px-2 py-1 text-xs">
                        {document.number} ×
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {isFba && (
              <Field label="FBA 分仓方式" required
                hint={shipmentMode === 'box_first' ? '提交箱明细后获取分仓方案。' : '确认分仓货件后逐票装箱，适用于 LTL。'}>
                <select className={input} value={shipmentMode} onChange={e => setShipmentMode(e.target.value as typeof shipmentMode)}>
                  <option value="box_first">先装箱再分仓</option>
                  <option value="placement_first">先分仓再装箱</option>
                </select>
              </Field>
            )}
          </div>
          )}

          <div className="mt-4 grid gap-4 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
            <Field label="计划发货日期" hint={sourceShipDates.length > 1 ? "来源单据日期不同，请确认本次日期。" : undefined}>
              <input type="date" className={input} value={effectiveShipDate} onChange={e => setPlannedShip(e.target.value)} />
            </Field>
            <Field label="预计到仓日期" required={isWfs} hint={sourceArrivalDates.length > 1 ? "来源单据日期不同，请确认本次日期。" : undefined}>
              <input type="date" className={input} value={effectiveArrivalDate} onChange={e => setArrival(e.target.value)} />
            </Field>
          </div>

          {/* WFS 退货地址（必填）*/}
          {isWfs && (
            <div className="mt-4 rounded-xl border border-[var(--border)] p-4 space-y-3">
              <p className="text-[13px] font-semibold">退货地址（Walmart WFS 必填）</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="公司名称" required>
                  <input className={input} value={returnAddr.name} onChange={e => setReturnAddr(r => ({ ...r, name: e.target.value }))} placeholder="Northwind Co." />
                </Field>
                <Field label="街道地址" required>
                  <input className={input} value={returnAddr.address1} onChange={e => setReturnAddr(r => ({ ...r, address1: e.target.value }))} placeholder="1234 Return Ave" />
                </Field>
                <Field label="城市" required>
                  <input className={input} value={returnAddr.city} onChange={e => setReturnAddr(r => ({ ...r, city: e.target.value }))} placeholder="Los Angeles" />
                </Field>
                <Field label="州">
                  <input className={input} value={returnAddr.state} onChange={e => setReturnAddr(r => ({ ...r, state: e.target.value }))} placeholder="CA" />
                </Field>
                <Field label="邮编">
                  <input className={input} value={returnAddr.zip} onChange={e => setReturnAddr(r => ({ ...r, zip: e.target.value }))} placeholder="90001" />
                </Field>
              </div>
            </div>
          )}

        </Section>

        {/* ── 商品明细 ── */}
        <Section title="商品明细" hint={isFba ? 'FBA：MSKU、预处理/贴标责任方须在映射中维护（US站2026年后仅 Seller）' : isWfs ? 'WFS：GTIN 和每行到仓日期为必填' : isFbt ? 'FBT：须填写 FBT Goods ID，可从左侧商品搜索后选择对应商品' : ''}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--muted)]">{lines.length ? lines.length + ' 行 · ' + totalQty + ' 件' : '尚未添加商品'}</span>
            <div className="flex flex-wrap items-center gap-2">
              {origin === "standalone" && <button type="button" onClick={() => setPickerOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary)] px-3 text-[12px] font-semibold text-white hover:opacity-90">
                <Plus className="size-3.5" />添加商品
              </button>}
            </div>
          </div>
          {/* 批量操作（选中行时显示）*/}
          {selectedRows.size > 0 && (
            <div className="mb-3 rounded-lg border border-[var(--primary)] bg-[var(--primary-soft)] p-3">
              <div className="mb-2.5 flex items-center gap-2">
                <span className="text-[12px] font-semibold text-[var(--primary)]">已选 {selectedRows.size} 行 — 批量设置</span>
                <button type="button" className="ml-auto text-[11px] text-[var(--muted)]" onClick={() => setSelectedRows(new Set())}>清除</button>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                {/* 数量 — 所有类型都有 */}
                <div>
                  <div className="mb-1 text-[11px] text-[var(--muted)]">数量</div>
                  <div className="flex gap-1">
                    <input type="number" value={bulkQty} onChange={e => setBulkQty(e.target.value)} className="h-7 w-20 rounded-md border border-[var(--border)] px-2 text-[12px]" />
                    <button type="button" disabled={!bulkQty} onClick={() => { const q = Number(bulkQty); if (q > 0) { applyBulk({ quantity: q }); setBulkQty(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                  </div>
                </div>

                {/* 改点5：动态批量字段 */}
                {/* OMS/3PL/FBA：批次号 + 有效期 */}
                {(!isWfs) && (
                  <>
                    {!isPlatform && (
                      <div>
                        <div className="mb-1 text-[11px] text-[var(--muted)]">批次号</div>
                        <div className="flex gap-1">
                          <input type="text" value={bulkLot} onChange={e => setBulkLot(e.target.value)} className="h-7 w-28 rounded-md border border-[var(--border)] px-2 text-[12px]" />
                          <button type="button" disabled={!bulkLot} onClick={() => { if (bulkLot) { applyBulk({ lotNo: bulkLot }); setBulkLot(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                        </div>
                      </div>
                    )}
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">有效期</div>
                      <div className="flex gap-1">
                        <input type="date" value={bulkExpiry} onChange={e => setBulkExpiry(e.target.value)} className="h-7 rounded-md border border-[var(--border)] px-2 text-[12px]" />
                        <button type="button" disabled={!bulkExpiry} onClick={() => { if (bulkExpiry) { applyBulk({ expiryDate: bulkExpiry }); setBulkExpiry(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                      </div>
                    </div>
                  </>
                )}

                {/* 非平台：单位 + 箱数 */}
                {!isPlatform && (
                  <>
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">单位</div>
                      <div className="flex gap-1">
                        <select value={bulkUnit} onChange={e => setBulkUnit(e.target.value)} className="h-7 rounded-md border border-[var(--border)] px-1.5 text-[12px]">
                          <option value="">选择</option>
                          {['件', '箱', '套', 'KG'].map(u => <option key={u} value={u}>{u}</option>)}
                        </select>
                        <button type="button" disabled={!bulkUnit} onClick={() => { if (bulkUnit) { applyBulk({ unit: bulkUnit }); setBulkUnit(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">箱数</div>
                      <div className="flex gap-1">
                        <input type="number" min={0} value={bulkCarton} onChange={e => setBulkCarton(e.target.value)} className="h-7 w-20 rounded-md border border-[var(--border)] px-2 text-[12px]" />
                        <button type="button" disabled={bulkCarton === ''} onClick={() => { const c = Number(bulkCarton); if (c >= 0) { applyBulk({ cartonQuantity: c }); setBulkCarton(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                      </div>
                    </div>
                  </>
                )}

                {/* FBA：参考箱数 + 贴标方 + 预处理方 */}
                {isFba && (
                  <>
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">参考箱数</div>
                      <div className="flex gap-1">
                        <input type="number" min={0} value={bulkCarton} onChange={e => setBulkCarton(e.target.value)} className="h-7 w-20 rounded-md border border-[var(--border)] px-2 text-[12px]" />
                        <button type="button" disabled={bulkCarton === ''} onClick={() => { const c = Number(bulkCarton); if (c >= 0) { applyBulk({ cartonQuantity: c }); setBulkCarton(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">贴标方</div>
                      <div className="flex gap-1">
                        <select className="h-7 rounded-md border border-[var(--border)] px-1.5 text-[12px]"
                          onChange={e => { const v = e.target.value as 'seller'|'amazon'; if (v) { applyBulk({ labelOwnership: v }); e.target.value = ''; } }}>
                          <option value="">选择</option>
                          <option value="seller">Seller</option>
                          <option value="amazon">Amazon</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">预处理方</div>
                      <div className="flex gap-1">
                        <select className="h-7 rounded-md border border-[var(--border)] px-1.5 text-[12px]"
                          onChange={e => { const v = e.target.value as 'seller'|'amazon'; if (v) { applyBulk({ prepOwnership: v }); e.target.value = ''; } }}>
                          <option value="">选择</option>
                          <option value="seller">Seller</option>
                          <option value="amazon">Amazon</option>
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {/* WFS 专属：GTIN + 到仓日期 */}
                {isWfs && (
                  <>
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">GTIN（批量填写）</div>
                      <div className="flex gap-1">
                        <input type="text" value={bulkGtin} onChange={e => setBulkGtin(e.target.value)} placeholder="GTIN-14" className="h-7 w-32 rounded-md border border-[var(--border)] px-2 text-[12px]" />
                        <button type="button" disabled={!bulkGtin} onClick={() => { if (bulkGtin) { applyBulk({ gtin: bulkGtin }); setBulkGtin(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">到仓日期</div>
                      <div className="flex gap-1">
                        <input type="date" value={bulkArrival} onChange={e => setBulkArrival(e.target.value)} className="h-7 rounded-md border border-[var(--border)] px-2 text-[12px]" />
                        <button type="button" disabled={!bulkArrival} onClick={() => { if (bulkArrival) { applyBulk({ estimatedArrivalDate: bulkArrival }); setBulkArrival(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                      </div>
                    </div>
                    <div>
                      <div className="mb-1 text-[11px] text-[var(--muted)]">箱数</div>
                      <div className="flex gap-1">
                        <input type="number" min={0} value={bulkCarton} onChange={e => setBulkCarton(e.target.value)} className="h-7 w-20 rounded-md border border-[var(--border)] px-2 text-[12px]" />
                        <button type="button" disabled={bulkCarton === ''} onClick={() => { const c = Number(bulkCarton); if (c >= 0) { applyBulk({ cartonQuantity: c }); setBulkCarton(''); } }} className="h-7 rounded-md border border-[var(--border)] px-2 text-[11px] hover:bg-[var(--surface-hover)] disabled:opacity-40">应用</button>
                      </div>
                    </div>
                  </>
                )}

                <button type="button" onClick={() => { setLines(prev => prev.filter(l => !selectedRows.has(l.id))); setSelectedRows(new Set()); }} className="inline-flex h-7 items-center gap-1 rounded-md border border-red-200 px-2 text-[12px] text-red-600 hover:bg-red-50">
                  <Trash2 className="size-3.5" />删除已选
                </button>
              </div>
            </div>
          )}

          {/* 商品表格（动态列）*/}
          {lines.length > 0 && <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
            <table className="w-full text-left text-[12px]" style={{ minWidth: isFba ? 1300 : isWfs ? 1100 : 1000 }}>
              <thead className="bg-[var(--surface-subtle)] text-[11px] font-semibold uppercase tracking-[0.07em] text-[var(--muted-foreground)]">
                <tr>
                  <th className="w-10 px-3 py-2.5"><input type="checkbox" aria-label="全选" checked={lines.length > 0 && selectedRows.size === lines.length} onChange={() => setSelectedRows(prev => prev.size === lines.length ? new Set() : new Set(lines.map(l => l.id)))} /></th>
                  <th className="px-3 py-2.5">OMS SKU</th>
                  {/* FBA */}
                  {isFba && <th className="px-3 py-2.5">MSKU</th>}
                  {isFba && <th className="px-3 py-2.5">ASIN</th>}
                  {isFba && <th className="px-3 py-2.5">预处理要求</th>}
                  {isFba && <th className="px-3 py-2.5">贴标</th>}
                  {isFba && <th className="px-3 py-2.5">预处理</th>}
                  {/* WFS */}
                  {isWfs && <th className="px-3 py-2.5">Seller SKU</th>}
                  {isWfs && <th className="px-3 py-2.5">GTIN</th>}
                  {/* FBT */}
                  {isFbt && <th className="px-3 py-2.5">FBT Goods ID</th>}
                  {/* 发货仓库SKU（所有类型，与tbody顺序一致）*/}
                  <th className="px-3 py-2.5">发货仓库SKU</th>
                  <th className="px-3 py-2.5 text-right">数量</th>
                  {!isPlatform && <th className="px-3 py-2.5">单位</th>}
                  {/* FBA 箱数在装箱阶段填写，这里仅供参考 */}
                  {isFba && <th className="px-3 py-2.5 text-right text-[var(--muted)]">参考箱数↓装箱阶段填</th>}
                  {!isFba && <th className="px-3 py-2.5 text-right">{isWfs ? '箱数*' : '箱数'}</th>}
                  {isWfs && <th className="px-3 py-2.5 text-right">每箱件数</th>}
                  {isWfs && <th className="px-3 py-2.5">到仓日期</th>}
                  {!isWfs && !isFba && <th className="px-3 py-2.5">批次 / 有效期</th>}
                  {isFba && <th className="px-3 py-2.5">有效期</th>}
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {lines.map(line => (
                  <tr key={line.id} className={cn(selectedRows.has(line.id) ? 'bg-[var(--primary-soft)]' : 'hover:bg-[var(--surface-subtle)] transition-colors')}>
                    <td className="px-3 py-2.5"><input type="checkbox" aria-label={`选择 ${line.sku}`} checked={selectedRows.has(line.id)} onChange={() => setSelectedRows(prev => { const n = new Set(prev); n.has(line.id) ? n.delete(line.id) : n.add(line.id); return n; })} /></td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium">{line.sku}</div>
                      <div className="text-[10px] text-[var(--muted)]">{products.find(p => p.sku === line.sku)?.name}</div>
                      {line.source && <div className="text-[11px] text-[var(--muted)]">
                        {(() => {
                          const doc = selectedDocuments.find(item => item.document.id === line.source?.documentId);
                          const warehouse = multipleShipFrom ? warehouses.find(item => item.id === doc?.shipFromId) : undefined;
                          const outbounds = sourceOutboundOrders(snapshot, doc);
                          const outboundNumber = outbounds.map(order => order.number).join('、');
                          const inboundNumber = doc?.document.type === 'transfer_order' ? sourceInboundNumbers(snapshot, outbounds) : undefined;
                          return [doc?.document.number, warehouse?.name, outboundNumber && '原出库单 ' + outboundNumber, inboundNumber && '已建入库单 ' + inboundNumber].filter(Boolean).join(' · ');
                        })()}
                      </div>}
                    </td>
                    {/* FBA: MSKU */}
                    {isFba && (
                      <td className="px-3 py-2.5">
                        <button type="button" onClick={() => setMappingLineId(line.id)} className={cn('text-left hover:underline', (line.msku || line.channelSku) ? 'text-[var(--primary)]' : 'text-amber-600')}>
                          <div>{line.msku || line.channelSku || '待维护映射'}</div>
                        </button>
                      </td>
                    )}
                    {/* FBA: ASIN (readonly) */}
                    {isFba && <td className="px-3 py-2.5 text-[11px] text-[var(--muted)]">{line.asin || '—'}</td>}
                    {/* FBA: 预处理要求（平台返回，只读显示） */}
                    {isFba && (
                      <td className="px-3 py-2.5">
                        {line.prepRequirements?.length ? (
                          <div className="flex flex-wrap gap-1">{line.prepRequirements.map(r => <span key={r} className="rounded bg-amber-100 px-1.5 text-[10px] text-amber-700">{r}</span>)}</div>
                        ) : <span className="text-[11px] text-[var(--muted)]">待提交后获取</span>}
                      </td>
                    )}
                    {/* FBA: 贴标责任方（2026年后US站固定Seller） */}
                    {isFba && (
                      <td className="px-3 py-2.5">
                        <select className={cn(tdInput, 'w-24')} value={line.labelOwnership ?? 'seller'}
                          onChange={e => updateLine(line.id, { labelOwnership: e.target.value as 'seller' | 'amazon' })}>
                          <option value="seller">Seller</option>
                          <option value="amazon">Amazon</option>
                        </select>
                      </td>
                    )}
                    {/* FBA: 预处理责任方（2026年后US站固定Seller） */}
                    {isFba && (
                      <td className="px-3 py-2.5">
                        <select className={cn(tdInput, 'w-24')} value={line.prepOwnership ?? 'seller'}
                          onChange={e => updateLine(line.id, { prepOwnership: e.target.value as 'seller' | 'amazon' })}>
                          <option value="seller">Seller</option>
                          <option value="amazon">Amazon</option>
                        </select>
                      </td>
                    )}
                    {/* WFS: Seller SKU */}
                    {isWfs && (
                      <td className="px-3 py-2.5">
                        <button type="button" onClick={() => setMappingLineId(line.id)} className={cn('text-left hover:underline', line.channelSku ? 'text-[var(--primary)]' : 'text-amber-600')}>
                          {line.channelSku || '待维护'}
                        </button>
                      </td>
                    )}
                    {/* WFS: GTIN */}
                    {isWfs && <td className="px-3 py-2.5"><input className={cn(tdInput, 'w-32', !line.gtin && 'border-amber-300')} value={line.gtin ?? ''} onChange={e => updateLine(line.id, { gtin: e.target.value })} placeholder="GTIN-14 *" /></td>}
                    {/* FBT: Goods ID */}
                    {isFbt && (
                      <td className="px-3 py-2.5">
                        <button type="button" onClick={() => setMappingLineId(line.id)} className={cn('text-left hover:underline', line.fbtGoodsId || line.channelSku ? 'text-[var(--primary)]' : 'text-amber-600')}>
                          {line.fbtGoodsId || line.channelSku || '待匹配'}
                        </button>
                      </td>
                    )}
                    {/* 改点3：发货仓库SKU（所有仓库类型均显示）*/}
                    <td className="px-3 py-2.5">
                      <button type="button" onClick={() => setMappingLineId(line.id)} className={cn('text-left hover:underline', line.sourceSku ? 'text-[var(--primary)]' : 'text-amber-600')}>
                        {line.sourceSku || '待维护'}
                      </button>
                    </td>


                    {/* 数量 */}
                    <td className="px-3 py-2.5 text-right"><input type="number" min={1} className={cn(tdInput, 'w-20 text-right')} value={line.quantity} onChange={e => updateLine(line.id, { quantity: Math.max(1, Number(e.target.value) || 1) })} /></td>
                    {/* 单位（非平台）*/}
                    {!isPlatform && (
                      <td className="px-3 py-2.5">
                        <select className={cn(tdInput, 'w-16')} value={line.unit ?? '件'} onChange={e => updateLine(line.id, { unit: e.target.value })}>
                          {['件', '箱', '套', 'KG'].map(u => <option key={u}>{u}</option>)}
                        </select>
                      </td>
                    )}
                    {/* 箱数 */}
                    <td className="px-3 py-2.5"><input type="number" min={0} className={cn(tdInput, 'w-16 text-right')} value={line.cartonQuantity ?? 0} onChange={e => updateLine(line.id, { cartonQuantity: Math.max(0, Number(e.target.value) || 0) })} /></td>
                    {/* WFS: 每箱件数 */}
                    {isWfs && <td className="px-3 py-2.5"><input type="number" min={1} className={cn(tdInput, 'w-16 text-right')} value={(line as ReplenishmentLine & { unitsPerBox?: number }).unitsPerBox ?? ''} onChange={e => updateLine(line.id, { unitsPerBox: Number(e.target.value) } as Partial<ReplenishmentLine>)} placeholder="件/箱" /></td>}
                    {/* WFS: 到仓日期 */}
                    {isWfs && <td className="px-3 py-2.5"><input type="date" className={cn(tdInput, 'w-32', !line.estimatedArrivalDate && 'border-amber-300')} value={line.estimatedArrivalDate ?? ''} onChange={e => updateLine(line.id, { estimatedArrivalDate: e.target.value })} /></td>}
                    {/* 批次/有效期（非 WFS 非 FBA）*/}
                    {!isWfs && !isFba && (
                      <td className="px-3 py-2.5">
                        <div className="flex gap-1">
                          <input placeholder="批次号" className={cn(tdInput, 'w-24')} value={line.lotNo ?? ''} onChange={e => updateLine(line.id, { lotNo: e.target.value })} />
                          <input type="date" className={cn(tdInput, 'w-32')} value={line.expiryDate ?? ''} onChange={e => updateLine(line.id, { expiryDate: e.target.value })} />
                        </div>
                      </td>
                    )}
                    {/* FBA: 只显示有效期 */}
                    {isFba && <td className="px-3 py-2.5"><input type="date" className={cn(tdInput, 'w-32')} value={line.expiryDate ?? ''} onChange={e => updateLine(line.id, { expiryDate: e.target.value })} /></td>}
                    <td className="px-3 py-2.5">
                      <button type="button" onClick={() => setLines(prev => prev.filter(l => l.id !== line.id))} className="rounded p-1 text-[var(--muted)] hover:text-[var(--danger)]"><X className="size-3.5" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>}
        </Section>

        {/* ── 备注 ── */}
        <Section title="备注">
          <textarea className="min-h-20 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--primary)]" value={note} onChange={e => setNote(e.target.value)} placeholder="发货、收货、平台办理说明" />
        </Section>
      </div>

      <div className="flex justify-end gap-2">
        <Link href="/dashboard/inbound-plans" className="h-9 rounded-lg border border-[var(--border)] px-4 py-2 text-[13px] text-[var(--foreground)] hover:bg-[var(--surface-subtle)]">取消</Link>
        <button onClick={() => void submit(true)} className="h-9 rounded-lg border border-[var(--border)] px-4 py-2 text-[13px]">保存草稿</button>
        <button onClick={() => void submit(false)} className="h-9 rounded-lg bg-[var(--primary)] px-5 py-2 text-[13px] font-semibold text-white hover:opacity-90">创建并提交</button>
      </div>

      {sourcePickerOpen && <SourceDocumentPicker rows={pickerRows} selected={selectedDocuments} onClose={() => setSourcePickerOpen(false)} onConfirm={addDocuments} />}
      <ProductPicker open={pickerOpen} selectedSkus={selectedSkus} destType={destType} onClose={() => setPickerOpen(false)} onConfirm={addProducts} />
      {mappingLineId && lines.find(l => l.id === mappingLineId) && (
        <MappingDialog
          line={lines.find(l => l.id === mappingLineId)!}
          destType={destType}
          onClose={() => setMappingLineId(null)}
          onSave={patch => updateLine(mappingLineId, patch)}
        />
      )}
    </main>
  );
}
