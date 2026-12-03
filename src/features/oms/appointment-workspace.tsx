'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Search, X, ChevronLeft, ChevronRight, ArrowLeft, FileSearch } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useOms } from './provider';
import { warehouses as warehouseList } from '@/lib/mock-data/warehouses';

// ─── 类型与常量 ───────────────────────────────────────────────────────────────

const scenarios = {
  '自营仓':    { document: '入库计划号', reference: '' },
  '亚马逊零售': { document: '采购单号（PO）', reference: '' },
  '亚马逊 FBA': { document: 'FBA Shipment ID', reference: '' },
  'TikTok FBT': { document: '入库申请号（IBR）', reference: '运单号、BOL 或 PRO' },
  '沃尔玛 WFS': { document: '采购单号（PO）', reference: '' },
  UNIS:        { document: '站点业务参考号', reference: '' },
};

type Scenario = keyof typeof scenarios;
type Kind = '送货' | '取货';
type Status = '待确认' | '已确认' | '已到场' | '已取消';

type Draft = {
  source?: string;
  earliestTime?: string;
  kind: Kind;
  scenario: Scenario;
  site: string;
  warehouseId?: string;
  siteMode?: 'list' | 'manual';
  documents: string;
  reference: string;
  // 承运与司机
  carrier: string;       // 承运商名称
  contact: string;       // 司机姓名
  phone: string;         // 司机电话
  plate: string;         // 车牌号
  vehicleType: string;   // 车型（4.2m厢车 / 9.6m平板等）
  date: string;
  slot: string;
};

type Appointment = Draft & { id: string; status: Status }

// ─── 本地快照数据类型 ─────────────────────────────────────────────────────────
interface InboundPlanDoc {
  id: string;
  number?: string;
  status: string;
  destinationId?: string;
  lines?: { requestedQty?: number; plannedQty?: number; quantity?: number }[];
  plannedArrivalDate?: string;
  arrivalDate?: string;
}
interface OutboundOrderDoc {
  id: string;
  number?: string;
  status: string;
  lines?: { quantity?: number; requestedQty?: number }[];
  scheduledDate?: string;
  plannedDate?: string;
}
interface FbaShipmentDoc {
  id: string | number;
  status?: string;
  deliveryWindow?: { start?: string };
  destination?: string;
}
interface SnapshotExt {
  inboundPlansV2?: InboundPlanDoc[];
  outboundOrdersV2?: OutboundOrderDoc[];
  inboundShipments?: FbaShipmentDoc[];
};

const empty: Draft = {
  kind: '送货', scenario: '自营仓',
  site: '', warehouseId: undefined, siteMode: 'list',
  documents: '', reference: '', contact: '', phone: '', plate: '', date: '', slot: '',
  carrier: '', vehicleType: '',
};
const slots = ['08:00–09:00', '09:00–10:00', '10:00–11:00', '13:00–14:00', '14:00–15:00', '15:00–16:00'];
const storageKey = 'oms-demo-appointments';
const draftKey   = 'oms-demo-appointment-draft';
const listPath   = '/dashboard/appointments';
const newPath    = listPath + '/new';
const statuses   = ['待确认', '已确认', '已到场', '已取消'] as const;

const badgeStyles: Record<Status, string> = {
  待确认: 'bg-amber-50 text-amber-700 ring-amber-200',
  已确认: 'bg-blue-50 text-blue-700 ring-blue-200',
  已到场: 'bg-green-50 text-green-700 ring-green-200',
  已取消: 'bg-gray-50 text-gray-600 ring-gray-200',
};

const scenarioMeta: Record<Scenario, { docType: string; note: string }> = {
  '自营仓':    { docType: '入库计划号',          note: '仓库审核确认后即可到场签到，无需额外平台审批。' },
  '亚马逊零售': { docType: '采购单号（PO）',       note: '按亚马逊零售给定的交货窗口安排时段，请提前核对 PO 要求。' },
  '亚马逊 FBA': { docType: 'FBA Shipment ID',    note: '需填写最早到仓日期和时间，系统按亚马逊交货窗口筛选可选时段。' },
  'TikTok FBT': { docType: '入库申请号（IBR）',   note: '单次最多关联 10 张 IBR。送货须同时提供运单号、BOL 或 PRO 作为运输参考号。' },
  '沃尔玛 WFS': { docType: '采购单号（PO）',       note: '提交后系统自动确认，无需人工审批，可直接安排到场。' },
  UNIS:        { docType: '站点业务参考号',        note: '参考号格式以各站点具体要求为准，请提前向站点确认。' },
};

// ─── 样式 ─────────────────────────────────────────────────────────────────────

const input     = 'h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm outline-none transition focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--focus-ring)]';
const ghostBtn  = 'rounded-lg border border-[var(--border)] px-3 py-2 text-sm transition hover:bg-[var(--surface-subtle)]';
const primaryBtn = 'inline-flex items-center gap-2 rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-white transition hover:opacity-90';

// ─── DocItem ──────────────────────────────────────────────────────────────────

type DocItem = {
  id: string; number: string; docType: string; status: string;
  skuCount?: number; totalQty?: number; date?: string; warehouse?: string;
};

// 平台场景演示单据
const mockDocsByScenario: Partial<Record<Scenario, DocItem[]>> = {
  '亚马逊零售': [
    { id: 'amzr-1', number: 'PO-5583024', docType: '采购单（PO）', status: '已确认', skuCount: 3, totalQty: 240, date: '2024-12-15', warehouse: 'Amazon ONT8' },
    { id: 'amzr-2', number: 'PO-5583025', docType: '采购单（PO）', status: '已确认', skuCount: 2, totalQty: 180, date: '2024-12-16', warehouse: 'Amazon LAX9' },
    { id: 'amzr-3', number: 'PO-5583026', docType: '采购单（PO）', status: '待确认', skuCount: 5, totalQty: 400, date: '2024-12-18', warehouse: 'Amazon PHX3' },
  ],
  'TikTok FBT': [
    { id: 'tt-1', number: 'IBR-TT-20241201-001', docType: '入库申请（IBR）', status: '已审批', skuCount: 2, totalQty: 120, date: '2024-12-14' },
    { id: 'tt-2', number: 'IBR-TT-20241201-002', docType: '入库申请（IBR）', status: '已审批', skuCount: 1, totalQty:  60, date: '2024-12-14' },
    { id: 'tt-3', number: 'IBR-TT-20241201-003', docType: '入库申请（IBR）', status: '已审批', skuCount: 3, totalQty: 200, date: '2024-12-15' },
    { id: 'tt-4', number: 'IBR-TT-20241201-004', docType: '入库申请（IBR）', status: '待审批', skuCount: 2, totalQty: 150, date: '2024-12-16' },
    { id: 'tt-5', number: 'IBR-TT-20241202-001', docType: '入库申请（IBR）', status: '已审批', skuCount: 1, totalQty:  80, date: '2024-12-17' },
    { id: 'tt-6', number: 'IBR-TT-20241202-002', docType: '入库申请（IBR）', status: '已审批', skuCount: 2, totalQty: 100, date: '2024-12-18' },
  ],
  '沃尔玛 WFS': [
    { id: 'wmt-1', number: 'WMT-PO-2024-4521', docType: '采购单（PO）', status: '已确认', skuCount: 4, totalQty: 320, date: '2024-12-13', warehouse: 'Walmart FC #0523' },
    { id: 'wmt-2', number: 'WMT-PO-2024-4522', docType: '采购单（PO）', status: '已确认', skuCount: 2, totalQty: 160, date: '2024-12-15', warehouse: 'Walmart FC #0523' },
  ],
  UNIS: [
    { id: 'unis-1', number: 'UNIS-REF-NJ-20241201-001', docType: '业务参考单', status: '有效', date: '2024-12-14' },
    { id: 'unis-2', number: 'UNIS-REF-NJ-20241201-002', docType: '业务参考单', status: '有效', date: '2024-12-15' },
  ],
};

// ─── FormSection ──────────────────────────────────────────────────────────────

function FormSection({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-soft)]">
      <div className="border-b border-[var(--border-subtle)] px-5 py-3">
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-[12px] text-[var(--muted)]">{hint}</p>}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

// ─── Field ────────────────────────────────────────────────────────────────────

function Field({ label, required, hint, span2, children }: {
  label: string; required?: boolean; hint?: string; span2?: boolean; children: React.ReactNode;
}) {
  return (
    <div className={span2 ? 'sm:col-span-2' : undefined}>
      <label className="block">
        <span className="text-[12px] font-medium text-[var(--muted)]">
          {label}{required && <span className="ml-0.5 text-[var(--danger)]"> *</span>}
        </span>
        <div className="mt-1.5">{children}</div>
      </label>
      {hint && <p className="mt-1 text-[11px] text-[var(--muted)]">{hint}</p>}
    </div>
  );
}

// ─── WarehousePicker ──────────────────────────────────────────────────────────

function WarehousePicker({ site, warehouseId, siteMode, label, required, onChange }: {
  site: string; warehouseId?: string; siteMode?: 'list' | 'manual';
  label: string; required?: boolean;
  onChange: (site: string, warehouseId: string | undefined, siteMode: 'list' | 'manual') => void;
}) {
  const [mode, setMode] = useState<'list' | 'manual'>(siteMode ?? 'list');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const active = warehouseList.filter(w => w.active);
  const selected = warehouseId ? active.find(w => w.id === warehouseId) : null;
  const displayVal = selected ? `${selected.code} · ${selected.name}` : query;
  const filtered = query
    ? active.filter(w => `${w.code} ${w.name} ${w.address}`.toLowerCase().includes(query.toLowerCase()))
    : active;

  if (mode === 'list') {
    return (
      <div>
        <span className="text-[12px] font-medium text-[var(--muted)]">
          {label}{required && <span className="ml-0.5 text-[var(--danger)]"> *</span>}
        </span>
        <div className="relative mt-1.5">
          <input
            className={cn(input, selected && 'pr-8')}
            placeholder="搜索仓库代码或名称"
            value={displayVal}
            readOnly={Boolean(selected)}
            onChange={e => { setQuery(e.target.value); onChange(e.target.value, undefined, 'list'); setOpen(true); }}
            onFocus={() => { if (!selected) setOpen(true); }}
            onBlur={() => setTimeout(() => setOpen(false), 160)}
          />
          {selected && (
            <button type="button" aria-label="清除" onClick={() => { onChange('', undefined, 'list'); setQuery(''); }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--foreground)]">
              <X className="size-3.5" />
            </button>
          )}
          {open && filtered.length > 0 && (
            <div className="absolute z-20 mt-1 max-h-52 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-xl">
              {filtered.map(w => (
                <button key={w.id} type="button" onMouseDown={e => e.preventDefault()}
                  className="w-full px-3 py-2.5 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                  onClick={() => { onChange(`${w.code} · ${w.name}`, w.id, 'list'); setQuery(''); setOpen(false); }}>
                  <div className="text-[13px] font-medium">{w.code} · {w.name}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted)]">{w.address}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" onClick={() => { setMode('manual'); onChange('', undefined, 'manual'); }}
          className="mt-1.5 text-[12px] text-[var(--muted)] underline-offset-2 hover:text-[var(--foreground)] hover:underline">
          手动输入地址
        </button>
      </div>
    );
  }

  return (
    <div>
      <span className="text-[12px] font-medium text-[var(--muted)]">
        {label}{required && <span className="ml-0.5 text-[var(--danger)]"> *</span>}
      </span>
      <input className={input + ' mt-1.5'} required={required} value={site} placeholder="输入站点名称或地址"
        onChange={e => onChange(e.target.value, undefined, 'manual')} />
      <button type="button" onClick={() => { setMode('list'); onChange('', undefined, 'list'); }}
        className="mt-1.5 text-[12px] text-[var(--muted)] underline-offset-2 hover:text-[var(--foreground)] hover:underline">
        从仓库列表选择
      </button>
    </div>
  );
}

// ─── DocPicker ────────────────────────────────────────────────────────────────

const inboundStatusLabel: Record<string, string> = {
  draft: '草稿', pending_approval: '待审批', approved: '已审批',
  preparing: '准备中', awaiting_platform: '待申请平台', ready_for_execution: '待发货',
  executing: '收货中', receiving: '收货中', partially_received: '部分收货',
  completed: '已完成', cancelled: '已取消', exception: '异常',
};

function DocPicker({ open: isOpen, scenario, kind, warehouseId, currentDocs, maxSelect, onClose, onConfirm }: {
  open: boolean; scenario: Scenario; kind: Kind; warehouseId?: string;
  currentDocs: string[]; maxSelect: number;
  onClose: () => void; onConfirm: (numbers: string[]) => void;
}) {
  const { snapshots, ready } = useOms();
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());

  const docs = useMemo<DocItem[]>(() => {
    if (scenario === '自营仓') {
      if (kind === '送货') {
        return snapshots.flatMap(s => ((s as SnapshotExt).inboundPlansV2 ?? [])
          .filter((p: InboundPlanDoc) => !['completed', 'cancelled'].includes(p.status))
          .filter((p: InboundPlanDoc) => !warehouseId || !p.destinationId || p.destinationId === warehouseId)
          .map((p: InboundPlanDoc) => ({
            id: p.id, number: p.number ?? p.id, docType: '入库计划',
            status: inboundStatusLabel[p.status] ?? p.status,
            skuCount: p.lines?.length,
            totalQty: p.lines?.reduce((s: number, l) => s + (l.requestedQty ?? l.plannedQty ?? 0), 0),
            date: p.plannedArrivalDate ?? p.arrivalDate,
          }))
        );
      }
      return snapshots.flatMap(s => ((s as SnapshotExt).outboundOrdersV2 ?? [])
        .filter((o: OutboundOrderDoc) => !['completed', 'cancelled'].includes(o.status))
        .map((o: OutboundOrderDoc) => ({
          id: o.id, number: o.number ?? o.id, docType: '出库单',
          status: inboundStatusLabel[o.status] ?? o.status,
          skuCount: o.lines?.length,
          totalQty: o.lines?.reduce((s: number, l) => s + (l.quantity ?? l.requestedQty ?? 0), 0),
          date: o.scheduledDate ?? o.plannedDate,
        }))
      );
    }
    if (scenario === '亚马逊 FBA') {
      return snapshots.flatMap(s => ((s as SnapshotExt).inboundShipments ?? [])
        .map((sh: FbaShipmentDoc) => ({
          id: String(sh.id),
          number: typeof sh.id === 'string' ? sh.id.split(':').slice(-2).join('-') : String(sh.id),
          docType: 'FBA Shipment', status: sh.status ?? '进行中',
          date: sh.deliveryWindow?.start, warehouse: sh.destination,
        }))
      );
    }
    return mockDocsByScenario[scenario] ?? [];
  }, [snapshots, scenario, kind, warehouseId]);

  const filtered = query
    ? docs.filter(d => `${d.number} ${d.warehouse ?? ''} ${d.docType} ${d.status}`.toLowerCase().includes(query.toLowerCase()))
    : docs;

  function toggle(id: string) {
    setPending(prev => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); } else if (next.size < maxSelect) { next.add(id); }
      return next;
    });
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="flex max-h-[85vh] w-full max-w-[720px] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold">选择关联单据</h2>
            <p className="mt-0.5 text-[12px] text-[var(--muted)]">
              {scenario} · 预约{kind}{maxSelect < 50 && <span className="ml-1.5">· 最多 {maxSelect} 张</span>}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭"><X className="size-4 text-[var(--muted)]" /></button>
        </div>

        <div className="border-b border-[var(--border-subtle)] px-5 py-3">
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5">
            <Search className="size-3.5 shrink-0 text-[var(--muted)]" />
            <input autoFocus className="w-full bg-transparent text-[13px] outline-none"
              placeholder="搜索单号、仓库、状态…" value={query} onChange={e => setQuery(e.target.value)} />
            {query && <button type="button" onClick={() => setQuery('')}><X className="size-3 text-[var(--muted)]" /></button>}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          {!ready ? (
            <p className="p-8 text-center text-[13px] text-[var(--muted)]">正在加载…</p>
          ) : (
            <table className="w-full text-left text-[13px]">
              <thead className="sticky top-0 bg-[var(--surface-subtle)] text-[11px] text-[var(--muted)]">
                <tr>
                  {['', '单号', '类型', '状态', '品项 / 数量', '计划日期'].map(h =>
                    <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.map(doc => {
                  const alreadyAdded = currentDocs.includes(doc.number);
                  const isChecked = pending.has(doc.id);
                  const atLimit = pending.size >= maxSelect && !isChecked;
                  return (
                    <tr key={doc.id} className={cn('transition-colors', isChecked && 'bg-[var(--primary-soft)]', alreadyAdded && 'opacity-50')}>
                      <td className="px-4 py-3">
                        <input type="checkbox" checked={isChecked || alreadyAdded}
                          disabled={alreadyAdded || (atLimit && !isChecked)}
                          onChange={() => !alreadyAdded && toggle(doc.id)}
                          aria-label={`选择 ${doc.number}`} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">{doc.number}</div>
                        {alreadyAdded && <div className="text-[11px] text-[var(--muted)]">已关联</div>}
                        {doc.warehouse && <div className="text-[11px] text-[var(--muted)]">{doc.warehouse}</div>}
                      </td>
                      <td className="px-4 py-3 text-[var(--muted)]">{doc.docType}</td>
                      <td className="px-4 py-3">{doc.status}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {doc.skuCount != null
                          ? <span>{doc.skuCount} 种{doc.totalQty != null && <span className="ml-1 text-[var(--muted)]">{doc.totalQty} 件</span>}</span>
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-[var(--muted)]">{doc.date ?? '—'}</td>
                    </tr>
                  );
                })}
                {!filtered.length && (
                  <tr><td colSpan={6} className="px-4 py-10 text-center text-[var(--muted)]">
                    {docs.length ? '没有符合条件的单据' : '暂无可关联的单据'}
                  </td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] px-5 py-4">
          <span className="text-[12px] text-[var(--muted)]">已选 {pending.size}{maxSelect < 50 && ` / ${maxSelect}`}</span>
          <div className="flex gap-2">
            <button type="button" className={ghostBtn} onClick={onClose}>取消</button>
            <button type="button" disabled={!pending.size}
              className={cn(primaryBtn, 'disabled:opacity-40 disabled:cursor-not-allowed')}
              onClick={() => {
                const numbers = docs.filter(d => pending.has(d.id)).map(d => d.number);
                onConfirm(numbers);
                setPending(new Set());
                setQuery('');
              }}>
              添加{pending.size > 0 ? ` ${pending.size} 张` : '单据'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── 主组件 ───────────────────────────────────────────────────────────────────

export function AppointmentWorkspace({ creating = false }: { creating?: boolean }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [scenarioFilter, setScenarioFilter] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Appointment[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [step, setStep] = useState(0);
  const [docPickerOpen, setDocPickerOpen] = useState(false);
  const active = items.find(item => item.id === detail);

  useEffect(() => {
    try { const s = localStorage.getItem(storageKey); if (s) setItems(JSON.parse(s)); } catch { setItems([]); }
    setReady(true);
    if (!creating) { setDetail(new URLSearchParams(window.location.search).get('show')); return; }
    const params = new URLSearchParams(window.location.search);
    try {
      const s = sessionStorage.getItem(draftKey);
      if (s) {
        const state = JSON.parse(s) as { draft: Draft; step: number };
        if (!params.has('document') || params.get('document') === state.draft.source) {
          setDraft(state.draft); setStep(state.step); return;
        }
      }
    } catch { /* fresh start */ }
    const doc = params.get('document');
    if (doc) {
      const kind = params.get('kind') === 'pickup' ? '取货' : '送货';
      const c = params.get('scenario');
      const scenario = c && Object.hasOwn(scenarios, c) ? c as Scenario : '自营仓';
      setDraft({ ...empty, kind, scenario, source: doc, site: params.get('site') ?? '', documents: kind === '取货' || scenario === '自营仓' ? doc : '' });
    } else { setDraft(empty); }
  }, [creating]);

  useEffect(() => {
    if (creating && ready && draft) sessionStorage.setItem(draftKey, JSON.stringify({ draft, step }));
  }, [creating, ready, draft, step]);

  function exitCreate(id?: string) {
    sessionStorage.removeItem(draftKey);
    router.push(id ? `${listPath}?show=${encodeURIComponent(id)}` : listPath);
  }
  function save(next: Appointment[]) { localStorage.setItem(storageKey, JSON.stringify(next)); setItems(next); }
  function openEdit(item?: Appointment) { setDraft(item ?? empty); setEditing(item?.id ?? null); setStep(item ? 2 : 0); setError(''); }
  function unavailable(slot: string) {
    return Boolean(draft && items.some(i =>
      i.id !== editing && i.status !== '已取消' &&
      i.site.toLowerCase() === draft.site.trim().toLowerCase() &&
      i.date === draft.date && i.slot === slot));
  }
  function transition(item: Appointment, next: Status) { save(items.map(r => r.id === item.id ? { ...r, status: next } : r)); }

  const scenario    = draft && scenarios[draft.scenario];
  const amazon      = draft?.kind === '送货' && (draft.scenario === '亚马逊 FBA' || draft.scenario === '亚马逊零售');
  const autoConfirm = draft?.kind === '送货' && draft.scenario === '沃尔玛 WFS';
  const docLabel    = draft?.kind === '取货' ? '出库单号或提货参考号' : scenario?.document;
  const maxDocSelect = draft?.scenario === 'TikTok FBT' ? 10 : 50;

  const currentDocNumbers = useMemo(() => {
    if (!draft?.documents) return [];
    return draft.documents.split(/[,，\n]+/).map(v => v.trim()).filter(Boolean);
  }, [draft?.documents]);

  // ── 创建页 ─────────────────────────────────────────────────────────────────

  if (creating) {
    function submitCreate(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      if (!draft) return;
      setError('');
      const docs = [...new Set(draft.documents.split(/[,，\n]+/).map(v => v.trim()).filter(Boolean))];
      if (!draft.site.trim() || !draft.contact.trim() || !draft.phone.trim() || !docs.length) {
        setError('请填写所有带 * 的必填信息。'); return;
      }
      if (draft.kind === '送货' && draft.scenario === 'TikTok FBT' && (!draft.reference.trim() || docs.length > 10)) {
        setError('TikTok FBT 送货须填写运输参考号，且最多关联 10 张入库申请。'); return;
      }
      if (!draft.date || !draft.slot || unavailable(draft.slot)) {
        setError('请选择可用的到仓时段。'); return;
      }
      const item: Appointment = {
        ...draft, site: draft.site.trim(), documents: docs.join('，'),
        id: 'APT-' + crypto.randomUUID().slice(0, 8).toUpperCase(),
        status: autoConfirm ? '已确认' : '待确认',
      };
      save([item, ...items]);
      exitCreate(item.id);
    }

    const meta = draft ? scenarioMeta[draft.scenario] : null;
    const hasSummary = draft && (draft.site || draft.contact || (draft.date && draft.slot));

    return (
      <section className="pt-5 lg:pt-6 pb-12">
        {!ready ? <p className="text-sm text-[var(--muted)]">正在加载…</p> : draft ? (
          <>
            <Link href={listPath}
              className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-[var(--muted)] transition-colors hover:text-[var(--foreground)]">
              <ArrowLeft className="size-3.5" />返回预约管理
            </Link>
            <div className="mb-6">
              <h1 className="text-[22px] font-semibold tracking-tight text-[var(--foreground)]">新建预约</h1>
              <p className="mt-1 text-[13px] text-[var(--muted)]">预约取货或送货到仓库</p>
            </div>

            {draft.source && (
              <div className="mb-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-2.5 text-[13px]">
                来源单据：<span className="font-medium text-[var(--foreground)]">{draft.source}</span>
              </div>
            )}

            <form onSubmit={submitCreate}>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_288px]">

                {/* ── 左栏：表单 ── */}
                <div className="space-y-4">

                  <FormSection title="预约类型">
                    <div className="space-y-4">
                      <Field label="预约类型">
                        <div className="grid grid-cols-2 gap-2">
                          {(['送货', '取货'] as const).map(v => (
                            <button key={v} type="button" disabled={Boolean(draft.source)} aria-pressed={draft.kind === v}
                              className={cn(ghostBtn, draft.kind === v && 'ring-1 ring-[var(--primary)] text-[var(--primary)] bg-[var(--primary-soft)]')}
                              onClick={() => setDraft({ ...draft, kind: v, documents: '', reference: '', date: '', slot: '' })}>
                              预约{v}
                            </button>
                          ))}
                        </div>
                      </Field>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="履约场景">
                          <select className={input} value={draft.scenario}
                            onChange={e => setDraft({ ...draft, scenario: e.target.value as Scenario, documents: '', reference: '', date: '', slot: '', warehouseId: undefined })}>
                            {Object.keys(scenarios).map(v => <option key={v}>{v}</option>)}
                          </select>
                        </Field>
                        <WarehousePicker
                          site={draft.site} warehouseId={draft.warehouseId} siteMode={draft.siteMode}
                          label={draft.kind === '送货' ? '收货站点' : '取货站点'} required
                          onChange={(site, warehouseId, siteMode) =>
                            setDraft({ ...draft, site, warehouseId, siteMode, date: '', slot: '' })}
                        />
                      </div>
                    </div>
                  </FormSection>

                  <FormSection title="单据与联系人">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <span className="text-[12px] font-medium text-[var(--muted)]">
                          {docLabel ?? '单据号'}<span className="ml-0.5 text-[var(--danger)]"> *</span>
                        </span>
                        {draft.kind === '送货' && draft.scenario === 'TikTok FBT' &&
                          <p className="mt-0.5 text-[11px] text-[var(--muted)]">最多关联 10 张入库申请</p>}
                        <div className="mt-1.5 flex gap-2">
                          <input className={input} required value={draft.documents}
                            placeholder="多单逗号分隔，或点击右侧选择"
                            onChange={e => setDraft({ ...draft, documents: e.target.value })} />
                          <button type="button"
                            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-[13px] text-[var(--muted)] transition hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)]"
                            onClick={() => setDocPickerOpen(true)}>
                            <FileSearch className="size-3.5" />选择
                          </button>
                        </div>
                      </div>
                      {draft.kind === '送货' && scenario?.reference && (
                        <Field label={scenario.reference} required span2>
                          <input className={input} required value={draft.reference}
                            onChange={e => setDraft({ ...draft, reference: e.target.value })} />
                        </Field>
                      )}
                      <Field label="联系人" required>
                        <input className={input} required value={draft.contact}
                          onChange={e => setDraft({ ...draft, contact: e.target.value })} />
                      </Field>
                      <Field label="联系电话" required>
                        <input className={input} required value={draft.phone}
                          onChange={e => setDraft({ ...draft, phone: e.target.value })} />
                      </Field>
                      <Field label="车牌号">
                        <input className={input} value={draft.plate}
                          onChange={e => setDraft({ ...draft, plate: e.target.value })} />
                      </Field>
                      {draft.scenario === 'UNIS' && (
                        <p className="text-[12px] text-[var(--muted)] sm:col-span-2">请按实际站点要求填写参考号。</p>
                      )}
                    </div>
                  </FormSection>

                  <FormSection title="到仓时段"
                    hint={autoConfirm ? '提交后自动确认，生成预约号。' : '提交后进入待确认，仓库确认后可用于到场签到。'}>
                    <div className="space-y-4">
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label={amazon ? '最早可到仓日期' : '预约日期'} required>
                          <input className={input} type="date" required value={draft.date}
                            onChange={e => setDraft({ ...draft, date: e.target.value, slot: '' })} />
                        </Field>
                        {amazon && (
                          <Field label="最早可到仓时间" required>
                            <input className={input} type="time" required value={draft.earliestTime ?? ''}
                              onChange={e => setDraft({ ...draft, earliestTime: e.target.value, slot: '' })} />
                          </Field>
                        )}
                      </div>
                      {draft.date && (!amazon || draft.earliestTime) && (
                        <fieldset>
                          <legend className="mb-2 text-[12px] font-medium text-[var(--muted)]">
                            可约时段 <span className="text-[var(--danger)]">*</span>
                          </legend>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                            {slots.filter(v => !amazon || v.slice(0, 5) >= (draft.earliestTime ?? '')).map(v => {
                              const blocked = unavailable(v);
                              return (
                                <button key={v} type="button" disabled={blocked} aria-pressed={draft.slot === v}
                                  className={cn(ghostBtn, blocked && 'opacity-40 cursor-not-allowed',
                                    !blocked && draft.slot === v && 'ring-1 ring-[var(--primary)] text-[var(--primary)] bg-[var(--primary-soft)]')}
                                  onClick={() => setDraft({ ...draft, slot: v })}>
                                  {v}{blocked ? ' · 已约满' : ''}
                                </button>
                              );
                            })}
                          </div>
                        </fieldset>
                      )}
                      {amazon && draft.earliestTime && !slots.some(v => v.slice(0, 5) >= draft.earliestTime!) && (
                        <p className="text-[12px] text-[var(--muted)]">该时间之后没有演示时段，请选择下一天。</p>
                      )}
                      <p className="text-[11px] text-[var(--muted)]">时段为原型演示数据。</p>
                    </div>
                  </FormSection>

                  {error && <p role="alert" className="text-[13px] text-red-600">{error}</p>}
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" className={ghostBtn} onClick={() => exitCreate()}>取消</button>
                    <button type="submit" className={primaryBtn}>{autoConfirm ? '确认预约' : '提交申请'}</button>
                  </div>
                </div>

                {/* ── 右栏：上下文面板 ── */}
                <div className="space-y-4">
                  {meta && (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
                      <h3 className="mb-3 text-[13px] font-semibold">场景说明</h3>
                      <dl className="space-y-2.5 text-[12px]">
                        <div>
                          <dt className="text-[var(--muted)]">单据类型</dt>
                          <dd className="mt-0.5 font-medium">{meta.docType}</dd>
                        </div>
                        <div>
                          <dt className="text-[var(--muted)]">注意事项</dt>
                          <dd className="mt-0.5 leading-relaxed">{meta.note}</dd>
                        </div>
                        {autoConfirm && (
                          <div className="rounded-md bg-blue-50 px-3 py-2 text-[11px] text-blue-700 ring-1 ring-blue-100">
                            此场景提交后自动确认，无需等待仓库审核。
                          </div>
                        )}
                      </dl>
                    </div>
                  )}

                  {hasSummary && (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
                      <h3 className="mb-3 text-[13px] font-semibold">预约摘要</h3>
                      <dl className="space-y-2 text-[12px]">
                        <div className="flex justify-between gap-2">
                          <dt className="shrink-0 text-[var(--muted)]">类型</dt>
                          <dd>预约{draft.kind} · {draft.scenario}</dd>
                        </div>
                        {draft.site && (
                          <div className="flex justify-between gap-2">
                            <dt className="shrink-0 text-[var(--muted)]">站点</dt>
                            <dd className="max-w-[160px] truncate text-right">{draft.site}</dd>
                          </div>
                        )}
                        {currentDocNumbers.length > 0 && (
                          <div>
                            <dt className="text-[var(--muted)]">单据（{currentDocNumbers.length}）</dt>
                            <dd className="mt-1 space-y-0.5">
                              {currentDocNumbers.slice(0, 3).map(n => <div key={n} className="font-medium">{n}</div>)}
                              {currentDocNumbers.length > 3 && <div className="text-[var(--muted)]">+{currentDocNumbers.length - 3} 张</div>}
                            </dd>
                          </div>
                        )}
                        {draft.contact && (
                          <div className="flex justify-between gap-2">
                            <dt className="shrink-0 text-[var(--muted)]">联系人</dt>
                            <dd>{draft.contact}</dd>
                          </div>
                        )}
                        {draft.date && draft.slot && (
                          <div className="flex justify-between gap-2">
                            <dt className="shrink-0 text-[var(--muted)]">时段</dt>
                            <dd className="text-right">{draft.date}<br />{draft.slot}</dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  )}
                </div>
              </div>
            </form>

            <DocPicker
              open={docPickerOpen} scenario={draft.scenario} kind={draft.kind}
              warehouseId={draft.warehouseId} currentDocs={currentDocNumbers}
              maxSelect={maxDocSelect}
              onClose={() => setDocPickerOpen(false)}
              onConfirm={numbers => {
                const merged = [...new Set([...currentDocNumbers, ...numbers])];
                setDraft({ ...draft, documents: merged.join('，') });
                setDocPickerOpen(false);
              }}
            />
          </>
        ) : null}
      </section>
    );
  }

  // ── 列表页 ─────────────────────────────────────────────────────────────────

  const rows = items.filter(item =>
    (!kindFilter || item.kind === kindFilter) && (!status || item.status === status) &&
    (!scenarioFilter || item.scenario === scenarioFilter) &&
    [item.id, item.site, item.documents, item.scenario].some(v => v.toLowerCase().includes(query.trim().toLowerCase()))
  );
  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const isFiltered = Boolean(query || kindFilter || scenarioFilter);
  const pill = 'h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[12px] font-medium outline-none hover:bg-[var(--surface-subtle)]';
  const newButton = 'flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 text-[13px] font-semibold text-white shadow-[var(--shadow-soft)] transition hover:opacity-90';

  function submitModal(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft) return;
    setError('');
    if (step === 0) { if (!draft.site.trim()) { setError('请填写有效的仓库或站点。'); return; } setStep(1); return; }
    const docs = [...new Set(draft.documents.split(/[,，\n]+/).map(v => v.trim()).filter(Boolean))];
    if (!draft.site.trim() || !draft.contact.trim() || !draft.phone.trim() || !docs.length ||
      (draft.kind === '送货' && draft.scenario === 'TikTok FBT' && (!draft.reference.trim() || docs.length > 10))) {
      setError('请填写有效的必填信息。TikTok FBT 送货须填写运输参考号，最多关联 10 张。'); return;
    }
    if (step === 1) { setStep(2); return; }
    if (!draft.date || !draft.slot || unavailable(draft.slot)) { setError('请选择可用时段。'); return; }
    const item: Appointment = {
      ...draft, site: draft.site.trim(), documents: docs.join('，'),
      id: editing ?? ('APT-' + crypto.randomUUID().slice(0, 8).toUpperCase()),
      status: autoConfirm ? '已确认' : '待确认',
    };
    save(editing ? items.map(r => r.id === editing ? item : r) : [item, ...items]);
    setDraft(null); setDetail(item.id);
  }

  return (
    <section className="pt-5 lg:pt-6">
      <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--foreground)]">预约管理</h1>
          <p className="mt-0.5 text-[13px] text-[var(--muted)]">管理仓库取货、送货和到场签到</p>
        </div>
        <Link href={newPath} className={newButton}><Plus className="size-3.5" />新建预约</Link>
      </header>

      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap items-center gap-x-5 border-b border-[var(--border-subtle)] px-4" aria-label="预约状态">
          {(['', ...statuses] as const).map(v => {
            const count = items.filter(i => !v || i.status === v).length;
            return (
              <button key={v} type="button" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}
                className={cn('relative pb-3 pt-2.5 text-[13px] font-medium transition-colors',
                  status === v ? 'text-[var(--primary)]' : 'text-[var(--muted)] hover:text-[var(--foreground)]')}>
                {v || '全部'}{count > 0 && <span className="ml-1.5 text-[11px] text-[var(--muted-foreground)]">{count}</span>}
                {status === v && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[var(--primary)]" />}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-4 py-2.5">
          <div className="flex h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5">
            <Search className="size-3.5 text-[var(--muted)]" />
            <input className="w-44 bg-transparent text-[12px] outline-none" aria-label="搜索预约"
              placeholder="预约号、站点或单据号" value={query}
              onChange={e => { setQuery(e.target.value); setPage(1); }} />
            {query && <button type="button" aria-label="清除" onClick={() => { setQuery(''); setPage(1); }}><X className="size-3 text-[var(--muted)]" /></button>}
          </div>
          <select className={pill} value={kindFilter} onChange={e => { setKindFilter(e.target.value); setPage(1); }}>
            <option value="">全部类型</option><option value="取货">预约取货</option><option value="送货">预约送货</option>
          </select>
          <select className={pill} value={scenarioFilter} onChange={e => { setScenarioFilter(e.target.value); setPage(1); }}>
            <option value="">全部场景</option>
            {Object.keys(scenarios).map(v => <option key={v}>{v}</option>)}
          </select>
          {isFiltered && (
            <button type="button" className="px-3 text-[12px] text-[var(--muted)] hover:text-[var(--foreground)]"
              onClick={() => { setQuery(''); setKindFilter(''); setScenarioFilter(''); setPage(1); }}>清除筛选</button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse whitespace-nowrap text-left text-[13px]">
            <thead className="bg-[var(--surface-subtle)] text-[11px] font-semibold tracking-[0.08em] text-[var(--muted-foreground)]">
              <tr>{['预约单', '仓库 / 站点', '关联单据', '司机 / 车辆', '预约时间', '状态'].map(l =>
                <th key={l} scope="col" className="px-4 py-2.5">{l}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rows.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(item => (
                <tr key={item.id} className="transition-colors hover:bg-[var(--surface-subtle)]">
                  <td className="px-4 py-3">
                    <button className="font-semibold text-[var(--primary)] hover:underline" onClick={() => setDetail(item.id)}>{item.id}</button>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                      预约{item.kind} · {item.scenario}
                    </div>
                  </td>
                  <td className="px-4 py-3">{item.site}</td>
                  <td className="max-w-64 px-4 py-3">
                    <div className="truncate font-medium" title={item.documents}>{item.documents}</div>
                  </td>
                  <td className="px-4 py-3">
                    {item.contact
                      ? <><div>{item.contact}</div><div className="mt-0.5 text-[11px] text-[var(--muted)]">{item.plate || item.phone}</div></>
                      : <span className="text-[var(--muted)]">—</span>}
                  </td>
                  <td className="px-4 py-3 text-[12px]">
                    <div>{item.date}</div>
                    <div className="mt-0.5 text-[var(--muted)]">{item.slot}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={cn('inline-flex rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset', badgeStyles[item.status])}>{item.status}</span>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td className="px-4 py-14 text-center text-[var(--muted)]" colSpan={6}>{items.length ? '没有符合条件的预约' : '暂无预约'}</td></tr>}
            </tbody>
          </table>
        </div>

        <footer className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-3 text-[12px] text-[var(--muted)]">
          <span>共 {rows.length} 条</span>
          <div className="flex items-center gap-2">
            <button type="button" className={pill} aria-label="上一页" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft className="size-3.5" /></button>
            <span>{currentPage} / {totalPages}</span>
            <button type="button" className={pill} aria-label="下一页" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}><ChevronRight className="size-3.5" /></button>
          </div>
        </footer>
      </div>

      {/* 编辑 / 详情 Modal */}
      {(draft || active) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4">
          <div role="dialog" aria-modal aria-labelledby="apt-modal-title"
            className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-xl bg-[var(--surface)] p-6 shadow-xl">
            <h2 id="apt-modal-title" className="mb-4 text-lg font-semibold">{draft ? '改约' : active?.id}</h2>

            {draft ? (
              <form onSubmit={submitModal} className="space-y-5">
                <ol aria-label="预约步骤" className="grid grid-cols-3 gap-2 border-b border-[var(--border)] pb-3 text-sm">
                  {['类型与站点', '单据与联系人', '到仓时段'].map((l, i) => (
                    <li key={l} aria-current={step === i ? 'step' : undefined}
                      className={step === i ? 'font-semibold text-[var(--primary)]' : 'text-[var(--muted)]'}>{i + 1}. {l}</li>
                  ))}
                </ol>
                {draft.source && <p className="text-sm text-[var(--muted)]">来源单据 {draft.source}</p>}

                {step === 0 && (
                  <div className="space-y-4">
                    <fieldset>
                      <legend className="mb-2 text-sm font-medium">预约类型</legend>
                      <div className="grid grid-cols-2 gap-2">
                        {(['送货', '取货'] as const).map(v => (
                          <button key={v} type="button" disabled={Boolean(draft.source)} aria-pressed={draft.kind === v}
                            className={cn(ghostBtn, draft.kind === v && 'ring-1 ring-[var(--primary)] text-[var(--primary)]')}
                            onClick={() => setDraft({ ...draft, kind: v, documents: '', reference: '', date: '', slot: '' })}>预约{v}</button>
                        ))}
                      </div>
                    </fieldset>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-sm">履约场景
                        <select className={input} value={draft.scenario}
                          onChange={e => setDraft({ ...draft, scenario: e.target.value as Scenario, documents: '', reference: '', date: '', slot: '' })}>
                          {Object.keys(scenarios).map(v => <option key={v}>{v}</option>)}
                        </select>
                      </label>
                      <label className="space-y-1 text-sm">{draft.kind === '送货' ? '收货站点' : '取货站点'} *
                        <input className={input} required value={draft.site}
                          onChange={e => setDraft({ ...draft, site: e.target.value, date: '', slot: '' })} />
                      </label>
                    </div>
                  </div>
                )}

                {step === 1 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-sm sm:col-span-2">{docLabel} *
                      <input className={input} required value={draft.documents} placeholder="多单用逗号分隔"
                        onChange={e => setDraft({ ...draft, documents: e.target.value })} />
                    </label>
                    {draft.kind === '送货' && scenario?.reference && (
                      <label className="space-y-1 text-sm sm:col-span-2">{scenario.reference} *
                        <input className={input} required value={draft.reference}
                          onChange={e => setDraft({ ...draft, reference: e.target.value })} />
                      </label>
                    )}
                    {([{ key: 'contact', label: '联系人', required: true }, { key: 'phone', label: '联系电话', required: true }, { key: 'plate', label: '车牌号', required: false }] as const).map(f => (
                      <label key={f.key} className="space-y-1 text-sm">{f.label}{f.required ? ' *' : ''}
                        <input className={input} required={f.required} value={draft[f.key]}
                          onChange={e => setDraft({ ...draft, [f.key]: e.target.value })} />
                      </label>
                    ))}
                    {draft.scenario === 'UNIS' && <p className="text-sm text-[var(--muted)] sm:col-span-2">请按实际站点要求填写参考号。</p>}
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4">
                    <div className="rounded-lg bg-[var(--surface-subtle)] px-3 py-2 text-sm">
                      预约{draft.kind} · {draft.scenario} · {draft.site}
                    </div>
                    <label className="block space-y-1 text-sm">{amazon ? '最早可到仓日期' : '预约日期'} *
                      <input className={input} type="date" required value={draft.date}
                        onChange={e => setDraft({ ...draft, date: e.target.value, slot: '' })} />
                    </label>
                    {amazon && <label className="block space-y-1 text-sm">最早可到仓时间 *
                      <input className={input} type="time" required value={draft.earliestTime ?? ''}
                        onChange={e => setDraft({ ...draft, earliestTime: e.target.value, slot: '' })} />
                    </label>}
                    {draft.date && (!amazon || draft.earliestTime) && (
                      <fieldset>
                        <legend className="mb-2 text-sm">可约时段 *</legend>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {slots.filter(v => !amazon || v.slice(0, 5) >= (draft.earliestTime ?? '')).map(v => {
                            const blocked = unavailable(v);
                            return <button key={v} type="button" disabled={blocked} aria-pressed={draft.slot === v}
                              className={cn(ghostBtn, blocked ? 'opacity-45' : draft.slot === v ? 'ring-1 ring-[var(--primary)] text-[var(--primary)]' : '')}
                              onClick={() => setDraft({ ...draft, slot: v })}>{v}{blocked ? ' · 已约满' : ''}</button>;
                          })}
                        </div>
                      </fieldset>
                    )}
                    {amazon && draft.earliestTime && !slots.some(v => v.slice(0, 5) >= draft.earliestTime!) &&
                      <p className="text-sm text-[var(--muted)]">该时间之后没有演示时段，请选择下一天。</p>}
                    <p className="text-sm text-[var(--muted)]">
                      {autoConfirm ? '提交成功后生成预约号。' : '提交后进入待确认，确认后可用于到场签到。'}时段为原型演示数据。
                    </p>
                  </div>
                )}

                {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
                <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
                  <button type="button" className={ghostBtn} onClick={() => { setDraft(null); setStep(0); }}>关闭</button>
                  {step > 0 && <button type="button" className={ghostBtn} onClick={() => { setStep(step - 1); setError(''); }}>上一步</button>}
                  <button type="submit" className={primaryBtn}>{step < 2 ? '下一步' : autoConfirm ? '确认预约' : '提交申请'}</button>
                </div>
              </form>
            ) : active && (
              <>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  {Object.entries({ 状态: active.status, 类型: '预约' + active.kind, 履约场景: active.scenario, 来源单据: active.source, 站点: active.site, 关联单据: active.documents, 运输参考号: active.reference, 时段: active.date + ' ' + active.slot, 联系人: active.contact, 电话: active.phone, 车牌: active.plate })
                    .map(([label, value]) => value && (
                      <div key={label}><dt className="text-[var(--muted)]">{label}</dt><dd className="break-words">{value}</dd></div>
                    ))}
                </dl>
                <div className="mt-6 flex flex-wrap justify-end gap-2">
                  <button className={ghostBtn} onClick={() => setDetail(null)}>关闭</button>
                  {(active.status === '待确认' || active.status === '已确认') && (
                    <><button className={ghostBtn} onClick={() => openEdit(active)}>改约</button>
                      <button className={ghostBtn} onClick={() => transition(active, '已取消')}>取消预约</button></>
                  )}
                  {active.status === '待确认' && <button className={primaryBtn} onClick={() => transition(active, '已确认')}>确认预约</button>}
                  {active.status === '已确认' && <button className={primaryBtn} onClick={() => transition(active, '已到场')}>到场签到</button>}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
