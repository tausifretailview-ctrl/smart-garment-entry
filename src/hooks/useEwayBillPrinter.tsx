import { useCallback, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useSettings } from "@/hooks/useSettings";
import { useToast } from "@/hooks/use-toast";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS } from "@/utils/thermalReceiptPrintDocument";
import { waitForPrintReady } from "@/utils/printReady";
import { saleSupplyShortLabel, saleSupplyTypeOf } from "@/utils/industrialMode";
import { ewbHsnSummary, fetchEwbDelivery, formatIstDateTime, istDateOf, type EwayBillRow } from "@/utils/ewayBill";
import { EWB_PURCHASE_RETURN_DESC, ewbSubSupplyLabel, godownEwbAddress } from "../../supabase/functions/_shared/ewayBill";
import { fetchGodownMove, fetchGodownMoveItems } from "@/utils/godownTransfer";
import { EwayBillPrint, type EwbPrintData } from "@/components/ewaybill/EwayBillPrint";

type ChallanForPrint = {
  challan_number: string;
  challan_date: string;
  net_amount: number | null;
  customer_name: string | null;
  customer_address: string | null;
  shipping_address: string | null;
  customers: { gst_number: string | null; address: string | null } | null;
};

type PurchaseReturnForPrint = {
  return_number: string | null;
  return_date: string | null;
  net_amount: number | null;
  supplier_name: string | null;
  suppliers: { gst_number: string | null; address: string | null } | null;
};

type SaleForPrint = {
  sale_number: string;
  sale_date: string;
  net_amount: number | null;
  customer_name: string | null;
  customer_address: string | null;
  irn: string | null;
  ack_no: string | null;
  b2b_details: unknown;
  customers: { gst_number: string | null; address: string | null } | null;
};

/**
 * Prints an e-way bill on A4 (Industrial mode, Phase 2 step 5a). The bill, its HSN codes and
 * the buyer are read only when Print is pressed, so lists stay as light as before.
 * Render `printNode` once on the page that uses it.
 */
export function useEwayBillPrinter(organizationId: string | undefined) {
  const { data: settings } = useSettings();
  const { toast } = useToast();
  const [data, setData] = useState<EwbPrintData | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `EWB_${data?.ewb.ewb_no ?? ""}`,
    pageStyle: `@page { size: A4 portrait; margin: 10mm; }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}`,
    expectedMaxPages: 1,
    onBeforePrint: () =>
      new Promise<void>((resolve) => {
        waitForPrintReady(printRef, resolve, { maxWait: 8000 });
      }),
    // Drop the copy once printed, so it can't show up in another page's print.
    onAfterPrint: () => {
      setPrintingId(null);
      setData(null);
    },
    onPrintError: () => {
      setPrintingId(null);
      setData(null);
    },
  });
  const handlePrintRef = useRef(handlePrint);
  handlePrintRef.current = handlePrint;

  const biz = settings as {
    business_name?: string | null;
    address?: string | null;
    gst_number?: string | null;
    sale_settings?: { einvoice_settings?: { seller_gstin?: string | null } } | null;
  } | null;

  const print = useCallback(
    async (ewb: EwayBillRow & { doc_no?: string | null; doc_date?: string | null; irn?: string | null }) => {
      if (!organizationId) return;
      setPrintingId(ewb.id);
      try {
        const delivery = await fetchEwbDelivery(organizationId, ewb.id);
        let sale: SaleForPrint | null = null;
        let hsn: string[] = [];
        const sellerParty = {
          name: biz?.business_name || "",
          gstin: String(biz?.sale_settings?.einvoice_settings?.seller_gstin || biz?.gst_number || "").toUpperCase(),
          address: biz?.address || "",
        };
        const show = (next: EwbPrintData) => {
          setData(next);
          requestAnimationFrame(() => {
            waitForPrintReady(printRef, () => handlePrintRef.current(), { maxWait: 8000 });
          });
          // Clear the spinner even if the browser print dialog never reports back.
          window.setTimeout(() => setPrintingId((id) => (id === ewb.id ? null : id)), 15_000);
        };
        if (ewb.godown_move_id) {
          // Phase 3 step 3b: goods moved between the shop's own godowns, both sides on its GSTIN.
          const [move, items] = await Promise.all([fetchGodownMove(ewb.godown_move_id), fetchGodownMoveItems(ewb.godown_move_id)]);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { data: places, error: placeError } = await (supabase as any)
            .from("godowns")
            .select("id, name, godown_type, address, pincode")
            .eq("organization_id", organizationId)
            .in("id", [move.from_godown_id, move.to_godown_id]);
          if (placeError) throw placeError;
          type Place = { id: string; name: string; godown_type: string; address: string | null; pincode: string | null };
          const list = (places ?? []) as Place[];
          const from = list.find((g) => g.id === move.from_godown_id);
          const to = list.find((g) => g.id === move.to_godown_id);
          show({
            ewb,
            doc: {
              number: move.move_no || ewb.doc_no || "",
              date: String(move.move_date || ewb.doc_date || "").slice(0, 10),
              value: Number(move.total_value ?? 0),
              supplyLabel: "Regular",
              irn: null,
              ackNo: null,
              typeLabel: "Delivery Challan",
              reason: `Outward - ${ewbSubSupplyLabel("5")}`,
            },
            seller: { ...sellerParty, address: from ? godownEwbAddress(from, sellerParty.address) : sellerParty.address },
            buyer: {
              name: `${sellerParty.name}${to ? ` (${to.name})` : ""}`,
              gstin: sellerParty.gstin,
              address: to ? godownEwbAddress(to, sellerParty.address) : "",
            },
            hsn: ewbHsnSummary(items.map((i) => ({ hsn_code: i.hsn_code, line_total: i.value }))),
            delivery,
            printedAt: formatIstDateTime(new Date().toISOString()),
          });
          return;
        }
        if (ewb.purchase_return_id) {
          // Step 6c: goods going back to the supplier, who is the consignee.
          const [r, items] = await Promise.all([
            supabase
              .from("purchase_returns")
              .select("return_number, return_date, net_amount, supplier_name, suppliers:supplier_id (gst_number, address)")
              .eq("id", ewb.purchase_return_id)
              .eq("organization_id", organizationId)
              .maybeSingle(),
            supabase.from("purchase_return_items").select("hsn_code, line_total").eq("return_id", ewb.purchase_return_id).is("deleted_at", null),
          ]);
          if (r.error) throw r.error;
          const ret = (r.data ?? null) as unknown as PurchaseReturnForPrint | null;
          show({
            ewb,
            doc: {
              number: ret?.return_number || ewb.doc_no || "",
              date: istDateOf(ret?.return_date) || String(ewb.doc_date || "").slice(0, 10),
              value: Number(ret?.net_amount ?? 0),
              supplyLabel: "Regular",
              irn: null,
              ackNo: null,
              typeLabel: "Delivery Challan",
              reason: `Outward - ${ewbSubSupplyLabel(ewb.sub_supply_type || "8", ewb.sub_supply_desc || EWB_PURCHASE_RETURN_DESC)}`,
            },
            seller: sellerParty,
            buyer: {
              name: ret?.supplier_name || "",
              gstin: String(ret?.suppliers?.gst_number || "").trim().toUpperCase(),
              address: ret?.suppliers?.address || "",
            },
            hsn: ewbHsnSummary((items.data ?? []) as Array<{ hsn_code: string | null; line_total: number | null }>),
            delivery,
            printedAt: formatIstDateTime(new Date().toISOString()),
          });
          return;
        }
        if (ewb.challan_id) {
          // Step 6b: a delivery challan's e-way bill.
          const [c, items] = await Promise.all([
            supabase
              .from("delivery_challans")
              .select("challan_number, challan_date, net_amount, customer_name, customer_address, shipping_address, customers:customer_id (gst_number, address)")
              .eq("id", ewb.challan_id)
              .eq("organization_id", organizationId)
              .maybeSingle(),
            supabase.from("delivery_challan_items").select("hsn_code, line_total").eq("challan_id", ewb.challan_id).is("deleted_at", null),
          ]);
          if (c.error) throw c.error;
          const challan = (c.data ?? null) as unknown as ChallanForPrint | null;
          const ownUse = ewb.sub_supply_type === "5";
          const reason = ewbSubSupplyLabel(ewb.sub_supply_type, ewb.sub_supply_desc);
          setData({
            ewb,
            doc: {
              number: challan?.challan_number || ewb.doc_no || "",
              date: istDateOf(challan?.challan_date) || String(ewb.doc_date || "").slice(0, 10),
              value: Number(challan?.net_amount ?? 0),
              supplyLabel: "Regular",
              irn: null,
              ackNo: null,
              typeLabel: "Delivery Challan",
              reason: `Outward - ${reason}`,
            },
            seller: sellerParty,
            buyer: {
              name: challan?.customer_name || "",
              gstin: ownUse ? sellerParty.gstin : String(challan?.customers?.gst_number || "").trim().toUpperCase(),
              address: challan?.shipping_address || challan?.customer_address || challan?.customers?.address || "",
            },
            hsn: ewbHsnSummary((items.data ?? []) as Array<{ hsn_code: string | null; line_total: number | null }>),
            delivery,
            printedAt: formatIstDateTime(new Date().toISOString()),
          });
          requestAnimationFrame(() => {
            waitForPrintReady(printRef, () => handlePrintRef.current(), { maxWait: 8000 });
          });
          window.setTimeout(() => setPrintingId((id) => (id === ewb.id ? null : id)), 15_000);
          return;
        }
        if (ewb.sale_id) {
          const [s, items] = await Promise.all([
            supabase
              .from("sales")
              .select("sale_number, sale_date, net_amount, customer_name, customer_address, irn, ack_no, b2b_details, customers:customer_id (gst_number, address)")
              .eq("id", ewb.sale_id)
              .eq("organization_id", organizationId)
              .maybeSingle(),
            supabase.from("sale_items").select("hsn_code, line_total").eq("sale_id", ewb.sale_id).is("deleted_at", null),
          ]);
          if (s.error) throw s.error;
          sale = (s.data ?? null) as unknown as SaleForPrint | null;
          hsn = ewbHsnSummary((items.data ?? []) as Array<{ hsn_code: string | null; line_total: number | null }>);
        }
        const supply = saleSupplyTypeOf(sale?.b2b_details ?? null);
        setData({
          ewb,
          doc: {
            number: sale?.sale_number || ewb.doc_no || "",
            date: String(sale?.sale_date || ewb.doc_date || "").slice(0, 10),
            value: Number(sale?.net_amount ?? 0),
            supplyLabel: supply === "B2B" ? "Regular" : saleSupplyShortLabel(supply),
            irn: sale?.irn || ewb.irn || null,
            ackNo: sale?.ack_no ?? null,
          },
          seller: sellerParty,
          buyer: {
            name: sale?.customer_name || "",
            gstin: String(sale?.customers?.gst_number || "").trim().toUpperCase(),
            address: sale?.customer_address || sale?.customers?.address || "",
          },
          hsn,
          delivery,
          printedAt: formatIstDateTime(new Date().toISOString()),
        });
        requestAnimationFrame(() => {
          waitForPrintReady(printRef, () => handlePrintRef.current(), { maxWait: 8000 });
        });
        // Clear the spinner even if the browser print dialog never reports back.
        window.setTimeout(() => setPrintingId((id) => (id === ewb.id ? null : id)), 15_000);
      } catch (e) {
        setPrintingId(null);
        toast({
          variant: "destructive",
          title: "Could not print the e-way bill",
          description: e instanceof Error ? e.message : String(e),
        });
      }
    },
    [organizationId, biz?.business_name, biz?.address, biz?.gst_number, biz?.sale_settings?.einvoice_settings?.seller_gstin, toast],
  );

  const printNode = (
    <div className="invoice-print-source-screen">
      {data ? <EwayBillPrint ref={printRef} data={data} /> : <div ref={printRef} />}
    </div>
  );

  return { print, printingId, printNode };
}
