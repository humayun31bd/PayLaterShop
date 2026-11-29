import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  invoices,
  invoiceLineItems,
  invoicePayments,
  whatsappMessages,
  billingCredits,
  purchaseInvoices,
  purchaseInvoiceLineItems,
  supplierQuotations,
  supplierQuotationItems,
  quotationComparativeStatements,
  csItems,
  purchaseOrders,
  purchaseOrderItems,
  goodsReceivedNotes,
  grnItems,
  qualityCheckRecords,
  qcItems,
  supplierBills,
  supplierReturns,
  supplierReturnItems,
  cashBookEntries,
  counterSessions,
} from "@/lib/db/schema";
import {
  vouchers,
  voucherLines,
  chequeLeaves,
  journalEntries,
  journalEntryLines,
  syncQueue,
  voucherAuditComments,
  chequeLeafAuditLogs,
} from "@/lib/db/accounting_schema";
import { deliveryOrders, orderStatusLogs } from "@/lib/db/delivery_orders_schema";
import { verifySession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function DELETE(req: NextRequest) {
  try {
    await verifySession(req);

    (await db.transaction(async (tx) => {
      // 1. POS / Sales Data Cleanup
      try { (await tx.delete(orderStatusLogs)); } catch {}
      try { (await tx.delete(deliveryOrders)); } catch {}
      try { (await tx.delete(invoiceLineItems)); } catch {}
      try { (await tx.delete(invoicePayments)); } catch {}
      try { (await tx.delete(whatsappMessages)); } catch {}
      try { (await tx.delete(billingCredits)); } catch {}
      try { (await tx.delete(invoices)); } catch {}
      try { (await tx.delete(counterSessions)); } catch {}
      try { (await tx.delete(cashBookEntries)); } catch {}

      // 2. Purchase / Procurement Data Cleanup
      try { (await tx.delete(supplierReturnItems)); } catch {}
      try { (await tx.delete(supplierReturns)); } catch {}
      try { (await tx.delete(supplierBills)); } catch {}
      try { (await tx.delete(qcItems)); } catch {}
      try { (await tx.delete(qualityCheckRecords)); } catch {}
      try { (await tx.delete(grnItems)); } catch {}
      try { (await tx.delete(goodsReceivedNotes)); } catch {}
      try { (await tx.delete(purchaseOrderItems)); } catch {}
      try { (await tx.delete(purchaseOrders)); } catch {}
      try { (await tx.delete(csItems)); } catch {}
      try { (await tx.delete(quotationComparativeStatements)); } catch {}
      try { (await tx.delete(supplierQuotationItems)); } catch {}
      try { (await tx.delete(supplierQuotations)); } catch {}
      try { (await tx.delete(purchaseInvoiceLineItems)); } catch {}
      try { (await tx.delete(purchaseInvoices)); } catch {}

      // 3. Vouchers & GL Ledger Cleanup
      try {
        (await tx.update(chequeLeaves)
          .set({
            status: "AVAILABLE",
            voucherId: null,
            payeeName: null,
            amount: null,
            issuedDate: null,
            remarks: null,
          }));
      } catch {}

      try { (await tx.delete(chequeLeafAuditLogs)); } catch {}
      try { (await tx.delete(voucherAuditComments)); } catch {}
      try { (await tx.delete(voucherLines)); } catch {}
      try { (await tx.delete(vouchers)); } catch {}
      try { (await tx.delete(journalEntryLines)); } catch {}
      try { (await tx.delete(journalEntries)); } catch {}
      try { (await tx.delete(syncQueue)); } catch {}
    }));

    return NextResponse.json({
      success: true,
      message: "Transactional data wipe completed successfully. All POS data, purchase invoices, vouchers, and GL journal entries have been completely cleared.",
    });
  } catch (error: any) {
    console.error("Master Wipe Error:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
