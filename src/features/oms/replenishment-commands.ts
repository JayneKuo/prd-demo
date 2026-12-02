import type { OmsSnapshot, CommandContext, Entity } from './types';
import type { InboundPlan, InboundOrder, OutboundDispatchBatch, OutboundOrder, OutboundPlan, PlatformAllocation, PurchaseOrder, ReplenishmentPlan, ReplenishmentPluginTask, TransferOrder } from './replenishment';
import { allocationTotal, destinationNeedsPlatform, itemTotal } from './replenishment';
import { planSourceDocuments, sourceMatchesInboundReason, validatePlanSources } from './inbound-plan-sources';

export type ReplenishmentCommand =
  | { type: 'replenishment_create'; plan: Omit<ReplenishmentPlan, keyof Entity | 'status' | 'createdAt'>; submit?: boolean }
  | { type: 'inbound_create'; plan: Omit<InboundPlan, keyof Entity | 'status' | 'createdAt'>; submit?: boolean }
  | { type: 'inbound_order_create_manual'; number: string; destinationWarehouseId: string; inboundReason?: InboundPlan['inboundReason']; plannedArrivalDate?: string; lines: import('./replenishment').ReplenishmentLine[] }
  | { type: 'inbound_submit'; inboundPlanId: string }
  | { type: 'inbound_approve'; inboundPlanId: string }
  | { type: 'inbound_start_processing'; inboundPlanId: string }
  | { type: 'inbound_confirm_destination'; inboundPlanId: string }
  | { type: 'inbound_cancel'; inboundPlanId: string; reason: string }
  | { type: 'inbound_advance_platform'; inboundPlanId: string; stage: 'request' | 'request_result' | 'packing_options' | 'packing_confirm' | 'packing_submit' | 'placement_options' | 'placement_confirm' | 'transport_options' | 'transport_confirm' | 'labels' | 'placement_direct' }
  | { type: 'inbound_update_boxes'; inboundPlanId: string; allocationId: string; boxes: import('./replenishment').PackingBox[] }
  | { type: 'inbound_confirm_packing'; inboundPlanId: string; allocationId: string; boxes?: import('./replenishment').PackingBox[] }
  | { type: 'inbound_select_packing_option'; inboundPlanId: string; optionId: string }
  | { type: 'inbound_select_placement_option'; inboundPlanId: string; optionId: string }
  | { type: 'inbound_select_transport_option'; inboundPlanId: string; allocationId: string; optionId: string }
  | { type: 'inbound_update_shipment_tracking'; inboundPlanId: string; allocationId: string; carrier: string; trackingNumber: string; shippedAt?: string }
  | { type: 'inbound_save_packing_boxes'; inboundPlanId: string; packingGroupBoxes: Record<string, import('./replenishment').PackingBox[]> }
  | { type: 'inbound_packing_boxes_submit'; inboundPlanId: string; packingGroupBoxes: Record<string, import('./replenishment').PackingBox[]> }
  | { type: 'inbound_confirm_all_transport'; inboundPlanId: string; selections: { allocationId: string; optionId: string }[] }
  | { type: 'replenishment_submit'; planId: string }
  | { type: 'replenishment_approve'; planId: string }
  | { type: 'replenishment_cancel'; planId: string; reason: string }
  | { type: 'inbound_request_platform'; inboundPlanId: string }
  | { type: 'inbound_generate_execution'; inboundPlanId: string }
  | { type: 'inbound_release_source'; inboundPlanId: string }
  | { type: 'inbound_record_direct_dispatch'; inboundPlanId: string; reference: string; carrier: string; trackingNumber: string; shippedAt?: string }
  | { type: 'inbound_receive'; inboundOrderId: string; received: number; damaged: number; reference: string }
  | { type: 'outbound_request_labels'; outboundOrderId: string; kind: 'platform_box' | 'platform_item' | 'oms_carton' | 'packing_list' }
  | { type: 'outbound_mark_dispatched'; outboundOrderId: string; batchId?: string; carrier: string; trackingNumber: string }
  | { type: 'unis_create_appointment'; inboundOrderId: string; inboundPlanId: string; warehouseId: string; carrier: string; deliveryType: 'live_delivery' | 'drop_off_delivery'; appointmentDate: string; appointmentTime: string }
  | { type: 'unis_send_driver_link'; appointmentId: string }
  | { type: 'unis_submit_vehicle_info'; appointmentId: string; vehicleInfo: { vehicleType: string; licensePlate: string; tractorCarrier?: string; usdot?: string; mcNumber?: string } }
  | { type: 'unis_submit_driver_info'; appointmentId: string; driverInfo: { phoneNumber: string; licenseNumber: string; firstName: string; lastName: string; middleName?: string } }
  | { type: 'unis_update_appointment_time'; appointmentId: string; appointmentDate: string; appointmentTime: string }
  | { type: 'unis_sync_yms_status'; appointmentId: string };

const entity = (s: OmsSnapshot, id: string): Entity => ({ tenantId: s.tenantId, companyId: s.companyId, merchantId: s.merchantId, id, revision: 1 });
const fail = (message: string): never => { throw new Error(message); };
const planFor = (s: OmsSnapshot, id: string) => s.replenishmentPlans?.find(v => v.id === id) ?? fail('补货计划不存在');
const inboundFor = (s: OmsSnapshot, id: string) => s.inboundPlansV2?.find(v => v.id === id) ?? fail('入库计划不存在');
const nowIso = (ctx: CommandContext) => new Date(ctx.now).toISOString();

function recordBatchShipment(s: OmsSnapshot, order: OutboundOrder, batch: OutboundDispatchBatch, shippedAt: string) {
  batch.shippedAt = shippedAt;
  if (batch.inboundPlanId && batch.receiptLines && !batch.inboundOrderId) {
    const plan = inboundFor(s, batch.inboundPlanId);
    const receipt: InboundOrder = {
      ...entity(s, 'in:dispatch:' + order.id + ':' + batch.id),
      number: 'IN-' + plan.number.replace(/^IP-?/, '') + '-' + (plan.inboundOrderIds.length + 1),
      inboundPlanId: plan.id, allocationId: batch.allocationId, destinationCode: batch.destinationCode,
      lines: batch.receiptLines, status: 'shipped', expectedQuantity: allocationTotal(batch.receiptLines),
      receivedQuantity: 0, damagedQuantity: 0, shortQuantity: 0,
    };
    s.inboundOrders!.push(receipt); plan.inboundOrderIds.push(receipt.id);
    batch.inboundOrderId = receipt.id;
    if (plan.status === 'executing') plan.status = 'receiving';
    plan.revision++;
  }
  if (order.lines.every(line => (order.dispatchBatches ?? []).filter(item => item.shippedAt).flatMap(item => item.lines)
    .filter(item => item.lineId === line.lineId).reduce((total, item) => total + item.quantity, 0) >= line.quantity)) {
    order.status = 'shipped'; order.dispatchedAt = shippedAt;
  }
  order.revision++;
}

export function executeReplenishment(current: OmsSnapshot, command: ReplenishmentCommand, context: CommandContext): OmsSnapshot {
  if (!current.merchantId || current.merchantId === 'all') fail('业务操作必须归属具体商家');
  if (!context.canWrite) fail('当前角色没有操作权限');
  if (context.expectedRevision !== undefined && current.revision !== context.expectedRevision) fail('业务记录已变化，请刷新后重试');
  if (current.commandIds.includes(context.id)) return current;
  const s = structuredClone(current);
  s.replenishmentPlans ??= []; s.transferOrders ??= []; s.purchaseOrders ??= []; s.inboundPlansV2 ??= []; s.platformAllocations ??= [];
  s.outboundPlans ??= []; s.inboundOrders ??= []; s.outboundOrdersV2 ??= []; s.replenishmentPluginTasks ??= []; s.unisAppointments ??= [];
  let target = '';
  if (command.type === 'inbound_create') {
    const p = command.plan;
    if (!p.number.trim() || !p.lines.length || !p.destinationType || !p.sourceType) fail('入库计划必须填写编号、发货方、收货目标和商品');
    const existingFixedInbound = !destinationNeedsPlatform(p.destinationType) && p.lines.every(line => line.source?.type === 'inbound_order' || line.source?.type === 'transfer_order');
    if (!existingFixedInbound && (!p.sourceAddress?.address1?.trim() || !p.sourceAddress.country?.trim())) fail('入库计划必须填写一个真实发货地址');
    if (!p.lines.every(l => Number.isSafeInteger(l.quantity) && l.quantity > 0 && l.sku.trim())) fail('入库计划商品数量无效');
    if (p.destinationType === 'amazon_fba' && (!p.connectionId || !p.site)) fail('Amazon FBA 入库计划必须选择连接和站点');
    if (p.plannedShipDate && p.plannedArrivalDate && p.plannedArrivalDate < p.plannedShipDate) fail('预计到仓日期不能早于计划发货日期');
    const hasLinkedLines = p.lines.some(line => line.source);
    if (p.origin === 'linked' && !hasLinkedLines) fail('请关联至少一张来源单据');
    if (p.origin === 'standalone' && hasLinkedLines) fail('无来源单据的计划不能引用单据明细');
    validatePlanSources(s, p);
    if (hasLinkedLines) {
      const documents = planSourceDocuments(s);
      if (!p.inboundReason || p.lines.some(line => {
        const ref = line.source;
        const doc = documents.find(item => item.document.id === ref?.documentId && item.document.type === ref?.type);
        return !doc || !sourceMatchesInboundReason(doc, p.inboundReason!);
      })) fail('来源单据与入库类型不匹配');
    }
    target = `ip:${context.id}`;
    s.inboundPlansV2.push({ ...entity(s, target), ...p, status: command.submit ? 'pending_approval' : 'draft', platformStage: 'not_started', pluginStatus: 'not_submitted', createdAt: nowIso(context), allocationIds: p.allocationIds?.length ? p.allocationIds : [], inboundOrderIds: p.inboundOrderIds?.length ? p.inboundOrderIds : [], outboundPlanIds: p.outboundPlanIds?.length ? p.outboundPlanIds : [] });
  } else if (command.type === 'inbound_order_create_manual') {
    if (!command.number.trim() || !command.destinationWarehouseId || !command.lines.length ||
      command.lines.some(line => !line.sku.trim() || !Number.isSafeInteger(line.quantity) || line.quantity <= 0)) fail('请核对入库单收货仓及商品数量');
    if (s.inboundOrders.some(order => order.number === command.number)) fail('入库单号已存在');
    target = 'in:manual:' + context.id;
    s.inboundOrders.push({
      ...entity(s, target), number: command.number, destinationCode: command.destinationWarehouseId, inboundReason: command.inboundReason, plannedArrivalDate: command.plannedArrivalDate,
      standaloneLines: command.lines, lines: command.lines.map(line => ({ lineId: line.id, quantity: line.quantity })),
      status: 'planned', expectedQuantity: itemTotal(command.lines), receivedQuantity: 0, damagedQuantity: 0, shortQuantity: 0,
    });
  } else if (command.type === 'inbound_submit') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (inbound.status !== 'draft') fail('只有草稿状态的入库计划可以提交');
    if ((!inbound.lines.every(line => line.source?.type === 'inbound_order' || line.source?.type === 'transfer_order') || destinationNeedsPlatform(inbound.destinationType)) && !inbound.sourceAddress?.address1?.trim()) fail('请先补充唯一发货地址');
    validatePlanSources(s, inbound, inbound.id);
    inbound.status = 'pending_approval'; inbound.revision++;
  } else if (command.type === 'inbound_approve') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (inbound.status !== 'pending_approval') fail('只有待审批的入库计划可以审批');
    validatePlanSources(s, inbound, inbound.id);
    inbound.status = 'approved'; inbound.platformStage = 'not_started'; inbound.confirmedAt = nowIso(context); inbound.revision++;
  } else if (command.type === 'inbound_start_processing') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (inbound.status !== 'approved') fail('只有已审批的入库计划可以开始办理');
    if (destinationNeedsPlatform(inbound.destinationType)) {
      // FBA / TikTok / Walmart：合并「开始办理」+「申请入仓」，一次点击完成
      inbound.status = 'awaiting_platform';
      inbound.platformStage = 'request_submitted';
      inbound.platformOperationId = `op-${inbound.number}-request`;
      inbound.platform = { provider: inbound.destinationType, externalStatus: 'request_submitted', syncedAt: nowIso(context) };
      inbound.pluginStatus = 'submitting';
    } else {
      // OMS 自营仓 / 三方仓：无需申请平台，直接进入待执行状态
      inbound.status = 'ready_for_execution';
    }
    inbound.revision++;
  } else if (command.type === 'inbound_confirm_destination') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!['preparing', 'ready_for_execution'].includes(inbound.status)) fail('当前状态不可确认收货目标');
    inbound.status = 'ready_for_execution'; inbound.revision++;
  } else if (command.type === 'inbound_cancel') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!command.reason.trim()) fail('取消入库计划必须填写原因');
    if (inbound.lines.some(line => line.source) && (inbound.inboundOrderIds.length || inbound.outboundPlanIds.length)) fail('请先处理关联的执行单据');
    if (!['draft', 'pending_approval', 'approved', 'preparing', 'awaiting_platform', 'packing_options', 'packing', 'placement_options', 'transport_preparing', 'platform_confirmed', 'ready_for_execution', 'executing'].includes(inbound.status)) fail('当前状态不允许取消入库计划');
    inbound.status = 'cancelled'; inbound.revision++;
  } else if (command.type === 'inbound_advance_platform') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!destinationNeedsPlatform(inbound.destinationType)) fail('自有仓或三方仓不需要平台流程');
    const stage = command.stage;
    const next: Record<typeof stage, InboundPlan['status']> = { request: 'awaiting_platform', request_result: 'awaiting_platform', packing_options: 'packing', packing_confirm: 'packing', packing_submit: 'placement_options', placement_options: 'placement_options', placement_confirm: 'transport_preparing', transport_options: 'transport_preparing', transport_confirm: 'ready_for_execution', labels: 'ready_for_execution', placement_direct: 'placement_options' };
    if (!['awaiting_platform', 'packing_options', 'packing', 'placement_options', 'transport_preparing', 'platform_confirmed', 'ready_for_execution'].includes(inbound.status)) fail('当前平台节点不可执行');
    if (stage === 'packing_options' && inbound.platformStage !== 'request_confirmed') fail('平台申请尚未受理，不能获取包装方案');
    if (stage === 'request_result' && inbound.platformStage !== 'request_submitted') fail('没有待查询的平台申请');
    if (stage === 'placement_direct' && inbound.platformStage !== 'request_confirmed') fail('平台申请尚未受理');
    inbound.platformStage = stage === 'request' ? 'request_submitted' : stage === 'request_result' ? 'request_confirmed' : stage === 'packing_options' ? 'packing_confirmed' : stage === 'packing_confirm' ? 'packing_confirmed' : stage === 'packing_submit' ? 'placement_options_ready' : stage === 'placement_options' ? 'placement_options_ready' : stage === 'placement_confirm' ? 'placement_confirmed' : stage === 'transport_options' ? 'transport_options_ready' : stage === 'transport_confirm' ? 'transport_confirmed' : 'labels_ready';
    inbound.platformOperationId = `op-${inbound.number}-${stage}`;
    if (stage === 'request') inbound.platform = { provider: inbound.destinationType, externalStatus: 'request_submitted', syncedAt: nowIso(context) };
    if (stage === 'request_result') {
      inbound.platform = { ...inbound.platform, provider: inbound.destinationType, externalStatus: 'request_confirmed', externalPlanId: `FBA-INBD-${inbound.number.replace(/^IP-/, '')}`, syncedAt: nowIso(context) };
      inbound.pluginStatus = 'success';
    }
    inbound.status = next[stage];

    // ── 模拟平台返回数据 ──────────────────────────────────────────────────────
    const expiresAt = new Date(new Date(nowIso(context)).getTime() + 24 * 3600 * 1000).toISOString();

    if (stage === 'packing_options') {
      // 平台返回包装方案选项（2个）
      inbound.packingOptions = ([
        {
          id: `po:${inbound.id}:1`,
          externalOptionId: 'FBA-PKG-OPT-001',
          label: '标准分组（推荐）',
          packingGroups: [{
            id: `pg:${inbound.id}:1a`, externalGroupId: 'PG-STANDARD',
            lines: inbound.lines.map(l => ({ lineId: l.id, quantity: l.quantity })),
            supportedTransportModes: ['SPD', 'LTL'] as ('SPD' | 'LTL' | 'FTL')[],
          }],
          fees: [] as { currency: string; amount: number; type: string }[],
          expiresAt,
        },
        ...(inbound.lines.length > 1 ? [{
          id: `po:${inbound.id}:2`,
          externalOptionId: 'FBA-PKG-OPT-002',
          label: '按品类分组',
          packingGroups: inbound.lines.map((l, i) => ({
            id: `pg:${inbound.id}:2${String.fromCharCode(97 + i)}`,
            externalGroupId: `PG-SPLIT-${i + 1}`,
            lines: [{ lineId: l.id, quantity: l.quantity }],
            supportedTransportModes: ['SPD'] as ('SPD' | 'LTL' | 'FTL')[],
          })),
          fees: [{ currency: 'USD', amount: 15, type: '分组处理费' }],
          expiresAt,
        }] : []),
      ] as import('./replenishment').FbaPackingOption[]);
    }

    if (stage === 'packing_submit') {
      // 平台返回分仓方案（2个选项：双仓 or 单仓）
      const half1 = inbound.lines.map(l => ({ lineId: l.id, quantity: Math.max(1, Math.ceil(l.quantity / 2)) }));
      const half2 = inbound.lines.map(l => ({ lineId: l.id, quantity: Math.max(0, l.quantity - Math.max(1, Math.ceil(l.quantity / 2))) }));
      inbound.placementOptions = [
        {
          id: `place:${inbound.id}:1`,
          externalOptionId: 'FBA-PLACE-OPT-001',
          shipments: [
            { externalShipmentId: `FBA-${inbound.number}-SHP-1`, destinationCode: 'AMAZON-FC-PHX', destinationName: 'Amazon FC Phoenix (PHX7)', actualDestAddress: { name: 'Amazon FC Phoenix (PHX7)', address1: '700 Demo Fulfillment Way', city: 'Phoenix', country: 'US' }, lines: half1 },
            { externalShipmentId: `FBA-${inbound.number}-SHP-2`, destinationCode: 'AMAZON-FC-ORD', destinationName: 'Amazon FC Chicago (ORD4)', actualDestAddress: { name: 'Amazon FC Chicago (ORD4)', address1: '400 Demo Fulfillment Way', city: 'Chicago', country: 'US' }, lines: half2 },
          ],
          fees: [],
          expiresAt,
        },
        {
          id: `place:${inbound.id}:2`,
          externalOptionId: 'FBA-PLACE-OPT-002',
          shipments: [
            { externalShipmentId: `FBA-${inbound.number}-SHP-A`, destinationCode: 'AMAZON-FC-LAX', destinationName: 'Amazon FC Los Angeles (LAX9)', actualDestAddress: { name: 'Amazon FC Los Angeles (LAX9)', address1: '900 Demo Fulfillment Way', city: 'Los Angeles', country: 'US' }, lines: inbound.lines.map(l => ({ lineId: l.id, quantity: l.quantity })) },
          ],
          fees: [{ currency: 'USD', amount: 28.50, type: '单仓运费折扣' }],
          discount: [{ currency: 'USD', amount: 28.50 }],
          expiresAt,
        },
      ];
    }

    if (stage === 'placement_direct') {
      // 先分仓再装箱：直接生成分仓方案，跳过装箱
      const expiry2 = new Date(new Date(nowIso(context)).getTime() + 24 * 3600 * 1000).toISOString();
      inbound.placementOptions = [
        {
          id: `place:${inbound.id}:1`,
          externalOptionId: 'FBA-PLACE-OPT-001',
          shipments: [
            { externalShipmentId: `FBA-${inbound.number}-SHP-1`, destinationCode: 'AMAZON-FC-PHX', destinationName: 'Amazon FC Phoenix (PHX7)', actualDestAddress: { name: 'Amazon FC Phoenix (PHX7)', address1: '700 Demo Fulfillment Way', city: 'Phoenix', country: 'US' }, lines: inbound.lines.map(l => ({ lineId: l.id, quantity: Math.ceil(l.quantity / 2) })) },
            { externalShipmentId: `FBA-${inbound.number}-SHP-2`, destinationCode: 'AMAZON-FC-ORD', destinationName: 'Amazon FC Chicago (ORD4)', actualDestAddress: { name: 'Amazon FC Chicago (ORD4)', address1: '400 Demo Fulfillment Way', city: 'Chicago', country: 'US' }, lines: inbound.lines.map(l => ({ lineId: l.id, quantity: Math.max(0, l.quantity - Math.max(1, Math.ceil(l.quantity / 2))) })) },
          ],
          fees: [],
          expiresAt: expiry2,
        },
        {
          id: `place:${inbound.id}:2`,
          externalOptionId: 'FBA-PLACE-OPT-002',
          shipments: [
            { externalShipmentId: `FBA-${inbound.number}-SHP-A`, destinationCode: 'AMAZON-FC-LAX', destinationName: 'Amazon FC Los Angeles (LAX9)', actualDestAddress: { name: 'Amazon FC Los Angeles (LAX9)', address1: '900 Demo Fulfillment Way', city: 'Los Angeles', country: 'US' }, lines: inbound.lines.map(l => ({ lineId: l.id, quantity: l.quantity })) },
          ],
          fees: [{ currency: 'USD', amount: 28.50, type: '单仓运费折扣' }],
          discount: [{ currency: 'USD', amount: 28.50 }],
          expiresAt: expiry2,
        },
      ];
      inbound.platformStage = 'placement_options_ready';
    }

    if (stage === 'transport_options') {
      // 平台为每票货件返回运输方案
      const allocs = s.platformAllocations?.filter(a => inbound.allocationIds.includes(a.id)) ?? [];
      const arrivalDate = new Date(new Date(nowIso(context)).getTime() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const arrivalDateLtl = new Date(new Date(nowIso(context)).getTime() + 10 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      inbound.transportOptions = {};
      allocs.forEach(alloc => {
        const suffix = alloc.externalShipmentId?.slice(-4) ?? alloc.id.slice(-4);
        inbound.transportOptions![alloc.id] = [
          { id: `tr:${alloc.id}:spd`, externalOptionId: `SPD-${suffix}`, mode: 'SPD', carrier: 'UPS', serviceType: 'Ground', isPartnered: true, quote: { currency: 'USD', amount: 42.80, expiresAt }, estimatedArrival: arrivalDate },
          { id: `tr:${alloc.id}:ltl`, externalOptionId: `LTL-${suffix}`, mode: 'LTL', carrier: 'XPO Logistics', serviceType: 'LTL Standard', isPartnered: false, estimatedArrival: arrivalDateLtl },
        ];
      });
    }
    if (stage === 'placement_confirm') {
      const first = Math.ceil(itemTotal(inbound.lines) / 2); const second = itemTotal(inbound.lines) - first; const chunks = second > 0 ? [first, second] : [first];
      inbound.allocationIds = []; chunks.forEach((quantity, index) => { const allocation: PlatformAllocation = { ...entity(s, `allocation:${inbound.id}:${index + 1}`), inboundPlanId: inbound.id, externalShipmentId: `PLATFORM-SHIP-${inbound.number}-${index + 1}`, destinationCode: `${inbound.destinationType.toUpperCase()}-DEST-${index + 1}`, lines: [{ lineId: inbound.lines[0].id, quantity }], status: 'confirmed', sourceExecutionIds: [] }; s.platformAllocations!.push(allocation); inbound.allocationIds.push(allocation.id); }); inbound.platform = { provider: inbound.destinationType, externalPlanId: `PLATFORM-${inbound.number}`, externalStatus: 'placement_confirmed', syncedAt: nowIso(context) };
    }
    if (stage === 'labels') {
      inbound.labelsReady = true;
      // 获取标签时，回填承运信息 + 为 SEND 合作承运商生成追踪号 + 创建标签对象（供 UI 预览下载）
      const labelAllocs = s.platformAllocations?.filter(a => inbound.allocationIds.includes(a.id)) ?? [];
      labelAllocs.forEach(la => {
        const optionId = inbound.selectedTransportOptions?.[la.id];
        const opt = inbound.transportOptions?.[la.id]?.find(o => o.id === optionId);
        if (opt) {
          const seed = (la.externalShipmentId ?? la.id).replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(-8).padStart(8, '0');
          const autoTracking = opt.isPartnered && opt.mode === 'SPD' && !la.transport?.trackingNumber
            ? `1Z${seed}00000001` : la.transport?.trackingNumber;
          la.transport = {
            ...(la.transport ?? {}),
            mode: la.transport?.mode ?? opt.mode,
            carrier: la.transport?.carrier ?? opt.carrier,
            estimatedArrival: la.transport?.estimatedArrival ?? opt.estimatedArrival,
            ...(autoTracking ? { trackingNumber: autoTracking } : {}),
          };
          const shipId = (la.externalShipmentId ?? la.id).replace(/[^A-Z0-9\-]/gi, '');
          la.labels = [
            { id: `lbl:${la.id}:box`, kind: 'platform_box' as const, fileName: `${shipId}-box-label.pdf`,    status: 'ready' as const, downloadUrl: `/demo-labels/${shipId}-box.pdf`,    readyAt: nowIso(context) },
            { id: `lbl:${la.id}:pl`,  kind: 'packing_list' as const, fileName: `${shipId}-packing-list.pdf`, status: 'ready' as const, downloadUrl: `/demo-labels/${shipId}-pl.pdf`,     readyAt: nowIso(context) },
          ];
          la.revision = (la.revision ?? 1) + 1;
        }
      });
    }
    inbound.revision++;
  } else if (command.type === 'replenishment_create') {
    const p = command.plan;
    if (!p.number.trim() || !p.lines.length || !p.destinationType || !p.sourceType) fail('补货计划必须填写编号、来源、目标和商品');
    if (!p.lines.every(l => Number.isSafeInteger(l.quantity) && l.quantity > 0 && l.sku.trim())) fail('补货计划商品数量无效');
    target = `rp:${context.id}`;
    s.replenishmentPlans.push({ ...entity(s, target), ...p, status: command.submit ? 'pending_approval' : 'draft', createdAt: nowIso(context) });
  } else if (command.type === 'replenishment_submit') {
    const p = planFor(s, command.planId); target = p.id;
    if (p.status !== 'draft') fail('只有草稿状态的补货计划可以提交审批');
    p.status = 'pending_approval'; p.revision++;
  } else if (command.type === 'replenishment_approve') {
    const p = planFor(s, command.planId); target = p.id;
    if (p.status !== 'pending_approval') fail('只有待审批的补货计划可以审批');
    p.status = 'approved'; p.approvedAt = nowIso(context); p.revision++;
    const inboundId = `ip:${p.id}`;
    const inbound: InboundPlan = { ...entity(s, inboundId), number: `IP-${p.number.replace(/^RP-?/, '')}`, replenishmentPlanId: p.id, sourceType: p.sourceType, destinationType: p.destinationType, destinationWarehouseId: p.destinationWarehouseId, connectionId: p.connectionId, site: p.site, lines: structuredClone(p.lines), status: destinationNeedsPlatform(p.destinationType) ? 'awaiting_platform' : 'ready_for_execution', allocationIds: [], inboundOrderIds: [], outboundPlanIds: [], purchaseOrderId: p.purchaseOrderId, createdAt: nowIso(context) };
    s.inboundPlansV2.push(inbound); p.inboundPlanId = inboundId; p.status = 'inbound_planning'; p.revision++;
    if (p.sourceType === 'transfer') {
      if (!p.sourceWarehouseId || !p.destinationWarehouseId) fail('调拨补货必须填写来源仓和目标仓');
      const transfer: TransferOrder = { ...entity(s, `to:${p.id}`), number: `TR-${p.number.replace(/^RP-?/, '')}`, replenishmentPlanId: p.id, sourceWarehouseId: p.sourceWarehouseId!, destinationWarehouseId: p.destinationWarehouseId!, lines: structuredClone(p.lines), status: 'planned' };
      s.transferOrders.push(transfer); p.transferOrderId = transfer.id;
    } else if (p.sourceType === 'purchase') {
      if (!p.supplierId) fail('采购补货必须选择供应商');
      const po: PurchaseOrder = { ...entity(s, `po:${p.id}`), number: `PO-${p.number.replace(/^RP-?/, '')}`, replenishmentPlanId: p.id, supplierId: p.supplierId!, destinationWarehouseId: p.destinationWarehouseId, lines: structuredClone(p.lines), status: 'planned' };
      s.purchaseOrders.push(po); p.purchaseOrderId = po.id; inbound.purchaseOrderId = po.id;
    }
  } else if (command.type === 'replenishment_cancel') {
    const p = planFor(s, command.planId); target = p.id;
    if (!command.reason.trim()) fail('取消补货计划必须填写原因');
    if (!['draft', 'pending_approval', 'approved', 'inbound_planning'].includes(p.status)) fail('当前状态不允许取消补货计划');
    p.status = 'cancelled'; p.revision++;
    if (p.inboundPlanId) { const inbound = s.inboundPlansV2!.find(v => v.id === p.inboundPlanId); if (inbound && ['draft', 'awaiting_platform', 'ready_for_execution'].includes(inbound.status)) { inbound.status = 'cancelled'; inbound.revision++; } }
  } else if (command.type === 'inbound_request_platform') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!destinationNeedsPlatform(inbound.destinationType)) fail('该目标仓不需要平台入仓协调');
    if (!['awaiting_platform', 'exception'].includes(inbound.status)) fail('当前入库计划不可提交平台处理');
    const key = `${inbound.id}:create_platform_inbound`;
    if (!s.replenishmentPluginTasks.some(t => t.idempotencyKey === key && t.status !== 'failed')) {
      const task: ReplenishmentPluginTask = { ...entity(s, `plugin:${context.id}`), operation: 'create_platform_inbound', inboundPlanId: inbound.id, provider: inbound.destinationType, status: 'queued', idempotencyKey: key, requestedAt: nowIso(context), request: { lines: inbound.lines } };
      s.replenishmentPluginTasks.push(task); inbound.status = 'awaiting_platform'; inbound.revision++;
    }
  } else if (command.type === 'inbound_generate_execution') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!['ready_for_execution'].includes(inbound.status)) fail('必须先确认运输方案后才能生成执行单');
    if (destinationNeedsPlatform(inbound.destinationType) && !inbound.labelsReady) fail('请先获取标签后再生成执行单');
    if (inbound.inboundOrderIds.length) fail('执行单据已处理');
    validatePlanSources(s, inbound, inbound.id);
    const reusableIds = [...new Set(inbound.lines.flatMap(line => line.source?.type === 'inbound_order' ? [line.source.documentId] : []))];
    const pendingLines = inbound.lines.filter(line => line.source?.type !== 'inbound_order');
    if (reusableIds.length) {
      const allocations = s.platformAllocations.filter(item => inbound.allocationIds.includes(item.id));
      for (const id of reusableIds) {
        const order = s.inboundOrders.find(item => item.id === id) ?? fail('原入库单不存在');
        const lineIds = new Set(inbound.lines.filter(line => line.source?.documentId === id).map(line => line.id));
        const matching = allocations.filter(item => item.lines.some(line => lineIds.has(line.lineId) && line.quantity > 0));
        if (destinationNeedsPlatform(inbound.destinationType) && matching.length !== 1) fail(order.number + ' 对应多个平台货件，请先处理原入库单');
        const destination = matching[0]?.destinationCode ?? inbound.destinationWarehouseId;
        if (order.destinationCode !== destination) fail(order.number + ' 的收货仓与确认结果不一致，请先处理原入库单');
        inbound.inboundOrderIds.push(order.id);
      }
    }
    if (pendingLines.length) for (const allocationId of inbound.allocationIds.length ? inbound.allocationIds : [undefined]) {
      const allocation = allocationId ? s.platformAllocations!.find(v => v.id === allocationId) : undefined;
      const lines = allocation?.lines ?? pendingLines.map(l => ({ lineId: l.id, quantity: l.quantity }));
      const transferLines = new Map<string, typeof lines>();
      for (const line of lines) {
        const source = inbound.lines.find(item => item.id === line.lineId)?.source;
        if (source?.type !== 'transfer_order') continue;
        const group = transferLines.get(source.documentId) ?? [];
        group.push({ ...line, lineId: source.lineId });
        transferLines.set(source.documentId, group);
      }
      const inboundOrder: InboundOrder = { ...entity(s, `in:${inbound.id}:${inbound.inboundOrderIds.length + 1}`), number: `IN-${inbound.number.replace(/^IP-?/, '')}-${inbound.inboundOrderIds.length + 1}`, inboundPlanId: inbound.id, allocationId: allocation?.id, destinationCode: allocation?.destinationCode ?? inbound.destinationWarehouseId, lines, status: 'planned', expectedQuantity: allocationTotal(lines), receivedQuantity: 0, damagedQuantity: 0, shortQuantity: 0 };
      if (!transferLines.size) {
        s.inboundOrders!.push(inboundOrder); inbound.inboundOrderIds.push(inboundOrder.id);
      }
      const outboundPlan: OutboundPlan = { ...entity(s, `op:${inbound.id}:${inbound.outboundPlanIds.length + 1}`), number: `OP-${inbound.number.replace(/^IP-?/, '')}-${inbound.outboundPlanIds.length + 1}`, inboundPlanId: inbound.id, sourceType: inbound.sourceType, sourceWarehouseId: inbound.sourceWarehouseId ?? (inbound.replenishmentPlanId ? planFor(s, inbound.replenishmentPlanId).sourceWarehouseId : undefined), lines, status: 'planned', outboundOrderIds: [] };
      s.outboundPlans!.push(outboundPlan); inbound.outboundPlanIds.push(outboundPlan.id);
      for (const [transferId, sourceLines] of transferLines) {
        const transfer = s.transferOrders.find(item => item.id === transferId) ?? fail('来源调拨单不存在');
        const parent = s.inboundPlansV2.find(item => item.replenishmentPlanId === transfer.replenishmentPlanId);
        const candidates = transfer.outboundOrderId ? [transfer.outboundOrderId] :
          s.outboundPlans.filter(item => parent?.outboundPlanIds.includes(item.id)).flatMap(item => item.outboundOrderIds);
        const matches = s.outboundOrdersV2.filter(item => candidates.includes(item.id) && sourceLines.every(line => item.lines.some(original => original.lineId === line.lineId)));
        if (matches.length !== 1) fail(transfer.number + ' 待关联可回写的原出库单');
        const original = matches[0];
        if (original.status !== 'planned') fail(original.number + ' 的状态不允许回写，请先处理原出库单');
        if (original.inboundOrderId) fail(original.number + ' 已关联入库单，请先处理原执行单据');
        const address: InboundPlan['destinationAddress'] = allocation ? allocation.actualDestAddress : inbound.destinationAddress;
        if (!address?.address1 || address.pendingExternalConfirmation) fail('货件缺少已确认的收货地址');
        original.dispatchBatches ??= [];
        for (const line of sourceLines) {
          const previouslyAssigned = original.dispatchBatches.flatMap(item => item.lines).filter(item => item.lineId === line.lineId).reduce((total, item) => total + item.quantity, 0);
          const available = original.lines.find(item => item.lineId === line.lineId)?.quantity ?? 0;
          if (previouslyAssigned + line.quantity > available) fail(original.number + ' 的待安排数量不足');
        }
        const receiptLines = lines.filter(line => inbound.lines.some(item => item.id === line.lineId && item.source?.documentId === transferId));
        original.dispatchBatches.push({
          id: allocation?.id ?? outboundPlan.id, externalShipmentId: allocation?.externalShipmentId,
          destinationCode: inboundOrder.destinationCode, address, inboundPlanId: inbound.id,
          allocationId: allocation?.id, receiptLines, lines: sourceLines,
        });
        original.revision++;
        if (!outboundPlan.outboundOrderIds.includes(original.id)) outboundPlan.outboundOrderIds.push(original.id);
      }
      if (transferLines.size && allocation) allocation.sourceExecutionIds = [...outboundPlan.outboundOrderIds];
      if (!transferLines.size && !inbound.lines.some(line => line.source?.type === 'transfer_order') && ['transfer', 'own_warehouse', 'third_party_warehouse'].includes(inbound.sourceType) && outboundPlan.sourceWarehouseId) {
        const out: OutboundOrder = {
          ...entity(s, `out:${outboundPlan.id}`),
          number: `OUT-${inbound.number.replace(/^IP-?/, '')}-${outboundPlan.outboundOrderIds.length + 1}`,
          outboundPlanId: outboundPlan.id, inboundOrderId: inboundOrder.id,
          sourceWarehouseId: outboundPlan.sourceWarehouseId, destinationCode: inboundOrder.destinationCode,
          destinationAddress: allocation?.actualDestAddress ?? inbound.destinationAddress,
          lines, packageIds: [], status: 'planned',
          // 标签已就绪时，预建出库单标签对象（供出库单页直接下载）
          ...(inbound.labelsReady ? {
            labels: [
              { id: `lbl:${outboundPlan.id}:box`, kind: 'platform_box' as const, fileName: `${outboundPlan.id}-box-label.pdf`, status: 'ready' as const, downloadUrl: `/demo-labels/${outboundPlan.id}-box.pdf`, readyAt: nowIso(context) },
              { id: `lbl:${outboundPlan.id}:pl`,  kind: 'packing_list' as const, fileName: `${outboundPlan.id}-packing-list.pdf`, status: 'ready' as const, downloadUrl: `/demo-labels/${outboundPlan.id}-pl.pdf`, readyAt: nowIso(context) },
            ] satisfies import('./replenishment').OutboundLabel[],
          } : {}),
        };
        s.outboundOrdersV2!.push(out); outboundPlan.outboundOrderIds.push(out.id);
        if (allocation) allocation.sourceExecutionIds = [out.id];
      }
    }
    inbound.status = 'executing'; inbound.revision++;
  } else if (command.type === 'inbound_release_source') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!inbound.inboundOrderIds.length) fail('请先生成正式入库单');
    if (!['supplier', 'retailer'].includes(inbound.sourceType)) fail('该来源应通过出库单下发');
    if (!['executing', 'receiving'].includes(inbound.status)) fail('当前入库计划不可下发直发任务');
    inbound.sourceDispatchStatus = 'released'; inbound.revision++;
  } else if (command.type === 'inbound_record_direct_dispatch') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!['supplier', 'retailer'].includes(inbound.sourceType)) fail('只有供应商或 Retailer 直发可登记直发');
    if (!inbound.inboundOrderIds.length) fail('请先生成正式入库单');
    if (!command.reference.trim() || !command.carrier.trim() || !command.trackingNumber.trim()) fail('发货凭证、承运商和运单号不能为空');
    inbound.sourceDispatchStatus = 'shipped'; inbound.sourceDispatchReference = command.reference.trim(); inbound.sourceDispatchCarrier = command.carrier.trim(); inbound.sourceDispatchTracking = command.trackingNumber.trim(); inbound.sourceDispatchedAt = command.shippedAt ?? nowIso(context); inbound.status = 'receiving'; inbound.revision++;
    s.inboundOrders!.filter(order => inbound.inboundOrderIds.includes(order.id)).forEach(order => { if (order.status === 'planned') { order.status = 'shipped'; order.revision++; } });
  } else if (command.type === 'inbound_update_boxes') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    const alloc = s.platformAllocations!.find(a => a.id === command.allocationId) ?? fail('货件不存在');
    if (alloc.inboundPlanId !== inbound.id) fail('货件不属于该入库计划');
    alloc.boxes = command.boxes;
    alloc.revision = (alloc.revision ?? 1) + 1;
    inbound.revision++;
  } else if (command.type === 'inbound_confirm_packing') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    const alloc = s.platformAllocations!.find(a => a.id === command.allocationId) ?? fail('货件不存在');
    // 支持内联传入 boxes，实现单步原子提交（避免双次 executeReplenishment 的 revision 冲突）
    if ('boxes' in command && command.boxes?.length) { alloc.boxes = command.boxes; alloc.revision = (alloc.revision ?? 1) + 1; }
    if (!alloc.boxes?.length) fail('请先填写装箱明细再确认');
    const totalPacked = (alloc.boxes ?? []).reduce((sum, box) =>
      sum + box.lines.reduce((s2, bl) => s2 + bl.quantity, 0), 0
    );
    const totalRequired = alloc.lines.reduce((sum, l) => sum + l.quantity, 0);
    if (totalPacked !== totalRequired) fail(`装箱件数（${totalPacked}）与分配件数（${totalRequired}）不一致`);
    // placement_first 模式：所有货件均完成装箱后，自动推进至待确认运输
    if (inbound.shipmentMode === 'placement_first' && inbound.status === 'packing') {
      const allocs = s.platformAllocations?.filter(a => inbound.allocationIds.includes(a.id)) ?? [];
      const allBoxed = allocs.every(a => (a.boxes?.length ?? 0) > 0);
      if (allBoxed) { inbound.status = 'transport_preparing'; inbound.platformStage = 'packing_confirmed'; }
    }
    inbound.revision++;
  } else if (command.type === 'inbound_select_packing_option') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!inbound.packingOptions?.length) fail('尚未获取包装方案');
    const opt = inbound.packingOptions!.find(o => o.id === command.optionId) ?? fail('包装方案不存在');
    inbound.selectedPackingOptionId = opt.id;
    inbound.status = 'packing'; inbound.platformStage = 'packing_confirmed'; inbound.revision++;
  } else if (command.type === 'inbound_select_placement_option') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!inbound.placementOptions?.length) fail('尚未获取分仓方案');
    const opt = inbound.placementOptions!.find(o => o.id === command.optionId) ?? fail('分仓方案不存在');
    inbound.selectedPlacementOptionId = opt.id;
    // 按选中方案生成 allocations
    inbound.allocationIds = [];
    s.platformAllocations ??= [];
    opt.shipments.filter(ship => allocationTotal(ship.lines) > 0).forEach((ship, idx) => {
      const a: import('./replenishment').PlatformAllocation = { ...entity(s, `alloc:${inbound.id}:${idx + 1}`), inboundPlanId: inbound.id, externalShipmentId: ship.externalShipmentId, destinationCode: ship.destinationCode, destinationName: ship.destinationName, actualDestAddress: ship.actualDestAddress, lines: ship.lines.filter(line => line.quantity > 0), status: 'confirmed', sourceExecutionIds: [] };
      s.platformAllocations!.push(a); inbound.allocationIds.push(a.id);
    });
    // placement_first：先分仓再装箱，确认分仓后进入装箱状态（逐票货件填写箱明细）
    // box_first：先装箱再分仓，分仓确认后直接进入待确认运输
    inbound.status = inbound.shipmentMode === 'placement_first' ? 'packing' : 'transport_preparing';
    inbound.platformStage = 'placement_confirmed';
    inbound.platform = { ...inbound.platform, provider: inbound.destinationType, externalStatus: 'placement_confirmed', syncedAt: nowIso(context) };
    inbound.revision++;
  } else if (command.type === 'inbound_select_transport_option') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    const opts = inbound.transportOptions?.[command.allocationId];
    if (!opts?.length) fail('尚未获取运输方案');
    const selOpt = opts!.find(o => o.id === command.optionId) ?? fail('运输方案不存在');
    inbound.selectedTransportOptions = { ...(inbound.selectedTransportOptions ?? {}), [command.allocationId]: command.optionId };
    // 将选定的运输方案信息回填到货件（模拟承运商确认）
    const selAlloc = s.platformAllocations?.find(a => a.id === command.allocationId);
    if (selAlloc) {
      const shipDate = new Date(context.now); shipDate.setDate(shipDate.getDate() + 1);
      const delivDays = selOpt.mode === 'LTL' ? 10 : 6;
      const delivDate = new Date(context.now); delivDate.setDate(delivDate.getDate() + delivDays);
      const delivDateStr = delivDate.toISOString().slice(0, 10);
      selAlloc.transport = {
        ...(selAlloc.transport ?? {}),
        mode: selOpt.mode,
        carrier: selOpt.carrier,
        scheduledPickup: shipDate.toISOString().slice(0, 10),
        estimatedArrival: selOpt.estimatedArrival ?? delivDateStr,
        deliveryWindow: selAlloc.transport?.deliveryWindow ?? { start: `${delivDateStr} 08:00`, end: `${delivDateStr} 12:00`, timezone: 'America/Los_Angeles' },
      };
      selAlloc.revision = (selAlloc.revision ?? 1) + 1;
    }
    // 如果所有货件都已选运输方案，推进到 ready_for_execution
    const allocs = s.platformAllocations?.filter(a => inbound.allocationIds.includes(a.id)) ?? [];
    const allConfirmed = allocs.every(a => inbound.selectedTransportOptions?.[a.id]);
    if (allConfirmed) { inbound.status = 'ready_for_execution'; inbound.platformStage = 'transport_confirmed'; }
    inbound.revision++;
  } else if (command.type === 'inbound_save_packing_boxes') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!['packing', 'packing_options'].includes(inbound.status)) fail('当前状态不支持保存装箱信息');
    inbound.packingGroupBoxes = command.packingGroupBoxes;
    inbound.revision++;
  } else if (command.type === 'inbound_packing_boxes_submit') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (!['packing', 'packing_options'].includes(inbound.status)) fail('当前状态不支持提交装箱信息');
    inbound.packingGroupBoxes = command.packingGroupBoxes;
    // 以下复用 packing_submit 阶段逻辑
    inbound.platformStage = 'placement_options_ready';
    inbound.platformOperationId = `op-${inbound.number}-packing_submit`;
    inbound.status = 'placement_options';
    const expiresAt = new Date(new Date(nowIso(context)).getTime() + 24 * 3600 * 1000).toISOString();
    const half1 = inbound.lines.map(l => ({ lineId: l.id, quantity: Math.ceil(l.quantity / 2) }));
    const half2 = inbound.lines.map(l => ({ lineId: l.id, quantity: Math.max(0, l.quantity - Math.max(1, Math.ceil(l.quantity / 2))) }));
    inbound.placementOptions = [
      {
        id: `place:${inbound.id}:1`,
        externalOptionId: 'FBA-PLACE-OPT-001',
        shipments: [
          { externalShipmentId: `FBA-${inbound.number}-SHP-1`, destinationCode: 'AMAZON-FC-PHX', destinationName: 'Amazon FC Phoenix (PHX7)', actualDestAddress: { name: 'Amazon FC Phoenix (PHX7)', address1: '700 Demo Fulfillment Way', city: 'Phoenix', country: 'US' }, lines: half1 },
          { externalShipmentId: `FBA-${inbound.number}-SHP-2`, destinationCode: 'AMAZON-FC-ORD', destinationName: 'Amazon FC Chicago (ORD4)', actualDestAddress: { name: 'Amazon FC Chicago (ORD4)', address1: '400 Demo Fulfillment Way', city: 'Chicago', country: 'US' }, lines: half2 },
        ],
        fees: [],
        expiresAt,
      },
      {
        id: `place:${inbound.id}:2`,
        externalOptionId: 'FBA-PLACE-OPT-002',
        shipments: [
          { externalShipmentId: `FBA-${inbound.number}-SHP-A`, destinationCode: 'AMAZON-FC-LAX', destinationName: 'Amazon FC Los Angeles (LAX9)', actualDestAddress: { name: 'Amazon FC Los Angeles (LAX9)', address1: '900 Demo Fulfillment Way', city: 'Los Angeles', country: 'US' }, lines: inbound.lines.map(l => ({ lineId: l.id, quantity: l.quantity })) },
        ],
        fees: [{ currency: 'USD', amount: 28.50, type: '单仓费率优惠' }],
        discount: [{ currency: 'USD', amount: 28.50 }],
        expiresAt,
      },
    ];
    inbound.revision++;
  } else if (command.type === 'inbound_confirm_all_transport') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    if (inbound.status !== 'transport_preparing') fail('当前状态不支持确认配送方案');
    const allocs = s.platformAllocations?.filter(a => inbound.allocationIds.includes(a.id)) ?? [];
    for (const { allocationId, optionId } of command.selections) {
      const opts = inbound.transportOptions?.[allocationId];
      if (!opts?.length) fail(`货件 ${allocationId} 尚未获取运输方案`);
      const bulkOpt = opts!.find(o => o.id === optionId) ?? fail('运输方案不存在');
      inbound.selectedTransportOptions = { ...(inbound.selectedTransportOptions ?? {}), [allocationId]: optionId };
      // 回填运输信息到货件（模拟承运商一键确认）
      const bulkAlloc = s.platformAllocations?.find(a => a.id === allocationId);
      if (bulkAlloc && !bulkAlloc.transport?.mode) {
        const shipDate = new Date(context.now); shipDate.setDate(shipDate.getDate() + 1);
        const delivDays = bulkOpt.mode === 'LTL' ? 10 : 6;
        const delivDate = new Date(context.now); delivDate.setDate(delivDate.getDate() + delivDays);
        const delivDateStr = delivDate.toISOString().slice(0, 10);
        bulkAlloc.transport = {
          mode: bulkOpt.mode, carrier: bulkOpt.carrier,
          scheduledPickup: shipDate.toISOString().slice(0, 10),
          estimatedArrival: bulkOpt.estimatedArrival ?? delivDateStr,
          deliveryWindow: { start: `${delivDateStr} 08:00`, end: `${delivDateStr} 12:00`, timezone: 'America/Los_Angeles' },
        };
        bulkAlloc.revision = (bulkAlloc.revision ?? 1) + 1;
      }
    }
    const allConfirmed = allocs.every(a => inbound.selectedTransportOptions?.[a.id]);
    if (allConfirmed) { inbound.status = 'ready_for_execution'; inbound.platformStage = 'transport_confirmed'; }
    inbound.revision++;
  } else if (command.type === 'inbound_update_shipment_tracking') {
    const inbound = inboundFor(s, command.inboundPlanId); target = inbound.id;
    const alloc = s.platformAllocations?.find(a => a.id === command.allocationId && a.inboundPlanId === inbound.id) ?? fail('货件不存在');
    if (!command.trackingNumber.trim() || !command.carrier.trim()) fail('承运商和运单号不能为空');
    if (inbound.lines.some(line => line.source?.type === 'transfer_order') && !alloc.sourceExecutionIds.length) fail('请先回写原出库单');
    alloc.transport = { ...(alloc.transport ?? {}), carrier: command.carrier, trackingNumber: command.trackingNumber, actualShipDate: command.shippedAt ?? nowIso(context) };
    alloc.revision = (alloc.revision ?? 1) + 1;
    // 将追踪号同步回关联出库单，并标记已发运
    (alloc.sourceExecutionIds ?? []).forEach(oid => {
      const oo = s.outboundOrdersV2?.find(o => o.id === oid);
      const batch = oo?.dispatchBatches?.find(item => item.id === alloc.id);
      if (oo && batch) {
        recordBatchShipment(s, oo, batch, command.shippedAt ?? nowIso(context));
      } else if (oo && !['shipped', 'completed', 'cancelled'].includes(oo.status)) {
        oo.carrier = command.carrier; oo.trackingNumber = command.trackingNumber;
        oo.dispatchedAt = command.shippedAt ?? nowIso(context); oo.status = 'shipped'; oo.revision++;
        // 同步入库单状态
        const relInboundOrder = s.inboundOrders?.find(io => io.id === oo.inboundOrderId);
        if (relInboundOrder && relInboundOrder.status === 'planned') { relInboundOrder.status = 'shipped'; relInboundOrder.revision++; }
      }
    });
    // 检查是否所有货件都已发运
    const allocs = s.platformAllocations?.filter(a => inbound.allocationIds.includes(a.id)) ?? [];
    const allShipped = allocs.length > 0 && allocs.every(a => !!a.transport?.actualShipDate);
    if (allShipped && ['ready_for_execution', 'executing'].includes(inbound.status)) { inbound.status = 'receiving'; }
    inbound.revision++;
  } else if (command.type === 'outbound_request_labels') {
    const order = s.outboundOrdersV2!.find(v => v.id === command.outboundOrderId) ?? fail('出库单不存在'); target = order.id;
    const plan = s.inboundPlansV2!.find(v => v.id === s.inboundOrders!.find(i => i.id === order.inboundOrderId)?.inboundPlanId);
    if (command.kind.startsWith('platform_') && !plan?.platform) fail('平台分仓结果尚未回传，不能获取平台标签');
    order.labels ??= [];
    const existing = order.labels.find(label => label.kind === command.kind);
    if (existing?.status === 'ready') fail('该标签已生成');
    const label = existing ?? { id: `label:${order.id}:${command.kind}`, kind: command.kind, provider: plan?.destinationType, fileName: `${order.number}-${command.kind}.pdf`, status: 'queued' as const };
    label.status = 'ready'; label.readyAt = nowIso(context); label.downloadUrl = `/demo-labels/${encodeURIComponent(label.fileName)}`;
    if (!existing) order.labels.push(label); order.revision++;
    // 获取 platform_box 标签时，同步推进入库计划标签状态并为合作承运商 SPD 生成追踪号
    if (command.kind === 'platform_box' && plan) {
      if (!plan.labelsReady) { plan.labelsReady = true; plan.revision++; }
      const labelIO = s.inboundOrders?.find(io => io.id === order.inboundOrderId);
      const labelAlloc = s.platformAllocations?.find(a => a.id === labelIO?.allocationId);
      if (labelAlloc && !labelAlloc.transport?.trackingNumber) {
        const optionId = plan.selectedTransportOptions?.[labelAlloc.id];
        const opt = plan.transportOptions?.[labelAlloc.id]?.find(o => o.id === optionId);
        if (opt?.isPartnered && opt.mode === 'SPD') {
          const seed = (labelAlloc.externalShipmentId ?? labelAlloc.id).replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(-8).padStart(8, '0');
          labelAlloc.transport = { ...(labelAlloc.transport ?? {}), trackingNumber: `1Z${seed}00000001` };
          labelAlloc.revision = (labelAlloc.revision ?? 1) + 1;
        }
      }
    }
  } else if (command.type === 'outbound_mark_dispatched') {
    const order = s.outboundOrdersV2!.find(v => v.id === command.outboundOrderId) ?? fail('出库单不存在'); target = order.id;
    if (!command.carrier.trim() || !command.trackingNumber.trim()) fail('承运商和运单号不能为空');
    const batch = order.dispatchBatches?.find(item => item.id === command.batchId);
    if (command.batchId || order.dispatchBatches?.length) {
      if (!batch || batch.shippedAt || order.status === 'cancelled') fail('请选择原出库单上有效的待发运批次');
      recordBatchShipment(s, order, batch!, nowIso(context));
    } else {
    // 判断出库单目标类型：
    //   平台仓（FBA/WFS/FBT）：标签由平台返回，不要求 OMS 出库单单独打标
    //   固定仓（OMS/三方仓）：标签流程非强制，Demo 场景直接允许发运
    const dispatchIO = s.inboundOrders?.find(io => io.id === order.inboundOrderId);
    const dispatchIP = dispatchIO ? s.inboundPlansV2?.find(p => p.id === dispatchIO.inboundPlanId) : undefined;
    const isPlatformOutbound = dispatchIP && ['amazon_fba', 'tiktok_fulfillment', 'walmart_fc'].includes(dispatchIP.destinationType);
    const isOmsOrThirdParty = !dispatchIP || ['oms_warehouse', 'third_party_warehouse'].includes(dispatchIP.destinationType);
    if (!isPlatformOutbound && !isOmsOrThirdParty && !order.labels?.some(label => label.status === 'ready' && (label.kind === 'packing_list' || label.kind === 'oms_carton' || label.kind === 'platform_box'))) fail('请先获取并打印装箱/箱唛标签');
    order.carrier = command.carrier; order.trackingNumber = command.trackingNumber; order.dispatchedAt = nowIso(context); order.status = 'shipped'; order.revision++;
    // 对于平台出库单，同步追踪信息回关联 allocation
    if (isPlatformOutbound && dispatchIO?.allocationId) {
      const dispatchAlloc = s.platformAllocations?.find(a => a.id === dispatchIO.allocationId);
      if (dispatchAlloc) {
        dispatchAlloc.transport = { ...(dispatchAlloc.transport ?? {}), carrier: command.carrier, trackingNumber: command.trackingNumber, actualShipDate: nowIso(context) };
        dispatchAlloc.revision = (dispatchAlloc.revision ?? 1) + 1;
      }
    }
    if (order.inboundOrderId) {
      const inboundOrder = s.inboundOrders!.find(item => item.id === order.inboundOrderId);
      if (inboundOrder && inboundOrder.status === 'planned') { inboundOrder.status = 'shipped'; inboundOrder.revision++; }
      if (inboundOrder?.inboundPlanId) { const inbound = inboundFor(s, inboundOrder.inboundPlanId); if (['executing', 'ready_for_execution'].includes(inbound.status)) { inbound.status = 'receiving'; inbound.revision++; } }
    }
    }
  } else if (command.type === 'unis_create_appointment') {
    const inboundOrder = s.inboundOrders?.find(o => o.id === command.inboundOrderId) ?? fail('入库单不存在');
    const plan = inboundFor(s, command.inboundPlanId);
    if (!plan.inboundOrderIds.includes(inboundOrder.id) || inboundOrder.destinationCode !== command.warehouseId) fail('入库单与预约仓库或计划不一致');
    s.unisAppointments ??= [];
    if (s.unisAppointments.some(a => a.inboundOrderId === command.inboundOrderId && a.status !== 'cancelled')) fail('该入库单已存在有效预约');
    const apptNum = `APPT-${nowIso(context).slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const appt: import('./replenishment').UnisAppointment = {
      ...entity(s, `unis:${context.id}`),
      number: apptNum, inboundOrderId: command.inboundOrderId, inboundPlanId: command.inboundPlanId,
      warehouseId: command.warehouseId, carrier: command.carrier, deliveryType: command.deliveryType,
      appointmentDate: command.appointmentDate, appointmentTime: command.appointmentTime,
      referenceNo: inboundOrder.number, status: 'new', createdAt: nowIso(context),
    };
    s.unisAppointments.push(appt); target = appt.id;
  } else if (command.type === 'unis_send_driver_link') {
    const appt = s.unisAppointments?.find(a => a.id === command.appointmentId) ?? fail('预约不存在'); target = appt.id;
    if (appt.status !== 'new') fail('只有 New 状态可以发送司机链接');
    appt.status = 'not_confirmed';
    appt.driverLinkToken = `driver-link-${appt.id.slice(-8)}`;
    appt.driverLinkSentAt = nowIso(context); appt.revision++;
  } else if (command.type === 'unis_submit_vehicle_info') {
    const appt = s.unisAppointments?.find(a => a.id === command.appointmentId) ?? fail('预约不存在'); target = appt.id;
    if (['in_progress', 'completed', 'cancelled'].includes(appt.status)) fail('当前状态不可修改车辆信息');
    if (!command.vehicleInfo.vehicleType.trim() || !command.vehicleInfo.licensePlate.trim()) fail('车辆类型和车牌号为必填');
    appt.vehicleInfo = command.vehicleInfo;
    if (!appt.driverLinkOpenedAt) appt.driverLinkOpenedAt = nowIso(context);
    // 仅首次填写时推进状态
    if (['new', 'not_confirmed', 'pending_dispatch'].includes(appt.status)) appt.status = 'waiting_for_driver';
    appt.revision++;
  } else if (command.type === 'unis_submit_driver_info') {
    const appt = s.unisAppointments?.find(a => a.id === command.appointmentId) ?? fail('预约不存在'); target = appt.id;
    if (['in_progress', 'completed', 'cancelled'].includes(appt.status)) fail('当前状态不可修改司机信息');
    if (!command.driverInfo.firstName.trim() || !command.driverInfo.lastName.trim() || !command.driverInfo.licenseNumber.trim()) fail('司机姓名和驾照号为必填');
    appt.driverInfo = command.driverInfo;
    // 仅首次填写时推进状态（已有车辆信息才能推进）
    if (appt.vehicleInfo && ['waiting_for_driver', 'not_confirmed', 'pending_dispatch', 'new'].includes(appt.status)) appt.status = 'pre_check_in_complete';
    appt.revision++;
  } else if (command.type === 'unis_update_appointment_time') {
    const appt = s.unisAppointments?.find(a => a.id === command.appointmentId) ?? fail('预约不存在'); target = appt.id;
    if (['checked_in', 'in_progress', 'completed', 'cancelled'].includes(appt.status)) fail('司机已入场，不可修改预约时间');
    if (!command.appointmentDate || !command.appointmentTime) fail('请选择日期和时间');
    appt.appointmentDate = command.appointmentDate; appt.appointmentTime = command.appointmentTime; appt.revision++;
  } else if (command.type === 'unis_sync_yms_status') {
    // 模拟从 YMS 查询预约状态并同步（OMS 不主动 Check In，YMS 自动推进）
    const appt = s.unisAppointments?.find(a => a.id === command.appointmentId) ?? fail('预约不存在'); target = appt.id;
    if (!['pre_check_in_complete', 'checked_in'].includes(appt.status)) fail('当前预约状态无需同步');
    if (appt.status === 'pre_check_in_complete') {
      appt.status = 'checked_in'; appt.checkedInAt = nowIso(context);
    } else if (appt.status === 'checked_in') {
      const docks = ['Dock-1', 'Dock-3', 'Dock-5', 'Dock-7', 'Dock-9'];
      appt.dockAssigned = docks[Math.floor(docks.length / 2)];
      appt.entryId = `ENTRY-${nowIso(context).slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      appt.receiptTaskId = `RT-${nowIso(context).slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      appt.status = 'in_progress';
      const io = s.inboundOrders?.find(o => o.id === appt.inboundOrderId);
      if (io && ['planned', 'shipped'].includes(io.status)) { io.status = 'receiving'; io.revision++; }
      if (io) { const ip = s.inboundPlansV2?.find(p => p.id === appt.inboundPlanId); if (ip && ['executing', 'ready_for_execution'].includes(ip.status)) { ip.status = 'receiving'; ip.revision++; } }
    }
    appt.revision++;
  } else if (command.type === 'inbound_receive') {
    const order = s.inboundOrders!.find(v => v.id === command.inboundOrderId) ?? fail('入库单不存在'); target = order.id;
    if (!['shipped', 'receiving', 'in_progress'].includes(order.status)) fail('入库单尚未发运');
    if (!Number.isSafeInteger(command.received) || command.received < 0 || !Number.isSafeInteger(command.damaged) || command.damaged < 0 || order.receivedQuantity + order.damagedQuantity + command.received + command.damaged > order.expectedQuantity || !command.reference.trim()) fail('收货数量或凭证无效');
    order.receivedQuantity += command.received; order.damagedQuantity += command.damaged; order.shortQuantity = Math.max(0, order.expectedQuantity - order.receivedQuantity - order.damagedQuantity); order.status = order.receivedQuantity + order.damagedQuantity >= order.expectedQuantity ? 'completed' : 'receiving'; order.revision++;
    for (const inbound of s.inboundPlansV2.filter(plan => plan.status !== 'cancelled' && plan.inboundOrderIds.includes(order.id))) {
      const relatedOrders = s.inboundOrders.filter(item => inbound.inboundOrderIds.includes(item.id));
      const pendingDispatch = s.outboundOrdersV2.some(outbound => outbound.dispatchBatches?.some(batch => batch.inboundPlanId === inbound.id && !batch.shippedAt));
      const completed = !pendingDispatch && relatedOrders.every(item => item.status === 'completed');
      const received = relatedOrders.some(item => item.receivedQuantity > 0 || item.damagedQuantity > 0);
      inbound.status = completed ? 'completed' : received ? 'partially_received' : 'receiving';
      inbound.revision++;
    }
  }
  s.commandIds.push(context.id); s.events.push({ id: `${context.id}:replenishment`, commandId: context.id, entityId: target, type: command.type, at: nowIso(context), description: command.type });
  return s;
}
