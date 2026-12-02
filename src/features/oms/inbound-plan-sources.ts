import { returnOrders } from '@/lib/mock-data/return-orders';
import { warehouses } from '@/lib/mock-data/warehouses';
import { merchants } from '@/lib/tenant-context';
import { destinationNeedsPlatform } from './replenishment';
import type { InboundPlan, InboundReason, ReplenishmentLine, SourceDoc } from './replenishment';
import type { OmsSnapshot } from './types';

export type SourceDocument = {
  document: SourceDoc & { id: string };
  lines: ReplenishmentLine[];
  shipFromId?: string;
  destinationId?: string;
  parentPlan?: InboundPlan;
  inboundReason?: InboundReason;
  purchaseOrderNumbers?: string[];
  plannedShipDate?: string;
  plannedArrivalDate?: string;
};

export function planSourceDocuments(snapshot: OmsSnapshot): SourceDocument[] {
  const plans = snapshot.inboundPlansV2 ?? [];
  const active = (status: string) => !['cancelled', 'completed', 'shipped'].includes(status);
  const result: SourceDocument[] = [];
  for (const order of snapshot.purchaseOrders ?? []) {
    const parent = plans.find(p => p.purchaseOrderId === order.id);
    if (!active(order.status) || parent?.inboundOrderIds.length) continue;
    result.push({
      document: { type: 'purchase_order', id: order.id, number: order.number },
      lines: order.lines, shipFromId: order.supplierId, destinationId: order.destinationWarehouseId,
      parentPlan: parent,
      plannedShipDate: order.plannedShipDate ?? parent?.plannedShipDate ?? snapshot.replenishmentPlans?.find(plan => plan.id === order.replenishmentPlanId)?.plannedShipDate,
      plannedArrivalDate: order.plannedArrivalDate ?? parent?.plannedArrivalDate ?? snapshot.replenishmentPlans?.find(plan => plan.id === order.replenishmentPlanId)?.plannedArrivalDate,
    });
  }
  for (const order of snapshot.transferOrders ?? []) {
    const parent = plans.find(p => p.replenishmentPlanId === order.replenishmentPlanId);
    const outboundIds = order.outboundOrderId ? [order.outboundOrderId] :
      (snapshot.outboundPlans ?? []).filter(plan => parent?.outboundPlanIds.includes(plan.id)).flatMap(plan => plan.outboundOrderIds);
    const eligible = snapshot.outboundOrdersV2?.some(outbound => outboundIds.includes(outbound.id) && outbound.status === 'planned' && !outbound.inboundOrderId);
    if (!active(order.status) || !eligible) continue;
    result.push({
      document: { type: 'transfer_order', id: order.id, number: order.number },
      lines: order.lines, shipFromId: order.sourceWarehouseId, destinationId: order.destinationWarehouseId,
      plannedShipDate: order.plannedShipDate ?? parent?.plannedShipDate ?? snapshot.replenishmentPlans?.find(plan => plan.id === order.replenishmentPlanId)?.plannedShipDate,
      plannedArrivalDate: order.plannedArrivalDate ?? parent?.plannedArrivalDate ?? snapshot.replenishmentPlans?.find(plan => plan.id === order.replenishmentPlanId)?.plannedArrivalDate,
      parentPlan: parent,
    });
  }
  for (const order of snapshot.inboundOrders ?? []) {
    if (!(active(order.status) || order.status === 'shipped') || order.receivedQuantity || order.damagedQuantity) continue;
    const parentPlan = plans.find(p => p.id === order.inboundPlanId);
    const lines = order.lines.flatMap(line => {
      const item = (order.standaloneLines ?? parentPlan?.lines)?.find(l => l.id === line.lineId);
      return item ? [{ ...item, quantity: line.quantity }] : [];
    });
    const purchaseIds = new Set([
      order.purchaseOrderId, parentPlan?.purchaseOrderId,
      ...lines.flatMap(line => line.source?.type === 'purchase_order' ? [line.source.documentId] : []),
    ]);
    const purchaseOrders = (snapshot.purchaseOrders ?? []).filter(purchase => purchaseIds.has(purchase.id));
    if (lines.length && lines.length === order.lines.length) result.push({
      document: { type: 'inbound_order', id: order.id, number: order.number },
      lines, destinationId: order.destinationCode, parentPlan, inboundReason: order.inboundReason,
      purchaseOrderNumbers: purchaseOrders.map(purchase => purchase.number),
      shipFromId: snapshot.outboundOrdersV2?.find(outbound => outbound.inboundOrderId === order.id ||
        outbound.dispatchBatches?.some(batch => batch.inboundOrderId === order.id))?.sourceWarehouseId ??
        parentPlan?.sourcePartyId ?? parentPlan?.sourceWarehouseId ?? purchaseOrders[0]?.supplierId,
      plannedShipDate: order.plannedShipDate ?? parentPlan?.plannedShipDate,
      plannedArrivalDate: order.plannedArrivalDate ?? parentPlan?.plannedArrivalDate,
    });
  }
  const merchantName = merchants.find(merchant => merchant.id === snapshot.merchantId)?.name;
  for (const order of returnOrders) {
    const inScope = snapshot.orders.some(o => o.id === order.orderId) || order.merchant === merchantName;
    if (!inScope || order.returnType === 'refund_only' || !['authorized', 'label_generated', 'pickup_arranged', 'in_transit'].includes(order.status)) continue;
    result.push({
      document: { type: 'return', id: order.id, number: order.returnNo },
      destinationId: order.returnWarehouseCode,
      lines: order.lineItems.map(line => ({
        id: line.id, sku: line.sku, quantity: line.quantity,
        omsVariantId: snapshot.orders.find(o => o.id === order.orderId)?.lines.find(l => l.sku === line.sku)?.omsVariantId ?? '',
      })),
    });
  }
  return result;
}

export function sourceMatchesInboundReason(doc: SourceDocument, reason: InboundReason): boolean {
  const type = doc.document.type;
  if (reason === 'platform_stocking') {
    return (type === 'purchase_order' || type === 'transfer_order' || type === 'inbound_order') &&
      (!!doc.destinationId?.startsWith('platform-') || !!(doc.parentPlan && destinationNeedsPlatform(doc.parentPlan.destinationType)) ||
        doc.inboundReason === 'platform_stocking');
  }
  if (type === 'purchase_order') return reason === 'purchase_receipt';
  if (type === 'transfer_order') return reason === 'transfer' || reason === 'warehouse_relocation';
  if (type === 'return') return reason === 'return';
  if (type !== 'inbound_order') return false;
  if (reason === 'purchase_receipt') return !!doc.purchaseOrderNumbers?.length;

  const original = doc.parentPlan;
  const originalReason = doc.inboundReason ?? original?.inboundReason;
  const normalize = (value: InboundReason) => value === 'warehouse_relocation' ? 'transfer' : value === 'manual' ? 'regular_receipt' : value;
  if (originalReason && originalReason !== 'platform_stocking') return normalize(reason) === normalize(originalReason);
  if (original?.sourceType === 'transfer') return normalize(reason) === 'transfer';
  if (original?.sourceType === 'purchase' || original?.sourceType === 'supplier') return reason === 'purchase_receipt';
  return normalize(reason) === 'regular_receipt';
}

function comparableAddress(address?: InboundPlan['sourceAddress']) {
  return address?.address1?.trim() ? [address.address1, address.city, address.province, address.zip, address.country]
    .map(value => value?.trim().replace(/\s+/g, ' ').toLowerCase() ?? '').join('|') : undefined;
}

function receiptTarget(doc: SourceDocument) {
  const id = doc.destinationId;
  if (!id) return undefined;
  return warehouses.find(warehouse => warehouse.id === id || warehouse.code === id)?.id ??
    id.replace('platform-amazon-fba-', 'plt-amz-').replace('platform-tiktok-', 'plt-tiktok-').replace('platform-walmart-', 'plt-walmart-');
}

export function sourceDocumentConflict(first: SourceDocument, next: SourceDocument): string | undefined {
  const firstTarget = receiptTarget(first);
  const nextTarget = receiptTarget(next);
  const sameFixedTransferTarget = sourceMatchesInboundReason(first, 'transfer') && sourceMatchesInboundReason(next, 'transfer') &&
    firstTarget === nextTarget && warehouses.some(warehouse => warehouse.id === firstTarget);
  const sameFixedPurchaseTarget = sourceMatchesInboundReason(first, 'purchase_receipt') && sourceMatchesInboundReason(next, 'purchase_receipt') &&
    firstTarget === nextTarget && warehouses.some(warehouse => warehouse.id === firstTarget);
  if (first.document.type !== next.document.type && !sameFixedTransferTarget && !sameFixedPurchaseTarget) return '请关联同一来源类型的单据';
  const firstFrom = comparableAddress(first.parentPlan?.sourceAddress);
  const nextFrom = comparableAddress(next.parentPlan?.sourceAddress);
  if (first.document.type === 'return' && (!firstFrom || !nextFrom)) return '无法确认两张退货单的寄件地址一致，请分别创建入库计划';
  if (!sameFixedTransferTarget && ((first.shipFromId && next.shipFromId && first.shipFromId !== next.shipFromId) ||
      (firstFrom && nextFrom && firstFrom !== nextFrom))) {
    return first.document.number + ' 与 ' + next.document.number + ' 的发货方或发货地址不同，请分别创建入库计划';
  }
  const firstDestination = first.parentPlan?.destinationAddress;
  const nextDestination = next.parentPlan?.destinationAddress;
  const firstTo = !firstDestination?.pendingExternalConfirmation && comparableAddress(firstDestination);
  const nextTo = !nextDestination?.pendingExternalConfirmation && comparableAddress(nextDestination);
  if ((firstTarget && nextTarget && firstTarget !== nextTarget) || (firstTo && nextTo && firstTo !== nextTo)) {
    return first.document.number + ' 与 ' + next.document.number + ' 的收货目标或收货地址不同，请分别创建入库计划';
  }
  const firstAccount = first.parentPlan?.connectionId;
  const nextAccount = next.parentPlan?.connectionId;
  if (firstAccount && nextAccount && (firstAccount !== nextAccount || first.parentPlan?.site !== next.parentPlan?.site)) {
    return '平台账号或站点不同，请分别创建入库计划';
  }
}

export function sourceAvailable(snapshot: OmsSnapshot, doc: SourceDocument, line: ReplenishmentLine, except?: string) {
  const assigned = (snapshot.inboundPlansV2 ?? [])
    .filter(plan => plan.id !== except && plan.status !== 'cancelled' && plan.status !== 'draft')
    .flatMap(plan => plan.lines)
    .filter(item => item.source?.documentId === doc.document.id && item.source.type === doc.document.type && item.source.lineId === line.id)
    .reduce((quantity, item) => quantity + item.quantity, 0);
  return Math.max(0, line.quantity - assigned);
}

export function validatePlanSources(snapshot: OmsSnapshot, plan: Pick<InboundPlan, 'lines' | 'sourceWarehouseId' | 'sourcePartyId' | 'destinationWarehouseId' | 'destinationType' | 'connectionId' | 'site'>, except?: string) {
  const linked = plan.lines.filter(line => line.source);
  if (!linked.length) return;
  if (linked.length !== plan.lines.length) throw new Error('请从来源单据选择全部商品明细');
  const docs = planSourceDocuments(snapshot);
  const seen = new Set<string>();
  const selectedDocuments = new Set<SourceDocument>();
  for (const line of linked) {
    const ref = line.source!;
    const doc = docs.find(item => item.document.type === ref.type && item.document.id === ref.documentId);
    const item = doc?.lines.find(item => item.id === ref.lineId);
    const key = JSON.stringify([ref.type, ref.documentId, ref.lineId]);
    if (!doc || !item || item.sku !== line.sku || seen.has(key)) throw new Error('来源明细无效或重复，请重新选择');
    if (line.quantity > sourceAvailable(snapshot, doc, item, except)) throw new Error(doc.document.number + ' 的可安排数量不足');
    const fixedTransfer = doc.document.type === 'transfer_order' && !destinationNeedsPlatform(plan.destinationType) &&
      !!plan.destinationWarehouseId && receiptTarget(doc) === plan.destinationWarehouseId;
    if (fixedTransfer && !warehouses.some(warehouse => warehouse.id === doc.shipFromId && warehouse.active)) {
      throw new Error(doc.document.number + ' 的发货仓不可用');
    }
    const fixedTransferReceipt = doc.document.type === 'inbound_order' && sourceMatchesInboundReason(doc, 'transfer') &&
      !destinationNeedsPlatform(plan.destinationType) && !!plan.destinationWarehouseId && receiptTarget(doc) === plan.destinationWarehouseId;
    if (!fixedTransfer && !fixedTransferReceipt && doc.shipFromId && ![plan.sourceWarehouseId, plan.sourcePartyId].includes(doc.shipFromId)) throw new Error('单据发货方与计划发货方不一致');
    const target = receiptTarget(doc);
    if (target?.startsWith('plt-')) {
      const prefix = { amazon_fba: 'plt-amz-', tiktok_fulfillment: 'plt-tiktok-', walmart_fc: 'plt-walmart-' } as const;
      const expected = destinationNeedsPlatform(plan.destinationType) && plan.site
        ? prefix[plan.destinationType as keyof typeof prefix] + plan.site.toLowerCase() : undefined;
      if (target !== expected || (doc.parentPlan?.connectionId && doc.parentPlan.connectionId !== plan.connectionId)) {
        throw new Error(doc.document.number + ' 的平台收货目标与计划不一致');
      }
    }
    const fixed = warehouses.find(warehouse => warehouse.id === doc.destinationId || warehouse.code === doc.destinationId);
    if (fixed && plan.destinationWarehouseId !== fixed.id) throw new Error(doc.document.number + ' 的固定收货仓与计划不一致');
    if (!selectedDocuments.has(doc)) {
      for (const selected of selectedDocuments) {
        const conflict = sourceDocumentConflict(selected, doc);
        if (conflict) throw new Error(conflict);
      }
      selectedDocuments.add(doc);
    }
    seen.add(key);
  }
  const existing = [...selectedDocuments].filter(doc => doc.document.type === 'inbound_order');
  for (const doc of existing) {
    if (doc.lines.some(item => !linked.some(line => line.source?.documentId === doc.document.id && line.source.lineId === item.id && line.quantity === item.quantity))) {
      throw new Error(doc.document.number + ' 请按原入库单整单引用');
    }
  }
}

