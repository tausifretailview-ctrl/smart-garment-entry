import { sizeGroupPartsById } from "@/lib/sizeGroupParts";
import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { codMobileMissing, isCashOnDeliveryEnabled } from "@/utils/cashOnDelivery";
import { checkBillPointsAvailable, notEnoughPointsMessage, type BillPointsDb } from "@/lib/data/customerPoints";
import { isNoBarcodeMode } from "@/lib/noBarcodeMode";
import { SALE_REQUEST_ID_KEY, confirmSameSavedBill, createSaleRequestTracker, saleRequestFingerprint } from "@/lib/saleRequestId";
import { saveSaleEditWithLines, SaleLinesNotRestoredError } from "@/lib/data/saveSaleEdit";
import { SaleLineStockBadge } from "@/components/sales/SaleLineStockBadge";
import { SaleBillLineRow, type SaleBillRowActions } from "@/components/sales-invoice/SaleBillLineRow";
import { SaleBillSizeGrid, type SaleBillSizeGridActions } from "@/components/sales-invoice/SaleBillSizeGrid";
import { SIZE_GRID_MOVABLE_COLS, type SizeGridMovableCol } from "@/lib/saleBillSizeGrid";
import { SaleBillColumnsButton } from "@/components/sales-invoice/SaleBillColumnsButton";
import { FREE_INVOICE_NUMBERS_QUERY_HEAD, FreeInvoiceNumberPicker } from "@/components/sales-invoice/FreeInvoiceNumberPicker";
import { isInvoiceNumberReuseOn, isManualInvoiceNumberOn, typedInvoiceNumberFor } from "@/lib/data/freeInvoiceNumbers";
import { isSaleNumberActiveUniqueViolation } from "@/utils/saleRestoreNumber";
import { useSaleBillViewPrefs } from "@/hooks/useSaleBillViewPrefs";
import { useSaleLinesCost } from "@/hooks/useSaleLinesCost";
import { saleLineBelowCost, saleLineMargin, type SaleLineBelowCost, type SaleLineMargin } from "@/lib/saleLineLandingCost";
import { applySaleBillViewPrefs, orderSaleBillLines, readSaleMarginColumnsSetting, saleMarginDefaultOnCols, SALE_BILL_MOVABLE_COLS, type SaleBillChoosableCol, type SaleBillMovableCol } from "@/lib/saleBillViewPrefs";
import { saleLineMrpMargin, type SaleLineMrpMargin } from "@/lib/saleLineMrpMargin";
import { isBillColumnDragOn } from "@/lib/billColumnOrder";
import { BILL_COL_DRAG_CLASS, useBillColumnOrder } from "@/hooks/useBillColumnOrder";
import { BillColumnOrderReset } from "@/components/BillColumnOrderReset";
import { readSaleBillLinesView, saleBillLinesViewsFor, type SaleBillLinesView } from "@/lib/saleBillSizeGrid";
import { SaleBillSimpleLines } from "@/components/sales-invoice/SaleBillSimpleLines";
import { LIVE_STOCK_REFRESH_MS, fetchVariantStock, qtyByVariant, saleLineLiveStock } from "@/lib/saleLineLiveStock";
import {
  parseScaleBarcode,
  readScaleBarcodeConfig,
  scaleItemBarcodeCandidates,
  scaleQuantity,
} from "@/lib/scaleBarcode";
import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, Fragment, cloneElement, lazy, Suspense, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from "react";
import { describeLines, duplicableSaleItems, linesWithNoStock } from "@/lib/saleDuplicateInvoice";
import {
  isSaleFocusQtyAfterAddEnabled,
  isSalePaymentButtonsHidden,
  readSaleFocusQtyDefault,
  isSaleGoodsAskQtyDialogEnabled,
  isSaleGoodsAskSizeEnabled,
  serviceQtyDialogDefaultSize,
  saleGoodsQtyDialogOverride,
} from "@/utils/posGoodsAskQtyDialog";
import { reportIfFails } from "@/lib/reportIfFails";
import { formatInvoicePaymentModeFallback } from "@/utils/invoicePaymentModeDisplay";
import { SalesInvoiceCustomerPicker } from "@/components/sales-invoice/SalesInvoiceCustomerPicker";
import { invalidateQuotationViewsAfterSave } from "@/utils/quotationViews";
import { CustomerBalanceBadge } from "@/components/CustomerBalanceBadge";
import { CustomerCreditChip } from "@/components/customers/CustomerCreditChip";
import { useCustomerCreditControl, useCustomerCreditTerms, useCustomerOpenBills, useIndustrialMode } from "@/hooks/useIndustrialMode";
import { summarizeOverdueBills } from "@/utils/customerCreditControl";
import {
  EMPTY_SALE_B2B_FORM,
  checkCreditLimit,
  dueDateFromCreditDays,
  formatInr,
  parseSaleB2BForm,
  saleB2BToForm,
  type SaleB2BDetails,
  type SaleB2BDetailsForm,
} from "@/utils/industrialMode";
import { SaleB2BDetailsBand, SaleSupplyTypeField } from "@/components/sales/SaleB2BDetailsBand";
import { DocGodownField } from "@/components/godowns/DocGodownBar";
import { useDocGodown } from "@/hooks/useDocGodown";
import { godownDocCheckLines } from "@/utils/godownDocs";
import { fetchQuotationWithItems } from "@/utils/quotationListQueries";
import type { Json } from "@/integrations/supabase/types";
import { flushSync } from "react-dom";
import { allowsDecimalQty, clampQty, minQtyForUom, parseQtyValue } from "@/utils/qtyInput";
import { isDecimalUOM } from "@/constants/uom";
import { findVariantIdByExtraBarcode, type VariantBarcodesDb } from "@/lib/data/variantBarcodes";
import { fetchProductQtyMeta } from "@/utils/productQtyMeta";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchLinkableSaleOrders,
  fetchOrderLinkedToSale,
  linkableSaleOrderLabel,
  isSaleOrderStillOpen,
  markSaleOrderInvoiced,
  unmarkSaleOrderInvoiced,
  buildSaleOrderQtyLookup,
  fetchSaleOrderLineQtys,
} from "@/lib/saleOrderInvoiceLink";
import { useSettings, useProductFieldSettings } from "@/hooks/useSettings";
import { getGarmentSlabPrice, resolveGarmentGstForLine } from "@/utils/gstRules";
import { supabase } from "@/integrations/supabase/client";
import { resolveBarcodeScanPicker } from "@/utils/barcodeMrpPicker";
import {
  divergentPurchaseBarcodeMessage,
  firstDivergentPurchaseBarcode,
  skuIdsServingScan,
  resolvePurchaseBarcodesForStockReport,
  type PurchaseBarcodeStockClient,
} from "@/utils/stockReportPurchaseBarcodeResolve";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useCustomerBalance } from "@/hooks/useCustomerBalance";
import { useCustomerSearch, useCustomerBalances } from "@/hooks/useCustomerSearch";
import { useCustomerPoints, useCustomerPointsBalance } from "@/hooks/useCustomerPoints";
import type { PointsBillDiscount } from "@/utils/whatsappInvoiceCaption";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { CalendarIcon, Home, Plus, X, Search, Eye, Check, Loader2, Scan, Printer, ChevronLeft, ChevronRight, SkipBack, Lock, FileText, Coins, Trash2, Save, RefreshCw, FileSpreadsheet, FileDown, History as HistoryIcon, BarChart3, CopyPlus, Upload } from "lucide-react";
import { Banknote, Smartphone, Wallet, Grid3x3, ScanBarcode, ListOrdered, Truck } from "lucide-react";
import { MixPaymentDialog, type MixPaymentInitialBreakdown } from "@/components/MixPaymentDialog";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { CameraScanButton } from "@/components/CameraBarcodeScannerDialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobilePageHeader } from "@/components/mobile/MobilePageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { useBeepSound } from "@/hooks/useBeepSound";
import { useMobileERP } from "@/hooks/useMobileERP";
import { FinancerDetailsForm, FinancerDetails } from "@/components/FinancerDetailsForm";

import { SizeGridDialog } from "@/components/SizeGridDialog";
import { SaleColourSizeMatrixDialog } from "@/components/sales-invoice/SaleColourSizeMatrixDialog";
import { variantSizeGroupResolver } from "@/utils/saleOrderProductSearch";
import type { SizeGroupDef } from "@/utils/stockSearchGrouping";
import {
  groupSaleBillSearchRows,
  formatSearchMrpList,
  isSaleWholesaleSearchOn,
  type SaleBillSearchGroup,
} from "@/utils/saleBillWholesaleSearch";
import { displaySaleStockQty } from "@/utils/productStockDisplay";
import { format } from "date-fns";
import { cn, sortSearchResults, buildProductDisplayName } from "@/lib/utils";
import { SEARCH_CHIP, SEARCH_COMMAND_PRICE, SEARCH_COMMAND_ROW, searchStockChip } from "@/lib/searchRowStyles";
import {
  buildProductTextOrFilter,
  expandProductSearchTerms,
  matchesProductSearchFields,
  matchesProductTokenBoundary,
  scoreProductSearchMatch,
} from "@/utils/productSearch";
import { entryPageMainClass, entryPageSectionX, entryPageShellClass } from "@/lib/entryPageLayout";
import { useEntryViewportSync } from "@/hooks/useEntryViewportSync";
import { BackToDashboard } from "@/components/BackToDashboard";
import { SaleBillShortcutBar } from "@/components/sales/SaleBillShortcutBar";
import { InvoiceWrapper } from "@/components/InvoiceWrapper";
import { fetchCustomerShippingAddresses, formatCustomerShippingAddress } from "@/utils/customerShippingAddresses";
import { captureElementToPdfBase64 } from "@/utils/captureInvoicePdf";
import { resendSaleInvoiceWhatsApp } from "@/utils/resendSaleInvoiceWhatsApp";
import { createCustomerPageLinkForWhatsApp, customerPageBaseDomain } from "@/utils/customerPageLink";
import { invokeSendWhatsAppMessage } from "@/utils/invokeSendWhatsAppMessage";
import type { WhatsAppSettings } from "@/hooks/useWhatsAppAPI";
import { isWappConnectSendProvider } from "@/constants/whatsappSendProvider";
import { getKrishnaA5HorizontalPrintPageStyle, resolvePosThermalPaper, resolveSaleInvoiceTemplate } from "@/utils/invoicePrintFormat";
import { captureElementToPdfBlob } from "@/utils/invoiceElementToPdf";
import { deliverPdfBlob } from "@/utils/mobileDocumentDelivery";
import {
  downloadPurchaseImportExcel,
  downloadSaleInvoiceExcel,
  purchaseImportFileBase,
  saleInvoiceExportFileBase,
  saleInvoicePdfPageFormat,
  type SaleInvoiceExportData,
  type SaleInvoiceExportLine,
} from "@/utils/saleInvoiceExport";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { crmPointsPrintSnapshot } from "@/utils/retailErpInvoicePrint";
import { invalidateCustomerPointsRelatedQueries } from "@/utils/customerPointsQueryInvalidation";
import { INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS } from "@/utils/thermalReceiptPrintDocument";
import { resolveWappConnectPdfInvoiceTemplate } from "@/utils/resolveWappConnectPdfInvoiceTemplate";

import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { useDirectPrint } from "@/hooks/useDirectPrint";
import { useDashboardInvalidation } from "@/hooks/useDashboardInvalidation";
import { isInvoiceDomLoading, waitForPrintReady } from "@/utils/printReady";
import { deleteJournalEntryByReference, postSaleJournalInBackground } from "@/utils/accounting/journalService";
import { buildSaleNumberRequest, generateOrgSaleNumber, fetchNextSaleNumberPreview } from "@/utils/saleNumber";
import type { Tables } from "@/integrations/supabase/types";
import {
  ATOMIC_SALE_ID_PLACEHOLDER,
  invoiceTenderCoversPaid,
  isAtomicBillSaveEnabled,
  saveSaleWithItemsAtomic,
  saveSaleWithItemsNumbered,
} from "@/lib/saveSaleAtomic";
import { buildPublicInvoiceViewUrl } from "@/utils/publicInvoiceLink";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { expiredStockGate, readExpirySettings, type BatchExpiryDb } from "@/lib/data/batchExpiry";
import { istCalendarYmd } from "@/lib/localDayBounds";
import { fetchOlderStockData, boughtOnByVariant, isOlderStockHintOn, olderStockForLine, type OlderStockOption } from "@/lib/data/olderStockSameItem";
import { useGodownsEnabled } from "@/hooks/useIndustrialMode";
import { useOpenSettlementVariantIds, SETTLEMENT_LOCK_TOAST_DURATION_MS, settlementLockedAddToast, getSettlementLockedCartItems, settlementLockedSaveToast } from "@/hooks/useOpenSettlementVariantIds";
import { useStockValidation, type KnownVariantStock } from "@/hooks/useStockValidation";
import { WEBSITE_HELD_STOCK_QUERY_HEAD, useWebsiteHeldOrders, websiteHeldStock } from "@/lib/websiteHeldStock";
import { SALE_BILL_WEBSITE_ORDER_STATE, websiteEnquiryBillPrefill, websiteOrderBillLines } from "@/lib/websiteEnquiryBill";
import { isWebsiteOrder, orderNeedsApproval, parseWebsiteOrderMessage } from "@/lib/websiteOrderBook";
import { fillCustomerAddressFromWebsiteOrder, markWebsiteOrderBilled } from "@/lib/websiteOrderBookIo";
import { websiteFrom } from "@/lib/websiteDb";
import type { WebsiteEnquiry } from "@/lib/websiteTypes";
import { createOrGetCustomer, findCustomerByNormalizedPhone } from "@/utils/customerUtils";
import { ONLINE_TAG_IN_PICKED_ROW, WebsiteOnlineTag } from "@/components/WebsiteOnlineTag";
import {
  insertSaleItemsInChunks,
  isStatementTimeoutError,
  saleSaveTimeoutMessage,
} from "@/utils/insertSaleItemsInChunks";
import {
  EMPTY_HEADER_ROLLBACK_TOAST,
  evaluateEmptyHeaderRollback,
  softCancelEmptySaleHeader,
} from "@/utils/saleEmptyHeaderRollback";
import { useAuth } from "@/contexts/AuthContext";
import { useLocation } from "react-router-dom";
import { MAX_WINDOWS, useWindowTabs } from "@/contexts/WindowTabsContext";
import { BillQuickTabs } from "@/components/BillQuickTabs";
import {
  clampMarkdownPercent,
  combinedDiscountPercent,
  markdownLineAmounts,
  resolveMarkdownPercent,
  splitMarkdownFromSavedLine,
} from "@/lib/markdown";
import { brandMarkdownMap, useBrandMarkdowns, useProductMarkdownMap, type BrandMarkdown } from "@/lib/data/markdowns";
import { recordSaleCommission } from "@/utils/posSalesmanCommission";
import { packedByOf, withPackedBy } from "@/lib/saleBillPackedBy";
import { fetchSaleOrderStaff, saleOrderSalesmanName } from "@/utils/saleOrderListQueries";
import { entryWindowId, entryWindowInstance, MULTI_WINDOW_PAGES, nextFreeEntryWindow, tabIdOf } from "@/lib/entryWindows";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { DEBIT_NOTE_SALE_TYPE } from "@/utils/debitNote";
import { Textarea } from "@/components/ui/textarea";
import { isExplicitEntryOpen, useDraftSave, useResumeEntryOnReturn } from "@/hooks/useDraftSave";
import { useCustomerBrandDiscounts } from "@/hooks/useCustomerBrandDiscounts";
import { fetchCustomerProductPrice } from "@/hooks/useCustomerProductPrice";
import { ProductHistoryDialog } from "@/components/ProductHistoryDialog";
import { CustomerHistoryDialog } from "@/components/CustomerHistoryDialog";
import { PriceSelectionDialog } from "@/components/PriceSelectionDialog";
import { MrpTierSelectionDialog, toMrpTierSelectionChoices } from "@/components/MrpTierSelectionDialog";
import { pickLastPurchaseScanPrice, resolveSaleScanPriceSource } from "@/utils/saleScanPricePreference";
import { QuickServiceProductDialog } from "@/components/QuickServiceProductDialog";
import { resolveServiceDefaultQty } from "@/utils/serviceDefaultQty";
import { StockIssueAlertDialog } from "@/components/StockIssueAlertDialog";
import { type CustomerPhoneLookupRow } from "@/components/CustomerPhoneLookupInput";
import { CustomerCreateDialog } from "@/components/customers/CustomerCreateDialog";
import {
  buildInsufficientStockIssue,
  buildMultipleStockIssues,
  type StockIssuePresentation,
} from "@/utils/stockErrorMessages";
import { mergeSizeColorVariantsForGrid } from "@/utils/mergeSizeColorVariantsForGrid";
import { isMissingSizeBox, withMissingGroupSizes } from "@/utils/saleMissingSizes";
import {
  useSalesInvoiceLineGridKeyboard,
  type SaleLineGridColKey,
} from "@/hooks/useSalesInvoiceLineGridKeyboard";
import { useShopName } from "@/hooks/useShopName";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { logError } from "@/lib/errorLogger";
import {
  formatPaidInvoiceLineEditWarning,
  hydrateSaleItemDiscountFields,
  recordedInvoiceReceiptAmount,
  resolveFlatDiscountFromSale,
  saleItemDiscountPercentForPersist,
  saleLineFingerprint,
} from "@/utils/salesInvoiceDiscountRestore";
import { useSizeGroups } from "@/lib/data/sizeGroups";
import { useActiveStaff } from "@/lib/data/employees";
import { getInvoiceWhatsAppSettings } from "@/lib/data/invoiceWhatsAppSettings";
import { fetchCustomerInvoiceDetails } from "@/lib/data/customerInvoiceDetails";
import {
  SALE_BILL_FROM_SALE_ORDERS_STATE,
  applyBillToSaleOrders,
  planBillFromSaleOrders,
  type BillOrderPlan,
  type SaleBillFromSaleOrdersState,
  type SaleBillOrderSource,
} from "@/lib/data/saleOrderToSaleBill";
import { convertedFromNote } from "@/lib/data/saleOrderConversion";
import { applyRecomputedSalePaymentState } from "@/utils/recomputeSalePaymentState";
import { billDiscountRatio as billDiscountRatioFor, splitOverLines } from "@/utils/billDiscountShares";
import { allocateMixPaymentToBill } from "@/utils/mixPaymentAllocation";
import { salesFinanceFields } from "@/utils/salesFinanceColumn";
import { fetchInIdBatches } from "@/lib/data/fetchInIdBatches";
import { createPackPcsLookup } from "@/lib/data/packPcsLookup";
import { readPacketBarcodesEnabled } from "@/utils/packetBarcodes";
import {
  saleBillImportFields,
  saleBillImportSampleData,
  SALE_BILL_IMPORT_SAMPLE_FILE,
  readSaleImportRows,
  matchSaleImportRow,
  groupVariantsByBarcode,
  groupVariantsByName,
  chunkList,
  type SaleImportSkip,
} from "@/utils/saleBillExcelImport";

// Excel reader loads only when Import Excel is opened.
const ExcelImportDialog = lazy(() =>
  import("@/components/ExcelImportDialog").then((m) => ({ default: m.ExcelImportDialog })),
);

// Charts library (~110 KB gz): load only when the user opens Customer Analysis, not with the bill.
const CustomerAnalysisDialog = lazy(() =>
  import("@/components/customers/CustomerAnalysisDialog").then((m) => ({ default: m.CustomerAnalysisDialog })),
);

const EMPTY_BRAND_MARKDOWNS: BrandMarkdown[] = [];
const EMPTY_PRODUCT_MARKDOWNS: ReadonlyMap<string, number> = new Map();

interface LineItem {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  size: string;
  barcode: string;
  color: string;
  quantity: number;
  box: string;
  mrp: number;
  salePrice: number;
  discountPercent: number;
  discountAmount: number;
  /**
   * Markdown % (wholesale): comes off the sale price before Disc % / Disc ₹, which are the extra
   * discount on the price after markdown. From the product, else its brand (src/lib/markdown.ts).
   */
  markdownPercent?: number;
  /** Rupees taken off by the markdown (set by calculateLineTotal). */
  markdownAmount?: number;
  gstPercent: number;
  /** Purchase GST % — base rate when effective sale price is at/below threshold. */
  purchaseGstPercent?: number;
  lineTotal: number;
  hsnCode: string;
  uom?: string;
  /** products.product_type — "service" lines accept decimal qty (0.5). */
  productType?: string;
  /** Product brand captured at add time so brand-wise customer discounts can be
   * reconciled without re-looking it up from productsData (which can miss). */
  brand?: string;
  /** True while the line's discount is the app's choice, not the operator's:
   * the customer's brand rate, or the fallback below when no rate applies.
   * It follows the current customer (rates still loading, customer picked
   * after the item, or customer switched mid-bill); any manual discount edit
   * clears it. */
  autoDiscount?: boolean;
  /** Discount an auto line falls back to when the customer has no brand rate
   * for it (product sale discount %, else 0). */
  autoDiscountFallback?: number;
}

const SALE_BILL_MIN_DISPLAY_ROWS = 7;
const SALE_BILL_ROW_HEIGHT_PX = 44;
/** After this long without a save result, warn the cashier and park the bill in Drafts. */
const SLOW_SAVE_WARNING_MS = 20_000;

type InvoiceUnavailableVariantRow = {
  id: string;
  barcode?: string | null;
  size?: string | null;
  color?: string | null;
  stock_qty?: number | null;
  sale_price?: number | null;
  mrp?: number | null;
  pur_price?: number | null;
  product_id?: string | null;
  active?: boolean | null;
  products?: {
    id: string;
    product_name?: string | null;
    brand?: string | null;
    hsn_code?: string | null;
    gst_per?: number | null;
    sale_gst_percent?: number | null;
    purchase_gst_percent?: number | null;
    category?: string | null;
    style?: string | null;
    color?: string | null;
    product_type?: string | null;
    organization_id?: string | null;
    size_group_id?: string | null;
    sale_discount_type?: string | null;
    sale_discount_value?: number | null;
    uom?: string | null;
    status?: string | null;
    deleted_at?: string | null;
  } | null;
};

function isStockTrackedInvoiceProduct(product: { product_type?: string | null } | null | undefined): boolean {
  return product?.product_type !== 'service' && product?.product_type !== 'combo';
}

/** Default service price from variant master (MRP, else sale price) — same as POS. */
function resolveServiceVariantDefaultMrp(variant: {
  sale_price?: number | string | null;
  mrp?: number | string | null;
}): number {
  const salePrice = parseFloat(String(variant.sale_price || 0)) || 0;
  const rawMrp = variant.mrp ? parseFloat(String(variant.mrp)) : 0;
  return rawMrp > 0 ? rawMrp : salePrice;
}

/**
 * Stock of an item a barcode scan has just read (its lookup returns stock with the row), so the
 * add does not read the same row from the server a second time.
 */
function knownStockOfScan(
  product: { product_name?: string | null; product_type?: string | null } | null | undefined,
  variant: { stock_qty?: unknown; size?: string | null } | null | undefined,
): KnownVariantStock | null {
  if (!product || !variant || variant.stock_qty === undefined) return null;
  return {
    stockQty: Number(variant.stock_qty) || 0,
    productName: product.product_name || "Product",
    size: String(variant.size ?? ""),
    productType: product.product_type,
  };
}

async function fetchUnavailableInvoiceVariantByProductName(
  organizationId: string,
  searchTerm: string,
) {
  const term = searchTerm.trim();
  if (!term) return null;

  const { data, error } = await supabase
    .from('product_variants')
    .select(`
      id, barcode, size, color, stock_qty, sale_price, mrp, pur_price, product_id, active,
      products!inner(
        id, product_name, brand, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent,
        category, style, color, product_type, organization_id, size_group_id,
        sale_discount_type, sale_discount_value, uom, status, deleted_at
      )
    `)
    .eq('organization_id', organizationId)
    .eq('active', true)
    .is('deleted_at', null)
    .eq('products.organization_id', organizationId)
    .eq('products.status', 'active')
    .is('products.deleted_at', null)
    .ilike('products.product_name', `%${term}%`)
    .order('stock_qty', { ascending: false })
    .limit(20);

  if (error) throw error;

  const rows = (data || []) as unknown as InvoiceUnavailableVariantRow[];
  const row = rows.find((variant) => {
    const product = variant.products;
    return isStockTrackedInvoiceProduct(product) && Number(variant.stock_qty || 0) <= 0;
  });

  if (!row?.products) return null;
  return { product: row.products, variant: row };
}

function applyFlatDiscountFromInvoice(
  invoice: Parameters<typeof resolveFlatDiscountFromSale>[0],
  saleItems: Parameters<typeof resolveFlatDiscountFromSale>[1],
  setPercent: (n: number) => void,
  setRupees: (n: number) => void,
) {
  const flat = resolveFlatDiscountFromSale(invoice, saleItems);
  setPercent(flat.percent);
  setRupees(flat.rupees);
}

/** Narrowest the PRODUCT column may get before the line table scrolls sideways. */
const SALE_LINE_PRODUCT_MIN_WIDTH = 240;

export default function SalesInvoice() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { lockedVariantIds, isLocked: isVariantLockedForSettlement } = useOpenSettlementVariantIds();
  const queryClient = useQueryClient();
  const { scheduleInvalidateSales, flushScheduledSalesInvalidation, invalidateSales } = useDashboardInvalidation();
  const { currentOrganization, organizationRole } = useOrganization();

  const scheduleInvoiceDashboardRefresh = useCallback(() => {
    // Edits/saves on Sales Invoice are explicit single actions — invalidate
    // dashboards immediately so the Sales Dashboard reflects the change even
    // if the user dismisses the Print dialog via Escape/overlay instead of
    // the Skip/Print buttons.
    invalidateSales(currentOrganization?.id);
  }, [currentOrganization?.id, invalidateSales]);

  const refreshInvoiceDashboardAfterPrint = useCallback(() => {
    flushScheduledSalesInvalidation(currentOrganization?.id, { notifyPos: false });
  }, [currentOrganization?.id, flushScheduledSalesInvalidation]);
  /**
   * Website order being billed here (Website → Order Book → Make bill → In Sale Bill, Dec 2026).
   * Saving the new bill marks the order Billed; New / opening another bill drops it.
   */
  const [billingWebsiteOrderId, setBillingWebsiteOrderIdState] = useState<string | null>(null);
  const billingWebsiteOrderRef = useRef<string | null>(null);
  const setBillingWebsiteOrderId = useCallback((id: string | null) => {
    billingWebsiteOrderRef.current = id;
    setBillingWebsiteOrderIdState(id);
  }, []);
  // Its own held pieces are the ones this bill sells: no "Booked online" warning for them.
  const { checkStock, validateCartStock, allowNegativeStock } = useStockValidation({
    billingWebsiteOrderId: () => billingWebsiteOrderRef.current,
  });
  // "ONLINE" tag on sizes booked on the website (search list and bill lines).
  const websiteHeldOrdersQuery = useWebsiteHeldOrders(currentOrganization?.id);
  const websiteHeld = useMemo(
    () => websiteHeldStock(websiteHeldOrdersQuery.data, billingWebsiteOrderId),
    [websiteHeldOrdersQuery.data, billingWebsiteOrderId],
  );
  const [showStockIssueDialog, setShowStockIssueDialog] = useState(false);
  const [stockIssuePresentation, setStockIssuePresentation] = useState<StockIssuePresentation | null>(null);

  const openStockIssueDialog = useCallback((issue: StockIssuePresentation) => {
    setStockIssuePresentation(issue);
    setShowStockIssueDialog(true);
  }, []);
  const shopName = useShopName();
  const { isColumnVisible, isAdmin: isFullAccessAdmin, hasSpecialPermission } = useUserPermissions();
  // Purchase rate / landing cost ▲ on each line: the owner, or users given the User Rights
  // permission (off by default; cost prices are private).
  const saleLineCostOrgId =
    currentOrganization?.id && (isFullAccessAdmin || hasSpecialPermission("sale_bill_purchase_cost"))
      ? currentOrganization.id
      : null;
  const productFieldSettings = useProductFieldSettings();
  const showHsnCol =
    isColumnVisible("sales_invoice", "hsn") && productFieldSettings.hsn_code?.enabled !== false;
  const showBoxCol = isColumnVisible("sales_invoice", "box");
  const showColorCol =
    isColumnVisible("sales_invoice", "color") && productFieldSettings.color?.enabled !== false;
  const showMrpCol = isColumnVisible("sales_invoice", "mrp");
  const showDiscPercentCol = isColumnVisible("sales_invoice", "disc_percent");
  const showDiscAmountCol = isColumnVisible("sales_invoice", "disc_amount");
  const showGstCol = isColumnVisible("sales_invoice", "gst");
  // Columns button: this user's hidden columns and line order (on this computer).
  const [saleViewPrefs, setSaleViewPrefs] = useSaleBillViewPrefs(currentOrganization?.id, user?.id);
  // Settings → Sale "Margin column on Sale Bill": MRP − Sale and/or Sale − Purchase shown for
  // everyone (purchase one still only for users who may see cost); Columns button can hide them.
  const { data: settingsForMarginCols } = useSettings();
  const saleMarginSetting = readSaleMarginColumnsSetting(
    (settingsForMarginCols as { sale_settings?: unknown } | null | undefined)?.sale_settings,
  );
  const saleMarginDefaultOn = useMemo(() => saleMarginDefaultOnCols(saleMarginSetting), [saleMarginSetting]);
  // Settings → Sale "Item name on Sale Bill": shops that do not want Style / Category in the
  // line name (it is saved and printed as shown). Brand discounts still match on the full name.
  const saleItemNameOptsRef = useRef<{ hideStyle: boolean; hideCategory: boolean }>({ hideStyle: false, hideCategory: false });
  {
    const ss = (settingsForMarginCols as { sale_settings?: { sale_item_name_hide_style?: boolean; sale_item_name_hide_category?: boolean } | null } | null | undefined)?.sale_settings;
    saleItemNameOptsRef.current = {
      hideStyle: ss?.sale_item_name_hide_style === true,
      hideCategory: ss?.sale_item_name_hide_category === true,
    };
  }
  /** Columns User Rights / product settings allow; the Columns button can only hide these. */
  const allowedCol = useMemo(
    () => ({
      stock: true,
      size: true,
      barcode: true,
      hsn: showHsnCol,
      box: showBoxCol,
      color: showColorCol,
      mrp: showMrpCol,
      disc_percent: showDiscPercentCol,
      disc_amount: showDiscAmountCol,
      gst: showGstCol,
      // Margin after Total: only for users who may see purchase cost; off until ticked.
      margin: !!saleLineCostOrgId,
      // MRP margin (MRP less the sale price): needs nothing private; off until ticked or set on.
      mrp_margin: true,
    }),
    [showHsnCol, showBoxCol, showColorCol, showMrpCol, showDiscPercentCol, showDiscAmountCol, showGstCol, saleLineCostOrgId],
  );
  const allowedColSet = useMemo(
    () => new Set((Object.keys(allowedCol) as SaleBillChoosableCol[]).filter((k) => allowedCol[k])),
    [allowedCol],
  );
  // The same object until a column is switched: the line rows and the grid keyboard compare it.
  const showCol = useMemo(
    () => applySaleBillViewPrefs(allowedCol, saleViewPrefs, saleMarginDefaultOn),
    [allowedCol, saleViewPrefs, saleMarginDefaultOn],
  );
  const hsnColLabel = (productFieldSettings.hsn_code?.label?.trim() || "HSN").toUpperCase();
  const colorColLabel = (productFieldSettings.color?.label?.trim() || "Color").toUpperCase();
  const location = useLocation();
  // Several Sale Bill windows (Sale Bill 2 = ?w=2): each keeps its own unsaved bill.
  const saleWindowInstance = entryWindowInstance("sales-invoice", location.search);
  const saleWindowId = entryWindowId("sales-invoice", location.search);
  const { openWindows: saleOpenWindows, openNewWindow, closeWindow: closeTabWindow } = useWindowTabs();
  const saleTabs = Array.isArray(saleOpenWindows) ? saleOpenWindows : [];
  // Sale Bill windows open now (Sale Bill 1, 2, 3) — window 1 shows its number once others are open.
  const saleWindowsOpenCount = saleTabs.filter((w) => w.path === "sales-invoice").length;
  const allSaleWindowsOpen = nextFreeEntryWindow("sales-invoice", saleTabs.map(tabIdOf)) === null;
  // The window strip holds at most MAX_WINDOWS tabs; a new Sale Bill needs a free place.
  const windowStripFull = saleTabs.length >= MAX_WINDOWS;
  const canOpenAnotherSaleWindow = !allSaleWindowsOpen && !windowStripFull;
  const { orgNavigate: navigate } = useOrgNavigation();
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  
  // Customer balance hook
  const {
    balance: customerBalance,
    grossOutstanding: customerGrossOutstanding,
    unusedAdvanceTotal: customerUnusedAdvanceTotal,
    cnAvailableTotal: customerPendingCn,
    openingBalance: customerOpeningBalance,
    isLoading: isBalanceLoading,
  } = useCustomerBalance(
    selectedCustomerId || null,
    currentOrganization?.id || null
  );
  // Customer brand discounts hook
  const {
    getBrandDiscountForProduct,
    hasBrandDiscounts,
    brandDiscounts,
    isLoading: isBrandDiscountsLoading,
  } = useCustomerBrandDiscounts(selectedCustomerId || null);

  // CRM Loyalty Points
  const {
    calculatePoints,
    isPointsEnabled,
    isRedemptionEnabled,
    calculateMaxRedeemablePoints,
    calculateRedemptionValue,
    redeemPoints,
    awardPoints,
    pointsSettings,
  } = useCustomerPoints();
  const { data: customerPointsData } = useCustomerPointsBalance(selectedCustomerId || null);
  const [pointsToRedeem, setPointsToRedeem] = useState<number>(0);
  const [invoiceDate, setInvoiceDate] = useState<Date>(new Date());
  const [dueDate, setDueDate] = useState<Date>(new Date());
  const handleSaveInvoiceRef = useRef<(() => Promise<void>) | null>(null);
  // Industrial mode: party credit limit / credit days (off for every shop unless turned on).
  const industrialMode = useIndustrialMode();
  // Credit limit / due days: Settings → Sale "Customer credit limit & due days", or Industrial mode.
  const creditControl = useCustomerCreditControl();
  const { data: customerCreditTerms } = useCustomerCreditTerms(selectedCustomerId || null, creditControl.fieldsVisible);
  const { data: customerOpenBills } = useCustomerOpenBills(
    selectedCustomerId || null,
    creditControl.overdueAction !== "off" && customerCreditTerms?.credit_days != null,
  );
  const [showCreditLimitDialog, setShowCreditLimitDialog] = useState(false);
  // Industrial mode: customer PO + dispatch details (sales.b2b_details).
  const [b2bForm, setB2bForm] = useState<SaleB2BDetailsForm>(EMPTY_SALE_B2B_FORM);
  // Edit only rewrites b2b_details when the loaded bill row carried the column.
  const b2bLoadedForEditRef = useRef(false);
  // Industrial mode: bill started from a quotation (marked Confirmed once the bill saves).
  const fromQuotationRef = useRef<{ id: string; number: string } | null>(null);
  const creditLimitAcknowledgedRef = useRef(false);
  const savingLockRef = useRef(false); // Synchronous lock to prevent duplicate saves from rapid clicks
  /** Bill number this new bill was copied from (Duplicate Invoice); null otherwise. */
  const [duplicateOf, setDuplicateOf] = useState<string | null>(null);
  // Request id of the invoice being saved; kept across a failed attempt so a retry is not a second invoice.
  const saleRequestsRef = useRef(createSaleRequestTracker());
  const printRef = useRef<HTMLDivElement>(null);
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const scheduleGridFocusRef = useRef<(itemId: string) => void>(() => {});
  const lastInputTime = useRef<number>(0);
  const dropdownDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Synchronous staged qty per variant — avoids stale lineItems closure during rapid barcode scans. */
  const stagedQtyByVariantRef = useRef<Map<string, number>>(new Map());
  // Packet barcodes (Settings → Purchase, SQL 217): pieces one scan of a packet line adds.
  const packPcsLookupRef = useRef<ReturnType<typeof createPackPcsLookup> | null>(null);
  if (!packPcsLookupRef.current) {
    packPcsLookupRef.current = createPackPcsLookup((variantId) =>
      supabase.from("product_variants").select("pack_pcs").eq("id", variantId).maybeSingle() as unknown as PromiseLike<{
        data: { pack_pcs?: number | null } | null;
        error: unknown;
      }>,
    );
  }
  /** Latest searchAndAddProduct — scan/Enter handlers are memoised once and would otherwise
   *  call the first render's copy (e.g. one that does not know an invoice is being edited). */
  const searchAndAddProductRef = useRef<(searchTerm: string) => void | Promise<void>>(() => {});
  
  // Barcode scanner detection for instant add (like POS)
  const { recordKeystroke, reset: resetScannerDetection, detectScannerInput, scheduleAutoSubmit, cancelAutoSubmit, markSubmitted } = useBarcodeScanner();
  const { playSuccessBeep, playErrorBeep } = useBeepSound();
  
  // Initialize 7 empty rows for predefined table
  const [lineItems, setLineItems] = useState<LineItem[]>(
    Array(7).fill(null).map((_, i) => ({
      id: `row-${i}`,
      productId: '',
      variantId: '',
      productName: '',
      size: '',
      barcode: '',
      color: '',
      quantity: 0,
      box: '',
      mrp: 0,
      salePrice: 0,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      lineTotal: 0,
      hsnCode: '',
    }))
  );
  const [tablePadRowCount, setTablePadRowCount] = useState(SALE_BILL_MIN_DISPLAY_ROWS);
  // Markdown % (wholesale): brand list + products with their own markdown. Both read nothing
  // until the markdown SQL is run, and the column stays hidden.
  const { data: brandMarkdownRows = EMPTY_BRAND_MARKDOWNS } = useBrandMarkdowns();
  const { data: productMarkdownMap } = useProductMarkdownMap();
  const brandMarkdownMapMemo = useMemo(() => brandMarkdownMap(brandMarkdownRows), [brandMarkdownRows]);
  const brandMarkdownMapRef = useRef(brandMarkdownMapMemo);
  brandMarkdownMapRef.current = brandMarkdownMapMemo;
  const productMarkdownMapRef = useRef<ReadonlyMap<string, number>>(EMPTY_PRODUCT_MARKDOWNS);
  productMarkdownMapRef.current = productMarkdownMap ?? EMPTY_PRODUCT_MARKDOWNS;
  const showMarkdownCol =
    brandMarkdownRows.length > 0 ||
    (productMarkdownMap?.size ?? 0) > 0 ||
    lineItems.some((item) => (item.markdownPercent || 0) > 0);

  const rebuildStagedQtyByVariantRef = useCallback((items: LineItem[]) => {
    const map = new Map<string, number>();
    for (const item of items) {
      if (item.variantId && item.productId && item.quantity > 0) {
        map.set(item.variantId, (map.get(item.variantId) || 0) + item.quantity);
      }
    }
    stagedQtyByVariantRef.current = map;
  }, []);

  const syncStagedQtyForVariant = useCallback((variantId: string, items: LineItem[]) => {
    if (!variantId) return;
    const total = items
      .filter((i) => i.variantId === variantId && i.productId !== '')
      .reduce((sum, i) => sum + i.quantity, 0);
    if (total > 0) {
      stagedQtyByVariantRef.current.set(variantId, total);
    } else {
      stagedQtyByVariantRef.current.delete(variantId);
    }
  }, []);

  const syncTablePadRows = useCallback(() => {
    const el = tableContainerRef.current;
    if (!el) return;
    const height = el.clientHeight;
    if (height <= 0) return;
    const filledCount = lineItems.filter((item) => item.productId !== "").length;
    const rowsForViewport = Math.max(
      SALE_BILL_MIN_DISPLAY_ROWS,
      Math.floor(height / SALE_BILL_ROW_HEIGHT_PX),
    );
    if (filledCount === 0) {
      setTablePadRowCount(rowsForViewport);
      return;
    }
    setTablePadRowCount(Math.max(0, Math.max(rowsForViewport, filledCount) - filledCount));
  }, [lineItems]);

  useLayoutEffect(() => {
    const el = tableContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => syncTablePadRows());
    ro.observe(el);
    syncTablePadRows();
    return () => ro.disconnect();
  }, [syncTablePadRows]);

  const [openProductSearch, setOpenProductSearch] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  // Phone layout: one box for scan and search, results listed under it.
  const isMobile = useIsMobile();
  /** Barcode shared by several products: its picker list is shown, not a fresh search of it. */
  const barcodePickerTermRef = useRef<string | null>(null);
  const [productSearchResults, setProductSearchResults] = useState<any[]>([]);
  const [productDisplayLimit, setProductDisplayLimit] = useState(100);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [openCustomerSearch, setOpenCustomerSearch] = useState(false);
  const [openCustomerDialog, setOpenCustomerDialog] = useState(false);
  const [paymentTerm, setPaymentTerm] = useState<string>("");
  const [termsConditions, setTermsConditions] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [showNotesSection, setShowNotesSection] = useState(false);
  const [shippingAddress, setShippingAddress] = useState<string>("");
  const [shippingInstructions, setShippingInstructions] = useState<string>("");
  const { data: customerShippingAddresses = [] } = useQuery({
    queryKey: ["customer-shipping-addresses", currentOrganization?.id, selectedCustomerId],
    enabled: !!currentOrganization?.id && !!selectedCustomerId,
    staleTime: 60_000,
    queryFn: () => fetchCustomerShippingAddresses(currentOrganization!.id, selectedCustomerId),
  });
  const shippingAddressOptions = useMemo(
    () => Array.from(new Set(customerShippingAddresses.map(formatCustomerShippingAddress).filter(Boolean))),
    [customerShippingAddresses],
  );
  const [isSaving, setIsSaving] = useState(false);
  const mobileERP = useMobileERP();
  const [financerDetails, setFinancerDetails] = useState<FinancerDetails | null>(null);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const editingInvoiceIdRef = useRef(editingInvoiceId);
  editingInvoiceIdRef.current = editingInvoiceId;
  // Industrial mode with godowns: the godown this bill's goods go out of (Phase 3 step 3d).
  const saleGodown = useDocGodown({
    refType: "sale",
    organizationId: currentOrganization?.id,
    editDocId: editingInvoiceId,
    toast,
  });
  const isInitializingEditRef = useRef(false);
  /** Share of each line removed by the bill-level (flat) discount — set from totals each render. */
  const billDiscountRatioRef = useRef(0);
  // Bumped when a saved bill finishes loading for edit, so the garment GST slab is judged
  // again on its lines (they come back with the GST they were saved with).
  const [slabRecheckTick, setSlabRecheckTick] = useState(0);
  const hasManuallyAddedNewItemRef = useRef(false);
  const [originalItemsForEdit, setOriginalItemsForEdit] = useState<Array<{ variantId: string; quantity: number }>>([]);
  // Edit mode: pieces already on the saved bill come back on save, so they count as available.
  // Read through refs — scan handlers are memoised and must not see a stale "not editing" state.
  const originalItemsForEditRef = useRef(originalItemsForEdit);
  originalItemsForEditRef.current = originalItemsForEdit;
  const editFreedQty = (variantId: string | undefined | null): number => {
    if (!variantId || !editingInvoiceIdRef.current) return 0;
    return originalItemsForEditRef.current.reduce(
      (sum, o) => (o.variantId === variantId ? sum + (Number(o.quantity) || 0) : sum),
      0,
    );
  };
  const [recordedReceiptAmount, setRecordedReceiptAmount] = useState(0);
  const [originalNetAmount, setOriginalNetAmount] = useState(0);
  const [showPaidLineEditDialog, setShowPaidLineEditDialog] = useState(false);
  const paidLineEditAcknowledgedRef = useRef(false);
  const pendingPaidLineEditRef = useRef<(() => void) | null>(null);
  // Cash / card / UPI saved on the bill being edited: Mix (F3) opens with them filled in.
  const [editTenderAtLoad, setEditTenderAtLoad] = useState<MixPaymentInitialBreakdown | null>(null);

  const capturePaidInvoiceGuard = useCallback((invoice: {
    paid_amount?: number | null;
    credit_applied?: number | null;
    cash_amount?: number | null;
    card_amount?: number | null;
    upi_amount?: number | null;
    net_amount?: number | null;
  }) => {
    paidLineEditAcknowledgedRef.current = false;
    pendingPaidLineEditRef.current = null;
    setRecordedReceiptAmount(recordedInvoiceReceiptAmount(invoice));
    setOriginalNetAmount(Number(invoice.net_amount) || 0);
    // A Cash/UPI/Mix pick left from another bill must not replace this bill's payment.
    setPaymentOverride(null);
    setEditTenderAtLoad({
      cashAmount: Math.max(0, Number(invoice.cash_amount) || 0),
      cardAmount: Math.max(0, Number(invoice.card_amount) || 0),
      upiAmount: Math.max(0, Number(invoice.upi_amount) || 0),
    });
  }, []);

  const resetPaidInvoiceGuard = useCallback(() => {
    paidLineEditAcknowledgedRef.current = false;
    pendingPaidLineEditRef.current = null;
    setRecordedReceiptAmount(0);
    setOriginalNetAmount(0);
    setShowPaidLineEditDialog(false);
    setEditTenderAtLoad(null);
  }, []);

  const requestPaidInvoiceLineEdit = useCallback((proceed: () => void) => {
    if (!editingInvoiceId || recordedReceiptAmount <= 0.005 || paidLineEditAcknowledgedRef.current) {
      proceed();
      return;
    }
    pendingPaidLineEditRef.current = proceed;
    setShowPaidLineEditDialog(true);
  }, [editingInvoiceId, recordedReceiptAmount]);

  const blockSettlementLockedVariant = useCallback(
    (
      variant: { id?: string } | null | undefined,
      productName: string,
      barcode: string,
      options?: { allowIfOnOriginal?: boolean },
    ): boolean => {
      if (!variant?.id || !isVariantLockedForSettlement(variant.id)) return false;
      if (
        options?.allowIfOnOriginal &&
        editingInvoiceId &&
        originalItemsForEdit.some((o) => o.variantId === variant.id)
      ) {
        return false;
      }
      const locked = settlementLockedAddToast(productName, barcode);
      toast({
        title: locked.title,
        description: locked.description,
        variant: "destructive",
        duration: SETTLEMENT_LOCK_TOAST_DURATION_MS,
      });
      playErrorBeep();
      setSearchInput("");
      if (barcodeInputRef.current) {
        barcodeInputRef.current.value = "";
      }
      barcodeInputRef.current?.focus();
      return true;
    },
    [isVariantLockedForSettlement, editingInvoiceId, originalItemsForEdit, toast, playErrorBeep],
  );

  const validateCartSettlementLocks = useCallback(
    (cartItems: Array<{ variantId: string; productName: string; barcode?: string | null }>): boolean => {
      const locked = getSettlementLockedCartItems(cartItems, lockedVariantIds);
      if (locked.length === 0) return true;
      const lockedToast = settlementLockedSaveToast(locked);
      toast({
        title: lockedToast.title,
        description: lockedToast.description,
        variant: "destructive",
        duration: SETTLEMENT_LOCK_TOAST_DURATION_MS,
      });
      playErrorBeep();
      return false;
    },
    [lockedVariantIds, toast, playErrorBeep],
  );

  const [taxType, setTaxType] = useState<"exclusive" | "inclusive">("inclusive");
  const [showPrintDialog, setShowPrintDialog] = useState(false);
  const [savedInvoiceData, setSavedInvoiceData] = useState<any>(null);
  /** Unsaved bill rendered into the hidden invoice only while its PDF is exported. */
  const [exportDraftData, setExportDraftData] = useState<any>(null);
  const [exportingAs, setExportingAs] = useState<null | "excel" | "purchase" | "pdf">(null);
  const hasSavedPrintData = !!(savedInvoiceData?.invoiceNumber && (savedInvoiceData?.filledItems?.length ?? 0) > 0);
  const printInvoiceData = hasSavedPrintData ? savedInvoiceData : exportDraftData;
  const [whatsappCaptureTemplate, setWhatsappCaptureTemplate] = useState<string | null>(null);
  const [salesman, setSalesman] = useState<string>("");
  // Packed by (staff name), kept in sales.b2b_details.packed_by (src/lib/saleBillPackedBy.ts).
  const [packedBy, setPackedBy] = useState<string>("");
  /** The edited bill's b2b_details as loaded, so saving Packed by keeps its dispatch keys. */
  const loadedB2bRawRef = useRef<unknown>(null);
  const [flatDiscountPercent, setFlatDiscountPercent] = useState<number>(0);
  const [flatDiscountRupees, setFlatDiscountRupees] = useState<number>(0);
  const [otherCharges, setOtherCharges] = useState<number>(0);
  const [roundOff, setRoundOff] = useState<number>(0);
  // When the user types a round-off, stop the auto-calc effect from overwriting it.
  const [isManualRoundOff, setIsManualRoundOff] = useState<boolean>(false);
  const [showRefreshDiscountsDialog, setShowRefreshDiscountsDialog] = useState(false);
  const [nextInvoicePreview, setNextInvoicePreview] = useState<string>("");
  // Settings → Sale "Reuse free invoice numbers": a number left free by a deleted bill, picked
  // for this new bill (null = the next number of the series, as always).
  const [pickedInvoiceNumber, setPickedInvoiceNumber] = useState<string | null>(null);
  // Settings → Sale "Type invoice number on every bill": what the user typed in the Invoice No
  // box of this new bill (null = not touched, the box shows the next number).
  const [typedInvoiceNumber, setTypedInvoiceNumber] = useState<string | null>(null);

  // Payment override (default = credit / pay_later). Footer Cash/UPI/Mix buttons set this.
  const [paymentOverride, setPaymentOverride] = useState<{
    method: 'cash' | 'upi' | 'multiple';
    cashAmount: number;
    upiAmount: number;
    cardAmount: number;
    bankAmount: number;
    financeAmount: number;
    totalPaid: number;
  } | null>(null);
  const [showMixPaymentDialog, setShowMixPaymentDialog] = useState(false);
  const pendingAutoSaveRef = useRef(false);
  // Settings → Sale "Cash on Delivery option": the COD button saves this new bill as credit
  // with sales.is_cod (SQL 234); the dashboards show it as COD Pending until collected.
  const [codSelected, setCodSelected] = useState(false);
  const pendingCodSaveRef = useRef(false);
  
  // Size grid entry mode - default to grid, will be overridden by settings
  const [entryMode, setEntryMode] = useState<"grid" | "inline">("grid");
  const [sizeGridEnabled, setSizeGridEnabled] = useState(true);
  const [showSizeGrid, setShowSizeGrid] = useState(false);
  const [sizeGridLoading, setSizeGridLoading] = useState(false);
  const [showPriceSelectionDialog, setShowPriceSelectionDialog] = useState(false);
  const [pendingPriceSelection, setPendingPriceSelection] = useState<any>(null);
  const [mrpTierPicker, setMrpTierPicker] = useState<{
    barcode: string;
    choices: Array<{ product: any; variant: any }>;
  } | null>(null);
  const [showQuickServiceDialog, setShowQuickServiceDialog] = useState(false);
  const [quickServiceCode, setQuickServiceCode] = useState("");
  /** Line to put the cursor on once the add has rendered (see the effect after lineGrid). */
  const pendingGridFocusRef = useRef<{ id: string | null } | null>(null);
  /** The last product came from the Browse products list (not the barcode box). */
  const lastAddFromBrowseRef = useRef(false);
  const [quickServiceProductForAdd, setQuickServiceProductForAdd] = useState<{
    product: any;
    variant: any;
    /** Regular goods (Settings → Sale "Ask quantity…"), not a service. */
    goods?: boolean;
  } | null>(null);
  const [sizeGridProduct, setSizeGridProduct] = useState<any>(null);
  const [sizeGridVariants, setSizeGridVariants] = useState<any[]>([]);
  // Wholesale search: the size window can hold several products of one article (one per size
  // group); each line is billed on its own product (name, GST, HSN).
  const [sizeGridProductsById, setSizeGridProductsById] = useState<Record<string, any>>({});
  
  // Product history dialog state
  const [historyProduct, setHistoryProduct] = useState<{ id: string; name: string } | null>(null);
  // Selected customer: all transactions / purchase analysis
  const [showCustomerHistory, setShowCustomerHistory] = useState(false);
  /** Header Search Invoice box opened from its button (screens under 1536px wide). */
  const [headerInvoiceSearchOpen, setHeaderInvoiceSearchOpen] = useState(false);
  const [showCustomerAnalysis, setShowCustomerAnalysis] = useState(false);
  // Mount the (lazy) analysis dialog from its first open on, so closing still animates.
  const [customerAnalysisUsed, setCustomerAnalysisUsed] = useState(false);
  if (showCustomerAnalysis && !customerAnalysisUsed) setCustomerAnalysisUsed(true);

  // Invoice navigation state (like POS)
  const [navInvoiceIndex, setNavInvoiceIndex] = useState<number | null>(null);
  const [isLoadingNavInvoice, setIsLoadingNavInvoice] = useState(false);


  // Draft save hook
  const {
    hasDraft,
    draftData,
    saveDraft,
    deleteDraft,
    updateCurrentData,
    startAutoSave,
    stopAutoSave,
    takeResumeCopy,
  } = useDraftSave('sale_invoice', { windowInstance: saleWindowInstance, windowId: saleWindowId });

  // Load draft data
  const loadDraftData = useCallback((data: any) => {
    if (!data) return;
    setInvoiceDate(data.invoiceDate ? new Date(data.invoiceDate) : new Date());
    setDueDate(data.dueDate ? new Date(data.dueDate) : new Date());
    const draftLineItems = data.lineItems || Array(7).fill(null).map((_, i) => ({
      id: `row-${i}`, productId: '', variantId: '', productName: '', size: '', barcode: '', color: '',
      quantity: 0, box: '', mrp: 0, salePrice: 0, discountPercent: 0, discountAmount: 0, gstPercent: 0, lineTotal: 0, hsnCode: '',
    }));
    setLineItems(draftLineItems);
    rebuildStagedQtyByVariantRef(draftLineItems);
    setSelectedCustomerId(data.selectedCustomerId || "");
    setSelectedCustomer(data.selectedCustomer || null);
    setPaymentTerm(data.paymentTerm || "");
    setB2bForm(data.b2bForm ? saleB2BToForm(data.b2bForm) : EMPTY_SALE_B2B_FORM);
    setTermsConditions(data.termsConditions || "");
    setNotes(data.notes || "");
    setShippingAddress(data.shippingAddress || "");
    setShippingInstructions(data.shippingInstructions || "");
    setTaxType(data.taxType || "inclusive");
    setSalesman(data.salesman || "");
    setPackedBy(data.packedBy || "");
    setFlatDiscountPercent(data.flatDiscountPercent || 0);
    setFlatDiscountRupees(data.flatDiscountRupees || 0);
    setOtherCharges(data.otherCharges || 0);
    setRoundOff(data.roundOff || 0);
    // Silent restore - no toast to avoid disturbing user
  }, [toast, rebuildStagedQtyByVariantRef]);

  // Back on this page after switching window (Alt+W, tab, menu): the same unsaved bill again.
  useResumeEntryOnReturn(takeResumeCopy, loadDraftData, isExplicitEntryOpen(location.state, location.search));

  // Check for draft on mount (only if not in edit mode)
  const initialDraftCheckDone = useRef(false);

  // Load draft automatically if navigated from dashboard with loadDraft flag
  useEffect(() => {
    // This page stays mounted as a tab: re-arm so a later "Resume Draft" loads again.
    if (!location.state?.loadDraft) {
      initialDraftCheckDone.current = false;
      return;
    }
    if (hasDraft && draftData && !initialDraftCheckDone.current) {
      initialDraftCheckDone.current = true;
      loadDraftData(draftData);
      reportIfFails(deleteDraft(), "clear the draft", { silent: true }); // Clear the draft from database after loading
    }
  }, [location.state?.loadDraft, hasDraft, draftData, loadDraftData, deleteDraft]);

  // Keep Sales Invoice full-view readable scale stable across refresh/navigation.
  useEffect(() => {
    document.body.classList.add("pos-large-ui");
    return () => {
      document.body.classList.remove("pos-large-ui");
    };
  }, []);

  useEntryViewportSync();

  const buildDraftSnapshot = () => ({
    invoiceDate: invoiceDate.toISOString(),
    dueDate: dueDate.toISOString(),
    lineItems,
    selectedCustomerId,
    selectedCustomer,
    paymentTerm,
    termsConditions,
    notes,
    shippingAddress,
    shippingInstructions,
    taxType,
    salesman,
    packedBy,
    flatDiscountPercent,
    flatDiscountRupees,
    otherCharges,
    roundOff,
    b2bForm,
  });

  // Update current data for auto-save whenever form data changes.
  // Not gated on savedInvoiceData: the WhatsApp auto-send sets it again after the print
  // dialog closes, which used to switch off drafts for the next bill.
  useEffect(() => {
    const filledItems = lineItems.filter(item => item.productId !== '');
    if (!editingInvoiceId && filledItems.length > 0) {
      updateCurrentData(buildDraftSnapshot());
    } else if (!editingInvoiceId) {
      // Every line removed: nothing to keep, so leaving the page must not bring an old bill back.
      updateCurrentData(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceDate, dueDate, lineItems, selectedCustomerId, selectedCustomer, paymentTerm, termsConditions, notes, shippingAddress, shippingInstructions, taxType, salesman, packedBy, flatDiscountPercent, flatDiscountRupees, otherCharges, roundOff, b2bForm, editingInvoiceId, updateCurrentData]);

  // Start auto-save when not in edit mode
  useEffect(() => {
    if (!editingInvoiceId && !location.state?.editInvoiceId) {
      startAutoSave();
    }
    return () => {
      stopAutoSave();
    };
  }, [editingInvoiceId, startAutoSave, stopAutoSave, location.state?.editInvoiceId]);

  useEffect(() => {
    if (!editingInvoiceId) {
      hasManuallyAddedNewItemRef.current = false;
      isInitializingEditRef.current = false;
    }
  }, [editingInvoiceId]);

  // Keyboard shortcut for printing
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "p") {
        e.preventDefault();
        if (savedInvoiceData || editingInvoiceId) {
          handlePrintInvoice();
        }
      }
    };

    window.addEventListener("keydown", handleKeyPress);
    return () => {
      window.removeEventListener("keydown", handleKeyPress);
    };
  }, [savedInvoiceData, editingInvoiceId]);

  // Ctrl+S to save invoice
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        const filledItems = lineItems.filter(item => item.productId !== '');
        if (filledItems.length > 0 && !isSaving && !savingLockRef.current) {
          // Latest handler: a captured one saved the customer/discounts from before the last edit.
          void handleSaveInvoiceRef.current?.();
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [lineItems, isSaving]);

  // F1 = Cash, F2 = UPI, F3 = Mix payment shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isTyping = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if (isTyping) return;
      if (hidePaymentButtons) return;
      if (e.key === 'F1') {
        e.preventDefault();
        handlePaymentShortcut('cash');
      } else if (e.key === 'F2') {
        e.preventDefault();
        handlePaymentShortcut('upi');
      } else if (e.key === 'F3') {
        e.preventDefault();
        handlePaymentShortcut('mix');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  // Handle payment shortcut buttons: set payment override then auto-save
  const handlePaymentShortcut = (mode: 'cash' | 'upi' | 'mix') => {
    const filledItems = lineItems.filter(item => item.productId !== '');
    if (filledItems.length === 0) {
      toast({ variant: 'destructive', title: 'No items', description: 'Please add at least one product first.' });
      return;
    }
    setCodSelected(false);
    if (mode === 'cash') {
      setPaymentOverride({
        method: 'cash',
        cashAmount: netAmount, upiAmount: 0, cardAmount: 0, bankAmount: 0, financeAmount: 0,
        totalPaid: netAmount,
      });
      pendingAutoSaveRef.current = true;
    } else if (mode === 'upi') {
      setPaymentOverride({
        method: 'upi',
        cashAmount: 0, upiAmount: netAmount, cardAmount: 0, bankAmount: 0, financeAmount: 0,
        totalPaid: netAmount,
      });
      pendingAutoSaveRef.current = true;
    } else {
      setShowMixPaymentDialog(true);
    }
  };

  // After paymentOverride is set via Cash/UPI shortcut, trigger save
  useEffect(() => {
    if (pendingAutoSaveRef.current && paymentOverride) {
      pendingAutoSaveRef.current = false;
      if (!isSaving && !savingLockRef.current) {
        reportIfFails(handleSaveInvoice(), "save the invoice");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentOverride]);

  // COD button: save the new bill as Cash on Delivery (nothing paid yet).
  const handleCodShortcut = () => {
    if (editingInvoiceId) return;
    const filledItems = lineItems.filter(item => item.productId !== '');
    if (filledItems.length === 0) {
      toast({ variant: 'destructive', title: 'No items', description: 'Please add at least one product first.' });
      return;
    }
    if (!selectedCustomer) {
      toast({ variant: 'destructive', title: 'Select the customer', description: 'A Cash on Delivery bill needs the customer.' });
      return;
    }
    if (codMobileMissing(selectedCustomer.phone)) {
      toast({ variant: 'destructive', title: 'Mobile number needed', description: 'Add the customer\'s mobile number for a Cash on Delivery bill.' });
      return;
    }
    setPaymentOverride(null);
    setCodSelected(true);
    pendingCodSaveRef.current = true;
  };

  useEffect(() => {
    if (pendingCodSaveRef.current && codSelected) {
      pendingCodSaveRef.current = false;
      if (!isSaving && !savingLockRef.current) {
        reportIfFails(handleSaveInvoice(), "save the invoice");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codSelected]);

  // Brand-wise takes precedence: master Customer Discount % is applied as flat
  // only when the customer has NO brand-discount rows. Wait for brands to load
  // so we never race-apply 3% flat then suppress brand 7% on lines.
  useEffect(() => {
    if (editingInvoiceId || isInitializingEditRef.current) return;
    if (isBrandDiscountsLoading) return;
    if (!selectedCustomer) return;

    if (hasBrandDiscounts) {
      // Drop auto-applied master flat (exact match only) — keep manual flat % that differs.
      const master = Number(selectedCustomer.discount_percent) || 0;
      if (master > 0.009) {
        setFlatDiscountPercent((prev) =>
          Math.abs(prev - master) < 0.009 ? 0 : prev,
        );
      }
      return;
    }

    if (selectedCustomer.discount_percent && selectedCustomer.discount_percent > 0) {
      setFlatDiscountPercent(selectedCustomer.discount_percent);
    }
  }, [selectedCustomer, hasBrandDiscounts, isBrandDiscountsLoading, editingInvoiceId]);

  const [newCustomerPrefill, setNewCustomerPrefill] = useState<{ customer_name?: string; phone?: string }>({});


  // Customer search state
  const [customerSearchInput, setCustomerSearchInput] = useState("");
  
  // Use reliable customer search hook - pass search term directly
  const { 
    customers: customersData = [], 
    filteredCustomers,
    isLoading: isCustomersLoading,
    isError: isCustomersError,
    refetch: refetchCustomers,
    hasMore: hasMoreCustomers,
  } = useCustomerSearch(customerSearchInput, { enabled: openCustomerSearch });

  const visibleCustomerIds = useMemo(
    () => filteredCustomers.map((c: { id: string }) => c.id).filter(Boolean),
    [filteredCustomers],
  );
  
  const { getCustomerBalance, getCustomerAdvance } = useCustomerBalances({
    enabled: openCustomerSearch,
    customerIds: visibleCustomerIds,
  });

  // Fetch settings (centralized, cached 5min)
  const { data: settingsData, isFetched: settingsFetched } = useSettings();
  const serviceDefaultQty = useMemo(() => resolveServiceDefaultQty(settingsData as Record<string, any> | null), [settingsData]);
  // Settings → Sale "Drag to reorder bill columns": this user's order of the columns after PRODUCT.
  const saleColDragOn = isBillColumnDragOn((settingsData as { sale_settings?: unknown } | null)?.sale_settings);
  const saleCols = useBillColumnOrder<SaleBillMovableCol>("sale", SALE_BILL_MOVABLE_COLS, currentOrganization?.id, user?.id, saleColDragOn);
  // Size wise view: its own order (HSN, the size block, Qty, MRP, Rate, Disc%, GST%, Amount).
  const sizeGridCols = useBillColumnOrder<SizeGridMovableCol>("sale-size", SIZE_GRID_MOVABLE_COLS, currentOrganization?.id, user?.id, saleColDragOn);
  // Settings → Sale "Cursor to Qty after adding a product" (the Qty window, when also on,
  // already took the quantity).
  const saleEditQtyOnAdd =
    isSaleFocusQtyAfterAddEnabled((settingsData as any)?.sale_settings) &&
    !isSaleGoodsAskQtyDialogEnabled((settingsData as any)?.sale_settings);
  // Its "Default qty": what a newly added product starts with (0 = the quantity is typed).
  const saleAddQtyDefault = saleEditQtyOnAdd ? readSaleFocusQtyDefault((settingsData as any)?.sale_settings) : 1;
  // Settings → Sale "Hide payment buttons": no Cash / UPI / Mix (nor F1 / F2 / F3).
  const hidePaymentButtons = isSalePaymentButtonsHidden((settingsData as any)?.sale_settings);
  // Settings → Sale "Cash on Delivery option": COD button for new bills.
  const codEnabled = isCashOnDeliveryEnabled((settingsData as any)?.sale_settings);
  // Lines view: barcode wise (one line per barcode) or size wise (article × size). Settings →
  // Sale picks the one the bill opens with; the switch above the lines changes it for now.
  const [linesViewPicked, setLinesViewPicked] = useState<SaleBillLinesView | null>(null);
  const defaultLinesView = readSaleBillLinesView((settingsData as { sale_settings?: unknown } | null)?.sale_settings);
  const linesView: SaleBillLinesView = linesViewPicked ?? defaultLinesView;
  // Settings → Sale "Wholesale search": one search row per article; colours and size groups
  // (each at its own price) in the size window after picking it.
  const wholesaleSearchOn = isSaleWholesaleSearchOn((settingsData as { sale_settings?: unknown } | null)?.sale_settings as never);

  // Lines restored from a saved bill, draft or duplicate carry no product type, so a
  // service line couldn't take 0.5 qty. Look the type up once per product and fill it in.
  const qtyMetaCheckedRef = useRef<Set<string>>(new Set());
  const qtyMetaPendingKey = lineItems
    .filter((li) => li.productId && li.productType === undefined && !qtyMetaCheckedRef.current.has(li.productId))
    .map((li) => li.productId)
    .join(",");
  useEffect(() => {
    if (!qtyMetaPendingKey) return;
    const ids = [...new Set(qtyMetaPendingKey.split(","))];
    ids.forEach((id) => qtyMetaCheckedRef.current.add(id));
    // No cancel on re-run: marking ids as checked changes the key, which would drop this result.
    fetchProductQtyMeta(supabase, ids)
      .then((meta) => {
        if (meta.size === 0) return;
        setLineItems((prev) =>
          prev.map((li) => {
            const m = li.productType === undefined ? meta.get(li.productId) : undefined;
            if (!m) return li;
            return { ...li, productType: m.productType || "" };
          }),
        );
      })
      .catch((err) => {
        ids.forEach((id) => qtyMetaCheckedRef.current.delete(id));
        console.warn("Sale bill: could not load product type", err);
      });
  }, [qtyMetaPendingKey]);
  const saleInvoicePrintTemplate = useMemo(
    () =>
      resolveSaleInvoiceTemplate(
        settingsData?.sale_settings as { invoice_template?: string | null } | undefined,
      ),
    [settingsData?.sale_settings],
  );
  const effectiveInvoicePrintTemplate = whatsappCaptureTemplate ?? saleInvoicePrintTemplate;
  const accountingEngineOn = isAccountingEngineEnabled(settingsData as { accounting_engine_enabled?: boolean } | null);

  // Wholesale, no barcode (src/lib/noBarcodeMode.ts): all colours in one size grid.
  const noBarcodeMode = isNoBarcodeMode(settingsData as never);
  // Garment / Footwear GST auto-bump rule (from purchase_settings)
  const garmentGstSettings = {
    garment_gst_rule_enabled: ((settingsData as any)?.purchase_settings?.garment_gst_rule_enabled === true),
    garment_gst_threshold: (settingsData as any)?.purchase_settings?.garment_gst_threshold,
    garment_gst_below_rate: (settingsData as any)?.purchase_settings?.garment_gst_below_rate,
  };

  // Read size grid setting from settings
  useEffect(() => {
    if (settingsData) {
      const saleSettings = settingsData.sale_settings as any;
      const enabled = saleSettings?.enable_size_grid_sales !== false; // default true
      setSizeGridEnabled(enabled);
      if (!enabled) {
        setEntryMode("inline");
      }
    }
  }, [settingsData]);

  // Default GST type from org settings (new invoices only) — Sale default, not POS.
  useEffect(() => {
    if (!settingsData || editingInvoiceId || isInitializingEditRef.current) return;
    const defaultTax = (settingsData.sale_settings as { default_tax_type?: string })?.default_tax_type;
    // Sale Invoice UI currently supports Inclusive / Exclusive only.
    setTaxType(defaultTax === "exclusive" ? "exclusive" : "inclusive");
  }, [settingsData, editingInvoiceId]);

  // Direct print hook
  const { isDirectPrintEnabled, directPrint } = useDirectPrint(
    (settingsData as any)?.bill_barcode_settings
  );

  // Size groups (reference data) — standalone cached query, reused by product search.
  // Replaces the old mount-time products+variants+size_groups catalog embed.
  const { data: sizeGroupsData } = useSizeGroups();

  const sizeGroupSizesById = useMemo(() => {
    const map = new Map<string, string[]>();
    (sizeGroupsData || []).forEach((sg: any) => {
      map.set(sg.id, Array.isArray(sg.sizes) ? (sg.sizes as string[]) : []);
    });
    return map;
  }, [sizeGroupsData]);
  const sizeGroupNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const g of (sizeGroupsData || []) as Array<{ id: string; group_name?: string | null }>) {
      if (g.group_name) names[g.id] = String(g.group_name);
    }
    return names;
  }, [sizeGroupsData]);
  // Size groups split into parts (Settings → Product → Size Groups → Split): a table per part.
  const sizeGroupParts = useMemo(() => sizeGroupPartsById(sizeGroupsData as { id: string; parts?: unknown }[] | undefined), [sizeGroupsData]);

  // Brand fallback for invoice line items (targeted: only product_ids added to this invoice).
  // Used by the brand-discount effect when a line item's own brand is empty.
  const [productBrandById, setProductBrandById] = useState<Map<string, string>>(new Map());
  const recordProductBrand = useCallback((productId?: string | null, brand?: string | null) => {
    if (!productId || !brand) return;
    setProductBrandById((prev) => {
      if (prev.get(productId) === brand) return prev;
      const next = new Map(prev);
      next.set(productId, brand);
      return next;
    });
  }, []);

  // Fetch employees for Salesman dropdown
  const { data: employeesData } = useActiveStaff();
  // All staff with login / email: names a field app order's salesman (saved as login email).
  const { data: saleOrderStaff = [] } = useQuery({
    queryKey: ["employees", "sale-order-staff", currentOrganization?.id],
    enabled: !!currentOrganization?.id,
    staleTime: 5 * 60_000,
    queryFn: () => fetchSaleOrderStaff(currentOrganization!.id),
  });

  // Sale Order No.: a bill made by hand for a booked order (not converted because some items
  // were not available). On save the order is marked Invoiced with this bill's number.
  const [linkedSaleOrderId, setLinkedSaleOrderId] = useState("");
  const linkedOrderAtLoadRef = useRef<string | null>(null);
  const { data: linkableSaleOrders = [] } = useQuery({
    queryKey: ["sale-bill-linkable-orders", currentOrganization?.id, selectedCustomerId, linkedOrderAtLoadRef.current],
    enabled: !!currentOrganization?.id && !!selectedCustomerId,
    staleTime: 30_000,
    queryFn: () =>
      fetchLinkableSaleOrders(supabase, currentOrganization!.id, selectedCustomerId, linkedOrderAtLoadRef.current),
  });
  // Editing a bill: show the order it already covers.
  useEffect(() => {
    let cancelled = false;
    if (!editingInvoiceId) {
      linkedOrderAtLoadRef.current = null;
      setLinkedSaleOrderId("");
      return;
    }
    void fetchOrderLinkedToSale(supabase, editingInvoiceId).then((orderId) => {
      if (cancelled) return;
      linkedOrderAtLoadRef.current = orderId;
      setLinkedSaleOrderId(orderId || "");
    });
    return () => {
      cancelled = true;
    };
  }, [editingInvoiceId]);
  // Another customer picked: their orders only.
  useEffect(() => {
    if (linkedSaleOrderId && selectedCustomerId && linkableSaleOrders.length > 0 && !linkableSaleOrders.some((o) => o.id === linkedSaleOrderId)) {
      setLinkedSaleOrderId("");
    }
    if (!selectedCustomerId && linkedSaleOrderId) setLinkedSaleOrderId("");
  }, [selectedCustomerId, linkableSaleOrders, linkedSaleOrderId]);

  // ORDER QTY column: with a sale order picked, each line shows how many the order asks for.
  const showOrderQtyCol = !!linkedSaleOrderId;
  const { data: linkedOrderLines = [] } = useQuery({
    queryKey: ["sale-bill-order-lines", linkedSaleOrderId],
    enabled: !!linkedSaleOrderId,
    staleTime: 30_000,
    queryFn: () => fetchSaleOrderLineQtys(supabase, linkedSaleOrderId),
  });
  const orderQtyFor = useMemo(() => buildSaleOrderQtyLookup(linkedOrderLines), [linkedOrderLines]);
  /** This bill's quantity per order item (all lines of the same item added up). */
  const billedByOrderKey = useMemo(() => {
    const m = new Map<string, number>();
    if (!showOrderQtyCol) return m;
    for (const line of lineItems) {
      if (!line.productId) continue;
      const need = orderQtyFor(line);
      if (need) m.set(need.key, (m.get(need.key) ?? 0) + (Number(line.quantity) || 0));
    }
    return m;
  }, [showOrderQtyCol, lineItems, orderQtyFor]);
  /**
   * Line table: room for PRODUCT. The other columns have fixed widths; when they leave less than
   * this for PRODUCT, the table scrolls sideways instead of squeezing PRODUCT to nothing (it fell
   * to 0 px at 1366 px with Colour, HSN and Box on). Measured from the header, since the widths
   * depend on the column set and the large-text setting.
   */
  const lineTableHeadRowRef = useRef<HTMLTableRowElement>(null);
  const [lineTableMinWidth, setLineTableMinWidth] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const row = lineTableHeadRowRef.current;
    if (!row) return;
    const measure = () => {
      let others = 0;
      row.querySelectorAll("th").forEach((th) => {
        if (!th.classList.contains("col-product")) others += th.getBoundingClientRect().width;
      });
      // Hidden tab (nothing laid out): leave the table as it is.
      const next = others > 0 ? Math.ceil(others + SALE_LINE_PRODUCT_MIN_WIDTH) : undefined;
      setLineTableMinWidth((prev) => (prev === next ? prev : next));
    };
    measure();
    // Large-text setting / fonts can change the fixed widths after the first paint.
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(row);
    return () => ro.disconnect();
  }, [showCol, showOrderQtyCol, showMarkdownCol]);
  const orderRequiredTotal = useMemo(
    () =>
      linkedOrderLines.reduce((sum, r) => {
        const ordered = Number(r.order_qty) || 0;
        const delivered = Number(r.fulfilled_qty) || 0;
        return sum + (delivered > 0 ? Math.max(0, Number(r.pending_qty ?? ordered - delivered) || 0) : ordered);
      }, 0),
    [linkedOrderLines],
  );

  /** After the bill is saved: mark the picked order Invoiced (and free one unlinked on edit). */
  const linkSaleOrderAfterSave = async (saleId: string, saleNumber: string) => {
    const before = linkedOrderAtLoadRef.current;
    const now = linkedSaleOrderId || null;
    if (before && before !== now && !(await unmarkSaleOrderInvoiced(supabase, before))) {
      toast({
        title: "Sale order not updated",
        description: "The bill no longer covers its earlier sale order, but that order could not be set back to Pending.",
        variant: "destructive",
      });
    }
    if (now) {
      const ok = await markSaleOrderInvoiced(supabase, now, { id: saleId, saleNumber });
      if (!ok) {
        toast({
          title: "Sale order not updated",
          description: "The bill is saved, but the sale order could not be marked Invoiced (it may have been billed on another screen). Check it on the Sale Order dashboard.",
          variant: "destructive",
        });
      }
    }
    if (before || now) {
      void queryClient.invalidateQueries({ queryKey: ["sale-orders-list"] });
      void queryClient.invalidateQueries({ queryKey: ["sale-orders-stats"] });
      void queryClient.invalidateQueries({ queryKey: ["sale-order-pending-items"] });
      void queryClient.invalidateQueries({ queryKey: ["sale-bill-linkable-orders"] });
    }
    linkedOrderAtLoadRef.current = null;
  };

  // Fetch last saved invoice
  const { data: lastInvoice } = useQuery({
    queryKey: ['last-invoice', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return null;
      
      const { data, error } = await supabase
        .from('sales')
        .select('sale_number, customer_name, net_amount, sale_items(quantity)')
        .eq('organization_id', currentOrganization.id)
        .eq('sale_type', 'invoice')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      
      if (error) throw error;
      if (!data) return null;
      
      const totalQty = data.sale_items?.reduce((sum: number, item: any) => sum + (item.quantity || 0), 0) || 0;
      return {
        sale_number: data.sale_number,
        customer_name: data.customer_name,
        total_qty: totalQty,
        net_amount: data.net_amount || 0,
      };
    },
    enabled: !!currentOrganization?.id,
  });

  // Invoice IDs for Last / Previous / Next / search-by-number (like POS). Loaded the first
  // time one of those is used, not on every open of the screen (up to 500 rows).
  const [navListRequested, setNavListRequested] = useState(false);
  const invoiceIdsQueryKey = ['all-sale-invoice-ids', currentOrganization?.id] as const;
  const fetchInvoiceIds = useCallback(async () => {
    if (!currentOrganization?.id) return [] as { id: string; sale_number: string }[];
    const { data, error } = await supabase
      .from('sales')
      .select('id, sale_number')
      .eq('organization_id', currentOrganization.id)
      .eq('sale_type', 'invoice')
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw error;
    return data || [];
  }, [currentOrganization?.id]);
  const { data: allInvoiceIds } = useQuery({
    queryKey: invoiceIdsQueryKey,
    queryFn: fetchInvoiceIds,
    enabled: !!currentOrganization?.id && navListRequested,
    staleTime: 60000,
  });
  /** The navigation list, read now if this is the first use (or it is stale). */
  const ensureInvoiceIds = useCallback(async () => {
    setNavListRequested(true);
    return queryClient.fetchQuery({ queryKey: invoiceIdsQueryKey, queryFn: fetchInvoiceIds, staleTime: 60000 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key is derived from the org id
  }, [queryClient, fetchInvoiceIds, currentOrganization?.id]);

  // A picked free number belongs to the new bill on screen only; a typed number to the bill it
  // was typed on.
  useEffect(() => {
    if (editingInvoiceId) setPickedInvoiceNumber(null);
    setTypedInvoiceNumber(null);
  }, [editingInvoiceId]);

  // Generate next invoice number preview
  useEffect(() => {
    const previewNextInvoice = async () => {
      if (!currentOrganization?.id || editingInvoiceId) return;
      // Wait for settings: running before they arrive looked up the default INV
      // series first and then the shop's own series again.
      if (settingsData === undefined && !settingsFetched) return;
      
      try {
        setNextInvoicePreview(
          await fetchNextSaleNumberPreview(currentOrganization.id, settingsData?.sale_settings as any),
        );
      } catch (error) {
        console.error('Error previewing next invoice:', error);
        setNextInvoicePreview('INV/??-??/?');
      }
    };
    
    reportIfFails(previewNextInvoice(), "preview the next invoice number", { silent: true });
  }, [currentOrganization?.id, editingInvoiceId, settingsData, settingsFetched]);

  // Pre-populate form if editing existing invoice
  // IMPORTANT: Using useEffect instead of useState callback to ensure this runs
  // every time location.state changes (e.g., when navigating back to edit the same invoice)
  // This fixes the bug where originalItemsForEdit became stale on re-edits
  useEffect(() => {
    const invoiceData = location.state?.invoiceData;
    if (invoiceData) {
      const hydrateFromState = async () => {
      isInitializingEditRef.current = true;
      hasManuallyAddedNewItemRef.current = false;
      setEditingInvoiceId(invoiceData.id);
      setInvoiceDate(new Date(invoiceData.sale_date));
      setDueDate(invoiceData.due_date ? new Date(invoiceData.due_date) : new Date());
      setSelectedCustomerId(invoiceData.customer_id || "");
      
      // Set customer if available
      if (invoiceData.customer_id) {
        const customerMeta = currentOrganization?.id
          ? await fetchCustomerInvoiceDetails(currentOrganization.id, invoiceData.customer_id)
          : null;
        const customer = {
          id: invoiceData.customer_id,
          customer_name: customerMeta?.customer_name || invoiceData.customer_name,
          phone: customerMeta?.phone || invoiceData.customer_phone,
          email: customerMeta?.email || invoiceData.customer_email,
          address: customerMeta?.address || invoiceData.customer_address,
          gst_number: (invoiceData as any).customer_gst_number || null,
          transport_details: (invoiceData as any).customer_transport_details || "",
        };
        customer.gst_number = customerMeta?.gst_number || customer.gst_number;
        customer.transport_details = customerMeta?.transport_details || customer.transport_details;
        setSelectedCustomer(customer);
      }
      
      setPaymentTerm(invoiceData.payment_term || "");
      
      b2bLoadedForEditRef.current = Object.prototype.hasOwnProperty.call(invoiceData, "b2b_details");
      setB2bForm(saleB2BToForm((invoiceData as { b2b_details?: unknown }).b2b_details));
      loadedB2bRawRef.current = (invoiceData as { b2b_details?: unknown }).b2b_details ?? null;
      setPackedBy(packedByOf(loadedB2bRawRef.current));
      setTermsConditions(invoiceData.terms_conditions || "");
      setNotes(invoiceData.notes || "");
      setShippingAddress(invoiceData.shipping_address || "");
      setShippingInstructions(invoiceData.shipping_instructions || "");
      setSalesman(invoiceData.salesman || "");
      capturePaidInvoiceGuard(invoiceData);
      applyFlatDiscountFromInvoice(
        invoiceData,
        invoiceData.sale_items || [],
        setFlatDiscountPercent,
        setFlatDiscountRupees,
      );
      setOtherCharges(invoiceData.other_charges || 0);
      setRoundOff(invoiceData.round_off || 0);
      setTaxType(
        (invoiceData as { tax_type?: string }).tax_type === "exclusive" ? "exclusive" : "inclusive",
      );
      
      // Transform sale items back to line items
      if (invoiceData.sale_items && invoiceData.sale_items.length > 0) {
        const transformedItems = invoiceData.sale_items.map((item: any) => ({
          id: item.id,
          productId: item.product_id,
          variantId: item.variant_id,
          productName: item.product_name,
          size: item.size,
          barcode: item.barcode || '',
          color: item.color || '',
          quantity: item.quantity,
          mrp: item.mrp,
          salePrice: item.unit_price,
          ...hydrateSaleItemDiscountFields(item),
          gstPercent: item.gst_percent,
          lineTotal: item.line_total,
          hsnCode: item.hsn_code || '',
        }));
        setLineItems(transformedItems);
        rebuildStagedQtyByVariantRef(transformedItems);
        
        // Store original items for stock validation in edit mode
        // This MUST be set fresh every time we load invoice data for editing
        setOriginalItemsForEdit(invoiceData.sale_items.map((item: any) => ({
          variantId: item.variant_id,
          quantity: item.quantity,
        })));
      }
      isInitializingEditRef.current = false;
      setSlabRecheckTick((t) => t + 1);
      };
      void hydrateFromState();
    }
  }, [location.state?.invoiceData]);

  // Load invoice by ID when navigated from dashboard with just editInvoiceId (no full data)
  useEffect(() => {
    const editId = location.state?.editInvoiceId;
    const hasFullData = location.state?.invoiceData;
    if (editId && !hasFullData && currentOrganization?.id) {
      reportIfFails(loadInvoiceById(editId), "open the invoice");
    }
  }, [location.state?.editInvoiceId, location.state?.invoiceData, currentOrganization?.id]);

  // Industrial mode: Quotation dashboard "Convert to Invoice" opens a new bill filled from the quotation.
  useEffect(() => {
    const quotationId = location.state?.fromQuotationId as string | undefined;
    if (!quotationId || !currentOrganization?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const q = await fetchQuotationWithItems(quotationId, currentOrganization.id);
        if (cancelled) return;
        if (!q) throw new Error("Quotation not found");
        fromQuotationRef.current = { id: q.id, number: q.quotation_number };
        setEditingInvoiceId(null);
        setInvoiceDate(new Date());
        setDueDate(new Date());
        setSelectedCustomerId(q.customer_id || "");
        if (q.customer_id) {
          const meta = await fetchCustomerInvoiceDetails(currentOrganization.id, q.customer_id);
          if (cancelled) return;
          setSelectedCustomer({
            id: q.customer_id,
            customer_name: q.customer_name,
            phone: q.customer_phone,
            email: q.customer_email,
            address: q.customer_address,
            gst_number: meta?.gst_number || null,
            transport_details: meta?.transport_details || "",
          });
        } else {
          setSelectedCustomer(null);
        }
        setTaxType(q.tax_type === "exclusive" ? "exclusive" : "inclusive");
        setTermsConditions(q.terms_conditions || "");
        setNotes(q.notes?.trim() ? q.notes : `Ref: Quotation ${q.quotation_number}`);
        setShippingAddress(q.shipping_address || "");
        setSalesman(q.salesman || "");
        setB2bForm(EMPTY_SALE_B2B_FORM);
        loadedB2bRawRef.current = null;
        setPackedBy("");
        const flatPct = Number(q.flat_discount_percent || 0);
        setFlatDiscountPercent(flatPct > 0 ? flatPct : 0);
        setFlatDiscountRupees(flatPct > 0 ? 0 : Number(q.flat_discount_amount || 0));
        setOtherCharges(0);
        const items = (q.quotation_items || [])
          .filter((item) => !item.deleted_at)
          .map((item) => ({
            id: crypto.randomUUID(),
            productId: item.product_id,
            variantId: item.variant_id,
            productName: item.product_name,
            size: item.size,
            barcode: item.barcode || "",
            color: item.color || "",
            quantity: item.quantity,
            box: "",
            mrp: item.mrp,
            salePrice: item.unit_price,
            discountPercent: Number(item.discount_percent || 0),
            discountAmount: 0,
            gstPercent: item.gst_percent,
            lineTotal: item.line_total,
            hsnCode: item.hsn_code || "",
          }));
        if (items.length > 0) {
          setLineItems(items);
          rebuildStagedQtyByVariantRef(items);
        }
        toast({ title: `Quotation ${q.quotation_number} loaded`, description: "Check stock and rates, then save the invoice." });
      } catch (err) {
        fromQuotationRef.current = null;
        toast({
          variant: "destructive",
          title: "Could not load quotation",
          description: err instanceof Error ? err.message : String(err),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per navigation
  }, [location.state?.fromQuotationId, currentOrganization?.id]);

  // Sale Order dashboard → Convert to Sale Bill (Tausif, 29 Dec 2026): the bill is not saved by
  // itself any more. The page opens with the customer, salesman and the order's pending items;
  // the shop adds or removes items and extra charges and saves by hand. On that save the order's
  // qty and status follow what the bill really holds (src/lib/data/saleOrderToSaleBill.ts).
  const saleOrderSourceRef = useRef<(SaleBillOrderSource & { customerId: string }) | null>(null);
  const saleOrderLoadRef = useRef<SaleBillFromSaleOrdersState | null>(null);
  useEffect(() => {
    const req = location.state?.[SALE_BILL_FROM_SALE_ORDERS_STATE] as SaleBillFromSaleOrdersState | undefined;
    const orgId = currentOrganization?.id;
    if (!req?.orderIds?.length || !orgId || saleOrderLoadRef.current === req) return;
    saleOrderLoadRef.current = req;
    const clearState = () => navigate(`${location.pathname}${location.search}`, { replace: true, state: {} });
    if (editingInvoiceId || lineItems.some((item) => item.productId !== "")) {
      toast({
        variant: "destructive",
        title: "Finish or clear the current bill first",
        description: "Then press Convert to Sale Bill again on the Sale Orders list.",
      });
      clearState();
      return;
    }
    void (async () => {
      try {
        const { data, error } = await supabase
          .from("sale_orders")
          .select("*, sale_order_items(*)")
          .eq("organization_id", orgId)
          .in("id", req.orderIds)
          .is("deleted_at", null);
        if (error) throw error;
        const byId = new Map(((data ?? []) as any[]).map((o) => [String(o.id), o]));
        const orders = req.orderIds.map((id) => byId.get(id)).filter(Boolean) as any[];
        if (orders.length === 0) throw new Error("Sale order not found");
        const first = orders[0];
        const orderNos = orders.map((o) => String(o.order_number ?? ""));

        // Customer: the order's, else the one with the order's mobile.
        let customerId = String(first.customer_id || "");
        if (!customerId && first.customer_phone) {
          const found = await findCustomerByNormalizedPhone(String(first.customer_phone), orgId);
          if (found?.id) customerId = String(found.id);
        }
        if (customerId) {
          const meta = await fetchCustomerInvoiceDetails(orgId, customerId);
          setSelectedCustomerId(customerId);
          setSelectedCustomer({
            id: customerId,
            customer_name: meta?.customer_name ?? first.customer_name,
            phone: meta?.phone ?? first.customer_phone ?? null,
            email: meta?.email ?? first.customer_email ?? null,
            address: meta?.address ?? first.customer_address ?? null,
            gst_number: meta?.gst_number ?? null,
            transport_details: meta?.transport_details || "",
          });
        }
        setEditingInvoiceId(null);
        setInvoiceDate(new Date());
        setDueDate(new Date());
        setTaxType(first.tax_type === "exclusive" ? "exclusive" : "inclusive");
        setTermsConditions(first.terms_conditions || "");
        setNotes(convertedFromNote(orderNos));
        setShippingAddress(first.shipping_address || "");
        const orderSalesman = saleOrderSalesmanName(first, saleOrderStaff);
        if (orderSalesman) setSalesman(orderSalesman);
        // One order: the Sale Order No. box and ORDER QTY column show it.
        setLinkedSaleOrderId(orders.length === 1 ? String(first.id) : "");

        const orderLines = orders.flatMap((o) => ((o.sale_order_items || []) as any[]).filter((it) => !it.deleted_at));
        const items: LineItem[] = orderLines
          .filter((it) => (req.qtyByLine[it.id] ?? 0) > 0)
          .map((it) =>
            calculateLineTotal({
              id: crypto.randomUUID(),
              productId: it.product_id,
              variantId: it.variant_id || "",
              productName: it.product_name,
              size: it.size || "",
              barcode: it.barcode || "",
              color: it.color || "",
              quantity: req.qtyByLine[it.id],
              box: "",
              mrp: Number(it.mrp || 0),
              salePrice: Number(it.unit_price || 0),
              discountPercent: Number(it.discount_percent || 0),
              discountAmount: 0,
              gstPercent: Number(it.gst_percent || 0),
              lineTotal: 0,
              hsnCode: it.hsn_code || "",
            }),
          );
        const emptyRows = Array.from({ length: Math.max(0, 7 - items.length) }, (_, i) => ({
          id: `row-${i}`, productId: "", variantId: "", productName: "", size: "", barcode: "", color: "",
          quantity: 0, box: "", mrp: 0, salePrice: 0, discountPercent: 0, discountAmount: 0, gstPercent: 0, lineTotal: 0, hsnCode: "",
        }));
        const rows = [...items, ...emptyRows];
        setLineItems(rows);
        rebuildStagedQtyByVariantRef(rows);
        setSlabRecheckTick((t) => t + 1);

        saleOrderSourceRef.current = {
          customerId,
          orders: orders.map((o) => ({ id: String(o.id), order_number: String(o.order_number ?? ""), order_date: o.order_date ?? null })),
          lines: orderLines.map((it) => ({
            id: String(it.id), order_id: String(it.order_id), variant_id: it.variant_id ?? null, product_id: it.product_id ?? null,
            barcode: it.barcode ?? null, size: it.size ?? null, color: it.color ?? null,
          })),
        };
        const pendingLines = orderLines.filter((it) => Number(it.pending_qty) > 0).length;
        const left = pendingLines - items.length;
        toast({
          title: `${orderNos.join(", ")} loaded`,
          description:
            (left > 0 ? `${left} item${left === 1 ? "" : "s"} with no stock left out. ` : "") +
            "Add or remove items and charges, then save. The order is updated only when you save.",
        });
      } catch (err) {
        saleOrderSourceRef.current = null;
        toast({ variant: "destructive", title: "Could not open the sale order", description: err instanceof Error ? err.message : String(err) });
      } finally {
        clearState();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per navigation
  }, [location.state?.[SALE_BILL_FROM_SALE_ORDERS_STATE], currentOrganization?.id]);
  // Another customer picked, or a saved bill opened: this bill is no longer the order's.
  useEffect(() => {
    const src = saleOrderSourceRef.current;
    if (src && (editingInvoiceId || (src.customerId && selectedCustomerId !== src.customerId))) saleOrderSourceRef.current = null;
  }, [selectedCustomerId, editingInvoiceId]);

  // Website → Order Book → Make bill → "In Sale Bill" (Tausif, 21 Dec 2026: the shop bills in
  // Sale Bill, not POS). Fills the shopper as customer (found by mobile, else added to Customer
  // Master), the ordered pieces and qty, the delivery address and the order text as the note.
  // Saving the bill takes the stock out and marks the order Billed.
  const websiteOrderLoadRef = useRef<string | null>(null);
  useEffect(() => {
    const orderId = location.state?.[SALE_BILL_WEBSITE_ORDER_STATE] as string | undefined;
    const orgId = currentOrganization?.id;
    if (!orderId || !orgId || websiteOrderLoadRef.current === orderId) return;
    websiteOrderLoadRef.current = orderId;
    const clearState = () => {
      // Drop the state so coming back to this tab does not load the order again.
      navigate(`${location.pathname}${location.search}`, { replace: true, state: {} });
    };
    const hasLines = lineItems.some((item) => item.productId !== "");
    if (editingInvoiceId || hasLines) {
      toast({
        variant: "destructive",
        title: "Finish or clear the current bill first",
        description: "Then press Make bill → In Sale Bill again in Website → Order Book.",
      });
      websiteOrderLoadRef.current = null;
      clearState();
      return;
    }
    void (async () => {
      try {
        const { data, error } = await websiteFrom("website_enquiries")
          .select("*")
          .eq("id", orderId)
          .eq("organization_id", orgId)
          .maybeSingle();
        if (error || !data) throw error || new Error("Website order not found");
        const row = data as unknown as WebsiteEnquiry;
        if (isWebsiteOrder(row) && orderNeedsApproval(row.status)) {
          toast({
            variant: "destructive",
            title: "Approve the payment first",
            description: "Website → Order Book → Approve payment, after you see the money in your bank.",
          });
          return;
        }
        if (row.status === "converted" || row.status === "closed") {
          toast({
            variant: "destructive",
            title: row.status === "converted" ? "This website order is already billed" : "This website order is cancelled",
          });
          return;
        }
        const prefill = websiteEnquiryBillPrefill(row);
        const parsed = parseWebsiteOrderMessage(row.message);
        const shipTo = [parsed.address, parsed.pincode ? `PIN ${parsed.pincode}` : null].filter(Boolean).join(", ");

        // Customer: same mobile in Customer Master, else add the shopper (Sale Bill needs a party).
        let customer: Record<string, unknown> | null = null;
        if (prefill.customerPhone) {
          customer = await findCustomerByNormalizedPhone(prefill.customerPhone, orgId);
        }
        if (!customer && (prefill.customerName || prefill.customerPhone)) {
          try {
            const created = await createOrGetCustomer({
              customer_name: prefill.customerName,
              phone: prefill.customerPhone || undefined,
              address: parsed.address || shipTo || undefined,
              organization_id: orgId,
            });
            customer = created.customer as Record<string, unknown>;
            void queryClient.invalidateQueries({ queryKey: ["customers"] });
          } catch (custErr) {
            console.error("Website order customer:", custErr);
            toast({
              variant: "destructive",
              title: "Pick the customer",
              description: `${prefill.customerName || "The shopper"} ${prefill.customerPhone || ""} could not be added to Customer Master. Pick or add the customer, then save.`,
            });
          }
        }
        if (customer?.id) {
          const customerId = String(customer.id);
          // Customer Master keeps the order's delivery address (blank fields only), so the
          // printed bill shows it and the next bill has it.
          await fillCustomerAddressFromWebsiteOrder(orgId, { customerId }, parsed.address, parsed.pincode);
          const meta = await fetchCustomerInvoiceDetails(orgId, customerId);
          setSelectedCustomerId(customerId);
          setSelectedCustomer({
            id: customerId,
            customer_name: meta?.customer_name ?? customer.customer_name,
            phone: meta?.phone ?? customer.phone ?? null,
            email: meta?.email ?? customer.email ?? null,
            address: meta?.address ?? customer.address ?? null,
            gst_number: meta?.gst_number ?? null,
            transport_details: meta?.transport_details || "",
          });
        }
        setInvoiceDate(new Date());
        setDueDate(new Date());
        setNotes(prefill.notes);
        setShowNotesSection(true);
        if (shipTo) setShippingAddress(shipTo);
        // Set before the pieces are added: they are this order's own held pieces (no warning).
        setBillingWebsiteOrderId(isWebsiteOrder(row) ? row.id : null);

        const { byVariant, barcodesWithoutVariant } = websiteOrderBillLines(row);
        const variantIds = Object.keys(byVariant);
        let added = 0;
        if (variantIds.length > 0) {
          const { data: variants, error: vErr } = await supabase
            .from("product_variants")
            .select(`
          id, barcode, size, color, stock_qty, sale_price, mrp, pur_price, product_id, active,
          last_purchase_sale_price, last_purchase_mrp, last_purchase_date,
          products!inner(
            id, product_name, brand, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent,
            category, style, color, product_type, organization_id, size_group_id,
            sale_discount_type, sale_discount_value, uom, status, deleted_at
          )
        `)
            .eq("organization_id", orgId)
            .in("id", variantIds);
          if (vErr) throw vErr;
          const byId = new Map(((variants || []) as any[]).map((v) => [v.id as string, v]));
          // Order of the shopper's cart.
          for (const variantId of variantIds) {
            const variant = byId.get(variantId);
            if (!variant?.products) continue;
            const masterSale = parseFloat(String(variant.sale_price || 0)) || 0;
            const masterMrp = variant.mrp ? parseFloat(String(variant.mrp)) : masterSale;
            await addProductToInvoice(
              variant.products,
              variant,
              // Master rate, without the last-purchase / customer price question per line.
              { sale_price: masterSale, mrp: masterMrp },
              {
                skipSizeGrid: true,
                skipQtyDialog: true,
                quantity: byVariant[variantId],
                knownStock: knownStockOfScan(variant.products, variant),
              },
            );
            added += 1;
          }
        }
        // Orders saved before order lines existed: scan their barcodes (1 each).
        for (const code of barcodesWithoutVariant) {
          await searchAndAddProductRef.current(code);
          added += 1;
        }
        toast({
          title: "Website order loaded",
          description:
            added > 0
              ? "Check quantities and rates, then save. Saving marks the order Billed in Website → Order Book."
              : "No ordered pieces were found. Add them by barcode, then save.",
        });
      } catch (err) {
        console.error("Website order → Sale Bill:", err);
        setBillingWebsiteOrderId(null);
        toast({ variant: "destructive", title: "Could not open this website order" });
      } finally {
        clearState();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state?.[SALE_BILL_WEBSITE_ORDER_STATE], currentOrganization?.id]);

  // Opening another bill for edit: it is not the website order's bill.
  useEffect(() => {
    if (editingInvoiceId && billingWebsiteOrderRef.current) setBillingWebsiteOrderId(null);
  }, [editingInvoiceId, setBillingWebsiteOrderId]);

  // Load invoice for duplication when navigated from dashboard
  useEffect(() => {
    const duplicateId = location.state?.duplicateInvoiceId;
    if (duplicateId && currentOrganization?.id) {
      (async () => {
        try {
          const { data: invoiceData, error } = await supabase
            .from('sales')
            .select(`*, sale_items(*)`)
            .eq('id', duplicateId)
            .single();
          if (error || !invoiceData) throw error || new Error('Invoice not found');
          
          // Load all fields but DON'T set editingInvoiceId (it's a new invoice)
          setInvoiceDate(new Date());
          setDueDate(new Date());
          setSelectedCustomerId(invoiceData.customer_id || "");
          if (invoiceData.customer_id) {
            setSelectedCustomer({
              id: invoiceData.customer_id,
              customer_name: invoiceData.customer_name,
              phone: invoiceData.customer_phone,
              email: invoiceData.customer_email,
              address: invoiceData.customer_address,
              gst_number: (invoiceData as any).customer_gst_number || null,
              transport_details: (invoiceData as any).customer_transport_details || "",
            });
          }
          setPaymentTerm(invoiceData.payment_term || "");
          // A duplicate is a new bill: new PO and dispatch details.
          setB2bForm(EMPTY_SALE_B2B_FORM);
          loadedB2bRawRef.current = null;
          setPackedBy("");
          setTermsConditions(invoiceData.terms_conditions || "");
          setNotes(invoiceData.notes || "");
          setShippingAddress(invoiceData.shipping_address || "");
          setShippingInstructions(invoiceData.shipping_instructions || "");
          setSalesman(invoiceData.salesman || "");
          applyFlatDiscountFromInvoice(
            invoiceData,
            invoiceData.sale_items || [],
            setFlatDiscountPercent,
            setFlatDiscountRupees,
          );
          setOtherCharges(invoiceData.other_charges || 0);
          setRoundOff(invoiceData.round_off || 0);
          
          // Deleted lines of the old bill are not copied.
          const sourceItems = duplicableSaleItems(invoiceData.sale_items);
          if (sourceItems.length > 0) {
            const duplicatedItems = sourceItems.map((item: any) => ({
              id: crypto.randomUUID(),
              productId: item.product_id,
              variantId: item.variant_id,
              productName: item.product_name,
              size: item.size,
              barcode: item.barcode || '',
              color: item.color || '',
              quantity: item.quantity,
              box: '',
              mrp: item.mrp,
              salePrice: item.unit_price,
              ...hydrateSaleItemDiscountFields(item),
              gstPercent: item.gst_percent,
              lineTotal: item.line_total,
              hsnCode: item.hsn_code || '',
            }));
            setLineItems(duplicatedItems);
            rebuildStagedQtyByVariantRef(duplicatedItems);
          }
          setDuplicateOf(invoiceData.sale_number || "an earlier bill");
          toast({
            title: `Copied from ${invoiceData.sale_number || "the bill"}`,
            description: "New bill with today's date. Change the customer or products as needed; lines short of stock show in red, and lines with no stock are left out when you save.",
          });
        } catch (err) {
          console.error('Failed to load invoice for duplication:', err);
          toast({ variant: "destructive", title: "Could not copy that bill", description: "Please open it again from the Sales Invoice dashboard." });
        }
      })();
    }
  }, [location.state?.duplicateInvoiceId, currentOrganization?.id]);

  // Opening a saved bill for edit: it is no longer a copy.
  useEffect(() => {
    if (editingInvoiceId) setDuplicateOf(null);
  }, [editingInvoiceId]);

  // Recalculate all line items when tax type changes
  useEffect(() => {
    if (isInitializingEditRef.current) return;
    if (lineItems.length > 0) {
      setLineItems(prevItems => prevItems.map(item => calculateLineTotal(item)));
    }
  }, [taxType]);

  // Apply brand discounts to line items when discounts load or items/customer change.
  // Brand rows always win over customer master % (master is bill-level flat only,
  // and only when no brand-discount rows exist).
  useEffect(() => {
    if (isInitializingEditRef.current) return;
    if (isBrandDiscountsLoading) return;

    let applied = false;
    setLineItems((prev) => {
      if (prev.length === 0) return prev;

      let hasChanges = false;
      const updatedItems = prev.map((item) => {
        if (!item.productId) return item;
        // Auto lines follow the current customer's brand rate (or their fallback
        // when it has none), so a rate that loaded late or a customer switched
        // mid-bill never leaves the previous discount behind. Saved invoice lines
        // and operator-edited discounts are never touched; plain 0% lines in a
        // new bill still pick up a brand rate as before.
        const auto = item.autoDiscount === true;
        if (!auto && (editingInvoiceId || item.discountPercent !== 0 || item.discountAmount > 0)) {
          return item;
        }

        const brand = item.brand || productBrandById.get(item.productId);
        const brandDiscount = hasBrandDiscounts
          ? getBrandDiscountForProduct(brand, item.productName)
          : 0;
        const target = brandDiscount > 0
          ? brandDiscount
          : auto
            ? Math.max(0, Number(item.autoDiscountFallback) || 0)
            : 0;
        if (Math.abs(item.discountPercent - target) < 0.001) return item;
        if (!auto && target <= 0) return item;

        hasChanges = true;
        return calculateLineTotal({
          ...item,
          brand: brand || item.brand,
          discountPercent: target,
          discountAmount: 0,
        });
      });

      if (!hasChanges) return prev;
      applied = true;
      return updatedItems;
    });

    if (applied) {
      toast({
        title: "Line discounts updated",
        description: "Matched to this customer's brand discount rates",
      });
    }
  }, [
    editingInvoiceId,
    brandDiscounts,
    hasBrandDiscounts,
    isBrandDiscountsLoading,
    productBrandById,
    selectedCustomerId,
    lineItems.length,
    getBrandDiscountForProduct,
  ]);

  // Product search with server-side filtering and smart sorting
  useEffect(() => {
    // A slower earlier search must not overwrite the results of the text typed since.
    let stale = false;
    // A newer keystroke cancels the request still on its way (it no longer holds up the next one).
    const abort = new AbortController();
    // The picker list of a shared barcode stays as it is.
    if (barcodePickerTermRef.current !== null) {
      if (barcodePickerTermRef.current === searchInput) return;
      barcodePickerTermRef.current = null;
    }
    // Desktop: the scan box and the "Browse products" list share this text. The list is only
    // searched while it is open; a scan used to run the full product search too (300 ms after the
    // last digit, while the scan's own lookup was running), and nobody saw those results.
    if (!isMobile && !openProductSearch) {
      setIsSearching(false);
      return () => {
        abort.abort();
      };
    }
    const searchProducts = async () => {
      if (!searchInput || searchInput.length < 2 || !currentOrganization?.id) {
        setProductSearchResults([]);
        // A superseded search no longer clears the spinner itself.
        setIsSearching(false);
        return;
      }

      setIsSearching(true);
      try {
        const query = searchInput;
        const escQuery = query.trim().replace(/[%_,]/g, '');
        const expandedTerms = expandProductSearchTerms(query);

        // Separate price tokens (pure numbers like 695, 795) from text tokens
        const allTokens = query.trim().split(/\s+/).filter(Boolean);
        const priceTokens = allTokens.filter(t => /^\d+(\.\d+)?$/.test(t) && Number(t) >= 10);

        // Single products query — the broad `%term%` ILIKE is a strict superset
        // of the token-boundary ILIKE (same fields, wider pattern), so we run
        // one query and classify boundary matches client-side to preserve the
        // strict-first ordering below.
        const strictProductIds: string[] = [];
        const productOrFilter = buildProductTextOrFilter(expandedTerms);
        let matchingProducts: { id: string; size_group_id: string | null; product_name: string; brand: string | null; style: string | null; category: string | null }[] = [];
        if (productOrFilter) {
          const { data } = await supabase
            .from("products")
            .select("id, size_group_id, product_name, brand, style, category")
            .eq("organization_id", currentOrganization.id)
            .eq("status", "active")
            .is("deleted_at", null)
            .or(productOrFilter)
            .limit(250)
            .abortSignal(abort.signal);
          if (stale) return;
          const rows = data || [];
          for (const p of rows) {
            if (matchesProductTokenBoundary(p, query)) {
              strictProductIds.push(p.id);
            }
          }
          matchingProducts = rows.filter((p) =>
            matchesProductSearchFields(
              {
                product_name: p.product_name,
                brand: p.brand || "",
                style: p.style || "",
                category: p.category || "",
              },
              query,
            ),
          );
        }

        const productIds = [
          ...new Set([
            ...strictProductIds,
            ...matchingProducts.map((p) => p.id),
          ]),
        ];
        const orderedProductIds = [
          ...strictProductIds,
          ...productIds.filter((id) => !strictProductIds.includes(id)),
        ];

        // Size ranges come from the standalone cached size_groups query (no per-search fetch).
        const sizeGroupsMap: Record<string, { sizes: string[] }> = {};
        sizeGroupSizesById.forEach((sizes, id) => {
          sizeGroupsMap[id] = { sizes };
        });

        // Search product_variants by barcode OR matching product IDs
        let variantsQuery = supabase
          .from("product_variants")
          .select(`
            id, size, pur_price, sale_price, mrp, barcode, active, color, stock_qty, product_id,
            last_purchase_sale_price, last_purchase_mrp, last_purchase_date,
            products (id, product_name, brand, category, style, color, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent, size_group_id, sale_discount_type, sale_discount_value, uom, product_type)
          `)
          .eq("organization_id", currentOrganization.id)
          .eq("active", true)
          .is("deleted_at", null);

        const isBarcode = /^[A-Z]{2,4}[0-9]{5,}$|^[0-9]{6,}$/.test(query.trim());

        if (isBarcode) {
          // Exact + prefix match — uses B-tree index
          if (productIds.length > 0) {
            variantsQuery = variantsQuery.or(`barcode.eq.${pgFilterValue(query.trim())},barcode.ilike.${pgFilterValue(`${query.trim()}%`)},product_id.in.(${productIds.join(",")})`);
          } else {
            variantsQuery = variantsQuery.or(`barcode.eq.${pgFilterValue(query.trim())},barcode.ilike.${pgFilterValue(`${query.trim()}%`)}`);
          }
        } else {
          // Fuzzy search — full query for barcode/size/color (numeric style codes included)
          if (productIds.length > 0) {
            variantsQuery = variantsQuery.or(`barcode.ilike.${pgFilterValue(`%${escQuery}%`)},color.ilike.${pgFilterValue(`%${escQuery}%`)},size.ilike.${pgFilterValue(`%${escQuery}%`)},product_id.in.(${productIds.join(",")})`);
          } else {
            variantsQuery = variantsQuery.or(`barcode.ilike.${pgFilterValue(`%${escQuery}%`)},color.ilike.${pgFilterValue(`%${escQuery}%`)},size.ilike.${pgFilterValue(`%${escQuery}%`)}`);
          }
        }

        const { data, error } = await variantsQuery.limit(200).abortSignal(abort.signal);
        if (stale) return;

        if (error) throw error;

        // Filter: keep service/combo products regardless of stock, require stock > 0 for goods
        let filtered = (data || []).filter((v: any) => {
          const pType = v.products?.product_type;
          return pType === 'service' || pType === 'combo' || allowNegativeStock || (v.stock_qty || 0) > 0;
        });

        // Prefer token-boundary product matches (FL20 before FL2067) when variant cap is hit
        if (orderedProductIds.length > 0 && filtered.length >= 150) {
          const rank = new Map(orderedProductIds.map((id, index) => [id, index]));
          filtered = [...filtered].sort(
            (a, b) => (rank.get(a.product_id) ?? 9999) - (rank.get(b.product_id) ?? 9999),
          );
        }

        // Map results
        let results = filtered.map((v: any) => {
          const sizeGroupId = v.products?.size_group_id;
          const sizeGroup = sizeGroupId ? sizeGroupsMap[sizeGroupId] : null;
          const sizeRange = sizeGroup && Array.isArray(sizeGroup.sizes) && sizeGroup.sizes.length > 1
            ? `${sizeGroup.sizes[0]}-${sizeGroup.sizes[sizeGroup.sizes.length - 1]}`
            : sizeGroup?.sizes?.[0] || null;
          
          return {
            variant: v,
            product: {
              ...v.products,
              size_range: sizeRange,
            },
            style: v.products?.style || '',
            barcode: v.barcode || '',
            product_name: v.products?.product_name || '',
          };
        });

        // Client-side price filtering: numeric tokens match price OR style/category/barcode/hsn
        if (priceTokens.length > 0) {
          results = results.filter(r => {
            const matchesPrice = priceTokens.every(pt => {
              const salePrice = String(Math.round(r.variant.sale_price || 0));
              const mrpPrice = String(Math.round(r.variant.mrp || 0));
              return salePrice === pt || mrpPrice === pt || salePrice.includes(pt) || mrpPrice.includes(pt);
            });
            if (matchesPrice) return true;
            const textFields = [
              r.product_name,
              r.product?.brand,
              r.style,
              r.product?.category,
              r.product?.hsn_code,
              r.barcode,
              r.variant?.barcode,
              r.variant?.size,
              r.variant?.color,
            ].map(v => String(v || '').toLowerCase());
            return priceTokens.every(pt => textFields.some(f => f.includes(pt.toLowerCase())));
          });
        }

        // Deduplicate variants by product_id + size + color. With Wholesale search the MRP too, so a
        // size bought again at a new MRP still shows that MRP in the article's row (25 Dec 2026).
        const dedupeMap = new Map<string, typeof results[0]>();
        for (const r of results) {
          const mrpKey = wholesaleSearchOn ? `_${Math.round((Number(r.variant.mrp) || 0) * 100)}` : '';
          const key = `${r.variant.product_id}_${(r.variant.size || '').toLowerCase()}_${(r.variant.color || '').toLowerCase()}${mrpKey}`;
          const existing = dedupeMap.get(key);
          if (!existing) {
            dedupeMap.set(key, r);
          } else {
            if ((r.variant.stock_qty || 0) > (existing.variant.stock_qty || 0)) {
              dedupeMap.set(key, r);
            } else if ((r.variant.stock_qty || 0) === (existing.variant.stock_qty || 0) && (r.variant.sale_price || 0) < (existing.variant.sale_price || 0)) {
              dedupeMap.set(key, r);
            }
          }
        }
        results = Array.from(dedupeMap.values());

        // Sort with smart sorting — exact code token (FL20) above substring (FL2067)
        const sortedResults = sortSearchResults(results, searchInput, {
          barcode: 'barcode',
          style: 'style',
          productName: 'product_name',
        }).sort((a, b) => {
          const scoreA = scoreProductSearchMatch(
            {
              product_name: a.product_name,
              brand: a.product?.brand,
              style: a.style,
              category: a.product?.category,
              barcode: a.barcode,
            },
            searchInput,
          );
          const scoreB = scoreProductSearchMatch(
            {
              product_name: b.product_name,
              brand: b.product?.brand,
              style: b.style,
              category: b.product?.category,
              barcode: b.barcode,
            },
            searchInput,
          );
          return scoreB - scoreA;
        });

        setProductSearchResults(sortedResults);
      } catch (error) {
        if (stale) return;
        console.error("Product search error:", error);
        setProductSearchResults([]);
      } finally {
        if (!stale) setIsSearching(false);
      }
    };

    const debounceTimer = setTimeout(searchProducts, 300);
    return () => {
      stale = true;
      clearTimeout(debounceTimer);
      abort.abort();
    };
  }, [searchInput, currentOrganization?.id, sizeGroupSizesById, allowNegativeStock, isMobile, openProductSearch, wholesaleSearchOn]);
  // Wholesale search (Settings → Sale): the search rows of one article joined into one row.
  const wholesaleSearchGroups = useMemo(
    () => (wholesaleSearchOn ? groupSaleBillSearchRows(productSearchResults, searchInput) : []),
    // searchInput is read only when the results change (they are built for that text).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [wholesaleSearchOn, productSearchResults],
  );
  const pickWholesaleSearchGroup = (group: SaleBillSearchGroup) => {
    lastAddFromBrowseRef.current = true;
    if (group.rows.length === 1 || group.productIds.length === 0) {
      void addProductToInvoice(group.first.product, group.first.variant);
      return;
    }
    setOpenProductSearch(false);
    setSearchInput("");
    void openSizeGridForProduct(group.first.product, undefined, group.productIds);
  };

  // Open size grid modal for a product - fetch ALL variants fresh from DB
  const openSizeGridForProduct = async (product: any, selectedSalePrice?: number, groupProductIds?: string[]) => {
    if (!currentOrganization) return;

    // Acknowledge click immediately; hydrate variants into the open dialog.
    setSizeGridProduct(product);
    setSizeGridProductsById(product?.id ? { [product.id]: product } : {});
    setSizeGridVariants([]);
    setSizeGridLoading(true);
    setShowSizeGrid(true);

    // Fetch variants ONLY for the specific product the user selected.
    // (Earlier code broadened this to all products with same name+brand, which caused
    //  cross-product dedup bugs when tenants had duplicate product records.)
    // Wholesale search passes the products of the one search row it picked (same article,
    // one product per size group), as Sale Order does.
    const matchingProductIds =
      groupProductIds && groupProductIds.length > 1 ? groupProductIds : [product.id];

    let groupProducts: any[] | null = null;
    if (matchingProductIds.length > 1) {
      const orgId = currentOrganization.id;
      const rows = await fetchInIdBatches<any>(matchingProductIds, (batch) =>
        supabase
          .from("products")
          .select("id, product_name, brand, category, style, color, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent, size_group_id, sale_discount_type, sale_discount_value, uom, product_type")
          .eq("organization_id", orgId)
          .in("id", batch)
          .order("id"),
      ).catch(() => [] as any[]);
      groupProducts = rows.length ? rows : null;
      if (groupProducts?.length) {
        setSizeGridProductsById(Object.fromEntries(groupProducts.map((p) => [p.id, p])));
      }
    }

    // Fetch variants from ALL matching products
    const { data, error } = await supabase
      .from("product_variants")
      .select("id, size, color, barcode, sale_price, mrp, stock_qty, pur_price, active, product_id")
      .in("product_id", matchingProductIds)
      .eq("organization_id", currentOrganization.id)
      .eq("active", true)
      .is("deleted_at", null);

    if (error || !data || data.length === 0) {
      setShowSizeGrid(false);
      setSizeGridLoading(false);
      toast({
        title: "No variants found",
        description: "This product has no active variants.",
        variant: "destructive",
      });
      return;
    }

    const cartQtyByVariant = new Map<string, number>();
    for (const item of lineItems) {
      if (item.variantId) {
        cartQtyByVariant.set(item.variantId, (cartQtyByVariant.get(item.variantId) || 0) + item.quantity);
      }
    }

    // Wholesale search: boxes split by size group (the product's own group, or the shop group a
    // size belongs to), so each group's sizes show with that group's price.
    const groupInfo = groupProducts?.length ? groupProducts : [product];
    const sizeGroupOf = wholesaleSearchOn
      ? variantSizeGroupResolver(
          data.map((v) => ({ ...v, product_id: v.product_id || product.id })),
          new Map(groupInfo.map((p: any) => [p.id, p.size_group_id ?? null])),
          (sizeGroupsData || []) as SizeGroupDef[],
        )
      : null;
    const mergedVariants = mergeSizeColorVariantsForGrid(data, {
      selectedSalePrice,
      cartQtyByVariant,
      defaultColor: product.color || "",
      ...(groupProducts?.length ? { products: groupProducts } : {}),
      // Wholesale window: one row per colour + MRP, so stock of each MRP is shown and billed apart.
      ...(wholesaleSearchOn ? { splitByMrp: true } : {}),
      ...(sizeGroupOf
        ? { sizeGroupOf: (v: { product_id?: string; size: string | null }) => sizeGroupOf({ product_id: v.product_id || product.id, size: v.size }) }
        : {}),
    });

    // Sizes of the size group never imported (only in-stock sizes came from Excel) show as a
    // 0-stock box, like the Field Sales size sheet; they cannot be billed.
    const groupProductById = new Map(groupInfo.map((p: any) => [p.id, p]));
    const gridVariants = withMissingGroupSizes(mergedVariants, {
      fallbackProductId: product.id,
      groupOfProduct: (pid) => groupProductById.get(pid)?.size_group_id ?? (pid === product.id ? product.size_group_id : null),
      groupSizes: (gid) => sizeGroupSizesById.get(gid),
      brandOf: (pid) => groupProductById.get(pid)?.brand ?? (pid === product.id ? product.brand : null),
    });

    setSizeGridVariants(gridVariants);
    setSizeGridLoading(false);

    // Safety net: if the dropdown advertised stock for a specific size but the size-grid
    // computed zero or less for that same size+color, log it. This means the dedup/merge
    // produced a worse result than the source data and needs investigation.
    try {
      const dropdownVariant = (product as any)?.variant || null;
      if (dropdownVariant && dropdownVariant.size) {
        const key = `${(dropdownVariant.size || '').toLowerCase()}_${(dropdownVariant.color || '').toLowerCase()}`;
        const gridEntry = mergedVariants.find((gv: any) => {
          const gk = `${(gv.size || '').toLowerCase()}_${(gv.color || '').toLowerCase()}`;
          return gk === key;
        });
        const dropdownStock = dropdownVariant.stock_qty || 0;
        const gridStock = gridEntry?.stock_qty || 0;
        if (dropdownStock > 0 && gridStock < dropdownStock) {
          logError(
            {
              operation: 'size_grid_stock_mismatch',
              organizationId: currentOrganization?.id,
              additionalContext: {
                productId: product.id,
                productName: product.product_name,
                size: dropdownVariant.size,
                color: dropdownVariant.color,
                dropdownStock,
                gridStock,
                variantCount: data?.length || 0,
              },
            },
            new Error(`Size-grid stock (${gridStock}) is less than dropdown stock (${dropdownStock}) for ${product.product_name} ${dropdownVariant.size}`)
          );
        }
      }
    } catch (_) {
      // never throw from safety-net
    }
  };

  // Handle size grid confirmation
  const handleSizeGridConfirm = async (items: Array<{ variant: any; qty: number }>) => {
    const gridProduct = sizeGridProduct;
    if (!gridProduct) return;
    if (editingInvoiceId && recordedReceiptAmount > 0.005 && !paidLineEditAcknowledgedRef.current) {
      pendingPaidLineEditRef.current = () => {
        void handleSizeGridConfirm(items);
      };
      setShowPaidLineEditDialog(true);
      return;
    }

    // Build all new items first, then update state once
    let updatedItems = [...lineItems];
    let addedCount = 0;

    for (const { variant, qty } of items) {
      // A size with no size line yet (0-stock box from the size group) cannot be billed.
      if (isMissingSizeBox(variant)) continue;
      // Wholesale search: a box may come from another product of the article (another size group).
      const product = (variant.product_id && sizeGridProductsById[variant.product_id]) || gridProduct;
      if (
        blockSettlementLockedVariant(
          variant,
          product.product_name || buildProductDisplayName(product),
          variant.barcode || "",
          { allowIfOnOriginal: true },
        )
      ) {
        continue;
      }

      // In edit mode, calculate freed stock from original invoice for this variant
      const freedQty = editFreedQty(variant.id);

      // Stock validation with freed quantity
      const stockCheck = await checkStock(variant.id, qty, freedQty);
      if (!stockCheck.isAvailable) {
        openStockIssueDialog(
          buildInsufficientStockIssue(product.product_name, variant.size, qty, stockCheck.availableStock),
        );
        continue;
      }

      // Check if already exists in current working array
      const existingIndex = updatedItems.findIndex(item => item.variantId === variant.id && item.productId !== '');
      
      if (existingIndex >= 0) {
        const newQty = updatedItems[existingIndex].quantity + qty;
        const stockCheckIncrease = await checkStock(variant.id, newQty, freedQty);
        if (!stockCheckIncrease.isAvailable) {
          openStockIssueDialog(
            buildInsufficientStockIssue(
              product.product_name,
              variant.size,
              newQty,
              stockCheckIncrease.availableStock,
            ),
          );
          continue;
        }
        updatedItems[existingIndex].quantity = newQty;
        updatedItems[existingIndex] = calculateLineTotal(updatedItems[existingIndex]);
        addedCount++;
      } else {
        // Find empty row in working array or add new
        const emptyRowIndex = updatedItems.findIndex(item => item.productId === '');
        
        // Brand-wise: always resolve brand % even when customer master Disc % is set.
        // Master is bill flat only and only when no brand-discount rows exist.
        const brandDiscount = getBrandDiscountForProduct(
          product.brand,
          buildProductDisplayName(product),
        );
        const discountPercent = brandDiscount > 0 ? brandDiscount : 0;
        
        const newItem: LineItem = calculateLineTotal({
          id: emptyRowIndex >= 0 ? updatedItems[emptyRowIndex].id : `row-${updatedItems.length}`,
          productId: product.id,
          variantId: variant.id,
          productName: buildProductDisplayName(product, saleItemNameOptsRef.current),
          size: variant.size,
          barcode: variant.barcode || '',
          color: variant.color || product.color || '',
          quantity: qty,
          box: '',
          mrp: variant.mrp || variant.sale_price || 0,
          salePrice: variant.sale_price || 0,
          discountPercent,
          discountAmount: 0,
          purchaseGstPercent: product.purchase_gst_percent ?? product.gst_per ?? 0,
          gstPercent: product.sale_gst_percent ?? product.gst_per ?? 0,
          lineTotal: 0,
          hsnCode: product.hsn_code || '',
          uom: product.uom || 'NOS',
          brand: product.brand || '',
          autoDiscount: true,
          autoDiscountFallback: 0,
        });
        
        if (emptyRowIndex >= 0) {
          updatedItems[emptyRowIndex] = newItem;
        } else {
          updatedItems = [...updatedItems, newItem];
        }
        addedCount++;
      }
    }
    
    // Update state once with all changes
    setLineItems(updatedItems);
    rebuildStagedQtyByVariantRef(updatedItems);
    
    // Toast removed - was interrupting workflow
    
    setTimeout(() => {
      tableContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  };

  // Optimized barcode input change handler with scanner detection (like POS)
  const handleBarcodeInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    const now = Date.now();
    const timeSinceLastKeystroke = now - lastInputTime.current;
    
    recordKeystroke();
    lastInputTime.current = now;
    setSearchInput(value);
    
    // Clear previous debounce timer
    if (dropdownDebounceTimer.current) {
      clearTimeout(dropdownDebounceTimer.current);
      dropdownDebounceTimer.current = null;
    }
    
    // Detect scanner input - don't trigger any search for fast input
    const isScannerLike = detectScannerInput(value, timeSinceLastKeystroke);
    if (isScannerLike || (value.length >= 4 && timeSinceLastKeystroke < 50)) {
      // Schedule auto-submit for scanners that don't send Enter
      scheduleAutoSubmit(value, (val) => {
        searchAndAddProductRef.current(val);
        setSearchInput("");
        resetScannerDetection();
        setTimeout(() => barcodeInputRef.current?.focus(), 50);
      });
      return; // Wait for Enter key or auto-submit
    }
  }, [recordKeystroke, detectScannerInput, scheduleAutoSubmit, resetScannerDetection]);

  // Handle barcode/product search on Enter - reads DOM value to avoid React state lag
  const handleBarcodeSearch = useCallback((e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Read directly from the input element to avoid stale React state
      const rawValue = (e.currentTarget || e.target as HTMLInputElement)?.value?.trim();
      if (!rawValue) return;
      e.preventDefault();
      
      // Clear any pending debounce / auto-submit timer
      if (dropdownDebounceTimer.current) {
        clearTimeout(dropdownDebounceTimer.current);
        dropdownDebounceTimer.current = null;
      }
      cancelAutoSubmit();
      markSubmitted(rawValue);
      // Box empty at once: ready for the next scan, and the typed code is not searched again.
      setSearchInput("");

      searchAndAddProductRef.current(rawValue);
      resetScannerDetection();
    }
  }, [resetScannerDetection, cancelAutoSubmit, markSubmitted]);

  const searchAndAddProduct = useCallback(async (searchTerm: string) => {
    const normalizedSearchTerm = searchTerm.trim().toLowerCase();
    if (!normalizedSearchTerm) return;
    lastAddFromBrowseRef.current = false;

    let foundVariant: any = null;
    let foundProduct: any = null;

    // Targeted DB barcode lookup (fires on scan only, not on mount).
    // No `active` filter — resolve inactive variants too if the barcode matches.
    if (currentOrganization?.id) {
      const lookupByBarcode = (applyBarcodeFilter: (q: any) => any) => applyBarcodeFilter(supabase
        .from('product_variants')
        .select(`
          id, barcode, size, color, stock_qty, sale_price, mrp, pur_price, product_id, active,
          last_purchase_sale_price, last_purchase_mrp, last_purchase_date,
          products!inner(
            id, product_name, brand, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent,
            category, style, color, product_type, organization_id, size_group_id,
            sale_discount_type, sale_discount_value, uom, status, deleted_at
          )
        `)
        .eq('organization_id', currentOrganization.id)
        .is('deleted_at', null)
        .eq('products.organization_id', currentOrganization.id)
        .eq('products.status', 'active')
        .is('products.deleted_at', null))
        .order('stock_qty', { ascending: false })
        .limit(50);

      // Weighing-scale label (Settings → Sale → Weighing scale): item code + weight / price in
      // the barcode. Not a scale label, or item not found → the normal lookup below.
      const scaleScan = parseScaleBarcode(
        searchTerm.trim(),
        readScaleBarcodeConfig((settingsData as { sale_settings?: unknown } | null)?.sale_settings),
      );
      if (scaleScan) {
        const { data: scaleRows } = await lookupByBarcode((q) =>
          q.in('barcode', scaleItemBarcodeCandidates(scaleScan.itemCode)),
        );
        type ScaleRow = { products?: Record<string, unknown> | null; sale_price?: unknown; mrp?: unknown };
        const scaleRow = ((scaleRows || []) as ScaleRow[]).find((row) => row?.products);
        if (scaleRow) {
          const rate = Number(scaleRow.sale_price) || Number(scaleRow.mrp) || 0;
          const qty = scaleQuantity(scaleScan, rate);
          if (qty != null) {
            playSuccessBeep();
            await addProductToInvoice(scaleRow.products, scaleRow, undefined, {
              skipSizeGrid: true,
              skipQtyDialog: true,
              quantity: qty,
              knownStock: knownStockOfScan(scaleRow.products as { product_name?: string | null; product_type?: string | null }, scaleRow as { stock_qty?: unknown; size?: string | null }),
            });
            setSearchInput("");
            return;
          }
        }
      }

      let { data: dbVariants, error: dbError } = await lookupByBarcode((q) =>
        q.eq('barcode', searchTerm.trim()),
      );
      // Inputs show text in capitals (CSS only), so a typed "k40" looks like "K40" but
      // misses a saved "K40" on the exact match. Retry letter codes ignoring case.
      if (!dbError && (dbVariants || []).length === 0 && /[a-z]/i.test(searchTerm)) {
        const likeExact = searchTerm.trim().replace(/[\\%_]/g, (c) => `\\${c}`);
        ({ data: dbVariants, error: dbError } = await lookupByBarcode((q) =>
          q.ilike('barcode', likeExact),
        ));
      }

      if (dbError) {
        console.error('Barcode lookup failed:', dbError);
      }

      // Extra barcode of an item (Product Dashboard → Extra barcodes): only after a miss.
      if (!dbError && (dbVariants || []).length === 0) {
        const extraVariantId = await findVariantIdByExtraBarcode(
          supabase as unknown as VariantBarcodesDb,
          currentOrganization.id,
          searchTerm.trim(),
        );
        if (extraVariantId) {
          ({ data: dbVariants, error: dbError } = await lookupByBarcode((q) => q.eq('id', extraVariantId)));
        }
      }

      const rows = (dbVariants || []).filter((row: any) => row?.products);
      if (rows.length > 1) {
        const picker = resolveBarcodeScanPicker(
          rows.map((r: any) => ({ product: r.products, variant: r })),
          (m) => Number(m.variant.stock_qty) > 0,
        );
        if (picker.showMrpDialog) {
          setMrpTierPicker({
            barcode: searchTerm.trim(),
            choices: picker.mrpDialogChoices,
          });
          setSearchInput("");
          setOpenProductSearch(false);
          return;
        }
        if (picker.showProductPicker) {
          setProductSearchResults(
            picker.productPickerChoices.map((m) => ({
              product: m.product,
              variant: m.variant,
            })),
          );
          barcodePickerTermRef.current = searchTerm.trim();
          setOpenProductSearch(true);
          setSearchInput(searchTerm.trim());
          toast({
            title: "Multiple products share this barcode",
            description: "Pick the correct product from the list.",
          });
          return;
        }
        foundVariant = picker.autoPick?.variant;
        foundProduct = picker.autoPick?.product;
      } else if (rows.length === 1) {
        foundVariant = rows[0];
        foundProduct = (rows[0] as any).products;
      }

      // Purchase-line barcode snapshot → live sku (post-merge drift).
      if (!foundVariant && /^\d{4,}$/.test(searchTerm.trim())) {
        try {
          // exactOnly: a scan must match the whole purchase barcode (same as POS);
          // a substring match can pick another roll's purchase line.
          const resolutions = await resolvePurchaseBarcodesForStockReport(
            supabase as unknown as PurchaseBarcodeStockClient,
            currentOrganization.id,
            searchTerm.trim(),
            { exactOnly: true },
          );
          const servingSkuId = skuIdsServingScan(resolutions, searchTerm.trim())[0];
          const hit = servingSkuId ? { skuId: servingSkuId } : undefined;
          const divergent = firstDivergentPurchaseBarcode(resolutions, searchTerm.trim());
          if (!hit?.skuId && divergent) {
            playErrorBeep();
            const msg = divergentPurchaseBarcodeMessage(divergent);
            toast({
              title: msg.title,
              description: msg.description,
              variant: "destructive",
            });
            return;
          }
          if (hit?.skuId) {
            const { data: bySku, error: bySkuErr } = await supabase
              .from("product_variants")
              .select(`
          id, barcode, size, color, stock_qty, sale_price, mrp, pur_price, product_id, active,
          last_purchase_sale_price, last_purchase_mrp, last_purchase_date,
          products!inner(
            id, product_name, brand, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent,
            category, style, color, product_type, organization_id, size_group_id,
            sale_discount_type, sale_discount_value, uom, status, deleted_at
          )
        `)
              .eq("id", hit.skuId)
              .eq("organization_id", currentOrganization.id)
              .is("deleted_at", null)
              .eq("products.organization_id", currentOrganization.id)
              .eq("products.status", "active")
              .is("products.deleted_at", null)
              .maybeSingle();
            if (bySkuErr) console.error("Sale purchase-barcode resolve failed:", bySkuErr);
            if (bySku && (bySku as any).products) {
              foundVariant = bySku;
              foundProduct = (bySku as any).products;
            }
          }
        } catch (err) {
          console.error("Sale purchase-barcode resolve failed:", err);
        }
      }
    }

    if (foundVariant && foundProduct) {
      const isServiceOrCombo =
        !isStockTrackedInvoiceProduct(foundProduct);
      const stockQty = Number(foundVariant.stock_qty) || 0;

      if (!isServiceOrCombo) {
        const freedQty = editFreedQty(foundVariant.id);
        const alreadyStaged = stagedQtyByVariantRef.current.get(foundVariant.id) || 0;
        const requestedQty = alreadyStaged + 1;
        const availableStock = stockQty + freedQty;
        if (availableStock < requestedQty && !allowNegativeStock) {
          playErrorBeep();
          openStockIssueDialog(
            buildInsufficientStockIssue(
              buildProductDisplayName(foundProduct),
              foundVariant.size,
              requestedQty,
              availableStock,
            ),
          );
          setSearchInput("");
          setTimeout(() => barcodeInputRef.current?.focus(), 50);
          return;
        }
      }

      // Barcode uniquely identifies a specific variant (size+color) — always add directly, skip size grid
      playSuccessBeep();
      await addProductToInvoice(foundProduct, foundVariant, undefined, {
        skipSizeGrid: true,
        knownStock: knownStockOfScan(foundProduct, foundVariant),
      });
      setSearchInput("");
      return;
    }

    if (currentOrganization?.id) {
      try {
        const unavailableMatch = await fetchUnavailableInvoiceVariantByProductName(
          currentOrganization.id,
          searchTerm,
        );
        if (unavailableMatch && allowNegativeStock) {
          await addProductToInvoice(unavailableMatch.product, unavailableMatch.variant);
          setSearchInput("");
          return;
        }
        if (unavailableMatch) {
          playErrorBeep();
          openStockIssueDialog(
            buildInsufficientStockIssue(
              buildProductDisplayName(unavailableMatch.product),
              unavailableMatch.variant.size,
              1,
              Number(unavailableMatch.variant.stock_qty || 0),
            ),
          );
          setSearchInput("");
          setTimeout(() => barcodeInputRef.current?.focus(), 50);
          return;
        }
      } catch (error) {
        console.error('Unavailable stock lookup failed:', error);
      }
    }

    playErrorBeep();
    setSearchInput("");
    barcodeInputRef.current?.focus();
  }, [
    currentOrganization?.id,
    playSuccessBeep,
    playErrorBeep,
    openStockIssueDialog,
    editingInvoiceId,
    originalItemsForEdit,
    allowNegativeStock,
    settingsData,
  ]);
  searchAndAddProductRef.current = searchAndAddProduct;

  const expiryGateOn = readExpirySettings(settingsData).action !== "off";
  const addProductToInvoice = async (
    product: any,
    variant: any,
    overridePrice?: { sale_price: number; mrp: number },
    options?: {
      skipSizeGrid?: boolean;
      quantity?: number;
      description?: string;
      /** Size typed in the Qty window (Settings → Sale "Ask size…"); prints in the bill's Size column. */
      size?: string;
      skipQtyDialog?: boolean;
      /** Runs once the line is on the bill (not when a check stops the add). */
      afterAdded?: () => void;
      /** Stock the scan just read with the item: no second read of the same row. */
      knownStock?: KnownVariantStock | null;
    },
  ) => {
    if (editingInvoiceId && recordedReceiptAmount > 0.005 && !paidLineEditAcknowledgedRef.current) {
      pendingPaidLineEditRef.current = () => {
        // Stock is read again: the scan's copy is old by the time the dialog is answered.
        void addProductToInvoice(product, variant, overridePrice, options ? { ...options, knownStock: null } : options);
      };
      setShowPaidLineEditDialog(true);
      return;
    }
    // Packet barcodes: a scan of a packet line (32-38 = 4 pcs) adds its pieces, and a repeat
    // scan adds another packet. A typed qty (Qty window, Excel import) is kept as typed.
    if (
      options?.quantity == null &&
      product?.product_type !== "service" &&
      readPacketBarcodesEnabled((settingsData as { purchase_settings?: unknown } | null)?.purchase_settings)
    ) {
      const packPcs = await packPcsLookupRef.current!.get(variant.id, variant);
      if (packPcs) options = { ...(options || {}), quantity: packPcs, skipQtyDialog: true };
    }
    // Block variants currently in an open Stock Settlement session.
    // In edit mode we still allow the variant if it was on the original invoice.
    if (
      blockSettlementLockedVariant(
        variant,
        product.product_name || buildProductDisplayName(product),
        variant.barcode || "",
        { allowIfOnOriginal: true },
      )
    ) {
      return;
    }

    // Cache this product's brand (targeted) so the brand-discount effect has a fallback
    // when a line item's own brand is empty.
    recordProductBrand(product?.id, product?.brand);

    const isServiceProduct = product.product_type === "service";

    // Batch & expiry: warn (default) or block when the stock that sells next has expired.
    if (!isServiceProduct && expiryGateOn && variant?.id) {
      const allowed = await expiredStockGate({
        db: supabase as unknown as BatchExpiryDb,
        orgId: currentOrganization?.id,
        settings: settingsData,
        variantId: variant.id,
        productName: `${product.product_name || buildProductDisplayName(product)}${variant.size && variant.size !== "None" ? ` ${variant.size}` : ""}`,
        todayYmd: istCalendarYmd(),
        notify: (kind, message) =>
          toast({
            title: kind === "block" ? "Expired stock" : "Expired stock — check the item",
            description: message,
            variant: kind === "block" ? "destructive" : undefined,
          }),
      });
      if (!allowed) return;
    }

    // Service products: same as POS — ask qty/price unless Settings turns the dialog off
    // and a master price already exists.
    if (isServiceProduct && !overridePrice) {
      const serviceQuickEntryEnabled =
        (settingsData as any)?.product_settings?.service_quick_entry_dialog !== false;
      const svcSalePrice = parseFloat(String(variant.sale_price || 0)) || 0;
      const svcMrp = resolveServiceVariantDefaultMrp(variant);
      const hasPredefinedPrice = svcMrp > 0 || svcSalePrice > 0;

      if (serviceQuickEntryEnabled || !hasPredefinedPrice) {
        setQuickServiceCode(variant.barcode || product.product_name || "");
        setQuickServiceProductForAdd({ product, variant });
        setShowQuickServiceDialog(true);
        setOpenProductSearch(false);
        setSearchInput("");
        return;
      }

      setOpenProductSearch(false);
      setSearchInput("");
      await addProductToInvoice(
        product,
        variant,
        { sale_price: svcSalePrice || svcMrp, mrp: svcMrp || svcSalePrice },
        { skipSizeGrid: true, quantity: 1 },
      );
      return;
    }

    // If in grid mode, open size grid dialog
    // For MTR/roll products, barcode uniquely identifies the variant — skip size grid
    // skipSizeGrid: passed from barcode scan path — barcode already identifies exact variant
    // Service products never use the size grid.
    const isMtrProduct = (product.uom || '').toUpperCase() === 'MTR' ||
      /^\d+(\.\d+)?\s*MTR$/i.test(variant?.size || '');
    
    if (
      entryMode === "grid" &&
      !isServiceProduct &&
      !isMtrProduct &&
      !options?.skipSizeGrid
    ) {
      openSizeGridForProduct(product, variant?.sale_price);
      setOpenProductSearch(false);
      setSearchInput("");
      return;
    }

    // Settings → Sale "Ask quantity after selecting a product": same Qty window as services.
    // Metre / roll goods and IMEI handsets keep their own flow.
    if (
      !isServiceProduct &&
      !isMtrProduct &&
      !overridePrice &&
      !options?.skipQtyDialog &&
      options?.quantity == null &&
      product?.requires_imei !== true &&
      isSaleGoodsAskQtyDialogEnabled((settingsData as any)?.sale_settings)
    ) {
      setQuickServiceCode(variant.barcode || product.product_name || "");
      setQuickServiceProductForAdd({ product, variant, goods: true });
      setShowQuickServiceDialog(true);
      setOpenProductSearch(false);
      setSearchInput("");
      return;
    }

    // In edit mode, calculate freed stock from original invoice for this variant
    const freedQty = editFreedQty(variant.id);

    // Stock guard BEFORE any price prompt or staging — never add an out-of-stock product.
    // Message shows immediately on scan/select; the item is not added to the bill.
    let stockReservation: { variantId: string; previousQty: number } | null = null;
    if (isStockTrackedInvoiceProduct(product)) {
      const alreadyStaged = stagedQtyByVariantRef.current.get(variant.id) || 0;
      // Qty from the Qty window counts in full (it used to check stock for one piece only).
      const addingQty =
        options?.quantity && options.quantity > 0 && !isServiceProduct
          ? clampQty(options.quantity, { uom: product?.uom, productType: product?.product_type })
          : 1;
      const requestedQty = alreadyStaged + addingQty;
      stagedQtyByVariantRef.current.set(variant.id, requestedQty);
      stockReservation = { variantId: variant.id, previousQty: alreadyStaged };
      const stockCheck = await checkStock(variant.id, requestedQty, freedQty, options?.knownStock);
      if (!stockCheck.isAvailable) {
        stagedQtyByVariantRef.current.set(variant.id, alreadyStaged);
        playErrorBeep();
        openStockIssueDialog(
          buildInsufficientStockIssue(
            stockCheck.productName,
            stockCheck.size,
            requestedQty,
            stockCheck.availableStock,
          ),
        );
        setSearchInput("");
        setTimeout(() => barcodeInputRef.current?.focus(), 50);
        return;
      }
    }

    // Check if last_purchase prices differ from master prices (for new items only)
    // We need to prepare the new item data before the functional update,
    // but the duplicate check MUST happen inside setLineItems to avoid stale state during rapid scans
    const masterSalePrice = parseFloat(variant.sale_price || 0);
    const masterMrp = variant.mrp ? parseFloat(variant.mrp) : masterSalePrice;
    const lastPurchaseSalePrice = variant.last_purchase_sale_price ? parseFloat(variant.last_purchase_sale_price) : null;
    const lastPurchaseMrp = variant.last_purchase_mrp ? parseFloat(variant.last_purchase_mrp) : null;
    
    // Check for customer-specific pricing (only if enabled in settings)
    let customerPrice = null;
    const isCustomerPriceMemoryEnabled = (settingsData?.sale_settings as any)?.enable_customer_price_memory ?? false;
    if (isCustomerPriceMemoryEnabled && selectedCustomerId && currentOrganization?.id) {
      const custPrice = await fetchCustomerProductPrice(
        currentOrganization.id,
        selectedCustomerId,
        variant.id
      );
      if (custPrice && custPrice.lastSalePrice !== masterSalePrice) {
        customerPrice = {
          sale_price: custPrice.lastSalePrice,
          mrp: custPrice.lastMrp,
          date: custPrice.lastSaleDate,
          customerName: selectedCustomer?.customer_name,
        };
      }
    }
    
    // If no override provided, check if prices differ and show selection dialog
    let appliedOverride = overridePrice;
    const scanPriceSource = resolveSaleScanPriceSource({
      orgSlug: currentOrganization?.slug,
      askPriceOnScan: (settingsData as any)?.sale_settings?.ask_price_on_scan ?? true,
      autoUseLastPurchasePrice: (settingsData as any)?.sale_settings?.auto_use_last_purchase_price,
    });
    if (!appliedOverride && scanPriceSource === "last_purchase") {
      appliedOverride = pickLastPurchaseScanPrice({
        masterSalePrice,
        masterMrp,
        lastPurchaseSalePrice,
        lastPurchaseMrp,
      }) ?? undefined;
    }
    if (!appliedOverride) {
      const askPriceOnScan = scanPriceSource === "ask";
      const hasLastPurchaseDiff = askPriceOnScan && lastPurchaseSalePrice !== null && lastPurchaseSalePrice !== masterSalePrice;
      const hasCustomerDiff = customerPrice !== null;

      if (hasLastPurchaseDiff || hasCustomerDiff) {
        if (stockReservation) {
          stagedQtyByVariantRef.current.set(
            stockReservation.variantId,
            stockReservation.previousQty,
          );
        }
        setPendingPriceSelection({
          product,
          variant,
          // Keep the Qty-window quantity / note when the price choice re-adds the product.
          addOptions: options,
          masterPrice: { sale_price: masterSalePrice, mrp: masterMrp },
          lastPurchasePrice: hasLastPurchaseDiff ? {
            sale_price: lastPurchaseSalePrice!,
            mrp: lastPurchaseMrp ?? masterMrp,
          } : undefined,
          customerPrice: hasCustomerDiff ? customerPrice : undefined,
        });
        setShowPriceSelectionDialog(true);
        return;
      }
    }
    
    const salePrice = appliedOverride?.sale_price ?? masterSalePrice;
    const mrpToUse = appliedOverride?.mrp ?? masterMrp;
    const addQty =
      options?.quantity && options.quantity > 0
        ? isServiceProduct
          ? clampQty(options.quantity, { productType: "service" })
          : // KG / LTR goods keep their decimals (a scale label's 0.250 kg); pieces stay whole.
            clampQty(options.quantity, { uom: product?.uom, productType: product?.product_type })
        : 1;
    // A new goods line starts at Settings → Sale "Default qty" (with "Cursor to Qty after adding
    // a product"); a repeat scan of a line on the bill still adds one.
    const newLineQty =
      options?.quantity == null && !isServiceProduct ? saleAddQtyDefault : addQty;
    const descNote = (options?.description || "").trim();
    const displayName = descNote
      ? `${buildProductDisplayName(product, saleItemNameOptsRef.current)} — ${descNote}`
      : buildProductDisplayName(product, saleItemNameOptsRef.current);
    const typedSize = (options?.size || "").trim();
    const lineSize = typedSize || variant.size;
    // A line with its own size or description stays separate from other lines of the barcode.
    const ownLineText = !!typedSize || !!descNote;
    
    // Brand-wise always resolves (even if customer.master Disc % is set).
    // Master only becomes bill-level flat when customer has zero brand-discount rows.
    const brandDiscount = getBrandDiscountForProduct(
      product.brand,
      buildProductDisplayName(product),
    );
    // Auto-apply product-level sale discount if no brand discount
    const productSaleDiscount = (() => {
      const sdt = (product as any).sale_discount_type;
      const sdv = (product as any).sale_discount_value || 0;
      if (sdv > 0 && (!sdt || sdt === 'percent')) return sdv;
      return 0;
    })();
    const discountPercent = brandDiscount > 0 ? brandDiscount : (productSaleDiscount > 0 ? productSaleDiscount : 0);
    // Markdown % (wholesale): the product's own, else its brand's.
    const markdownPercent = resolveMarkdownPercent({
      productMarkdown: productMarkdownMapRef.current.get(product.id),
      brand: product.brand,
      brandMarkdowns: brandMarkdownMapRef.current,
    });

    // Use functional update with duplicate check INSIDE to prevent stale state during rapid barcode scans
    hasManuallyAddedNewItemRef.current = true;
    // Filled in by the update below when React runs it; read by the grid-focus effect.
    const gridFocusRequest: { id: string | null } = { id: null };
    setLineItems(prev => {
      // Service: every add is its own serial row (size / price / description can differ per add;
      // Dec 2026: APRON WITH MASK & CAP added twice merged into one line). Goods still merge.
      const existingIndex = isServiceProduct
        ? -1
        : prev.findIndex((item) => {
            if (item.variantId !== variant.id || item.productId === "") return false;
            return !ownLineText || (item.size === lineSize && item.productName === displayName);
          });
      
      let next: LineItem[];
      if (existingIndex >= 0) {
        // Merge: increment quantity
        const updatedItems = [...prev];
        updatedItems[existingIndex] = calculateLineTotal({
          ...updatedItems[existingIndex],
          quantity: Math.round((updatedItems[existingIndex].quantity + addQty) * 1000) / 1000,
        });
        gridFocusRequest.id = updatedItems[existingIndex].id;
        next = updatedItems;
      } else {
        // New item: find empty row or append
        const newItemBase = {
          productId: product.id,
          variantId: variant.id,
          productName: displayName,
          size: lineSize,
          barcode: variant.barcode || '',
          color: variant.color || product.color || '',
          quantity: newLineQty,
          box: '',
          mrp: mrpToUse,
          salePrice: salePrice,
          discountPercent,
          discountAmount: 0,
          ...(markdownPercent > 0 ? { markdownPercent } : {}),
          purchaseGstPercent: product.purchase_gst_percent ?? product.gst_per ?? 0,
          gstPercent: product.sale_gst_percent ?? product.gst_per ?? 0,
          lineTotal: 0,
          hsnCode: product.hsn_code || '',
          uom: product.uom || 'NOS',
          productType: product.product_type || undefined,
          brand: product.brand || '',
          autoDiscount: true,
          autoDiscountFallback: productSaleDiscount > 0 ? productSaleDiscount : 0,
        };
        
        const emptyRowIndex = prev.findIndex(item => item.productId === '');
        if (emptyRowIndex === -1) {
          const newItem: LineItem = calculateLineTotal({
            ...newItemBase,
            id: `row-${prev.length}`,
          });
          gridFocusRequest.id = newItem.id;
          next = [...prev, newItem];
        } else {
          const updatedItems = [...prev];
          updatedItems[emptyRowIndex] = calculateLineTotal({
            ...newItemBase,
            id: updatedItems[emptyRowIndex].id,
          });
          gridFocusRequest.id = updatedItems[emptyRowIndex].id;
          next = updatedItems;
        }
      }
      syncStagedQtyForVariant(variant.id, next);
      return next;
    });

    // Show toast if brand discount was applied
    if (brandDiscount > 0) {
      toast({
        title: `Brand discount applied: ${brandDiscount}%`,
        description: `${product.brand} discount for this customer`,
      });
    }
    
    setOpenProductSearch(false);
    setSearchInput("");
    
    // Auto-scroll to the table after product is added
    setTimeout(() => {
      tableContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);

    options?.afterAdded?.();

    // The line is created when React runs the update (after this function), so the cursor is
    // placed from an effect once it exists — reading touchedItemId here was always too early.
    pendingGridFocusRef.current = gridFocusRequest;
    
    // Toast removed - was interrupting workflow
  };

  // ── Sale Bill → Import Excel (wholesale order sheet: barcode / item + size, qty, rate) ──
  const [showSaleExcelImport, setShowSaleExcelImport] = useState(false);
  const [saleImportReport, setSaleImportReport] = useState<{
    addedLines: number;
    addedQty: number;
    skipped: SaleImportSkip[];
  } | null>(null);

  const handleSaleExcelImport = async (
    mappedRows: Record<string, any>[],
    _onProgress?: unknown,
    meta?: { headerRowIndex: number },
  ) => {
    if (!currentOrganization?.id) return;
    const orgId = currentOrganization.id;
    const { rows, skipped } = readSaleImportRows(mappedRows, meta?.headerRowIndex ?? 0);
    if (rows.length === 0) {
      toast({
        title: "Nothing to add",
        description: skipped.length
          ? `${skipped.length} rows could not be read (no barcode / item name or qty).`
          : "Map the Barcode or Item Name column and the Quantity column.",
        variant: "destructive",
      });
      if (skipped.length) setSaleImportReport({ addedLines: 0, addedQty: 0, skipped });
      return;
    }

    const variantSelect = `
          id, barcode, size, color, stock_qty, sale_price, mrp, pur_price, product_id, active,
          last_purchase_sale_price, last_purchase_mrp, last_purchase_date,
          products!inner(
            id, product_name, brand, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent,
            category, style, color, product_type, organization_id, size_group_id,
            sale_discount_type, sale_discount_value, uom, status, deleted_at
          )
        `;
    const scopedVariants = () =>
      (supabase.from("product_variants").select(variantSelect) as any)
        .eq("organization_id", orgId)
        .is("deleted_at", null)
        .eq("products.organization_id", orgId)
        .eq("products.status", "active")
        .is("products.deleted_at", null);

    let found: any[] = [];
    try {
      // Barcodes: exact, plus the upper-case spelling (text shows in capitals on screen).
      const barcodeKeys = [...new Set(rows.flatMap((r) => (r.barcode ? [r.barcode, r.barcode.toUpperCase()] : [])))];
      if (barcodeKeys.length) {
        found = await fetchInIdBatches<any>(barcodeKeys, (batch) =>
          scopedVariants().in("barcode", batch).order("id"),
        );
      }
      const byBarcodeFirst = groupVariantsByBarcode(found);
      // Item names: only for rows whose barcode is blank or not found.
      const names = [
        ...new Set(
          rows
            .filter((r) => r.itemName && (!r.barcode || !byBarcodeFirst.has(r.barcode.toLowerCase())))
            .map((r) => r.itemName),
        ),
      ];
      for (const group of chunkList(names, 8)) {
        const results = await Promise.all(
          group.map(async (name) => {
            const like = name.replace(/[\\%_]/g, (c) => `\\${c}`);
            const { data, error } = await scopedVariants().ilike("products.product_name", like).limit(500);
            if (error) throw error;
            return data || [];
          }),
        );
        found.push(...results.flat());
      }
    } catch (err) {
      console.error("Sale Excel import: item lookup failed", err);
      toast({ title: "Import failed", description: "Could not read items. Check the internet and try again.", variant: "destructive" });
      return;
    }

    const byBarcode = groupVariantsByBarcode(found);
    const byName = groupVariantsByName(found);
    const report: SaleImportSkip[] = [...skipped];
    const scanPriceSource = resolveSaleScanPriceSource({
      orgSlug: currentOrganization?.slug,
      askPriceOnScan: (settingsData as any)?.sale_settings?.ask_price_on_scan ?? true,
      autoUseLastPurchasePrice: (settingsData as any)?.sale_settings?.auto_use_last_purchase_price,
    });

    const next: LineItem[] = lineItems.map((li) => ({ ...li }));
    const staged = new Map<string, number>();
    for (const li of next) {
      if (li.variantId && li.productId && li.quantity > 0) staged.set(li.variantId, (staged.get(li.variantId) || 0) + li.quantity);
    }
    let addedLines = 0;
    let addedQty = 0;
    let rowSeq = 0;

    for (const row of rows) {
      const label = row.barcode || [row.itemName, row.size, row.color].filter(Boolean).join(" ");
      const match = matchSaleImportRow(row, byBarcode, byName);
      if (match.kind === "missing") {
        report.push({ rowNumber: row.rowNumber, label, reason: match.reason });
        continue;
      }
      const variant: any = match.variant;
      const product: any = variant.products;
      const isService = product.product_type === "service";
      const tracked = isStockTrackedInvoiceProduct(product);
      const onOriginal = !!editingInvoiceId && originalItemsForEdit.some((o) => o.variantId === variant.id);
      if (isVariantLockedForSettlement(variant.id) && !onOriginal) {
        report.push({ rowNumber: row.rowNumber, label, reason: "Locked in an open Stock Settlement" });
        continue;
      }
      let qty = clampQty(row.qty, { uom: product.uom, productType: product.product_type });
      if (!(qty > 0)) {
        report.push({ rowNumber: row.rowNumber, label, reason: "Quantity not valid" });
        continue;
      }
      if (tracked && !allowNegativeStock) {
        const available = (Number(variant.stock_qty) || 0) + editFreedQty(variant.id) - (staged.get(variant.id) || 0);
        if (available <= 0) {
          report.push({ rowNumber: row.rowNumber, label, reason: `No stock (wanted ${row.qty})` });
          continue;
        }
        if (available < qty) {
          const short = Math.round((qty - available) * 1000) / 1000;
          qty = clampQty(available, { uom: product.uom, productType: product.product_type });
          report.push({ rowNumber: row.rowNumber, label, reason: `Short stock: added ${qty} of ${row.qty} (${short} short)` });
        }
      }

      const masterSalePrice = isService
        ? parseFloat(String(variant.sale_price || 0)) || resolveServiceVariantDefaultMrp(variant)
        : parseFloat(String(variant.sale_price || 0)) || 0;
      const masterMrp = isService
        ? resolveServiceVariantDefaultMrp(variant)
        : variant.mrp ? parseFloat(String(variant.mrp)) : masterSalePrice;
      let salePrice = masterSalePrice;
      let mrp = masterMrp;
      if (row.rate != null) {
        salePrice = row.rate;
        mrp = row.mrp ?? (masterMrp > 0 ? masterMrp : row.rate);
      } else {
        if (scanPriceSource === "last_purchase") {
          const lp = pickLastPurchaseScanPrice({
            masterSalePrice,
            masterMrp,
            lastPurchaseSalePrice: variant.last_purchase_sale_price ? parseFloat(variant.last_purchase_sale_price) : null,
            lastPurchaseMrp: variant.last_purchase_mrp ? parseFloat(variant.last_purchase_mrp) : null,
          });
          if (lp) { salePrice = lp.sale_price; mrp = lp.mrp; }
        }
        if (row.mrp != null) mrp = row.mrp;
      }

      recordProductBrand(product?.id, product?.brand);
      const productSaleDiscount = (() => {
        const sdt = product.sale_discount_type;
        const sdv = product.sale_discount_value || 0;
        return sdv > 0 && (!sdt || sdt === "percent") ? sdv : 0;
      })();
      const brandDiscount = getBrandDiscountForProduct(product.brand, buildProductDisplayName(product));
      const autoDisc = brandDiscount > 0 ? brandDiscount : productSaleDiscount;
      const discountPercent = row.discountPercent ?? autoDisc;
      const markdownPercent = resolveMarkdownPercent({
        productMarkdown: productMarkdownMapRef.current.get(product.id),
        brand: product.brand,
        brandMarkdowns: brandMarkdownMapRef.current,
      });

      staged.set(variant.id, (staged.get(variant.id) || 0) + qty);
      addedQty += qty;

      // Same item at the same rate already on the bill: add to that line.
      const existingIndex = isService
        ? -1
        : next.findIndex(
            (li) =>
              li.variantId === variant.id &&
              li.productId !== "" &&
              Math.abs((li.salePrice || 0) - salePrice) < 0.005 &&
              (row.discountPercent == null || Math.abs((li.discountPercent || 0) - row.discountPercent) < 0.005),
          );
      if (existingIndex >= 0) {
        next[existingIndex] = calculateLineTotal({
          ...next[existingIndex],
          quantity: Math.round((next[existingIndex].quantity + qty) * 1000) / 1000,
        });
        continue;
      }
      const base: Omit<LineItem, "id"> = {
        productId: product.id,
        variantId: variant.id,
        productName: buildProductDisplayName(product, saleItemNameOptsRef.current),
        size: variant.size,
        barcode: variant.barcode || "",
        color: variant.color || product.color || "",
        quantity: qty,
        box: "",
        mrp,
        salePrice,
        discountPercent,
        discountAmount: 0,
        ...(markdownPercent > 0 ? { markdownPercent } : {}),
        purchaseGstPercent: product.purchase_gst_percent ?? product.gst_per ?? 0,
        gstPercent: product.sale_gst_percent ?? product.gst_per ?? 0,
        lineTotal: 0,
        hsnCode: product.hsn_code || "",
        uom: product.uom || "NOS",
        productType: product.product_type || undefined,
        brand: product.brand || "",
        autoDiscount: row.discountPercent == null,
        autoDiscountFallback: productSaleDiscount,
      };
      const emptyIndex = next.findIndex((li) => li.productId === "");
      if (emptyIndex >= 0) {
        next[emptyIndex] = calculateLineTotal({ ...base, id: next[emptyIndex].id });
      } else {
        next.push(calculateLineTotal({ ...base, id: `row-imp-${Date.now()}-${rowSeq++}` }));
      }
      addedLines++;
    }

    const apply = () => {
      if (addedQty > 0) {
        hasManuallyAddedNewItemRef.current = true;
        setLineItems(next);
        rebuildStagedQtyByVariantRef(next);
      }
      report.sort((a, b) => a.rowNumber - b.rowNumber);
      if (report.length) {
        setSaleImportReport({ addedLines, addedQty, skipped: report });
      } else {
        toast({
          title: "Items added from Excel",
          description: `${rows.length} rows, ${addedQty.toLocaleString("en-IN")} pcs. Check the bill and save.`,
        });
      }
    };
    if (addedQty > 0) requestPaidInvoiceLineEdit(apply);
    else apply();
  };

  // Load invoice by ID for navigation
  const loadInvoiceById = useCallback(async (saleId: string) => {
    if (!currentOrganization?.id) return;
    isInitializingEditRef.current = true;
    hasManuallyAddedNewItemRef.current = false;
    setIsLoadingNavInvoice(true);
    try {
      const { data: invoiceData, error } = await supabase
        .from('sales')
        .select(`*, sale_items(*)`)
        .eq('id', saleId)
        .single();
      if (error || !invoiceData) throw error || new Error('Invoice not found');

      // Industrial mode debit notes are sales rows too; they open in their own screen.
      if ((invoiceData as { sale_type?: string | null }).sale_type === DEBIT_NOTE_SALE_TYPE) {
        navigate(`/debit-notes?edit=${saleId}`, { replace: true });
        return;
      }

      // Customer and product lookups are independent: run them together.
      const productIds = [...new Set((invoiceData.sale_items || []).map((it: any) => it.product_id).filter(Boolean))];
      const [customerRes, productsRes] = await Promise.all([
        invoiceData.customer_id && currentOrganization?.id
          ? fetchCustomerInvoiceDetails(currentOrganization.id, invoiceData.customer_id)
          : Promise.resolve(null),
        // Product UOM + brand for MTR multiplier and brand-wise discounts on edit
        productIds.length > 0
          ? supabase
              .from('products')
              .select('id, uom, brand')
              .in('id', productIds as string[])
          : Promise.resolve({ data: null }),
      ]);
      const customerMeta = customerRes;

      const productUomMap = new Map<string, string>();
      const productBrandMap = new Map<string, string>();
      const productsData = productsRes.data as any[] | null;
      if (productsData) {
        productsData.forEach((p: any) => {
          productUomMap.set(p.id, p.uom || 'NOS');
          if (p.brand) productBrandMap.set(p.id, p.brand);
        });
      }

      setEditingInvoiceId(invoiceData.id);
      setInvoiceDate(new Date(invoiceData.sale_date));
      setDueDate(invoiceData.due_date ? new Date(invoiceData.due_date) : new Date());
      setSelectedCustomerId(invoiceData.customer_id || "");
      if (invoiceData.customer_id) {
        setSelectedCustomer({
          id: invoiceData.customer_id,
          customer_name: customerMeta?.customer_name || invoiceData.customer_name,
          phone: customerMeta?.phone || invoiceData.customer_phone,
          email: customerMeta?.email || invoiceData.customer_email,
          address: customerMeta?.address || invoiceData.customer_address,
          gst_number: customerMeta?.gst_number || (invoiceData as any).customer_gst_number || null,
          transport_details: customerMeta?.transport_details || (invoiceData as any).customer_transport_details || "",
        });
      } else {
        setSelectedCustomer(null);
        setSelectedCustomerId("");
      }
      setPaymentTerm(invoiceData.payment_term || "");
      b2bLoadedForEditRef.current = Object.prototype.hasOwnProperty.call(invoiceData, "b2b_details");
      setB2bForm(saleB2BToForm((invoiceData as { b2b_details?: unknown }).b2b_details));
      loadedB2bRawRef.current = (invoiceData as { b2b_details?: unknown }).b2b_details ?? null;
      setPackedBy(packedByOf(loadedB2bRawRef.current));
      setTermsConditions(invoiceData.terms_conditions || "");
      setNotes(invoiceData.notes || "");
      setShippingAddress(invoiceData.shipping_address || "");
      setShippingInstructions(invoiceData.shipping_instructions || "");
      setSalesman(invoiceData.salesman || "");
      capturePaidInvoiceGuard(invoiceData);
      applyFlatDiscountFromInvoice(
        invoiceData,
        invoiceData.sale_items || [],
        setFlatDiscountPercent,
        setFlatDiscountRupees,
      );
      setOtherCharges(invoiceData.other_charges || 0);
      setRoundOff(invoiceData.round_off || 0);
      setTaxType(
        (invoiceData as { tax_type?: string }).tax_type === "exclusive" ? "exclusive" : "inclusive",
      );

      if (invoiceData.sale_items && invoiceData.sale_items.length > 0) {
        const transformedItems: any[] = invoiceData.sale_items.map((item: any) => ({
          id: item.id || crypto.randomUUID(),
          productId: item.product_id,
          variantId: item.variant_id,
          productName: item.product_name || 'Unknown Product',
          size: item.size || '',
          barcode: item.barcode || '',
          color: item.color || '',
          quantity: item.quantity || 0,
          box: '',
          mrp: item.mrp || 0,
          salePrice: item.unit_price || 0,
          // The saved discount % is the whole line discount; split the markdown back out.
          ...splitMarkdownFromSavedLine(
            hydrateSaleItemDiscountFields(item),
            (item as { markdown_percent?: number | null }).markdown_percent,
            (Number(item.unit_price) || 0) * (Number(item.quantity) || 0),
          ),
          gstPercent: item.gst_percent || 0,
          lineTotal: item.line_total || 0,
          hsnCode: item.hsn_code || '',
          uom: item.uom || productUomMap.get(item.product_id) || 'NOS',
          brand: productBrandMap.get(item.product_id) || '',
        }));

        const missingNames = transformedItems.filter((i) => !i.productName || i.productName === 'Unknown Product');
        if (missingNames.length > 0) {
          const variantIds = [...new Set(missingNames.map((i) => i.variantId).filter(Boolean))] as string[];
          if (variantIds.length > 0) {
            const { data: variants } = await supabase
              .from('product_variants')
              .select('id, product_id, size, color, barcode, products(product_name)')
              .in('id', variantIds);
            const varMap = new Map((variants || []).map((v: any) => [v.id, v]));
            transformedItems.forEach((item) => {
              const v: any = varMap.get(item.variantId);
              if (!v) return;
              const productNameFromVariant = (v.products as any)?.product_name || 'Unknown Product';
              item.productName = item.productName && item.productName !== 'Unknown Product' ? item.productName : productNameFromVariant;
              item.color = item.color || v.color || '';
              item.barcode = item.barcode || v.barcode || '';
              item.size = item.size || v.size || '';
            });
          }
        }

        const normalizedItems = transformedItems.map((loaded: any) => {
          // A saved markdown line comes back as Markdown % + extra Disc %. The bill totals add
          // each line's markdown and discount in rupees, so work those out here as well:
          // without them an edited bill saved its header with the markdown left out
          // (line ₹1,282.50, bill total ₹1,711) unless the line was touched first.
          let base = loaded;
          if ((loaded.markdownPercent || 0) > 0) {
            const md = markdownLineAmounts({
              base: loaded.salePrice * getMtrMultiplier(loaded),
              markdownPercent: loaded.markdownPercent,
              discountPercent: loaded.discountPercent,
              discountAmount: loaded.discountAmount,
            });
            base = { ...loaded, markdownAmount: md.markdownAmount, discountAmount: md.extraDiscountAmount };
          }
          const storedLt = Number(base.lineTotal);
          if (storedLt > 0.005) {
            return base;
          }
          const mult = getMtrMultiplier(base);
          const subTotal = base.salePrice * mult;
          const discAmt = (subTotal * (base.discountPercent || 0)) / 100;
          return {
            ...base,
            lineTotal: subTotal - discAmt,
          };
        });
        setLineItems(normalizedItems);
        rebuildStagedQtyByVariantRef(normalizedItems);
        setOriginalItemsForEdit(invoiceData.sale_items.map((item: any) => ({
          variantId: item.variant_id,
          quantity: item.quantity,
        })));
      }

      // Populate savedInvoiceData so Print button works immediately
      const filledItems = (invoiceData.sale_items || []).map((item: any) => ({
        productId: item.product_id,
        variantId: item.variant_id,
        productName: item.product_name,
        size: item.size,
        barcode: item.barcode || '',
        color: item.color || '',
        quantity: item.quantity,
        mrp: item.mrp,
        salePrice: item.unit_price,
        discountPercent: item.discount_percent,
        discountAmount: 0,
        gstPercent: item.gst_percent,
        lineTotal: item.line_total,
        hsnCode: item.hsn_code || '',
        uom: productUomMap.get(item.product_id) || 'NOS',
      }));
      setSavedInvoiceData({
        invoiceNumber: invoiceData.sale_number,
        sale_number: invoiceData.sale_number,
        paymentMethod: invoiceData.payment_method || null,
        filledItems,
        netAmount: invoiceData.net_amount,
        grossAmount: invoiceData.gross_amount,
        totalDiscount: invoiceData.discount_amount + (invoiceData.flat_discount_amount || 0),
        notes: invoiceData.notes || "",
        otherCharges: Number(invoiceData.other_charges || 0),
        shippingAddress: invoiceData.shipping_address || "",
        b2bDetails: ((invoiceData as { b2b_details?: unknown }).b2b_details ?? null) as SaleB2BDetails | null,
        customer: {
          id: invoiceData.customer_id,
          customer_name: customerMeta?.customer_name || invoiceData.customer_name,
          phone: customerMeta?.phone || invoiceData.customer_phone,
          email: customerMeta?.email || invoiceData.customer_email,
          address: customerMeta?.address || invoiceData.customer_address,
          gst_number: customerMeta?.gst_number || (invoiceData as any).customer_gst_number || null,
          transport_details: customerMeta?.transport_details || (invoiceData as any).customer_transport_details || "",
        },
        pointsBalance: invoiceData.customer_id ? Number(customerMeta?.points_balance ?? 0) : undefined,
        // The bill's own GST type and round off: the form's may differ (new bill / reset).
        taxType: (invoiceData as { tax_type?: string }).tax_type === "exclusive" ? "exclusive" : "inclusive",
        roundOff: Number((invoiceData as { round_off?: number }).round_off || 0),
      });
    } catch (err: any) {
      console.error('Failed to load invoice:', err);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to load invoice' });
    } finally {
      isInitializingEditRef.current = false;
      setSlabRecheckTick((t) => t + 1);
      setIsLoadingNavInvoice(false);
    }
  }, [currentOrganization?.id, toast, rebuildStagedQtyByVariantRef, capturePaidInvoiceGuard]);

  const handleLastInvoice = useCallback(() => {
    reportIfFails(
      (async () => {
        const ids = await ensureInvoiceIds();
        if (ids.length === 0) return;
        setNavInvoiceIndex(0);
        await loadInvoiceById(ids[0].id);
      })(),
      "open the invoice",
    );
  }, [ensureInvoiceIds, loadInvoiceById]);

  const handlePreviousInvoice = useCallback(() => {
    if (!allInvoiceIds || navInvoiceIndex === null) return;
    const newIndex = Math.min(navInvoiceIndex + 1, allInvoiceIds.length - 1);
    setNavInvoiceIndex(newIndex);
    reportIfFails(loadInvoiceById(allInvoiceIds[newIndex].id), "open the invoice");
  }, [allInvoiceIds, navInvoiceIndex, loadInvoiceById]);

  const handleNextInvoice = useCallback(() => {
    if (!allInvoiceIds || navInvoiceIndex === null) return;
    const newIndex = Math.max(navInvoiceIndex - 1, 0);
    setNavInvoiceIndex(newIndex);
    reportIfFails(loadInvoiceById(allInvoiceIds[newIndex].id), "open the invoice");
  }, [allInvoiceIds, navInvoiceIndex, loadInvoiceById]);


  const getMtrMultiplier = (item: { uom?: string; size?: string; quantity: number }): number => {
    if ((item.uom || '').toUpperCase() === 'MTR') {
      const meters = parseFloat(item.size || '');
      if (!isNaN(meters) && meters > 0) return meters;
    }
    return item.quantity;
  };

  const calculateLineTotal = (item: LineItem): LineItem => {
    const mult = getMtrMultiplier(item);
    const baseAmount = item.salePrice * mult;
    let discountAmount: number;
    let markdownAmount = 0;
    let amountAfterDiscount: number;
    if ((item.markdownPercent || 0) > 0) {
      // Markdown first, then the extra Disc % / Disc ₹ on the price after markdown.
      const md = markdownLineAmounts({
        base: baseAmount,
        markdownPercent: item.markdownPercent || 0,
        discountPercent: item.discountPercent,
        discountAmount: item.discountAmount,
      });
      markdownAmount = md.markdownAmount;
      discountAmount = md.extraDiscountAmount;
      amountAfterDiscount = md.afterDiscount;
    } else {
      discountAmount = item.discountPercent > 0
        ? Math.round((baseAmount * item.discountPercent) / 100 * 100) / 100
        : Math.round(item.discountAmount * 100) / 100;
      amountAfterDiscount = Math.round((baseAmount - discountAmount) * 100) / 100;
    }
    const effectiveUnitPrice = mult > 0 ? amountAfterDiscount / mult : amountAfterDiscount;
    const purchaseGst = item.purchaseGstPercent ?? item.gstPercent;
    // Slab is judged on the per-piece price after line discount and the bill
    // (flat / customer master) discount, in the threshold's incl. GST basis.
    const slabPrice = getGarmentSlabPrice(
      effectiveUnitPrice,
      { billDiscountRatio: billDiscountRatioRef.current, priceIncludesGst: taxType === "inclusive" },
      garmentGstSettings,
    );
    const gstPercent = resolveGarmentGstForLine(
      slabPrice,
      purchaseGst,
      item.gstPercent,
      garmentGstSettings,
    );

    let lineTotal: number;
    if (taxType === "inclusive") {
      lineTotal = amountAfterDiscount;
    } else {
      const gstAmount = Math.round((amountAfterDiscount * gstPercent) / 100 * 100) / 100;
      lineTotal = Math.round((amountAfterDiscount + gstAmount) * 100) / 100;
    }

    return {
      ...item,
      discountAmount,
      markdownAmount,
      gstPercent,
      lineTotal,
    };
  };

  /**
   * sale_items discount fields: discount_percent is the whole line discount (markdown included,
   * so reports and prints stay right); markdown_percent only on lines that have a markdown.
   */
  const persistedLineDiscount = (item: LineItem): { discount_percent: number; markdown_percent?: number } => {
    const base = item.salePrice * getMtrMultiplier(item);
    const md = item.markdownPercent || 0;
    if (md > 0) {
      return {
        discount_percent: combinedDiscountPercent({
          base,
          markdownPercent: md,
          discountPercent: item.discountPercent,
          discountAmount: item.discountAmount,
        }),
        markdown_percent: md,
      };
    }
    return { discount_percent: saleItemDiscountPercentForPersist(base, item.discountPercent, item.discountAmount) };
  };

  const updateMarkdownPercent = (id: string, markdownPercent: number) => {
    setLineItems((prev) =>
      prev.map((item) =>
        item.id === id ? calculateLineTotal({ ...item, markdownPercent: clampMarkdownPercent(markdownPercent) }) : item,
      ),
    );
  };

  // A qty typed in a line's box whose stock check is still running (the box shows it only after).
  const typedQtyPendingRef = useRef<Map<string, number>>(new Map());
  const updateQuantity = async (id: string, quantity: number) => {
    try {
      await applyQuantity(id, quantity);
    } finally {
      if (typedQtyPendingRef.current.get(id) === quantity) typedQtyPendingRef.current.delete(id);
    }
  };
  const applyQuantity = async (id: string, quantity: number) => {
    const item = lineItems.find(i => i.id === id);
    const isDecimal = allowsDecimalQty(item);
    if (isDecimal ? quantity <= 0 : quantity < 1) return;
    
    // Find the item being updated
    if (!item || !item.variantId) return;
    
    // In edit mode, calculate freed stock from original invoice for this variant
    const freedQty = editFreedQty(item.variantId);
    
    // Real-time stock validation with freed quantity
    const stockCheck = await checkStock(item.variantId, quantity, freedQty);
    
    if (!stockCheck.isAvailable) {
      playErrorBeep();
      openStockIssueDialog(
        buildInsufficientStockIssue(
          stockCheck.productName,
          stockCheck.size,
          quantity,
          stockCheck.availableStock,
        ),
      );
      return;
    }
    
    requestPaidInvoiceLineEdit(() => {
      const updatedItems = lineItems.map(item =>
        item.id === id ? calculateLineTotal({ ...item, quantity }) : item
      );
      setLineItems(updatedItems);
      syncStagedQtyForVariant(item.variantId, updatedItems);
    });
  };

  // Qty field edit: allow the box to be cleared/retyped (e.g. remove "1", type "2").
  // Empty is kept transiently (shown blank) without snapping back to 1; a real
  // number runs the normal stock-validated updateQuantity.
  const handleQtyInputChange = (id: string, raw: string) => {
    const item = lineItems.find(i => i.id === id);
    if (!item) return;
    if (raw.trim() === "") {
      typedQtyPendingRef.current.delete(id);
      // Transient empty — set to 0 so the input shows blank (value = quantity || "").
      setLineItems(prev => prev.map(li => li.id === id ? calculateLineTotal({ ...li, quantity: 0 }) : li));
      return;
    }
    const parsed = parseQtyValue(raw, item);
    if (parsed == null) return;
    if (parsed > 0) typedQtyPendingRef.current.set(id, parsed);
    void updateQuantity(id, parsed);
  };

  // On blur, if the field was left empty/invalid, restore the minimum quantity.
  const handleQtyInputBlur = (id: string) => {
    const item = lineItems.find(i => i.id === id);
    if (!item) return;
    const min = minQtyForUom(item);
    // A typed qty still being checked sets the line itself (Enter right after typing on a line
    // that started at Default qty 0 must not put 1 over it).
    if (typedQtyPendingRef.current.has(id)) return;
    if (!item.quantity || item.quantity < min) {
      void updateQuantity(id, min);
    }
  };

  // Qty window: services (price asked) or regular goods (Settings → Sale "Ask quantity…").
  const quickQtyIsGoods = quickServiceProductForAdd?.goods === true;
  const quickQtyGoodsDefaultPrice = quickQtyIsGoods
    ? parseFloat(String(quickServiceProductForAdd?.variant?.sale_price || 0)) ||
      parseFloat(String(quickServiceProductForAdd?.variant?.mrp || 0)) ||
      0
    : 0;
  const quickQtyDialogValues = {
    defaultQuantity: quickQtyIsGoods ? 1 : serviceDefaultQty,
    // "Ask size in the Qty window" covers service products too (Rajhans, Dec 2026: HALF PANT
    // service had no Size box).
    showSizeField: isSaleGoodsAskSizeEnabled(
      (settingsData as { sale_settings?: Parameters<typeof isSaleGoodsAskSizeEnabled>[0] } | null | undefined)?.sale_settings,
    ),
    defaultSize: quickQtyIsGoods
      ? String(quickServiceProductForAdd?.variant?.size || "")
      : serviceQtyDialogDefaultSize(quickServiceProductForAdd?.variant?.size),
    // Goods sold by KG / LTR / MTR take decimals too (0.250 kg; supermarket go-live, Nov 2026).
    allowDecimalQty: !quickQtyIsGoods || isDecimalUOM(quickServiceProductForAdd?.product?.uom),
    defaultMrp: quickServiceProductForAdd?.variant
      ? quickQtyIsGoods
        ? quickQtyGoodsDefaultPrice
        : resolveServiceVariantDefaultMrp(quickServiceProductForAdd.variant)
      : undefined,
  };
  const handleQuickQtyDialogAdd = ({
    quantity,
    mrp,
    description,
    size,
  }: {
    quantity: number;
    mrp: number;
    description?: string;
    size?: string;
  }) => {
    const pending = quickServiceProductForAdd;
    if (!pending) return;
    setShowQuickServiceDialog(false);
    setQuickServiceProductForAdd(null);
    setQuickServiceCode("");
    if (pending.goods) {
      const masterMrp = parseFloat(String(pending.variant?.mrp || 0)) || 0;
      void addProductToInvoice(
        pending.product,
        pending.variant,
        saleGoodsQtyDialogOverride(mrp, quickQtyGoodsDefaultPrice, masterMrp),
        { skipSizeGrid: true, quantity, description, size, skipQtyDialog: true },
      );
    } else {
      void addProductToInvoice(
        pending.product,
        pending.variant,
        { sale_price: mrp, mrp },
        { skipSizeGrid: true, quantity, description, size },
      );
    }
    setTimeout(() => barcodeInputRef.current?.focus(), 100);
  };

  /** HSN on this bill's line only (saved to the sale line; the product master is unchanged). */
  const updateHsnCode = (id: string, hsnCode: string) => {
    const clean = String(hsnCode ?? "").replace(/\D/g, "").slice(0, 8);
    setLineItems((prev) => prev.map((item) => (item.id === id ? { ...item, hsnCode: clean } : item)));
  };

  const updateBox = (id: string, box: string) => {
    setLineItems(prev => prev.map(item =>
      item.id === id ? { ...item, box } : item
    ));
  };

  const updateDiscountPercent = (id: string, discountPercent: number) => {
    setLineItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? calculateLineTotal({ ...item, discountPercent, discountAmount: 0, autoDiscount: false })
          : item,
      ),
    );
  };

  const updateDiscountAmount = (id: string, discountAmount: number) => {
    setLineItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? calculateLineTotal({ ...item, discountAmount, discountPercent: 0, autoDiscount: false })
          : item,
      ),
    );
  };

  /** Master Disc % is flat-only when no brand rows — never blocks brand line rates. */
  const customerHasMasterFlatDiscount =
    !!selectedCustomer?.discount_percent &&
    selectedCustomer.discount_percent > 0 &&
    !hasBrandDiscounts;

  const getCurrentBrandDiscountForLineItem = useCallback(
    (item: LineItem): number => {
      if (!item.productId) return 0;
      const brand = item.brand || productBrandById.get(item.productId);
      return getBrandDiscountForProduct(brand, item.productName);
    },
    [getBrandDiscountForProduct, productBrandById],
  );

  const lineItemsWithStaleBrandDiscount = useMemo(() => {
    if (!editingInvoiceId || !hasBrandDiscounts) return 0;
    return lineItems.filter((item) => {
      if (!item.productId) return false;
      const current = getCurrentBrandDiscountForLineItem(item);
      return Math.abs((item.discountPercent || 0) - current) > 0.009;
    }).length;
  }, [
    editingInvoiceId,
    hasBrandDiscounts,
    lineItems,
    getCurrentBrandDiscountForLineItem,
  ]);

  const handleRefreshDiscountsToCurrentRates = useCallback(() => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (!item.productId) return item;
        const newDiscount = getCurrentBrandDiscountForLineItem(item);
        if (Math.abs((item.discountPercent || 0) - newDiscount) <= 0.009) return item;
        return calculateLineTotal({ ...item, discountPercent: newDiscount, discountAmount: 0 });
      }),
    );
    setShowRefreshDiscountsDialog(false);
    toast({
      title: "Discounts refreshed",
      description: "Review the lines and click Save Invoice to persist changes.",
    });
  }, [getCurrentBrandDiscountForLineItem, toast]);

  const updateGSTPercent = (id: string, gstPercent: number) => {
    setLineItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? calculateLineTotal({
              ...item,
              gstPercent,
              // Keep purchase base aligned so garment-rule restore uses the user's pick.
              purchaseGstPercent: gstPercent,
            })
          : item,
      ),
    );
  };

  const updateMRP = (id: string, mrp: number) => {
    const updatedItems = lineItems.map(item => 
      item.id === id ? calculateLineTotal({ ...item, mrp }) : item
    );
    setLineItems(updatedItems);
  };

  const updateSalePrice = (id: string, salePrice: number) => {
    setLineItems((prev) =>
      prev.map((item) =>
        item.id === id ? calculateLineTotal({ ...item, salePrice }) : item,
      ),
    );
  };

  const removeItem = (id: string) => {
    requestPaidInvoiceLineEdit(() => {
      // Clear the row instead of removing it
      const updatedItems = lineItems.map(item =>
        item.id === id ? blankSaleLine(item) : item
      );
      setLineItems(updatedItems);
      rebuildStagedQtyByVariantRef(updatedItems);
    });
  };

  /** Size wise view: remove all the lines of a row (its sizes) in one change. */
  const removeItems = (ids: string[]) => {
    const gone = new Set(ids);
    requestPaidInvoiceLineEdit(() => {
      const updatedItems = lineItems.map((item) => (gone.has(item.id) ? blankSaleLine(item) : item));
      setLineItems(updatedItems);
      rebuildStagedQtyByVariantRef(updatedItems);
    });
  };

  /** A line emptied in place (the row stays, as when the user removes it). */
  function blankSaleLine(item: LineItem): LineItem {
    return {
      ...item,
      productId: '',
      variantId: '',
      productName: '',
      size: '',
      barcode: '',
      color: '',
      quantity: 0,
      mrp: 0,
      salePrice: 0,
      discountPercent: 0,
      discountAmount: 0,
      gstPercent: 0,
      lineTotal: 0,
      hsnCode: '',
    };
  }

  const filledLineItems = useMemo(
    () => lineItems.filter((item) => item.productId !== ""),
    [lineItems],
  );
  // Newest on top (as always), or in the order added (Columns button → "At the bottom").
  const displayLineItems = useMemo(
    () => orderSaleBillLines(filledLineItems, saleViewPrefs.newestFirst),
    [filledLineItems, saleViewPrefs.newestFirst],
  );
  // Purchase cost of each barcode on the bill: for the "at or below purchase rate" warning (all
  // users) and the Margin column (Columns → Margin, users who may see cost).
  // The warning is on only with Settings → Sale "Warn when sale rate is at or below purchase rate".
  const belowCostWarnOn =
    (settingsData as { sale_settings?: { sale_warn_below_purchase_rate?: boolean } } | null)?.sale_settings
      ?.sale_warn_below_purchase_rate === true;
  const needLineCosts = belowCostWarnOn || !!showCol.margin;
  const lineCostVariantIds = useMemo(
    () => (needLineCosts ? filledLineItems.map((l) => l.variantId) : []),
    [needLineCosts, filledLineItems],
  );
  const { costs: saleLineCosts, loading: saleLineCostsLoading } = useSaleLinesCost(
    needLineCosts ? (currentOrganization?.id ?? null) : null,
    lineCostVariantIds,
  );
  // Lines selling at or below the purchase rate (per piece, without GST, after line discount).
  const belowCostByLineId = useMemo(() => {
    const out = new Map<string, SaleLineBelowCost>();
    if (!belowCostWarnOn) return out;
    for (const l of filledLineItems) {
      const b = saleLineBelowCost({
        salePrice: l.salePrice,
        units: getMtrMultiplier(l),
        markdownAmount: l.markdownAmount,
        discountAmount: l.discountAmount,
        gstPercent: l.gstPercent,
        priceIncludesGst: taxType === "inclusive",
        cost: saleLineCosts[l.variantId],
      });
      if (b) out.set(l.id, b);
    }
    return out;
  }, [belowCostWarnOn, filledLineItems, saleLineCosts, taxType]);
  // Message once per line and rate: a new line, or a price / discount changed to at or below cost.
  const belowCostWarnedRef = useRef<Set<string>>(new Set());
  // Waits until typing stops, so typing "450" gives one message, not one per digit.
  useEffect(() => {
    const timer = window.setTimeout(() => {
    const fresh: { name: string; b: SaleLineBelowCost }[] = [];
    const now = new Set<string>();
    for (const l of filledLineItems) {
      const b = belowCostByLineId.get(l.id);
      if (!b) continue;
      const key = `${l.id}|${l.variantId}|${b.saleRate}`;
      now.add(key);
      if (!belowCostWarnedRef.current.has(key)) fresh.push({ name: [l.productName, l.size].filter(Boolean).join(" - "), b });
    }
    belowCostWarnedRef.current = now;
    if (!fresh.length) return;
    const showRates = !!saleLineCostOrgId;
    const first = fresh[0];
    toast({
      variant: "destructive",
      title: fresh.length === 1 ? "Sale rate at or below purchase rate" : `${fresh.length} items at or below purchase rate`,
      description:
        fresh.length === 1
          ? showRates
            ? `${first.name}: sale rate ₹${first.b.saleRate.toFixed(2)} (after discount, without GST), purchase rate ₹${first.b.purchaseRate.toFixed(2)}.`
            : `${first.name}: please check the rate.`
          : `${fresh.slice(0, 3).map((f) => f.name).join(", ")}${fresh.length > 3 ? " and more" : ""}. Please check the rates (shown in red).`,
    });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [filledLineItems, belowCostByLineId, saleLineCostOrgId, toast]);
  const marginByLineId = useMemo(() => {
    const out = new Map<string, SaleLineMargin | null>();
    if (!showCol.margin) return out;
    for (const l of filledLineItems) {
      out.set(
        l.id,
        saleLineMargin({
          lineTotal: l.lineTotal,
          units: getMtrMultiplier(l),
          cost: saleLineCosts[l.variantId],
          purchaseGstPercent: l.purchaseGstPercent ?? l.gstPercent,
        }),
      );
    }
    return out;
  }, [showCol.margin, filledLineItems, saleLineCosts]);
  const marginTotal = useMemo(() => {
    let amount = 0;
    let sale = 0;
    let known = 0;
    for (const l of filledLineItems) {
      const m = marginByLineId.get(l.id);
      if (!m) continue;
      amount += m.amount;
      sale += l.lineTotal;
      known++;
    }
    return { amount: Math.round(amount * 100) / 100, percent: sale > 0.005 ? Math.round((amount / sale) * 1000) / 10 : null, known };
  }, [filledLineItems, marginByLineId]);
  // MRP margin column: MRP × qty less the line total.
  const mrpMarginByLineId = useMemo(() => {
    const out = new Map<string, SaleLineMrpMargin | null>();
    if (!showCol.mrp_margin) return out;
    for (const l of filledLineItems) {
      out.set(l.id, saleLineMrpMargin({ mrp: l.mrp, units: getMtrMultiplier(l), lineTotal: l.lineTotal }));
    }
    return out;
  }, [showCol.mrp_margin, filledLineItems]);
  const mrpMarginTotal = useMemo(() => {
    let amount = 0;
    let mrpValue = 0;
    let known = 0;
    for (const l of filledLineItems) {
      const m = mrpMarginByLineId.get(l.id);
      if (!m) continue;
      amount += m.amount;
      mrpValue += l.mrp * getMtrMultiplier(l);
      known++;
    }
    return { amount: Math.round(amount * 100) / 100, percent: mrpValue > 0.005 ? Math.round((amount / mrpValue) * 1000) / 10 : null, known };
  }, [filledLineItems, mrpMarginByLineId]);
  // New products at the bottom: a product just added (scan / search) is scrolled into view.
  // A bill opened for editing (many lines at once) stays at the top.
  const prevFilledCountRef = useRef(filledLineItems.length);
  useEffect(() => {
    const prev = prevFilledCountRef.current;
    prevFilledCountRef.current = filledLineItems.length;
    if (saleViewPrefs.newestFirst || prev === 0 || filledLineItems.length !== prev + 1) return;
    const box = tableContainerRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [filledLineItems.length, saleViewPrefs.newestFirst]);

  const revertQtyForGrid = useCallback((id: string, previousQty: number) => {
    setLineItems((prev) =>
      prev.map((li) =>
        li.id === id ? calculateLineTotal({ ...li, quantity: previousQty }) : li,
      ),
    );
  }, []);

  const revertNumericForGrid = useCallback(
    (id: string, colKey: SaleLineGridColKey, previousValue: string | number) => {
      setLineItems((prev) =>
        prev.map((li) => {
          if (li.id !== id) return li;
          if (colKey === "box") return { ...li, box: String(previousValue) };
          if (colKey === "hsn") return { ...li, hsnCode: String(previousValue ?? "") };
          if (colKey === "mrp") return calculateLineTotal({ ...li, mrp: Number(previousValue) || 0 });
          if (colKey === "price") return calculateLineTotal({ ...li, salePrice: Number(previousValue) || 0 });
          if (colKey === "disc_percent") {
            return calculateLineTotal({ ...li, discountPercent: Number(previousValue) || 0, discountAmount: 0, autoDiscount: false });
          }
          if (colKey === "disc_amount") {
            return calculateLineTotal({ ...li, discountAmount: Number(previousValue) || 0, discountPercent: 0, autoDiscount: false });
          }
          return li;
        }),
      );
    },
    [],
  );

  const getDisplayItemIdForRow = useCallback(
    (rowIndex: number) => displayLineItems[rowIndex]?.id,
    [displayLineItems],
  );

  // Live stock of the bill's barcodes, shown under each line's barcode (screen only, not printed).
  // Reads only the barcodes on this bill, again every 20 s while the window is in front.
  const liveStockVariantKey = useMemo(
    () =>
      [...new Set(lineItems.map((l) => l.variantId).filter((id): id is string => Boolean(id)))]
        .sort()
        .join(","),
    [lineItems],
  );
  const { data: liveStockById } = useQuery({
    queryKey: ["sale-invoice-live-stock", currentOrganization?.id, liveStockVariantKey],
    enabled: Boolean(currentOrganization?.id && liveStockVariantKey),
    staleTime: 10_000,
    refetchInterval: LIVE_STOCK_REFRESH_MS,
    refetchOnWindowFocus: true,
    placeholderData: (prev) => prev,
    queryFn: () => fetchVariantStock(supabase, currentOrganization!.id, liveStockVariantKey.split(",")),
  });
  const billQtyByVariant = useMemo(() => qtyByVariant(lineItems), [lineItems]);
  const liveStockFor = (item: LineItem) =>
    saleLineLiveStock({
      productType: item.productType,
      variantId: item.variantId,
      stockNow: item.variantId ? liveStockById?.[item.variantId] : undefined,
      freedByEdit: editFreedQty(item.variantId),
      onBill: item.variantId ? billQtyByVariant.get(item.variantId) ?? 0 : 0,
      // Saved bill open: only what is left (its pieces already left the stock).
      savedBill: Boolean(editingInvoiceId),
    });

  // Older stock of the same item (Settings → Sale, on by default): after a barcode is added, a
  // small icon on the line when the same product / size / colour has barcodes bought earlier with
  // stock (shop or godown). Read for the bill's products only; again when stock changes.
  const olderStockOn =
    linesView === "barcode" && isOlderStockHintOn((settingsData as { sale_settings?: unknown } | null)?.sale_settings);
  const godownsOn = useGodownsEnabled();
  const olderStockProductKey = useMemo(
    () =>
      [...new Set(lineItems.filter((l) => l.productId && l.variantId && l.productType !== "service").map((l) => l.productId))]
        .sort()
        .join(","),
    [lineItems],
  );
  const { data: olderStockData } = useQuery({
    queryKey: ["sale-older-stock", currentOrganization?.id, olderStockProductKey, godownsOn],
    enabled: Boolean(olderStockOn && currentOrganization?.id && olderStockProductKey),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
    queryFn: () => fetchOlderStockData(supabase, currentOrganization!.id, olderStockProductKey.split(","), godownsOn),
  });
  // Same array per line while its options do not change, so line rows are not redrawn.
  const olderStockCacheRef = useRef<Map<string, { key: string; options: OlderStockOption[] }>>(new Map());
  const olderStockByLine = useMemo(() => {
    const out = new Map<string, OlderStockOption[]>();
    if (!olderStockOn || !olderStockData) return out;
    const today = istCalendarYmd();
    const bought = boughtOnByVariant(olderStockData.batches);
    const onBill = (variantId: string) => (billQtyByVariant.get(variantId) ?? 0) - editFreedQty(variantId);
    const cache = olderStockCacheRef.current;
    for (const line of lineItems) {
      if (!line.productId || !line.variantId) continue;
      const options = olderStockForLine(line, olderStockData, today, onBill, bought);
      if (options.length === 0) continue;
      const key = options.map((o) => `${o.variantId}:${o.stockLeft}:${o.shopQty}:${o.places.map((p) => p.qty).join("/")}`).join("|");
      const prev = cache.get(line.id);
      if (prev && prev.key === key) out.set(line.id, prev.options);
      else {
        cache.set(line.id, { key, options });
        out.set(line.id, options);
      }
    }
    return out;
    // editFreedQty reads refs of the bill being edited; lineItems / billQtyByVariant cover changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [olderStockOn, olderStockData, lineItems, billQtyByVariant]);

  /** Older stock icon → "Use this": bill `qty` of the line from the older barcode instead. */
  const switchToOlderStock = async (lineId: string, variantId: string, qty: number) => {
    const line = lineItems.find((l) => l.id === lineId);
    if (!line || !currentOrganization?.id || !(qty > 0)) return;
    const { data, error } = await supabase
      .from("product_variants")
      .select(`
        id, barcode, size, color, stock_qty, sale_price, mrp, pur_price, product_id, active,
        last_purchase_sale_price, last_purchase_mrp, last_purchase_date,
        products!inner(
          id, product_name, brand, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent,
          category, style, color, product_type, organization_id, size_group_id,
          sale_discount_type, sale_discount_value, uom, status, deleted_at
        )
      `)
      .eq("id", variantId)
      .eq("organization_id", currentOrganization.id)
      .maybeSingle();
    const row = data as { products?: unknown } | null;
    if (error || !row?.products) {
      toast({ variant: "destructive", title: "Could not open that barcode", description: error?.message ?? "Try scanning it instead." });
      return;
    }
    await addProductToInvoice(row.products, row, undefined, {
      skipSizeGrid: true,
      skipQtyDialog: true,
      quantity: qty,
      // Only once the older barcode is on the bill: take the same qty off this line.
      afterAdded: () => {
        setLineItems((prev) => {
          const next = prev.map((it) => {
            if (it.id !== lineId) return it;
            const left = Math.round((it.quantity - qty) * 1000) / 1000;
            return left > 0 ? calculateLineTotal({ ...it, quantity: left }) : blankSaleLine(it);
          });
          rebuildStagedQtyByVariantRef(next);
          return next;
        });
      },
    });
  };

  const lineGrid = useSalesInvoiceLineGridKeyboard({
    showCol,
    colOrder: saleCols.order,
    displayRowCount: displayLineItems.length,
    getItemIdForRow: getDisplayItemIdForRow,
    scrollContainerRef: tableContainerRef,
    onRemoveRow: removeItem,
    onCommitQty: handleQtyInputBlur,
    onRevertQty: revertQtyForGrid,
    onRevertNumeric: revertNumericForGrid,
    onEditSeed: (itemId, colKey, seed) => {
      if (colKey === "qty") handleQtyInputChange(itemId, seed);
      else if (colKey === "price") updateSalePrice(itemId, parseFloat(seed) || 0);
      else if (colKey === "mrp") updateMRP(itemId, parseFloat(seed) || 0);
      else if (colKey === "disc_percent") updateDiscountPercent(itemId, parseFloat(seed) || 0);
      else if (colKey === "disc_amount") updateDiscountAmount(itemId, parseFloat(seed) || 0);
      else if (colKey === "box") updateBox(itemId, seed);
      else if (colKey === "hsn") updateHsnCode(itemId, seed);
    },
    getCellEditValue: (itemId, colKey) => {
      const item = lineItems.find((li) => li.id === itemId);
      if (!item) return 0;
      if (colKey === "qty") return item.quantity;
      if (colKey === "box") return item.box || "";
      if (colKey === "hsn") return item.hsnCode || "";
      if (colKey === "mrp") return item.mrp;
      if (colKey === "price") return item.salePrice;
      if (colKey === "disc_percent") return item.discountPercent;
      if (colKey === "disc_amount") return item.discountAmount;
      return 0;
    },
    // Settings → Sale "Cursor to Qty after adding a product" (the Qty window, when also on,
    // already took the quantity).
    editQtyOnAdd: saleEditQtyOnAdd,
    // Default qty 0: Enter on the still empty Qty keeps the cursor there (type the quantity).
    requireQtyOnAdd: saleAddQtyDefault === 0,
    isQtyEntered: (itemId) =>
      (typedQtyPendingRef.current.get(itemId) ?? 0) > 0 ||
      (lineItems.find((li) => li.id === itemId)?.quantity ?? 0) > 0,
    // Back to where the product was picked: the Browse list reopens, else the barcode box.
    onReturnToSearch: () => {
      if (lastAddFromBrowseRef.current) {
        lastAddFromBrowseRef.current = false;
        setOpenProductSearch(true);
        return;
      }
      setTimeout(() => barcodeInputRef.current?.focus(), 0);
    },
  });

  // Sale Bill line rows are memo components (SaleBillLineRow): each gets its own slice of
  // the grid cursor, and the page's handlers through one object that never changes.
  const gridFocusRow = lineGrid.focus?.rowIndex ?? -1;
  const gridFocusCol = lineGrid.focus?.colKey ?? null;
  const lineNumberById = useMemo(() => new Map(lineItems.map((li, index) => [li.id, index])), [lineItems]);
  const saleRowHandlers: SaleBillRowActions = {
    showHistory: setHistoryProduct,
    updateHsnCode,
    handleQtyInputChange,
    handleQtyInputBlur,
    updateBox,
    updateMRP,
    updateSalePrice,
    updateMarkdownPercent,
    updateDiscountPercent,
    updateDiscountAmount,
    updateGSTPercent,
    removeItem,
    beginEditWithSnapshot: lineGrid.beginEditWithSnapshot,
    switchToOlderStock: (lineId, variantId, qty) => void switchToOlderStock(lineId, variantId, qty),
  };
  const saleRowHandlersRef = useRef(saleRowHandlers);
  saleRowHandlersRef.current = saleRowHandlers;
  const saleRowActions = useMemo<SaleBillRowActions>(
    () => ({
      showHistory: (product) => saleRowHandlersRef.current.showHistory(product),
      updateHsnCode: (id, hsnCode) => saleRowHandlersRef.current.updateHsnCode(id, hsnCode),
      handleQtyInputChange: (id, raw) => saleRowHandlersRef.current.handleQtyInputChange(id, raw),
      handleQtyInputBlur: (id) => saleRowHandlersRef.current.handleQtyInputBlur(id),
      updateBox: (id, box) => saleRowHandlersRef.current.updateBox(id, box),
      updateMRP: (id, mrp) => saleRowHandlersRef.current.updateMRP(id, mrp),
      updateSalePrice: (id, salePrice) => saleRowHandlersRef.current.updateSalePrice(id, salePrice),
      updateMarkdownPercent: (id, pct) => saleRowHandlersRef.current.updateMarkdownPercent(id, pct),
      updateDiscountPercent: (id, pct) => saleRowHandlersRef.current.updateDiscountPercent(id, pct),
      updateDiscountAmount: (id, amount) => saleRowHandlersRef.current.updateDiscountAmount(id, amount),
      updateGSTPercent: (id, pct) => saleRowHandlersRef.current.updateGSTPercent(id, pct),
      removeItem: (id) => saleRowHandlersRef.current.removeItem(id),
      beginEditWithSnapshot: (value) => saleRowHandlersRef.current.beginEditWithSnapshot(value),
      switchToOlderStock: (lineId, variantId, qty) => saleRowHandlersRef.current.switchToOlderStock(lineId, variantId, qty),
    }),
    [],
  );

  const sizeGridHandlersRef = useRef<SaleBillSizeGridActions>({
    handleQtyInputChange,
    handleQtyInputBlur,
    updateSalePrice,
    updateDiscountPercent,
    removeItems,
  });
  sizeGridHandlersRef.current = { handleQtyInputChange, handleQtyInputBlur, updateSalePrice, updateDiscountPercent, removeItems };
  const sizeGridActions = useMemo<SaleBillSizeGridActions>(
    () => ({
      handleQtyInputChange: (id, raw) => sizeGridHandlersRef.current.handleQtyInputChange(id, raw),
      handleQtyInputBlur: (id) => sizeGridHandlersRef.current.handleQtyInputBlur(id),
      updateSalePrice: (id, v) => sizeGridHandlersRef.current.updateSalePrice(id, v),
      updateDiscountPercent: (id, v) => sizeGridHandlersRef.current.updateDiscountPercent(id, v),
      removeItems: (ids) => sizeGridHandlersRef.current.removeItems(ids),
    }),
    [],
  );

  scheduleGridFocusRef.current = lineGrid.scheduleFocusOnItem;

  // After an add has rendered: cursor to that line's Qty (open for typing with "Cursor to Qty
  // after adding a product").
  useEffect(() => {
    const request = pendingGridFocusRef.current;
    if (!request?.id) return;
    // Setting off: the cursor stays in the search / barcode box, as it always has (moving it to
    // the grid would send the next scan into the line instead of the barcode box).
    if (!saleEditQtyOnAdd) {
      pendingGridFocusRef.current = null;
      return;
    }
    if (lineGrid.focusItemQty(request.id)) pendingGridFocusRef.current = null;
  }, [lineItems, lineGrid, saleEditQtyOnAdd]);

  const handleSelectExistingCustomerFromAddDialog = useCallback((customer: CustomerPhoneLookupRow) => {
    setSelectedCustomerId(customer.id);
    setSelectedCustomer(customer);
    setShippingAddress("");
    setPointsToRedeem(0);
    setOpenCustomerDialog(false);
    toast({
      title: "Customer Selected",
      description: `${customer.customer_name} is already registered and has been selected`,
    });
  }, [toast]);

  const sendToWhatsApp = async (invoiceNumber: string, customerPhone: string, items: LineItem[], totalAmount: number) => {
    if (!customerPhone) {
      toast({
        title: "No Phone Number",
        description: "Customer phone number is required to send via WhatsApp",
        variant: "destructive"
      });
      return;
    }

    try {
      // Fetch the full invoice data from database
      const { data: invoiceData, error: fetchError } = await supabase
        .from('sales')
        .select(`
          *,
          sale_items (*)
        `)
        .eq('sale_number', invoiceNumber)
        .single();

      if (fetchError || !invoiceData) {
        throw new Error('Failed to fetch invoice data');
      }

      // Generate and download PDF first
      const billSettings = settingsData?.bill_barcode_settings as any || {};
      const declarationText = billSettings.bill_header || 'Declaration: Composition taxable person, not eligible to collect tax on supplies.';
      const termsText = billSettings.bill_footer || '';
      const termsList = termsText ? termsText.split('\n').filter((t: string) => t.trim()) : [
        'GOODS ONCE SOLD WILL NOT BE TAKEN BACK.',
        'NO EXCHANGE WITHOUT BARCODE & BILL.',
        'EXCHANGE TIME: 01:00 TO 04:00 PM.'
      ];

      // Fetch shop logo if available
      let logoUrl: string | undefined;
      const saleSettings = settingsData?.sale_settings as any || {};
      if (saleSettings.shop_logo_path) {
        const { data: logoData } = await supabase
          .storage
          .from('company-logos')
          .createSignedUrl(saleSettings.shop_logo_path, 3600);
        
        if (logoData?.signedUrl) {
          logoUrl = logoData.signedUrl;
        }
      }

      // Transform invoice items for PDF generation
      const transformedItems = invoiceData.sale_items?.map((item: any, index: number) => ({
        sr: index + 1,
        particulars: item.product_name,
        size: item.size,
        barcode: item.barcode || '',
        hsn: '',
        sp: item.mrp,
        qty: item.quantity,
        rate: item.unit_price,
        total: item.line_total,
      })) || [];

      // Calculate payment details
      const paymentMethod = invoiceData.payment_method || 'pending';
      let cashPaid = 0, upiPaid = 0, cardPaid = 0;
      if (invoiceData.payment_status === 'completed') {
        if (paymentMethod === 'cash') cashPaid = invoiceData.net_amount;
        else if (paymentMethod === 'upi') upiPaid = invoiceData.net_amount;
        else if (paymentMethod === 'card') cardPaid = invoiceData.net_amount;
      }

      // Prepare invoice data for PDF
      const pdfInvoiceData = {
        billNo: invoiceData.sale_number,
        date: new Date(invoiceData.sale_date),
        time: new Date(invoiceData.sale_date).toLocaleTimeString('en-US', { 
          hour: '2-digit', 
          minute: '2-digit',
          hour12: true 
        }),
        customerName: invoiceData.customer_name,
        customerAddress: invoiceData.customer_address || '',
        customerMobile: invoiceData.customer_phone || '',
        items: transformedItems,
        subTotal: invoiceData.gross_amount,
        discount: invoiceData.discount_amount,
        grandTotal: invoiceData.net_amount,
        tenderAmount: invoiceData.net_amount,
        cashPaid,
        upiPaid,
        cardPaid,
        refundCash: 0,
        paymentMethod,
        businessName: settingsData?.business_name || 'BUSINESS NAME',
        businessAddress: settingsData?.address || '',
        businessContact: settingsData?.mobile_number || '',
        businessEmail: settingsData?.email_id || '',
        gstNumber: settingsData?.gst_number || '',
        logo: logoUrl,
        mrpTotal: invoiceData.gross_amount,
        declarationText,
        termsList,
      };

      // TODO: Re-implement PDF generation for WhatsApp sharing
      // await generateInvoiceFromHTML(pdfInvoiceData);

      // Create WhatsApp message
      const message = `Hello ${selectedCustomer?.customer_name || 'Customer'},

Thank you for your business!

*Invoice Details:*
Invoice No: ${invoiceNumber}
Date: ${format(invoiceDate, 'dd/MM/yyyy')}
Amount: ₹${totalAmount.toFixed(2)}

Items: ${items.length} product(s)

${items.map((item, i) => 
  `${i + 1}. ${item.productName} (${item.size}) - Qty: ${item.quantity} - ₹${item.lineTotal.toFixed(2)}`
).join('\n')}

Total Amount: *₹${totalAmount.toFixed(2)}*

${paymentTerm ? `Payment Terms: ${paymentTerm}` : ''}

Thank you for choosing us!`;

      // Format phone number (remove non-digits and ensure country code)
      let formattedPhone = customerPhone.replace(/[^\d]/g, '');
      if (!customerPhone.trim().startsWith('+') && !formattedPhone.startsWith('91') && formattedPhone.length === 10) {
        formattedPhone = '91' + formattedPhone;
      }

      // Open WhatsApp with pre-filled message
      const whatsappUrl = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(message)}`;
      window.open(whatsappUrl, '_blank');

      toast({
        title: "PDF Downloaded & WhatsApp Opened",
        description: "Please attach the downloaded PDF in WhatsApp chat",
      });
    } catch (error: any) {
      console.error('Error sending to WhatsApp:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to generate invoice PDF",
      });
    }
  };

  const handleSaveInvoice = async () => {
    // Synchronous lock check - prevents duplicate saves from rapid clicks/keyboard shortcuts
    if (savingLockRef.current) {
      
      return;
    }
    savingLockRef.current = true;

    // State-based check (secondary protection)
    if (isSaving) {
      
      savingLockRef.current = false;
      return;
    }

    try {
    // Validation
    if (!selectedCustomerId || !selectedCustomer) {
      toast({
        variant: "destructive",
        title: "Validation Error",
        description: "Please select a customer",
      });
      return;
    }

    // A saved Customer Master party is enough for a balance invoice, mobile or not
    // (parties imported from Excel often have none; same rule as POS).
    // WhatsApp sending below already skips customers without a mobile.

    const filledItems = lineItems.filter(item => item.productId !== '');
    if (filledItems.length === 0) {
      toast({
        variant: "destructive",
        title: "Validation Error",
        description: "Please add at least one product",
      });
      return;
    }

    // Points on the invoice may not be more than the customer has now (another bill or shop
    // may have used them since the customer was picked).
    if (pointsToRedeem > 0) {
      const points = await checkBillPointsAvailable(supabase as unknown as BillPointsDb, {
        customerId: selectedCustomerId,
        points: pointsToRedeem,
        saleId: editingInvoiceId,
      });
      if (!points.ok) {
        toast({ variant: "destructive", title: "Not enough points", description: notEnoughPointsMessage(points) });
        return;
      }
    }

    // Copied bill (Duplicate Invoice): lines whose barcode has no stock now are taken off first,
    // then the user checks the bill and saves again (totals follow the remaining lines).
    if (duplicateOf && !allowNegativeStock && currentOrganization?.id) {
      const stockNow = await fetchVariantStock(
        supabase,
        currentOrganization.id,
        filledItems.map((i) => i.variantId || "").filter(Boolean),
      ).catch(() => ({} as Record<string, number>));
      const noStock = linesWithNoStock(filledItems, stockNow);
      if (noStock.length > 0) {
        const drop = new Set(noStock.map((l) => l.id));
        const kept = lineItems.map((item) => (drop.has(item.id) ? blankSaleLine(item) : item));
        setLineItems(kept);
        rebuildStagedQtyByVariantRef(kept);
        const left = kept.filter((i) => i.productId !== "").length;
        toast({
          variant: "destructive",
          title: `${noStock.length} item(s) with no stock removed`,
          description: left > 0
            ? `${describeLines(noStock)}. Check the bill and press Save again.`
            : `${describeLines(noStock)}. No item of the copied bill has stock now; add products to save.`,
        });
        return;
      }
    }

    // Validate no items have 0 or negative quantity
    const zeroQtyItems = filledItems.filter(item => !item.quantity || item.quantity <= 0);
    if (zeroQtyItems.length > 0) {
      toast({
        variant: "destructive",
        title: "Invalid Quantity",
        description: `${zeroQtyItems.length} item(s) have zero or invalid quantity. Please fix before saving.`,
      });
      return;
    }

    if ((limitCrossed || overdueHit) && !creditLimitAcknowledgedRef.current) {
      savingLockRef.current = false;
      const limitBlocks = limitCrossed && creditControl.limitAction === "block";
      const overdueBlocks = overdueHit && creditControl.overdueAction === "block";
      if ((limitBlocks || overdueBlocks) && organizationRole !== "admin") {
        toast({
          variant: "destructive",
          title: limitBlocks ? "Credit limit crossed" : "Bills overdue",
          description: limitBlocks
            ? `${selectedCustomer.customer_name} goes over the credit limit by ${formatInr(creditLimitCheck.overBy)}. Take payment on this bill or ask an admin to save it.`
            : `${selectedCustomer.customer_name} has ${formatInr(overdueSummary.amount)} unpaid past ${customerCreditTerms?.credit_days ?? 0} credit days. Take payment on this bill or ask an admin to save it.`,
        });
        return;
      }
      setShowCreditLimitDialog(true);
      return;
    }

    let b2bDetails: SaleB2BDetails | null = null;
    if (industrialMode.enabled) {
      try {
        b2bDetails = parseSaleB2BForm(b2bForm);
      } catch (err) {
        savingLockRef.current = false;
        toast({
          variant: "destructive",
          title: "Check order & dispatch details",
          description: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    }
    // Only shops with Industrial mode on write the column (others may not have run its SQL).
    // Packed by rides in b2b_details too: written for any shop when it changed (an edit only
    // when the bill row carried the column, so a missing column never blanks it).
    const packedByName = packedBy.trim();
    const canWriteB2b = !editingInvoiceId || b2bLoadedForEditRef.current;
    const b2bPatch =
      industrialMode.enabled && canWriteB2b
        ? {
            b2b_details: (packedByName
              ? { ...(b2bDetails ?? {}), packed_by: packedByName }
              : b2bDetails) as unknown as Json,
          }
        : canWriteB2b && packedByName !== packedByOf(editingInvoiceId ? loadedB2bRawRef.current : null)
          ? {
              b2b_details: withPackedBy(
                editingInvoiceId ? loadedB2bRawRef.current : null,
                packedByName,
              ) as unknown as Json,
            }
          : {};

    if (
      editingInvoiceId &&
      recordedReceiptAmount > 0.005 &&
      !paidLineEditAcknowledgedRef.current
    ) {
      const currentFp = saleLineFingerprint(
        filledItems.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      );
      const originalFp = saleLineFingerprint(originalItemsForEdit);
      const netMoved = Math.abs(netAmount - originalNetAmount) > 0.5;
      if (currentFp !== originalFp || netMoved) {
        savingLockRef.current = false;
        pendingPaidLineEditRef.current = () => {
          paidLineEditAcknowledgedRef.current = true;
          void handleSaveInvoice();
        };
        setShowPaidLineEditDialog(true);
        return;
      }
    }

    if (!validateCartSettlementLocks(filledItems)) {
      savingLockRef.current = false;
      return;
    }

    // Real-time stock validation before saving
    // When editing, fetch fresh original items from database to avoid stale state issues
    const invoiceItems = filledItems.map(item => ({
      variantId: item.variantId,
      quantity: item.quantity,
      productName: item.productName,
      size: item.size,
    }));

    // Fetch fresh original items from database for accurate stock validation in edit mode
    let freshOriginalItems: Array<{ variantId: string; quantity: number }> = [];
    if (editingInvoiceId) {
      const { data: existingItems } = await supabase
        .from('sale_items')
        .select('variant_id, quantity')
        .eq('sale_id', editingInvoiceId);
      
      if (existingItems) {
        freshOriginalItems = existingItems.map(item => ({
          variantId: item.variant_id,
          quantity: item.quantity,
        }));
      }
      
    }

    const insufficientItems = await validateCartStock(
      invoiceItems,
      editingInvoiceId ? freshOriginalItems : undefined
    );
    
    if (insufficientItems.length > 0) {
      openStockIssueDialog(buildMultipleStockIssues(insufficientItems));
      return;
    }

    // Industrial mode with godowns: the place the goods go out of must have them.
    if (saleGodown.visible && !(await saleGodown.checkBeforeSave(godownDocCheckLines(filledItems)))) {
      return;
    }

    // The picked sale order may have been billed on another screen since it was picked: billing
    // it again took its stock twice (review B9).
    if (
      linkedSaleOrderId &&
      linkedSaleOrderId !== linkedOrderAtLoadRef.current &&
      !(await isSaleOrderStillOpen(supabase, linkedSaleOrderId, editingInvoiceId))
    ) {
      toast({
        title: "Sale order already billed",
        description: "The picked sale order was billed or closed on another screen. Pick it again from the list, or save without it.",
        variant: "destructive",
      });
      setLinkedSaleOrderId("");
      void queryClient.invalidateQueries({ queryKey: ["sale-bill-linkable-orders"] });
      return;
    }

    // Bill opened from Sale Order → Convert: read the order(s) again and work out what this bill
    // takes. An order converted or closed on another screen meanwhile is not billed twice.
    let saleOrderBillPlan: BillOrderPlan | null = null;
    const saleOrderSource = !editingInvoiceId ? saleOrderSourceRef.current : null;
    if (saleOrderSource && currentOrganization?.id) {
      try {
        const planned = await planBillFromSaleOrders(supabase, currentOrganization.id, saleOrderSource, filledItems);
        if (planned.ok === false) {
          toast({ title: "Sale order changed", description: planned.message, variant: "destructive" });
          return;
        }
        saleOrderBillPlan = planned.plan;
      } catch (planErr) {
        toast({
          title: "Could not read the sale order",
          description: `${planErr instanceof Error ? planErr.message : String(planErr)}. Nothing was saved; try Save again.`,
          variant: "destructive",
        });
        return;
      }
    }

    setIsSaving(true);
    let newSaleIdForRollback: string | null = null;
    // Keep the bill in Drafts if the save stalls (shop network) or fails, so a reload or
    // closed tab doesn't lose it. A successful save deletes the draft right after.
    const draftSnapshotAtSave = editingInvoiceId ? null : buildDraftSnapshot();
    // Once the bill is (or may be) in the database, a draft copy would only invite a duplicate.
    let keepDraftOnFailure = true;
    const slowSaveTimer = setTimeout(() => {
      if (draftSnapshotAtSave) void saveDraft(draftSnapshotAtSave, false);
      toast({
        title: "Still saving…",
        description: "The network is slow. Please wait and don't close this page; the bill is kept in Drafts.",
      });
    }, SLOW_SAVE_WARNING_MS);
    try {
      if (editingInvoiceId) {
        // Update existing invoice - correct order for stock triggers:
        // 1. Delete sale_items (triggers stock restoration via handle_sale_item_delete)
        // 2. Insert new sale_items (triggers stock deduction via update_stock_on_sale)
        // 3. Update sales record
        // Lines and header are saved together, all or nothing (save_document_with_lines 'sale').
        // The separate requests used before could stop half way; the "restore" then re-added
        // the old lines on top of the new ones that had saved, taking their stock twice.
        const savedLineValues = filledItems.map(lineValueAfterLineDiscount);
        const savedFlatParts = splitOverLines(flatDiscountAmount || 0, savedLineValues);
        const savedRoundOffParts = splitOverLines(roundOff || 0, savedLineValues);
        const saleItems = filledItems.map((item, index) => {
          const itemGross = item.lineTotal;
          // The bill discount and round off split over the lines' value after line discount:
          // the parts add up to the bill's figures (billDiscountShares.ts).
          const discountShare = savedFlatParts[index];
          const roundOffShare = savedRoundOffParts[index];
          // Exclusive: the line total holds GST but the bill discount share is before GST,
          // so take the GST on that share off too (1,050 line, 100 bill discount → 945, not 950).
          const netAfterDiscount = itemGross - billDiscountShareWithGst(discountShare, item.gstPercent) + roundOffShare;
          return {
            sale_id: editingInvoiceId,
            product_id: item.productId,
            variant_id: item.variantId,
            product_name: item.productName,
            size: item.size,
            barcode: item.barcode || null,
            color: item.color || null,
            quantity: item.quantity,
            unit_price: item.salePrice,
            mrp: item.mrp,
            ...persistedLineDiscount(item),
            gst_percent: item.gstPercent,
            line_total: item.lineTotal,
            hsn_code: item.hsnCode || null,
            discount_share: Math.round(discountShare * 100) / 100,
            round_off_share: Math.round(roundOffShare * 100) / 100,
            net_after_discount: Math.round(netAfterDiscount * 100) / 100,
          };
        });

        // Settings → Sale "Type invoice number on every bill": a changed number is renamed first,
        // with the ledger, receipts and the Sale Order link (SQL222 rename_sale_number). A number
        // another bill has stops the save before anything else is changed.
        const editNumberBefore = String(savedInvoiceData?.sale_number || "").trim();
        const editTypedNumber =
          isManualInvoiceNumberOn(settingsData?.sale_settings) && typedInvoiceNumber !== null
            ? typedInvoiceNumber.trim()
            : null;
        if (editTypedNumber !== null && editTypedNumber === "") {
          throw new Error("Type the invoice number in the Invoice No box.");
        }
        if (editTypedNumber && editNumberBefore && editTypedNumber !== editNumberBefore) {
          const { error: renameError } = await supabase.rpc("rename_sale_number" as never, {
            p_sale_id: editingInvoiceId,
            p_new_number: editTypedNumber,
          } as never);
          if (renameError) {
            if (/rename_sale_number/i.test(renameError.message) && /not find|does not exist/i.test(renameError.message)) {
              throw new Error("Changing the invoice number needs SQL222 to be run in Supabase first.");
            }
            throw new Error(renameError.message);
          }
          setSavedInvoiceData((prev: typeof savedInvoiceData) => (prev ? { ...prev, sale_number: editTypedNumber } : prev));
        }

        // Cash / UPI / Mix picked while editing: the bill's counter payment is replaced by it
        // (as a POS edit does). Before, the edit saved without it, so the ledger and Account
        // Tally still showed the old payment (or the whole bill as due).
        const editTender = paymentOverride
          ? allocateMixPaymentToBill({
              billAmount: netAmount,
              cashAmount: paymentOverride.cashAmount,
              cardAmount: paymentOverride.cardAmount,
              upiAmount: paymentOverride.upiAmount,
              bankAmount: paymentOverride.bankAmount,
              financeAmount: paymentOverride.financeAmount,
            })
          : null;
        const editTenderPatch: Record<string, unknown> = editTender
          ? {
              payment_method: paymentOverride!.method,
              cash_amount: editTender.cash,
              upi_amount: editTender.upi,
              card_amount: editTender.card,
              paid_amount: editTender.totalApplied,
              payment_status: editTender.totalApplied >= netAmount - 0.5 ? 'completed' : 'partial',
            }
          : {};

        try {
          await saveSaleEditWithLines({
            kind: "sale",
            organizationId: currentOrganization!.id,
            documentId: editingInvoiceId,
            header: {
            ...editTenderPatch,
            sale_date: format(invoiceDate, "yyyy-MM-dd"),
            customer_id: selectedCustomerId,
            customer_name: selectedCustomer.customer_name,
            customer_phone: selectedCustomer.phone || null,
            customer_email: selectedCustomer.email || null,
            customer_address: selectedCustomer.address || null,
            gross_amount: persistedGrossAmount,
            discount_amount: lineItemDiscount,
            flat_discount_percent: flatDiscountPercent,
            flat_discount_amount: flatDiscountAmount,
            other_charges: otherCharges,
            round_off: roundOff,
            net_amount: netAmount,
            points_redeemed_amount: pointsRedemptionValue,
            due_date: format(dueDate, "yyyy-MM-dd"),
            payment_term: paymentTerm || null,
            terms_conditions: termsConditions || null,
            notes: notes || null,
            shipping_address: shippingAddress || null,
            shipping_instructions: shippingInstructions || null,
            salesman: salesman || null,
            tax_type: taxType,
            ...b2bPatch,
            updated_at: new Date().toISOString(),
          },
            rows: saleItems as Record<string, unknown>[],
          });
        } catch (editErr) {
          if (editErr instanceof SaleLinesNotRestoredError) {
            toast({
              variant: 'destructive',
              title: 'Critical: invoice lines lost',
              description: 'The save failed and the previous lines could not be put back. Keep this bill open and save it again.',
            });
          }
          throw editErr;
        }

        // Recalculate payment_status if net_amount changed
        const { data: updatedSale } = await supabase
          .from('sales')
          .select('paid_amount, net_amount, sale_return_adjust, payment_method')
          .eq('id', editingInvoiceId)
          .single();

        if (updatedSale) {
          if (Math.abs(Number(updatedSale.net_amount || 0) - netAmount) > 1) {
            toast({
              variant: "destructive",
              title: "Invoice total changed after save",
              description: `Saved ₹${netAmount.toLocaleString("en-IN")} but the database now shows ₹${Math.round(Number(updatedSale.net_amount) || 0).toLocaleString("en-IN")}. A server recompute may have dropped the header discount.`,
            });
          }
          // Paid amount / status from the shared database settlement (compute_sale_settlement),
          // as POS edits, receipts and credit notes do. The inline formula used here before
          // skipped pay-later, credit-note de-duplication and the ₹0.50 tolerance, and its write
          // was never checked.
          try {
            await applyRecomputedSalePaymentState(editingInvoiceId, currentOrganization!.id, supabase);
          } catch (settleErr) {
            console.error("Payment status recompute after invoice edit failed:", settleErr);
            toast({
              variant: "destructive",
              title: "Payment status not refreshed",
              description: "The invoice was saved. Open it from the dashboard to refresh its paid status.",
            });
          }
        }

        // Re-post the ledger from the saved bill, as a POS edit does, so edited totals, GST and
        // COGS reach the accounts. Items and header are both saved at this point.
        if (accountingEngineOn) {
          const orgId = currentOrganization!.id;
          const saleId = editingInvoiceId;
          void (async () => {
            try {
              await deleteJournalEntryByReference(orgId, "Sale", saleId, supabase);
              postSaleJournalInBackground(
                saleId,
                orgId,
                Number(netAmount || 0),
                Number(updatedSale?.paid_amount || 0),
                String(updatedSale?.payment_method || "pay_later"),
                format(invoiceDate, "yyyy-MM-dd"),
                supabase,
              );
            } catch (journalErr) {
              console.error("Auto-journal (invoice update) failed:", journalErr);
            }
          })();
        }

        setTypedInvoiceNumber(null);
        toast({
          title: "Invoice Updated",
          description: "Invoice has been updated successfully",
        });
        // Goods out of a godown: move only the difference (warnings replace the toast above).
        await saleGodown.syncAfterSave(editingInvoiceId, true);
        // Salesman commission follows the edited bill (paid rows are kept as they are).
        if (currentOrganization?.id) {
          void recordSaleCommission({ organizationId: currentOrganization.id, saleId: editingInvoiceId });
        }
        if (linkedSaleOrderId || linkedOrderAtLoadRef.current) {
          const { data: editedSale } = await supabase.from("sales").select("sale_number").eq("id", editingInvoiceId).maybeSingle();
          await linkSaleOrderAfterSave(editingInvoiceId, String((editedSale as { sale_number?: string } | null)?.sale_number || ""));
        }

        scheduleInvoiceDashboardRefresh();

        // Clear any existing draft after successful save
        void deleteDraft();
        stopAutoSave();
        updateCurrentData(null);

        // Fetch the updated invoice number
        const { data: invoiceData } = await supabase
          .from('sales')
          .select('sale_number')
          .eq('id', editingInvoiceId)
          .single();

        // NOTE: WhatsApp auto-send is DISABLED for invoice updates to prevent duplicate messages
        // Users can manually resend from the WhatsApp Logs or Sales Dashboard if needed
        // The edge function also has a 60-minute duplicate prevention check as a fallback

        // Store invoice data and show print dialog
        setSavedInvoiceData({
          invoiceNumber: invoiceData?.sale_number,
          paymentMethod: updatedSale?.payment_method ?? paymentOverride?.method ?? null,
          filledItems,
          netAmount,
          grossAmount,
          totalDiscount,
          notes,
          taxType,
          roundOff,
          otherCharges,
          shippingAddress,
          customer: selectedCustomer,
          b2bDetails,
          ...crmPointsPrintSnapshot({
            crmEnabled: isPointsEnabled,
            customerId: selectedCustomerId,
            balanceBefore: customerPointsData?.balance || 0,
            pointsToRedeem,
            pointsEarned: calculatePoints(netAmount, pointsBillDiscount),
          }),
        });
        setShowPrintDialog(true);
      } else {
        const saleSettingsForSave = settingsData?.sale_settings as Record<string, unknown> | undefined;
        // Settings → Sale "Type invoice number on every bill": the typed number, when it is not
        // the next number of the series. An emptied box is refused before anything is saved.
        const manualNumberOn = !editingInvoiceId && isManualInvoiceNumberOn(saleSettingsForSave);
        if (manualNumberOn && typedInvoiceNumber !== null && !typedInvoiceNumber.trim()) {
          throw new Error("Type the invoice number in the Invoice No box.");
        }
        const typedNumber = manualNumberOn ? typedInvoiceNumberFor(typedInvoiceNumber, nextInvoicePreview) : null;
        // Mix payment: bank transfer and finance are kept in the card column, as POS saves them.
        // The database works out paid / balance from cash + card + UPI, so a bank or finance part
        // saved nowhere was dropped at the next recalculation (a receipt, a return, an edit) and
        // the bill showed that much as due.
        const appliedTender = paymentOverride
          ? allocateMixPaymentToBill({
              billAmount: netAmount,
              cashAmount: paymentOverride.cashAmount,
              cardAmount: paymentOverride.cardAmount,
              upiAmount: paymentOverride.upiAmount,
              bankAmount: paymentOverride.bankAmount,
              financeAmount: paymentOverride.financeAmount,
            })
          : null;
        const saleHeaderRow: Record<string, unknown> = {
          sale_date: format(invoiceDate, "yyyy-MM-dd"),
          sale_type: 'invoice',
          customer_id: selectedCustomerId,
          customer_name: selectedCustomer.customer_name,
          customer_phone: selectedCustomer.phone || null,
          customer_email: selectedCustomer.email || null,
          customer_address: selectedCustomer.address || null,
          gross_amount: persistedGrossAmount,
          discount_amount: lineItemDiscount,
          flat_discount_percent: flatDiscountPercent,
          flat_discount_amount: flatDiscountAmount,
          other_charges: otherCharges,
          round_off: roundOff,
          net_amount: netAmount,
          points_redeemed_amount: pointsRedemptionValue,
          payment_method: paymentOverride?.method ?? 'pay_later',
          // Cash on Delivery: written only when chosen, so shops without SQL 234 save as before.
          // Mix Payment "Balance as COD" keeps the paid part and tags the rest as COD.
          ...(codSelected && (!paymentOverride || paymentOverride.method === 'multiple') ? { is_cod: true } : {}),
          payment_status: appliedTender
            ? (appliedTender.totalApplied >= netAmount ? 'completed' : 'partial')
            : 'pending',
          paid_amount: appliedTender?.totalApplied ?? 0,
          cash_amount: appliedTender?.cash ?? 0,
          upi_amount: appliedTender?.upi ?? 0,
          card_amount: appliedTender?.card ?? 0,
          // Finance sits inside card_amount; kept apart for the printed bill only (as POS).
          ...(appliedTender && (paymentOverride?.financeAmount || 0) > 0
            ? await salesFinanceFields(
                supabase,
                Math.min(appliedTender.card, Math.max(0, Number(paymentOverride?.financeAmount) || 0)),
              )
            : {}),
          organization_id: currentOrganization?.id,
          shop_name: shopName || null,
          due_date: format(dueDate, "yyyy-MM-dd"),
          payment_term: paymentTerm || null,
          terms_conditions: termsConditions || null,
          notes: notes || null,
          shipping_address: shippingAddress || null,
          shipping_instructions: shippingInstructions || null,
          salesman: salesman || null,
          tax_type: taxType,
          ...b2bPatch,
        };

        const savedLineValues = filledItems.map(lineValueAfterLineDiscount);
        const savedFlatParts = splitOverLines(flatDiscountAmount || 0, savedLineValues);
        const savedRoundOffParts = splitOverLines(roundOff || 0, savedLineValues);
        const buildInvoiceSaleItems = (saleId: string) => filledItems.map((item, index) => {
          const itemGross = item.lineTotal;
          // The bill discount and round off split over the lines' value after line discount:
          // the parts add up to the bill's figures (billDiscountShares.ts).
          const discountShare = savedFlatParts[index];
          const roundOffShare = savedRoundOffParts[index];
          // Exclusive: the line total holds GST but the bill discount share is before GST,
          // so take the GST on that share off too (1,050 line, 100 bill discount → 945, not 950).
          const netAfterDiscount = itemGross - billDiscountShareWithGst(discountShare, item.gstPercent) + roundOffShare;
          return {
            sale_id: saleId,
            product_id: item.productId,
            variant_id: item.variantId,
            product_name: item.productName,
            size: item.size,
            barcode: item.barcode || null,
            color: item.color || null,
            quantity: item.quantity,
            unit_price: item.salePrice,
            mrp: item.mrp,
            ...persistedLineDiscount(item),
            gst_percent: item.gstPercent,
            line_total: item.lineTotal,
            hsn_code: item.hsnCode || null,
            discount_share: Math.round(discountShare * 100) / 100,
            round_off_share: Math.round(roundOffShare * 100) / 100,
            net_after_discount: Math.round(netAfterDiscount * 100) / 100,
          };
        });

        // Plan Phase 2 (Sales invoice): with "One-step bill save" (on by default) the bill number,
        // header and lines are saved in one database transaction: no half-saved invoice, and two
        // users never get the same number. Falls back to the old steps while the SQL is missing.
        let savedSale: Tables<"sales"> | null = null;
        let saleNumber = "";
        // The one-step save settles paid / status from the cash, UPI and card columns, which now
        // hold the whole mix payment (bank and finance inside card).
        const tenderCoversPaid = invoiceTenderCoversPaid(
          appliedTender
            ? {
                cashAmount: appliedTender.cash,
                upiAmount: appliedTender.upi,
                cardAmount: appliedTender.card,
                totalPaid: appliedTender.totalApplied,
              }
            : null,
        );
        // A free number picked for this new bill (Reuse free invoice numbers): saved under it.
        // A typed number (Type invoice number on every bill) is saved the same way.
        const reusedNumber =
          typedNumber ??
          (!editingInvoiceId && pickedInvoiceNumber && isInvoiceNumberReuseOn(saleSettingsForSave) ? pickedInvoiceNumber : null);
        const takenMessage = (n: string) =>
          typedNumber
            ? `Invoice number ${n} is already used by another bill. Type another number.`
            : `Invoice number ${n} was taken by another bill just now. Pick another free number, or the next number.`;
        if (reusedNumber && isAtomicBillSaveEnabled(saleSettingsForSave) && tenderCoversPaid) {
          const atomicItems = buildInvoiceSaleItems(ATOMIC_SALE_ID_PLACEHOLDER) as Record<string, unknown>[];
          saleNumber = reusedNumber;
          try {
            const atomic = await saveSaleWithItemsAtomic(
              supabase,
              currentOrganization!.id,
              { ...saleHeaderRow, sale_number: reusedNumber },
              atomicItems,
            );
            if (atomic) savedSale = atomic.sale as unknown as Tables<"sales">;
          } catch (e) {
            if (isSaleNumberActiveUniqueViolation(e)) throw new Error(takenMessage(reusedNumber));
            throw e;
          }
        } else if (isAtomicBillSaveEnabled(saleSettingsForSave) && tenderCoversPaid) {
          const atomicItems = buildInvoiceSaleItems(ATOMIC_SALE_ID_PLACEHOLDER) as Record<string, unknown>[];
          // The same invoice saved again (the first reply was lost) must not become a second
          // invoice: it carries the request id of the first attempt (see saleRequestId.ts).
          const fingerprint = saleRequestFingerprint(saleHeaderRow, atomicItems);
          const numbered = await saveSaleWithItemsNumbered(
            supabase,
            currentOrganization!.id,
            { ...saleHeaderRow, [SALE_REQUEST_ID_KEY]: saleRequestsRef.current.idFor(fingerprint) },
            atomicItems,
            buildSaleNumberRequest(saleSettingsForSave, "sale"),
            { isSameBill: confirmSameSavedBill, freshRequestId: () => saleRequestsRef.current.fresh(fingerprint) },
          );
          if (numbered) {
            // The invoice is in the database: the next one gets a new request id.
            saleRequestsRef.current.saved();
            savedSale = numbered.sale as unknown as Tables<"sales">;
            saleNumber = numbered.saleNumber;
          } else {
            saleNumber = await generateOrgSaleNumber(currentOrganization!.id, saleSettingsForSave, "sale");
            const atomic = await saveSaleWithItemsAtomic(
              supabase,
              currentOrganization!.id,
              { ...saleHeaderRow, sale_number: saleNumber },
              atomicItems,
            );
            if (atomic) savedSale = atomic.sale as unknown as Tables<"sales">;
          }
        }

        if (!savedSale) {
          if (reusedNumber) saleNumber = reusedNumber;
          if (!saleNumber) {
            saleNumber = await generateOrgSaleNumber(currentOrganization!.id, saleSettingsForSave, "sale");
          }
          const { data: insertedSale, error: saleError } = await supabase
            .from('sales')
            .insert([{ ...saleHeaderRow, sale_number: saleNumber } as never])
            .select()
            .single();

          if (saleError) {
            if (reusedNumber && isSaleNumberActiveUniqueViolation(saleError)) throw new Error(takenMessage(reusedNumber));
            throw saleError;
          }
          savedSale = insertedSale as Tables<"sales">;
          newSaleIdForRollback = savedSale.id;

          await insertSaleItemsInChunks(supabase, buildInvoiceSaleItems(savedSale.id) as Record<string, unknown>[]);
        }
        const saleData = savedSale;
        // A typed number belongs to this bill only: the next new bill starts with the next number.
        setTypedInvoiceNumber(null);
        if (reusedNumber) {
          // The free number is used now: the next new bill starts from the next number again.
          setPickedInvoiceNumber(null);
          void queryClient.invalidateQueries({ queryKey: [FREE_INVOICE_NUMBERS_QUERY_HEAD] });
        }
        newSaleIdForRollback = null;
        keepDraftOnFailure = false;
        // Goods out of a godown (Industrial mode). Never throws: the bill is already saved.
        await saleGodown.syncAfterSave(String(saleData.id), false);

        // Post after sale_items exist: the journal reads them for GST, revenue and COGS.
        if (accountingEngineOn) {
          postSaleJournalInBackground(
            saleData.id,
            currentOrganization!.id,
            Number(netAmount || 0),
            Number(appliedTender?.totalApplied || 0),
            String(paymentOverride?.method || "pay_later"),
            format(invoiceDate, "yyyy-MM-dd"),
            supabase,
          );
        }

        // Save financer details if provided
        if (financerDetails?.financer_name) {
          const { error: financerErr } = await supabase
            .from('sale_financer_details')
            .insert({
              sale_id: saleData.id,
              organization_id: currentOrganization?.id,
              financer_name: financerDetails.financer_name,
              loan_number: financerDetails.loan_number || null,
              emi_amount: financerDetails.emi_amount || null,
              tenure: financerDetails.tenure || null,
              down_payment: financerDetails.down_payment || null,
              down_payment_mode: financerDetails.down_payment_mode || 'cash',
              bank_transfer_amount: financerDetails.bank_transfer_amount || 0,
              finance_discount: financerDetails.finance_discount || 0,
            });
          // The bill is saved either way; it used to lose the loan details silently.
          if (financerErr) {
            console.error("Finance details save failed:", financerErr);
            toast({
              variant: "destructive",
              title: "Finance details not saved",
              description: "The invoice was saved without the financer / loan details. Edit the invoice to add them again.",
            });
          }
        }

        // CRM: Redeem points if requested
        if (pointsToRedeem > 0 && selectedCustomerId) {
          redeemPoints(
            selectedCustomerId,
            saleData.id,
            pointsToRedeem,
            saleNumber
          ).then((result) => {
            if (result.success) {
              invalidateCustomerPointsRelatedQueries(queryClient, {
                organizationId: currentOrganization?.id,
                customerId: selectedCustomerId,
              });
            }
          });
        }

        // CRM: Award points only when not redeeming on the same bill
        if (isPointsEnabled && selectedCustomerId && pointsToRedeem <= 0) {
          awardPoints(
            selectedCustomerId,
            saleData.id,
            netAmount,
            saleNumber,
            pointsBillDiscount,
          ).then((result) => {
            if (result.success) {
              invalidateCustomerPointsRelatedQueries(queryClient, {
                organizationId: currentOrganization?.id,
                customerId: selectedCustomerId,
              });
            }
          });
        }

        // Store invoice data for print + WhatsApp PDF capture before clearing the form
        const invoiceDataForPrint = {
          invoiceNumber: saleNumber,
          // What this bill was saved with (the print used to say "Cash" for every invoice).
          paymentMethod: paymentOverride?.method ?? (codSelected ? 'cod' : 'pay_later'),
          filledItems,
          netAmount,
          grossAmount,
          totalDiscount,
          notes,
          // Snapshot: the form resets round off to 0 right after save, before the print.
          taxType,
          roundOff,
          otherCharges,
          shippingAddress,
          customer: selectedCustomer,
          b2bDetails,
          ...crmPointsPrintSnapshot({
            crmEnabled: isPointsEnabled,
            customerId: selectedCustomerId,
            balanceBefore: customerPointsData?.balance || 0,
            pointsToRedeem,
            pointsEarned: calculatePoints(netAmount, pointsBillDiscount),
          }),
        };

        // Auto-send WhatsApp invoice notification - FIRE AND FORGET (non-blocking)
        if (selectedCustomer?.phone && currentOrganization?.id) {
          (async () => {
            try {
              const whatsappSettings = await getInvoiceWhatsAppSettings(queryClient, currentOrganization.id);

              if (!whatsappSettings?.is_active || !whatsappSettings?.auto_send_invoice) return;

              const companyName =
                (settingsData as { business_name?: string } | null)?.business_name ||
                currentOrganization.name ||
                "Our Company";
              const saleSettings = (settingsData as { sale_settings?: Record<string, unknown> } | null)
                ?.sale_settings || {};
              const saleInvoiceTemplate = resolveSaleInvoiceTemplate(
                saleSettings as { invoice_template?: string | null },
              );
              const pdfTemplateForWhatsApp = resolveWappConnectPdfInvoiceTemplate(
                saleInvoiceTemplate,
                (whatsappSettings as { wappconnect_pdf_invoice_template?: string | null })
                  .wappconnect_pdf_invoice_template,
              );
              const totalQty = filledItems.reduce((sum, item) => sum + (item.quantity || 0), 0);
              const saleDataForWhatsApp = {
                sale_id: saleData.id,
                org_slug: currentOrganization.slug,
                customer_name: selectedCustomer.customer_name,
                sale_number: saleNumber,
                sale_date: format(invoiceDate, "yyyy-MM-dd"),
                net_amount: netAmount,
                gross_amount: persistedGrossAmount,
                discount_amount: flatDiscountAmount,
                payment_status: appliedTender
                  ? appliedTender.totalApplied >= netAmount
                    ? "completed"
                    : "partial"
                  : "pending",
                items_count: totalQty,
                organization_name: companyName,
                bill_context: "sale",
                invoice_paper_format: String(saleSettings.invoice_paper_format || ""),
                sales_bill_format: String(saleSettings.sales_bill_format || ""),
                pos_bill_format: String(saleSettings.pos_bill_format || ""),
                invoice_template: String(saleSettings.invoice_template || ""),
                sale_source: "sale",
                // "" unless Customer page + "Add bill link to WhatsApp" are on.
                customer_page_link: await createCustomerPageLinkForWhatsApp(
                  currentOrganization.id,
                  saleData.id,
                ),
              };

              flushSync(() => {
                setWhatsappCaptureTemplate(pdfTemplateForWhatsApp);
                setSavedInvoiceData(invoiceDataForPrint);
              });
              await new Promise((resolve) => setTimeout(resolve, 400));

              try {
              await resendSaleInvoiceWhatsApp({
                phone: selectedCustomer.phone!,
                saleId: saleData.id,
                saleNumber,
                customerName: selectedCustomer.customer_name,
                netAmount,
                saleData: saleDataForWhatsApp,
                waSettings: whatsappSettings as unknown as WhatsAppSettings,
                organizationId: currentOrganization.id,
                organizationName: companyName,
                sendMessageAsync: (params) =>
                  invokeSendWhatsAppMessage(
                    currentOrganization.id,
                    whatsappSettings.send_provider as "existing" | "wappconnect",
                    params,
                  ),
                capturePdfBase64: async () => {
                  // The template may still show "Loading..." (Rajhans A4 looks up each
                  // product's Style first): capturing then sent a blank PDF.
                  await new Promise<void>((resolve) =>
                    waitForPrintReady(printRef, resolve, { maxWait: 10000 }),
                  );
                  const invoiceEl = printRef.current;
                  if (!invoiceEl || isInvoiceDomLoading(invoiceEl)) return null;
                  return (
                    (await captureElementToPdfBase64(invoiceEl, {
                      extraSettleMs: 500,
                      wappConnectPdf: isWappConnectSendProvider(
                        whatsappSettings.send_provider,
                      ),
                    })) || null
                  );
                },
              });
              } finally {
                setWhatsappCaptureTemplate(null);
              }

              queryClient.invalidateQueries({ queryKey: ["whatsapp-logs"] });
              queryClient.invalidateQueries({ queryKey: ["whatsapp-recent-wappconnect-logs"] });
            } catch (e) {
              console.error("WhatsApp auto-send failed (SalesInvoice):", e);
            }
          })();
        }

        // Customer push: invoice notification, same as POS (useSaveSale). New
        // invoices only; push-send skips when the shop has it off and dedupes per
        // sale+device.
        if (selectedCustomer?.phone && currentOrganization?.id) {
          void supabase.functions
            .invoke("push-send", {
              body: {
                organizationId: currentOrganization.id,
                saleId: saleData.id,
                // Lets push-send add the bill page link, so tapping the alert opens the bill.
                customerPageDomain: customerPageBaseDomain() || undefined,
              },
            })
            .catch((pushError) => console.error("Customer push send failed (SalesInvoice):", pushError));
        }

        // Clear any existing draft after successful save. Autosave keeps running (it idles
        // until the next bill has items); stopping it here left every later bill without a draft.
        void deleteDraft();
        updateCurrentData(null);

        scheduleInvoiceDashboardRefresh();

        // Reset form immediately for new invoice readiness
        const emptyRows = Array(7).fill(null).map((_, i) => ({
          id: `row-${i}`,
          productId: '',
          variantId: '',
          productName: '',
          size: '',
          barcode: '',
          color: '',
          quantity: 0,
          box: '',
          mrp: 0,
          salePrice: 0,
          discountPercent: 0,
          discountAmount: 0,
          gstPercent: 0,
          lineTotal: 0,
          hsnCode: '',
        }));
        setLineItems(emptyRows);
        rebuildStagedQtyByVariantRef(emptyRows);
        setSelectedCustomerId("");
        setSelectedCustomer(null);
        setPointsToRedeem(0);
        setInvoiceDate(new Date());
        setDueDate(new Date());
        setPaymentTerm("");
        setB2bForm(EMPTY_SALE_B2B_FORM);
        setTermsConditions("");
        setNotes("");
        setShippingAddress("");
        setShippingInstructions("");
        setSalesman("");
        setPackedBy("");
        loadedB2bRawRef.current = null;
        setFlatDiscountPercent(0);
        setFlatDiscountRupees(0);
        setOtherCharges(0);
        setRoundOff(0);
        setIsManualRoundOff(false);
        setEditingInvoiceId(null);
        setOriginalItemsForEdit([]);
        resetPaidInvoiceGuard();
        setPaymentOverride(null);
        setCodSelected(false);
        setDuplicateOf(null);

        // Bill made for a booked sale order: mark the order Invoiced with this bill's number.
        // Bill opened from Sale Order → Convert: the order's qty and status follow this bill.
        saleOrderSourceRef.current = null;
        if (saleOrderSource && currentOrganization?.id) {
          const plan = saleOrderBillPlan ?? { plans: [] };
          const problems = await applyBillToSaleOrders(supabase, currentOrganization.id, saleData.id, plan);
          if (problems.length > 0) {
            toast({ title: `Sale Bill ${saleNumber} saved`, description: problems.join(" "), variant: "destructive" });
          } else if (plan.plans.length === 0) {
            toast({ title: `Sale Bill ${saleNumber} saved`, description: "No item of the sale order is on this bill, so the order is still pending." });
          }
          void queryClient.invalidateQueries({ queryKey: ["sale-orders-list"] });
          void queryClient.invalidateQueries({ queryKey: ["sale-orders-stats"] });
          void queryClient.invalidateQueries({ queryKey: ["sale-order-pending-items"] });
          void queryClient.invalidateQueries({ queryKey: ["sale-bill-linkable-orders"] });
        }
        if (linkedSaleOrderId && !saleOrderSource?.orders.some((o) => o.id === linkedSaleOrderId)) {
          await linkSaleOrderAfterSave(saleData.id, saleNumber);
        }
        setLinkedSaleOrderId("");

        // Bill made from a website order (Order Book → Make bill → In Sale Bill): mark it Billed.
        const websiteOrderId = billingWebsiteOrderRef.current;
        setBillingWebsiteOrderId(null);
        if (websiteOrderId && currentOrganization?.id) {
          const websiteOrgId = currentOrganization.id;
          void markWebsiteOrderBilled(websiteOrderId, saleData.id).then((ok) => {
            if (ok) {
              void queryClient.invalidateQueries({ queryKey: ["website_enquiries", websiteOrgId] });
              void queryClient.invalidateQueries({ queryKey: [WEBSITE_HELD_STOCK_QUERY_HEAD, websiteOrgId] });
            } else {
              toast({
                variant: "destructive",
                title: "Website order not marked Billed",
                description: "Set it to Billed in Website → Order Book.",
              });
            }
          });
        }

        // Bill made from a quotation: mark the quotation Confirmed (best effort, bill is already saved).
        const fromQuotation = fromQuotationRef.current;
        fromQuotationRef.current = null;
        if (fromQuotation && currentOrganization?.id) {
          const quotationOrgId = currentOrganization.id;
          void supabase
            .from("quotations")
            .update({ status: "confirmed" })
            .eq("id", fromQuotation.id)
            .eq("organization_id", currentOrganization.id)
            .then(({ error: qErr }) => {
              if (qErr) console.error("Quotation status update failed:", qErr);
              else invalidateQuotationViewsAfterSave(queryClient, quotationOrgId);
            });
        }

        // Salesman commission for the new bill (header or per-line salesman).
        void recordSaleCommission({ organizationId: currentOrganization.id, saleId: saleData.id });

        // Now show print dialog with saved data
        setSavedInvoiceData(invoiceDataForPrint);
        setShowPrintDialog(true);
      }
    } catch (error: any) {
      if (newSaleIdForRollback && !editingInvoiceId) {
        try {
          const { decision } = await evaluateEmptyHeaderRollback(supabase, newSaleIdForRollback);
          if (decision.action === "rollback_empty_header") {
            await softCancelEmptySaleHeader(supabase, newSaleIdForRollback, user?.id);
            toast({
              variant: "destructive",
              title: EMPTY_HEADER_ROLLBACK_TOAST.title,
              description: EMPTY_HEADER_ROLLBACK_TOAST.description,
            });
          } else {
            keepDraftOnFailure = false;
            console.error(
              "[SalesInvoice] skipped auto-rollback",
              decision.reason,
              newSaleIdForRollback,
            );
            toast({
              variant: "destructive",
              title: "Invoice was saved",
              description:
                "A follow-up step failed, but the invoice header was kept. Check Sales Dashboard and re-open if needed.",
            });
          }
        } catch (rollbackErr) {
          keepDraftOnFailure = false;
          console.error(
            "[SalesInvoice] auto-rollback guard failed — sale left in place",
            rollbackErr,
          );
        }
      }
      logError(
        {
          operation: 'sale_invoice_save',
          organizationId: currentOrganization?.id,
          additionalContext: {
            lineItemsCount: lineItems.length,
            customerId: selectedCustomerId,
            isEditMode: !!editingInvoiceId,
          },
        },
        error
      );
      console.error('Error saving invoice:', error);
      toast({
        variant: "destructive",
        title: "Error",
        description: isStatementTimeoutError(error)
          ? saleSaveTimeoutMessage()
          : (error?.message || "Failed to save invoice"),
      });
      setPaymentOverride(null);
      setCodSelected(false);
      if (draftSnapshotAtSave && keepDraftOnFailure) void saveDraft(draftSnapshotAtSave, false);
    } finally {
      clearTimeout(slowSaveTimer);
      setIsSaving(false);
    }
    } finally {
      savingLockRef.current = false;
    }
  };
  handleSaveInvoiceRef.current = handleSaveInvoice;

  const handlePrint = useReactToPrint({
    contentRef: printRef,
    pageStyle:
      saleInvoicePrintTemplate === "krishna-mobile-a5"
        ? `${getKrishnaA5HorizontalPrintPageStyle()}\n${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}`
        : undefined,
    onAfterPrint: () => {
      refreshInvoiceDashboardAfterPrint();
      toast({
        title: "Success",
        description: "Invoice printed successfully",
      });
      // Don't clear savedInvoiceData if viewing a navigated invoice (editingInvoiceId is set)
      // so that the Print button remains available for re-printing
      if (!editingInvoiceId) {
        setSavedInvoiceData(null);
      }
      setShowPrintDialog(false);
    },
  });

  const handlePrintInvoice = async () => {
    if (!savedInvoiceData || !currentOrganization?.id) return;
    // Hard guard: never print a blank invoice. Require an invoice number AND at least one item.
    const itemsForPrint = savedInvoiceData?.filledItems || [];
    if (!savedInvoiceData.invoiceNumber || itemsForPrint.length === 0) {
      toast({
        variant: "destructive",
        title: "Cannot Print",
        description: "Invoice data not ready yet. Please try again in a moment.",
      });
      return;
    }
    
    // Try QZ Tray direct print first
    if (isDirectPrintEnabled) {
      waitForPrintReady(printRef, async () => {
        const saleSettings = (settingsData as any)?.sale_settings;
        const billFormat = saleSettings?.sales_bill_format || 'a4';
        const paperSize = billFormat === 'thermal' ? '80mm' : billFormat === 'a5' ? 'A5' : 'A4';
        await directPrint(printRef.current, {
          context: 'sale',
          paperSize,
          onFallback: () => {
            handlePrint();
          },
          onSuccess: () => {
            refreshInvoiceDashboardAfterPrint();
            if (!editingInvoiceId) {
              setSavedInvoiceData(null);
            }
            setShowPrintDialog(false);
          },
        });
      });
      return;
    }
    
    // Fallback: browser print - wait for data + DOM + images
    waitForPrintReady(printRef, () => {
      handlePrint();
    });
  };

  const handleClosePrintDialog = () => {
    refreshInvoiceDashboardAfterPrint();
    setShowPrintDialog(false);
    
    // If editing, navigate back to dashboard
    if (editingInvoiceId) {
      setEditingInvoiceId(null);
      setOriginalItemsForEdit([]);
      resetPaidInvoiceGuard();
      navigate('/sales-invoice-dashboard', { state: { refreshSalesList: true } });
    }
    
    setSavedInvoiceData(null);
  };

  // Calculate totals
  const grossAmount = lineItems.reduce((sum, item) => sum + (item.salePrice * getMtrMultiplier(item)), 0);
  const lineItemDiscount = lineItems.reduce((sum, item) => {
    const baseAmount = item.salePrice * getMtrMultiplier(item);
    // Use discountAmount if set, otherwise calculate from discountPercent
    const discount = item.discountAmount > 0 
      ? item.discountAmount 
      : (item.discountPercent > 0 ? (baseAmount * item.discountPercent) / 100 : 0);
    return sum + discount + (item.markdownAmount || 0);
  }, 0);
  // Flat discount: Stack both percent and rupees discounts together
  const flatDiscountPercentAmount = (grossAmount * flatDiscountPercent) / 100;
  const flatDiscountAmount = flatDiscountPercentAmount + flatDiscountRupees;
  const totalDiscount = lineItemDiscount + flatDiscountAmount;
  // For the shop's "no points on a discounted bill" option: Disc % / Disc ₹ / bill discount are
  // given at billing; a markdown or a sale price below MRP is the product's own price.
  const markdownTotal = lineItems.reduce((sum, item) => sum + (item.markdownAmount || 0), 0);
  const pointsBillDiscount: PointsBillDiscount = {
    given: Math.max(0, lineItemDiscount - markdownTotal) + flatDiscountAmount,
    belowMrp:
      markdownTotal +
      lineItems.reduce((sum, item) => sum + Math.max(0, (item.mrp || 0) - item.salePrice) * getMtrMultiplier(item), 0),
  };
  const amountAfterDiscount = grossAmount - totalDiscount + otherCharges;
  // Each line's value after its own line discount: GST, the garment slab and the saved
  // bill-discount parts all split the bill discount over these (billDiscountShares.ts).
  const lineValueAfterLineDiscount = (item: LineItem) =>
    item.salePrice * getMtrMultiplier(item) - item.discountAmount - (item.markdownAmount || 0);
  // An exclusive line's total holds GST; its bill-discount share is before GST.
  const billDiscountShareWithGst = (share: number, gstPercent: number) =>
    taxType === "exclusive" ? share * (1 + (Number(gstPercent) || 0) / 100) : share;
  const lineValuesForBillDiscount = lineItems.map(lineValueAfterLineDiscount);
  const billDiscountRatio = billDiscountRatioFor(flatDiscountAmount, lineValuesForBillDiscount);
  billDiscountRatioRef.current = billDiscountRatio;
  const billDiscountRatioKey = Math.round(billDiscountRatio * 1e6);

  // A bill discount changes every line's per-piece price, so re-judge the garment
  // GST slab on all lines when it changes (lines keep their GST when the slab holds).
  // Also once a saved bill has loaded for edit: its flat discount loads together with its
  // lines, so the change above is skipped, and lines kept the GST they were saved with
  // (ARK COLLECTION, 26 Dec 2026: MRP 8,195 less 66% = 2,786 stayed at 5% while 7,995 was 18%,
  // e.g. a bill saved before the slab setting was on, or converted from a Sale Order).
  const lastSlabRecheckTickRef = useRef(0);
  useEffect(() => {
    if (isInitializingEditRef.current) return;
    if (!garmentGstSettings.garment_gst_rule_enabled) return;
    const afterEditLoad = slabRecheckTick !== lastSlabRecheckTickRef.current;
    lastSlabRecheckTickRef.current = slabRecheckTick;
    if (afterEditLoad) {
      const changedLines = lineItems.filter(
        (item) => item.productId && calculateLineTotal(item).gstPercent !== item.gstPercent,
      ).length;
      if (changedLines > 0) {
        toast({
          title: "GST slab re-checked",
          description: `${changedLines} line${changedLines === 1 ? "" : "s"} changed GST % for the price after discount. Save the bill to keep it.`,
        });
      }
    }
    setLineItems((prev) => {
      let changed = false;
      const next = prev.map((item) => {
        if (!item.productId) return item;
        const recalculated = calculateLineTotal(item);
        if (recalculated.gstPercent === item.gstPercent) return item;
        changed = true;
        return recalculated;
      });
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billDiscountRatioKey, garmentGstSettings.garment_gst_rule_enabled, slabRecheckTick]);
  
  const flatDiscountParts = splitOverLines(flatDiscountAmount, lineValuesForBillDiscount);
  const totalGST = lineItems.reduce((sum, item, index) => {
    const baseAmount = lineValuesForBillDiscount[index];
    // The bill discount, split over the lines' value after line discount (as POS does).
    const adjustedBase = Math.round((baseAmount - flatDiscountParts[index]) * 100) / 100;
    if (taxType === "inclusive") {
      // Extract GST from inclusive price
      return sum + Math.round((adjustedBase - (adjustedBase / (1 + item.gstPercent / 100))) * 100) / 100;
    } else {
      // Calculate GST on exclusive price
      return sum + Math.round((adjustedBase * item.gstPercent) / 100 * 100) / 100;
    }
  }, 0);
  
  // Points redemption
  const pointsRedemptionValue = calculateRedemptionValue(pointsToRedeem);
  /** Points + Redeem live in the footer after Round Off; the mini stats make room for them. */
  const showFooterPoints = !!selectedCustomerId && isPointsEnabled;
  const footerSepCls = "w-px h-8 bg-slate-600 shrink-0 mx-1 self-center";
  const netBeforeRoundOff = (taxType === "inclusive" ? amountAfterDiscount : amountAfterDiscount + totalGST) - pointsRedemptionValue;
  
  // Auto-calculate round-off to make final amount a whole number
  const calculatedRoundOff = Math.round(netBeforeRoundOff) - netBeforeRoundOff;
  
  // Auto-update roundOff when line items change. A saved bill opened for edit keeps its
  // saved round off while it still makes a whole-rupee total; once a change (items, discount,
  // Inclusive ↔ Exclusive) breaks that, it is worked out again, so Round + lines = Net on
  // screen, in the saved bill and on the print (999 inclusive → exclusive 1,048.95: round 0.05).
  useEffect(() => {
    if (isInitializingEditRef.current) return;
    // User typed a manual round-off — leave it untouched until the form is reset.
    if (isManualRoundOff) return;
    if (editingInvoiceId) {
      const withSavedRound = netBeforeRoundOff + roundOff;
      if (Math.abs(withSavedRound - Math.round(withSavedRound)) <= 0.01) return;
    }
    if (lineItems.filter(i => i.productId).length > 0) {
      const newRoundOff = parseFloat(calculatedRoundOff.toFixed(2));
      if (Math.abs(newRoundOff - roundOff) > 0.001) {
        setRoundOff(newRoundOff);
      }
    } else if (roundOff !== 0) {
      setRoundOff(0);
    }
  }, [netBeforeRoundOff, lineItems, editingInvoiceId, roundOff, isManualRoundOff]);
  
  const netAmount = Math.round(netBeforeRoundOff + roundOff);

  // ── Export (Excel / PDF) from the bottom bar ──────────────────────────────
  // A saved / opened invoice exports exactly what Print prints; an unsaved bill exports
  // what is on screen, marked DRAFT.
  const toExportLine = (item: any): SaleInvoiceExportLine => ({
    productName: item.productName || "",
    size: item.size || "",
    color: item.color || "",
    barcode: item.barcode || "",
    hsn: item.hsnCode || "",
    qty: Number(item.quantity) || 0,
    mrp: Number(item.mrp) || 0,
    rate: Number(item.salePrice) || 0,
    discountPercent: Number(item.discountPercent) || 0,
    gstPercent: Number(item.gstPercent) || 0,
    total: Number(item.lineTotal) || 0,
  });

  const filledLinesForExport = lineItems.filter((i) => i.productId !== "");
  const canExportInvoice = hasSavedPrintData || filledLinesForExport.length > 0;

  const buildSaleInvoiceExport = (): SaleInvoiceExportData | null => {
    const businessName =
      (settingsData as { business_name?: string } | null)?.business_name || currentOrganization?.name || "";
    if (hasSavedPrintData) {
      const saved = savedInvoiceData;
      const cust = saved.customer || selectedCustomer || {};
      return {
        businessName,
        billNo: String(saved.invoiceNumber),
        date: invoiceDate,
        customerName: cust.customer_name || "",
        customerPhone: cust.phone || "",
        customerAddress: cust.address || "",
        customerGstin: cust.gst_number || "",
        taxType,
        paymentMethod: formatInvoicePaymentModeFallback(saved.paymentMethod),
        notes: saved.notes || "",
        lines: (saved.filledItems as any[]).map(toExportLine),
        summary: [
          { label: "Gross", amount: Number(saved.grossAmount) || 0, always: true },
          { label: "Discount", amount: -(Number(saved.totalDiscount) || 0), always: true },
          { label: "Other Charges", amount: Number(saved.otherCharges) || 0 },
          { label: "Net Payable", amount: Number(saved.netAmount) || 0, always: true },
        ],
      };
    }
    if (filledLinesForExport.length === 0) return null;
    return {
      businessName,
      billNo: "DRAFT",
      date: invoiceDate,
      customerName: selectedCustomer?.customer_name || "",
      customerPhone: selectedCustomer?.phone || "",
      customerAddress: selectedCustomer?.address || "",
      customerGstin: selectedCustomer?.gst_number || "",
      taxType,
      paymentMethod: paymentOverride?.method ? formatInvoicePaymentModeFallback(paymentOverride.method) : null,
      notes,
      lines: filledLinesForExport.map(toExportLine),
      summary: [
        { label: "Gross", amount: grossAmount, always: true },
        { label: "Discount", amount: -totalDiscount, always: true },
        ...(taxType === "exclusive" ? [{ label: "GST", amount: totalGST }] : []),
        { label: "Other Charges", amount: otherCharges },
        { label: "Points Redeemed", amount: -pointsRedemptionValue },
        { label: "Round Off", amount: roundOff },
        { label: "Net Payable", amount: netAmount, always: true },
      ],
    };
  };

  const handleExportExcel = async () => {
    if (exportingAs) return;
    const data = buildSaleInvoiceExport();
    if (!data) return;
    setExportingAs("excel");
    try {
      await downloadSaleInvoiceExcel(data);
      toast({ title: "Excel exported", description: `${saleInvoiceExportFileBase(data.billNo, data.date)}.xlsx` });
    } catch (error) {
      console.error("Sale invoice Excel export failed:", error);
      toast({ variant: "destructive", title: "Export failed", description: "Could not create the Excel file." });
    } finally {
      setExportingAs(null);
    }
  };

  /** Purchase import file ("PT file"): the customer imports this bill as a Purchase Bill. */
  const handleExportPurchaseFile = async () => {
    if (exportingAs) return;
    const saved = hasSavedPrintData ? savedInvoiceData : null;
    const items: any[] = saved ? (saved.filledItems as any[]) : filledLinesForExport;
    if (items.length === 0) return;
    setExportingAs("purchase");
    try {
      const productIds = [...new Set(items.map((i) => i.productId).filter(Boolean))] as string[];
      const info = new Map<string, { category: string | null; brand: string | null; style: string | null; uom: string | null }>();
      for (let i = 0; i < productIds.length; i += 200) {
        const { data, error } = await supabase
          .from("products")
          .select("id, category, brand, style, uom")
          .in("id", productIds.slice(i, i + 200));
        if (error) throw error;
        (data || []).forEach((p) => info.set(p.id, p));
      }
      const supplierName =
        (settingsData as { business_name?: string } | null)?.business_name || currentOrganization?.name || "";
      const billNo = saved ? String(saved.invoiceNumber) : "DRAFT";
      await downloadPurchaseImportExcel({
        supplierName,
        billNo,
        date: invoiceDate,
        taxType: saved?.taxType ?? taxType,
        netAmount: saved ? Number(saved.netAmount) || 0 : netAmount,
        otherCharges: saved ? Number(saved.otherCharges ?? otherCharges) || 0 : otherCharges,
        roundOff: saved ? Number(saved.roundOff ?? roundOff) || 0 : roundOff,
        lines: items.map((item) => {
          const p = info.get(item.productId);
          return {
            ...toExportLine(item),
            category: p?.category || "",
            brand: p?.brand || item.brand || "",
            style: p?.style || "",
            uom: item.uom || p?.uom || "NOS",
          };
        }),
      });
      toast({
        title: "Purchase file exported",
        description: `${purchaseImportFileBase(billNo, invoiceDate)}.xlsx — customer can import it in Purchase Bill.`,
      });
    } catch (error) {
      console.error("Purchase import file export failed:", error);
      toast({ variant: "destructive", title: "Export failed", description: "Could not create the purchase file." });
    } finally {
      setExportingAs(null);
    }
  };

  const handleExportPdf = async () => {
    if (exportingAs) return;
    const billNo = hasSavedPrintData ? String(savedInvoiceData.invoiceNumber) : "DRAFT";
    if (!hasSavedPrintData) {
      if (filledLinesForExport.length === 0) return;
      setExportDraftData({
        invoiceNumber: "DRAFT",
        filledItems: filledLinesForExport,
        netAmount,
        grossAmount,
        totalDiscount,
        notes,
        otherCharges,
        shippingAddress,
        customer: selectedCustomer,
        b2bDetails: null,
        paymentMethod: paymentOverride?.method ?? null,
        ...crmPointsPrintSnapshot({
          crmEnabled: isPointsEnabled,
          customerId: selectedCustomerId,
          balanceBefore: customerPointsData?.balance || 0,
          pointsToRedeem,
          pointsEarned: calculatePoints(netAmount, pointsBillDiscount),
        }),
      });
    }
    setExportingAs("pdf");
    try {
      await new Promise<void>((resolve) => waitForPrintReady(printRef, resolve));
      if (!printRef.current) throw new Error("Invoice template not rendered");
      const settingsAny = settingsData as any;
      const blob = await captureElementToPdfBlob(printRef.current, {
        pageFormat: saleInvoicePdfPageFormat(settingsAny?.sale_settings?.sales_bill_format),
        thermalPaper: resolvePosThermalPaper(settingsAny?.bill_barcode_settings?.direct_print_sale_paper),
        mobileOptimized: window.innerWidth < 768,
      });
      const fileName = `${saleInvoiceExportFileBase(billNo, invoiceDate)}.pdf`;
      await deliverPdfBlob(blob, fileName, { preferDownload: true });
      toast({ title: "PDF exported", description: fileName });
    } catch (error) {
      console.error("Sale invoice PDF export failed:", error);
      toast({ variant: "destructive", title: "Export failed", description: "Could not create the PDF." });
    } finally {
      setExportingAs(null);
      setExportDraftData(null);
    }
  };

  // Industrial mode: will this bill take the party over its credit limit?
  const creditLimitCheck = useMemo(
    () =>
      checkCreditLimit({
        creditLimit: creditControl.limitAction !== "off" ? customerCreditTerms?.credit_limit : null,
        currentBalance: customerBalance || 0,
        billAmount: netAmount,
        paidNow: paymentOverride?.totalPaid ?? 0,
        originalBillAmount: editingInvoiceId ? originalNetAmount : 0,
      }),
    [creditControl.limitAction, customerCreditTerms?.credit_limit, customerBalance, netAmount, paymentOverride?.totalPaid, editingInvoiceId, originalNetAmount],
  );

  // Bills of this party unpaid past bill date + credit days (Settings → Sale decides warn or lock).
  const overdueSummary = useMemo(
    () =>
      summarizeOverdueBills(
        creditControl.overdueAction !== "off" ? customerOpenBills ?? [] : [],
        customerCreditTerms?.credit_days,
        {
          balanceCap: (customerBalance || 0) - (editingInvoiceId ? originalNetAmount || 0 : 0),
          skipBillId: editingInvoiceId,
        },
      ),
    [creditControl.overdueAction, customerOpenBills, customerCreditTerms?.credit_days, customerBalance, editingInvoiceId, originalNetAmount],
  );
  // Checked only when part of this bill stays unpaid (cash / UPI bills always save).
  const billLeavesCredit = netAmount - Math.max(0, paymentOverride?.totalPaid ?? 0) > 0.5;
  const limitCrossed = creditControl.limitAction !== "off" && creditLimitCheck.exceeded;
  const overdueHit = creditControl.overdueAction !== "off" && billLeavesCredit && overdueSummary.count > 0;

  // A "save anyway" answer covers only this party and amount.
  useEffect(() => {
    creditLimitAcknowledgedRef.current = false;
  }, [selectedCustomerId, netAmount]);

  // Industrial mode: due date = bill date + party credit days (new bills only).
  const creditDays = creditControl.autoDueDate ? customerCreditTerms?.credit_days ?? null : null;
  const invoiceDayKey = invoiceDate.toDateString();
  useEffect(() => {
    if (editingInvoiceId || creditDays == null) return;
    setDueDate(dueDateFromCreditDays(invoiceDate, creditDays));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- invoiceDayKey stands for invoiceDate
  }, [creditDays, invoiceDayKey, editingInvoiceId, selectedCustomerId]);

  // Persist Exclusive gross as MRP+GST (dashboard Sale Amount). Keep `grossAmount`
  // for on-screen discount math / UI — only the DB write uses this.
  const persistedGrossAmount =
    taxType === "exclusive" && totalGST > 0.005
      ? Math.round((grossAmount + totalGST) * 100) / 100
      : grossAmount;

  const creditLimitDialog = (
    <AlertDialog
      open={showCreditLimitDialog}
      onOpenChange={(open) => {
        if (!open) setShowCreditLimitDialog(false);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{limitCrossed ? "Credit limit crossed" : "Bills overdue"}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm">
              {limitCrossed && (
                <p>
                  {selectedCustomer?.customer_name || "This party"} has a credit limit of{" "}
                  <b>{formatInr(customerCreditTerms?.credit_limit || 0)}</b>. After this bill the balance will be{" "}
                  <b>{formatInr(creditLimitCheck.balanceAfter)}</b>, which is <b className="text-red-600">{formatInr(creditLimitCheck.overBy)}</b> over.
                </p>
              )}
              {overdueHit && (
                <p data-testid="credit-overdue-text">
                  {selectedCustomer?.customer_name || "This party"} has <b className="text-red-600">{formatInr(overdueSummary.amount)}</b> unpaid
                  in {overdueSummary.count} bill{overdueSummary.count === 1 ? "" : "s"} past {customerCreditTerms?.credit_days ?? 0} credit days
                  {overdueSummary.oldestBillNo ? <> (oldest {overdueSummary.oldestBillNo}, {overdueSummary.maxDays} days late)</> : null}.
                </p>
              )}
              <p>Take payment on this bill, or save it anyway.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              creditLimitAcknowledgedRef.current = true;
              setShowCreditLimitDialog(false);
              void handleSaveInvoice();
            }}
          >
            Save anyway
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  const saleExcelImportDialogs = (
    <>
      {showSaleExcelImport && (<Suspense fallback={null}>
        <ExcelImportDialog
          open={showSaleExcelImport}
          onClose={() => setShowSaleExcelImport(false)}
          targetFields={saleBillImportFields}
          onImport={handleSaleExcelImport}
          title="Import items to Sale Bill"
          sampleData={saleBillImportSampleData}
          sampleFileName={SALE_BILL_IMPORT_SAMPLE_FILE}
          importType="sale_bill"
        />
      </Suspense>)}
      <Dialog open={!!saleImportReport} onOpenChange={(open) => { if (!open) setSaleImportReport(null); }}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Excel import: check these rows</DialogTitle>
          </DialogHeader>
          {saleImportReport && (
            <div className="flex-1 min-h-0 flex flex-col gap-3">
              <p className="text-sm">
                Added <b>{saleImportReport.addedQty.toLocaleString("en-IN")}</b> pcs
                {saleImportReport.addedLines > 0 ? <> on <b>{saleImportReport.addedLines}</b> new lines</> : null}.{" "}
                <b className="text-red-600">{saleImportReport.skipped.length}</b> rows need a look (not added, or added short).
              </p>
              <div className="flex-1 min-h-0 overflow-auto border rounded">
                <table className="w-full text-sm">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1 w-16">Row</th>
                      <th className="text-left px-2 py-1">Barcode / Item</th>
                      <th className="text-left px-2 py-1">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {saleImportReport.skipped.map((r, i) => (
                      <tr key={`${r.rowNumber}-${i}`} className="border-t">
                        <td className="px-2 py-1 tabular-nums">{r.rowNumber}</td>
                        <td className="px-2 py-1">{r.label}</td>
                        <td className="px-2 py-1">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end">
                <Button onClick={() => setSaleImportReport(null)}>OK</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );

  const paidLineEditDialog = (
    <AlertDialog
      open={showPaidLineEditDialog}
      onOpenChange={(open) => {
        if (!open) {
          pendingPaidLineEditRef.current = null;
          setShowPaidLineEditDialog(false);
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Invoice already has payment</AlertDialogTitle>
          <AlertDialogDescription>
            {formatPaidInvoiceLineEditWarning(recordedReceiptAmount)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            onClick={() => {
              pendingPaidLineEditRef.current = null;
            }}
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              paidLineEditAcknowledgedRef.current = true;
              const proceed = pendingPaidLineEditRef.current;
              pendingPaidLineEditRef.current = null;
              setShowPaidLineEditDialog(false);
              proceed?.();
            }}
          >
            Continue
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  // Shared by the desktop and phone layouts (the phone layout had no customer list and a
  // New Customer dialog whose Create did nothing).
  type InvoicePickerCustomer = (typeof filteredCustomers)[number];
  const customerPickerProps = {
    open: openCustomerSearch,
    onOpenChange: setOpenCustomerSearch,
    search: customerSearchInput,
    onSearchChange: setCustomerSearchInput,
    customers: filteredCustomers,
    hasMore: !!hasMoreCustomers,
    loading: isCustomersLoading,
    error: isCustomersError,
    onRetry: () => void refetchCustomers(),
    getBalance: (customer: InvoicePickerCustomer) => getCustomerBalance(customer),
    getAdvance: (customerId: string) => getCustomerAdvance(customerId),
    onPick: (customer: InvoicePickerCustomer) => {
      setSelectedCustomerId(customer.id);
      setSelectedCustomer(customer);
      if (customer.id !== selectedCustomerId) setShippingAddress("");
      setPointsToRedeem(0);
      setOpenCustomerSearch(false);
      setCustomerSearchInput("");
    },
    onCreateFromSearch: (search: string) => {
      const searchVal = search.trim();
      const isPhone = /^\d{10,}$/.test(searchVal.replace(/\D/g, ''));
      setNewCustomerPrefill({
        customer_name: isPhone ? "" : searchVal,
        phone: isPhone ? searchVal : "",
      });
      setOpenCustomerSearch(false);
      setOpenCustomerDialog(true);
    },
  };

  const printConfirmDialog = (
        <AlertDialog
          open={showPrintDialog}
          onOpenChange={(open) => {
            if (!open) handleClosePrintDialog();
            else setShowPrintDialog(true);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Print Invoice?</AlertDialogTitle>
              <AlertDialogDescription>
                Invoice {savedInvoiceData?.invoiceNumber} has been saved successfully.
                Would you like to print it now?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={handleClosePrintDialog}>
                Skip
              </AlertDialogCancel>
              <AlertDialogAction onClick={(e) => { e.preventDefault(); handlePrintInvoice(); }}>
                Print Now
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
  );

  const createCustomerDialog = (
        <CustomerCreateDialog
          open={openCustomerDialog}
          onOpenChange={setOpenCustomerDialog}
          initialValues={newCustomerPrefill}
          onExistingCustomerSelect={handleSelectExistingCustomerFromAddDialog}
          onCreated={(customer) => {
            setSelectedCustomerId(customer.id);
            setSelectedCustomer(customer);
            setShippingAddress("");
          }}
        />
  );

  if (isMobile) {
    const filledItems = lineItems.filter(i => i.productId !== '');
    const totalQty = filledItems.reduce((s, i) => s + (i.quantity || 0), 0);
    return (
      <div className="flex flex-col min-h-screen bg-muted/30 pos-desktop-readable">
        <MobilePageHeader
          title={editingInvoiceId ? "Edit Invoice" : "Sales Invoice"}
          subtitle={savedInvoiceData?.sale_number || nextInvoicePreview || "NEW"}
          backTo="/sales-invoice-dashboard"
        />

        <div className="flex-1 overflow-y-auto pb-40 space-y-3 px-4 pt-3">
          {/* Customer Section */}
          <div className="bg-background rounded-2xl p-3.5 border border-border/40 shadow-sm space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Customer</p>
            <div className="flex gap-2">
              <SalesInvoiceCustomerPicker
                {...customerPickerProps}
                trigger={
                  <button
                    type="button"
                    className="flex-1 min-w-0 h-10 rounded-xl border border-border bg-muted/30 px-3 text-left text-sm"
                  >
                    {selectedCustomer ? (
                      <span className="font-medium text-foreground">{selectedCustomer.customer_name} {selectedCustomer.phone ? `· ${selectedCustomer.phone}` : ''}</span>
                    ) : (
                      <span className="text-muted-foreground">Tap to select customer…</span>
                    )}
                  </button>
                }
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-10 w-10 shrink-0 rounded-xl"
                onClick={() => setOpenCustomerDialog(true)}
                aria-label="New customer"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Barcode / Product Search */}
          <div className="bg-background rounded-2xl p-3.5 border border-border/40 shadow-sm space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Add Items</p>
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={barcodeInputRef}
                  placeholder="Scan barcode or search product…"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={handleBarcodeSearch}

                  className="pl-10 h-11 text-base rounded-xl"
                  autoComplete="off"
                  autoCapitalize="off"
                />
                {isSearching && (
                  <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
                )}
              </div>
              <CameraScanButton
                onBarcodeScanned={(barcode) => {
                  const trimmed = barcode.trim();
                  if (!trimmed) return;
                  markSubmitted(trimmed);
                  cancelAutoSubmit();
                  setSearchInput("");
                  searchAndAddProduct(trimmed);
                  setTimeout(() => barcodeInputRef.current?.focus(), 50);
                }}
                className="h-11 w-11 rounded-xl shrink-0"
              />
            </div>
            {/* Mobile Search Results Dropdown */}
            {productSearchResults.length > 0 && searchInput.length >= 2 && (
              <div className="bg-popover border border-border rounded-xl shadow-lg max-h-72 overflow-auto -mx-0.5">
                {wholesaleSearchOn ? wholesaleSearchGroups.slice(0, 50).map((group) => {
                  const { product } = group.first;
                  const stockDisp = displaySaleStockQty(product.product_type, group.totalStock);
                  return (
                  <button
                    key={group.key}
                    type="button"
                    onClick={() => pickWholesaleSearchGroup(group)}
                    className="w-full text-left px-3.5 py-2.5 border-b border-border/30 last:border-0 active:bg-accent/70 transition-colors"
                  >
                    <div className="flex justify-between items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{product.product_name}</p>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          {group.sizeGroups.map((sg) => (
                            <span key={sg.key} className="text-[11px] bg-primary/10 text-primary px-1.5 py-0.5 rounded font-semibold">
                              {sg.label}
                            </span>
                          ))}
                          {group.mrps.length > 0 && (
                            <span className="text-[11px] bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded font-semibold tabular-nums">
                              {formatSearchMrpList(group.mrps)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={cn("text-[11px] font-medium", stockDisp > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")}>
                          Stock: {stockDisp}
                        </p>
                      </div>
                    </div>
                  </button>
                  );
                }) : productSearchResults.slice(0, 50).map(({ product, variant }) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => addProductToInvoice(product, variant)}
                    className="w-full text-left px-3.5 py-2.5 border-b border-border/30 last:border-0 active:bg-accent/70 transition-colors"
                  >
                    <div className="flex justify-between items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{product.product_name}</p>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          {product.brand && <span className="text-[11px] bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border border-blue-200 dark:border-blue-800 px-1.5 py-0.5 rounded">{product.brand}</span>}
                          {product.category && <span className="text-[11px] bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 border border-purple-200 dark:border-purple-800 px-1.5 py-0.5 rounded">{product.category}</span>}
                          {product.style && <span className="text-[11px] bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 border border-amber-200 dark:border-amber-800 px-1.5 py-0.5 rounded">{product.style}</span>}
                          {(variant.color || product.color) && (variant.color || product.color) !== '-' && <span className="text-[11px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded">{variant.color || product.color}</span>}
                          {variant.size && <span className="text-[11px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded font-mono">Size: {variant.size}</span>}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-muted-foreground">
                          {variant.barcode && <span className="font-mono">{variant.barcode}</span>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-primary">₹{variant.sale_price}</p>
                        {(() => {
                          const stockDisp = displaySaleStockQty(product.product_type, variant.stock_qty);
                          return (
                        <p className={cn("text-[11px] font-medium", stockDisp > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")}>
                          Stock: {stockDisp}
                        </p>
                          );
                        })()}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
            {!isSearching && productSearchResults.length === 0 && searchInput.length >= 2 && (
              <p className="text-xs text-muted-foreground text-center py-2">No products found</p>
            )}
          </div>

          {/* Items list */}
          {filledItems.length > 0 && (
            <div className="bg-background rounded-2xl border border-border/40 shadow-sm overflow-hidden">
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border/30">
                <p className="text-xs font-semibold text-foreground">Items ({filledItems.length})</p>
                <p className="text-xs text-muted-foreground">{totalQty} pcs total</p>
              </div>
              <div className="divide-y divide-border/20">
                {filledItems.map((item) => {
                  const realIdx = lineItems.indexOf(item);
                  return (
                    <div key={item.id} className="flex items-center justify-between px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground truncate">{item.productName}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {item.size ? `${item.size} · ` : ""}{item.color || ""} × ₹{Math.round(item.salePrice || item.mrp || 0)}
                        </p>
                        <SaleLineStockBadge view={liveStockFor(item)} />
                        <div className="flex items-center gap-2 mt-1">
                          <button onClick={() => {
                            const updated = [...lineItems];
                            if (updated[realIdx].quantity > 1) { const newItem = { ...updated[realIdx], quantity: updated[realIdx].quantity - 1 }; updated[realIdx] = calculateLineTotal(newItem); setLineItems(updated); rebuildStagedQtyByVariantRef(updated); }
                          }} className="w-8 h-8 bg-muted rounded-lg text-base font-bold flex items-center justify-center active:scale-90 touch-manipulation">−</button>
                          <span className="w-8 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
                          <button onClick={() => {
                            const updated = [...lineItems];
                            const newItem = { ...updated[realIdx], quantity: updated[realIdx].quantity + 1 }; updated[realIdx] = calculateLineTotal(newItem);
                            setLineItems(updated);
                            rebuildStagedQtyByVariantRef(updated);
                          }} className="w-8 h-8 bg-muted rounded-lg text-base font-bold flex items-center justify-center active:scale-90 touch-manipulation">+</button>
                        </div>
                      </div>
                      <div className="text-right shrink-0 ml-3">
                        <p className="text-sm font-bold text-foreground tabular-nums">₹{Math.round(item.lineTotal || 0).toLocaleString("en-IN")}</p>
                        <button onClick={() => {
                          const cleared = lineItems.map((li, i) => i === realIdx ? { ...li, productId: '', variantId: '', productName: '', quantity: 0, lineTotal: 0 } : li);
                          setLineItems(cleared);
                          rebuildStagedQtyByVariantRef(cleared);
                        }} className="text-[10px] text-destructive font-medium mt-1">Remove</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Total summary */}
          {filledItems.length > 0 && (
            <div className="bg-background rounded-2xl p-3.5 border border-border/40 shadow-sm space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-medium tabular-nums">₹{Math.round(grossAmount).toLocaleString("en-IN")}</span>
              </div>
              {totalDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Discount</span>
                  <span className="font-medium text-emerald-600 tabular-nums">− ₹{Math.round(totalDiscount).toLocaleString("en-IN")}</span>
                </div>
              )}
              {totalGST > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">GST ({taxType})</span>
                  <span className="font-medium tabular-nums">₹{Math.round(totalGST).toLocaleString("en-IN")}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold pt-1 border-t border-border/30">
                <span>Total</span>
                <span className="tabular-nums">₹{netAmount.toLocaleString("en-IN")}</span>
              </div>
            </div>
          )}
        </div>

        {/* Fixed bottom save bar */}
        <div className="fixed bottom-0 left-0 right-0 bg-background border-t border-border p-4 space-y-2 z-30" style={{ paddingBottom: "env(safe-area-inset-bottom, 16px)" }}>
          <button
            onClick={() => handleSaveInvoice()}
            disabled={isSaving || savingLockRef.current || !lineItems.some(i => i.productId)}
            className="w-full bg-primary text-primary-foreground rounded-xl h-12 font-semibold text-sm flex items-center justify-center gap-2 active:scale-95 touch-manipulation shadow-sm disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {isSaving ? "Saving…" : `Save Invoice${filledItems.length > 0 ? ` · ₹${netAmount.toLocaleString("en-IN")}` : ""}`}
          </button>
        </div>

        {/* All existing dialogs */}
        {createCustomerDialog}
        {paidLineEditDialog}
        {creditLimitDialog}
        {saleExcelImportDialogs}
        {printConfirmDialog}
        {wholesaleSearchOn ? (
          <SaleColourSizeMatrixDialog open={showSizeGrid} onClose={() => { setShowSizeGrid(false); setSizeGridLoading(false); }} product={sizeGridProduct} variants={sizeGridVariants} onConfirm={(items) => void handleSizeGridConfirm(items)} sizeGroupNames={sizeGroupNames} sizeGroupParts={sizeGroupParts} validateStock={!allowNegativeStock} isLoading={sizeGridLoading} />
        ) : (
          <SizeGridDialog open={showSizeGrid} onClose={() => { setShowSizeGrid(false); setSizeGridLoading(false); }} product={sizeGridProduct} variants={sizeGridVariants} onConfirm={handleSizeGridConfirm} showStock validateStock={!allowNegativeStock} title="Enter Size-wise Qty" isLoading={sizeGridLoading} allowMultiColor={noBarcodeMode} />
        )}
        <div style={{ position: 'absolute', left: '-9999px', top: 0 }}>
          {savedInvoiceData?.invoiceNumber && (savedInvoiceData?.filledItems?.length ?? 0) > 0 ? (
            <InvoiceWrapper customerId={savedInvoiceData?.customer?.id || selectedCustomer?.id || null} ref={printRef} template={effectiveInvoicePrintTemplate} billNo={savedInvoiceData.invoiceNumber} date={invoiceDate} dueDate={dueDate} customerName={savedInvoiceData?.customer?.customer_name || selectedCustomer?.customer_name || ""} customerAddress={savedInvoiceData?.customer?.address || selectedCustomer?.address || ""} shippingAddress={savedInvoiceData?.shippingAddress || ""} customerMobile={savedInvoiceData?.customer?.phone || selectedCustomer?.phone || ""} customerGSTIN={savedInvoiceData?.customer?.gst_number || selectedCustomer?.gst_number || ""} customerTransportDetails={savedInvoiceData?.customer?.transport_details || selectedCustomer?.transport_details || ""} b2bDetails={savedInvoiceData?.b2bDetails as SaleB2BDetails | null | undefined} items={(savedInvoiceData.filledItems).map((item: any, index: number) => ({ sr: index + 1, particulars: item.productName, productId: item.productId, size: item.size, barcode: item.barcode || "", hsn: item.hsnCode || "", sp: item.salePrice, mrp: item.mrp, qty: item.quantity, rate: item.salePrice, total: item.lineTotal, color: item.color || "", gstPercent: item.gstPercent || 0, discountPercent: ((item.markdownPercent || 0) > 0 ? persistedLineDiscount(item).discount_percent : item.discountPercent) || 0 }))} subTotal={savedInvoiceData?.grossAmount ?? grossAmount} discount={savedInvoiceData?.totalDiscount ?? totalDiscount} grandTotal={savedInvoiceData?.netAmount ?? netAmount} notes={savedInvoiceData?.notes ?? notes} pointsBalance={savedInvoiceData?.pointsBalance} pointsRedeemed={savedInvoiceData?.pointsRedeemed} otherCharges={savedInvoiceData?.otherCharges ?? otherCharges} roundOff={savedInvoiceData?.roundOff ?? roundOff} paymentMethod={formatInvoicePaymentModeFallback(savedInvoiceData?.paymentMethod)} taxType={savedInvoiceData?.taxType ?? taxType} financerDetails={financerDetails} />
          ) : <div ref={printRef} />}
        </div>
        {historyProduct && currentOrganization && <ProductHistoryDialog isOpen={!!historyProduct} onClose={() => setHistoryProduct(null)} productId={historyProduct.id} productName={historyProduct.name} organizationId={currentOrganization.id} />}
        {pendingPriceSelection && <PriceSelectionDialog open={showPriceSelectionDialog} onOpenChange={(open) => { setShowPriceSelectionDialog(open); if (!open) setPendingPriceSelection(null); }} productName={pendingPriceSelection.product?.product_name || ''} size={pendingPriceSelection.variant?.size || ''} masterPrice={pendingPriceSelection.masterPrice} lastPurchasePrice={pendingPriceSelection.lastPurchasePrice} customerPrice={pendingPriceSelection.customerPrice} onSelect={(source, prices) => { const { product, variant, addOptions } = pendingPriceSelection; setShowPriceSelectionDialog(false); setPendingPriceSelection(null); addProductToInvoice(product, variant, prices, addOptions); }} />}
        <QuickServiceProductDialog
          open={showQuickServiceDialog}
          onOpenChange={(open) => {
            setShowQuickServiceDialog(open);
            if (!open) {
              setQuickServiceProductForAdd(null);
              setQuickServiceCode("");
              setTimeout(() => barcodeInputRef.current?.focus(), 50);
            }
          }}
          serviceCode={quickServiceCode}
          productName={quickServiceProductForAdd?.product?.product_name}
          {...quickQtyDialogValues}
          onAdd={handleQuickQtyDialogAdd}
        />
        <StockIssueAlertDialog
          open={showStockIssueDialog}
          onOpenChange={(open) => {
            setShowStockIssueDialog(open);
            if (!open) setTimeout(() => barcodeInputRef.current?.focus(), 50);
          }}
          issue={stockIssuePresentation}
        />
      </div>
    );
  }

  const lastInvoiceInfo = lastInvoice ? (
    <>
      <span className="text-white/50">Last:</span>
      <span className="text-blue-300 font-mono font-bold text-[11px]">{lastInvoice.sale_number}</span>
      <span className="text-white/25">|</span>
      <span className="text-white/50">Qty:</span>
      <span className="text-white font-bold">{lastInvoice.total_qty}</span>
      <span className="text-white/25">|</span>
      <span className="text-white font-bold">₹{Math.round(lastInvoice.net_amount || 0).toLocaleString('en-IN')}</span>
      <span className="text-white/25">|</span>
      <span className="text-white/70 truncate">{lastInvoice.customer_name}</span>
    </>
  ) : (
    <span className="text-white/40">No invoices yet</span>
  );
  const onSearchInvoiceKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const searchVal = (e.target as HTMLInputElement).value.trim();
      if (!searchVal) return;
      const input = e.target as HTMLInputElement;
      reportIfFails(
        (async () => {
          const ids = await ensureInvoiceIds();
          const match = ids.find(inv =>
            inv.sale_number?.toLowerCase() === searchVal.toLowerCase() ||
            inv.sale_number?.toLowerCase().includes(searchVal.toLowerCase())
          );
          if (match) {
            setNavInvoiceIndex(ids.indexOf(match));
            input.value = '';
            await loadInvoiceById(match.id);
          } else {
            toast({ variant: 'destructive', title: 'Not Found', description: `Invoice "${searchVal}" not found` });
          }
        })(),
        "open the invoice",
      );
    }
  };

  return (
    <TooltipProvider delayDuration={200}>
    <div className={cn(entryPageShellClass, "sale-bill-workspace bg-slate-50 dark:bg-background sale-bill-readable bill-text-premium")} data-entry-form>
      <BillQuickTabs />
      {/* Professional Header Bar */}
      <header className="bg-gradient-to-r from-slate-900 to-slate-800 shrink-0 flex flex-col">
        <div className={cn("entry-page-header-row h-[52px] flex items-center gap-2", entryPageSectionX)}>
          <div className={cn("entry-page-header-leading flex items-center gap-2 sm:gap-3 min-w-0", !editingInvoiceId && "min-[1800px]:!basis-auto min-[1800px]:!shrink-0")}>
            <Button variant="ghost" size="sm" onClick={() => navigate('/sales-invoice-dashboard', { state: { refreshSalesList: true } })}
              title="Sales Invoice list"
              className="h-8 shrink-0 text-white/70 hover:text-white hover:bg-white/10 border border-white/15 text-xs gap-1.5">
              <ChevronLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Sales List</span>
            </Button>
            <div className="w-px h-6 bg-white/15 shrink-0" />
            <span className="text-white font-bold text-[15px] whitespace-nowrap hidden md:inline">
              {editingInvoiceId ? 'Edit Invoice' : 'Sales Invoice'}
            </span>
            <span className="bg-blue-600 text-white font-mono text-[11px] font-bold px-3 py-1 rounded-md shrink-0">
              {editingInvoiceId && allInvoiceIds?.[navInvoiceIndex ?? -1]?.sale_number
                ? allInvoiceIds[navInvoiceIndex!].sale_number
                : (savedInvoiceData?.sale_number || 'NEW')}
            </span>
            {(saleWindowInstance > 1 || saleWindowsOpenCount > 1) && (
              <span
                data-testid="sale-window-badge"
                className="bg-amber-500/90 text-slate-900 text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0 whitespace-nowrap"
                title={`Sale Bill window ${saleWindowInstance} — switch windows with Alt+W`}
              >
                Window {saleWindowInstance}
              </span>
            )}
            {navInvoiceIndex !== null && allInvoiceIds && (
              <span className="text-white/50 text-xs hidden lg:inline shrink-0">
                {navInvoiceIndex + 1} of {allInvoiceIds.length}
              </span>
            )}
            {isLoadingNavInvoice && <Loader2 className="h-4 w-4 animate-spin text-white/60 shrink-0" />}
          </div>

          {/* PC: last invoice + Search Invoice sit in the header row (was a 34px row of its own). */}
          {!editingInvoiceId && (
            <div className="hidden lg:flex min-w-0 shrink items-center justify-end gap-2 text-[12px]" data-testid="sale-bill-header-last-invoice">
              <div
                className="hidden min-[1800px]:flex items-center gap-2 min-w-0 overflow-hidden whitespace-nowrap"
                title={lastInvoice ? `Last: ${lastInvoice.sale_number} · Qty ${lastInvoice.total_qty} · ₹${Math.round(lastInvoice.net_amount || 0).toLocaleString('en-IN')} · ${lastInvoice.customer_name}` : undefined}
              >
                {lastInvoiceInfo}
              </div>
              {/* Below 1536px, and 1800-2047px (button names + company name on the bar), the box folds into a search button so the title and bill no. keep their room. */}
              {!headerInvoiceSearchOpen && (
                <button
                  type="button"
                  className="2xl:max-[1799px]:hidden min-[2048px]:hidden h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-md border border-white/15 text-white/70 hover:text-white hover:bg-white/10"
                  title="Search Invoice"
                  aria-label="Search Invoice"
                  data-testid="sale-bill-search-invoice-open"
                  onClick={() => setHeaderInvoiceSearchOpen(true)}
                >
                  <Search className="h-4 w-4" />
                </button>
              )}
              <div className={cn("relative items-center w-[170px] shrink-0", headerInvoiceSearchOpen ? "flex" : "hidden 2xl:max-[1799px]:flex min-[2048px]:flex")}>
                <Search className="absolute left-2 h-3.5 w-3.5 text-white/40" />
                <input
                  autoFocus={headerInvoiceSearchOpen}
                  onBlur={() => setHeaderInvoiceSearchOpen(false)}
                  placeholder="Search Invoice & Enter"
                  data-testid="sale-bill-search-invoice"
                  title={lastInvoice ? `Last: ${lastInvoice.sale_number} · Qty ${lastInvoice.total_qty} · ₹${Math.round(lastInvoice.net_amount || 0).toLocaleString('en-IN')} · ${lastInvoice.customer_name ?? ''}` : undefined}
                  className="no-uppercase h-[28px] w-full bg-white/10 border border-white/15 rounded text-[11px] text-white font-mono pl-7 pr-2 placeholder:text-white/30 focus:outline-none focus:ring-1 focus:ring-blue-400/50 focus:bg-white/15"
                  onKeyDown={onSearchInvoiceKeyDown}
                />
              </div>
            </div>
          )}

          <div className="entry-page-header-actions flex items-center gap-0.5 shrink-0">
            <SaleBillShortcutBar
              hasCustomer={!!selectedCustomerId}
              onOpenLedger={() => setShowCustomerHistory(true)}
            />
            <div className="w-px h-6 bg-white/20 mx-1" />
            <Button variant="ghost" size="sm" onClick={handleLastInvoice}
              disabled={isLoadingNavInvoice || (allInvoiceIds !== undefined && allInvoiceIds.length === 0)}
              className="h-8 text-white hover:text-white hover:bg-white/20 border border-white/30 text-xs gap-1.5 w-8 p-0"
              title="Last Record">
              <SkipBack className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="sm" onClick={handlePreviousInvoice}
              disabled={isLoadingNavInvoice || navInvoiceIndex === null || navInvoiceIndex >= (allInvoiceIds?.length || 0) - 1}
              className="h-8 text-white hover:text-white hover:bg-white/20 border border-white/30 text-xs gap-1.5 w-8 p-0"
              title="Previous">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="sm" onClick={handleNextInvoice}
              disabled={isLoadingNavInvoice || navInvoiceIndex === null || navInvoiceIndex <= 0}
              className="h-8 text-white hover:text-white hover:bg-white/20 border border-white/30 text-xs gap-1.5 w-8 p-0"
              title="Next">
              <ChevronRight className="h-4 w-4" />
            </Button>
            <div className="w-px h-6 bg-white/20 mx-1" />
            <Button variant="ghost" size="sm" onClick={() => {
                const emptyRows = Array(7).fill(null).map((_, i) => ({
                  id: `row-${i}`, productId: '', variantId: '', productName: '', size: '', barcode: '', color: '',
                  quantity: 0, box: '', mrp: 0, salePrice: 0, discountPercent: 0, discountAmount: 0, gstPercent: 0, lineTotal: 0, hsnCode: '',
                }));
                setLineItems(emptyRows);
                rebuildStagedQtyByVariantRef(emptyRows);
                setSelectedCustomerId("");
                setSelectedCustomer(null);
                setInvoiceDate(new Date());
                setDueDate(new Date());
                setPaymentTerm("");
                setB2bForm(EMPTY_SALE_B2B_FORM);
                setTermsConditions("");
                setNotes("");
                setShippingAddress("");
                setShippingInstructions("");
                setEditingInvoiceId(null);
                setDuplicateOf(null);
                setBillingWebsiteOrderId(null);
                setOriginalItemsForEdit([]);
                resetPaidInvoiceGuard();
                setSavedInvoiceData(null);
                setFlatDiscountPercent(0);
                setFlatDiscountRupees(0);
                setOtherCharges(0);
                setRoundOff(0);
                setIsManualRoundOff(false);
                setSalesman("");
                setPackedBy("");
                loadedB2bRawRef.current = null;
                setNavInvoiceIndex(null);
                setShowNotesSection(false);
                setShowPrintDialog(false);
                setPointsToRedeem(0);
                setSearchInput("");
                setProductSearchResults([]);
                reportIfFails(deleteDraft(), "clear the draft", { silent: true });
                savingLockRef.current = false;
              }}
              className="h-8 text-white hover:text-white hover:bg-white/20 border border-white/30 text-xs gap-1 px-2 sm:px-2.5"
              title="New Bill">
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">New</span>
            </Button>
            <Button variant="ghost" size="sm"
              data-testid="sale-new-window"
              onClick={() => {
                if (!openNewWindow("sales-invoice")) {
                  toast({
                    title: windowStripFull && !allSaleWindowsOpen ? `${MAX_WINDOWS} windows are already open` : "All Sale Bill windows are open",
                    description: windowStripFull && !allSaleWindowsOpen
                      ? "Close a window in the blue bar at the top (×) to open another Sale Bill."
                      : `Up to ${MULTI_WINDOW_PAGES["sales-invoice"].max} Sale Bills can be open at once. Close one (Ctrl+W) or switch with Alt+W.`,
                  });
                }
              }}
              disabled={!canOpenAnotherSaleWindow}
              className="h-8 text-white hover:text-white hover:bg-white/20 border border-white/30 text-xs gap-1 px-2 sm:px-2.5 disabled:opacity-40"
              title={canOpenAnotherSaleWindow
                ? "Open another Sale Bill window (this bill stays open in the background — switch with Alt+W)"
                : allSaleWindowsOpen
                  ? `All ${MULTI_WINDOW_PAGES["sales-invoice"].max} Sale Bill windows are open — switch with Alt+W`
                  : `${MAX_WINDOWS} windows are open — close one in the blue bar at the top to open another Sale Bill`}>
              <CopyPlus className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">New Window</span>
            </Button>
            <Button variant="ghost" size="sm"
              data-testid="sale-close-window"
              onClick={() => {
                const hasItems = lineItems.some((item) => item.productId !== "");
                // Extra windows (2, 3) lose their unsaved bill on close; window 1 keeps its draft.
                if (hasItems && saleWindowInstance > 1 &&
                  !window.confirm(`Close Sale Bill window ${saleWindowInstance}? The unsaved bill in this window will be removed.`)) {
                  return;
                }
                closeTabWindow(saleWindowId, "sales-invoice-dashboard");
              }}
              className="h-8 w-8 p-0 text-white hover:text-white hover:bg-red-500/80 border border-white/30"
              title={saleWindowsOpenCount > 1
                ? `Close Sale Bill window ${saleWindowInstance} (Ctrl+W)`
                : "Close this Sale Bill window (Ctrl+W)"}
              aria-label="Close Sale Bill window">
              <X className="h-4 w-4" />
            </Button>
            {(editingInvoiceId || savedInvoiceData) && (
              <>
                <div className="w-px h-6 bg-white/20 mx-1" />
                <Button size="sm" onClick={handlePrintInvoice}
                  className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white border-0 text-xs gap-1.5">
                  <Printer className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Print</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Narrow screens: last invoice + Search Invoice on their own row (PC: in the header row above). */}
        {!editingInvoiceId && (
          <div className={cn("lg:hidden h-[34px] bg-slate-800/80 border-t border-white/10 flex items-center justify-between gap-2 text-[12px]", entryPageSectionX)}>
            <div className="flex items-center gap-2 min-w-0 overflow-hidden">
              {lastInvoiceInfo}
            </div>
            <div className="relative flex items-center">
              <Search className="absolute left-2 h-3.5 w-3.5 text-white/40" />
              <input
                placeholder="Search Invoice & Enter"
                data-testid="sale-bill-search-invoice"
                className="no-uppercase h-[26px] w-[200px] bg-white/10 border border-white/15 rounded text-[11px] text-white font-mono pl-7 pr-2 placeholder:text-white/30 focus:outline-none focus:ring-1 focus:ring-blue-400/50 focus:bg-white/15"
                onKeyDown={onSearchInvoiceKeyDown}
              />
            </div>
          </div>
        )}
      </header>

      {/* Main content area */}
      <main className={entryPageMainClass}>

      {/* Invoice & Customer Details Section */}
      <section className={cn("sale-bill-details-section bg-white border-b border-slate-100 py-2 shrink-0 shadow-sm", entryPageSectionX)}>

        <div
          className={cn(
            "grid grid-cols-2 md:grid-cols-3 gap-4 items-start entry-vasy-key-fields",
            // One row on desktop: Customer (two tracks, room for its buttons), then narrower Invoice
            // No and Date, then Tax Type, Salesman, Sale Order No. Industrial mode adds Supply type,
            // godowns add Dispatch from (one more 1fr track each).
            [
              "md:grid-cols-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.92fr)_repeat(3,minmax(0,1fr))] lg:gap-3",
              "md:grid-cols-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.92fr)_repeat(4,minmax(0,1fr))] lg:gap-3",
              "md:grid-cols-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.92fr)_repeat(5,minmax(0,1fr))] lg:gap-3",
            ][(industrialMode.enabled ? 1 : 0) + (saleGodown.visible ? 1 : 0)],
          )}
        >
          {/* Customer Selection */}
          <div className="col-span-2 md:col-span-1 lg:col-span-2 entry-key-field entry-key-field--party">
            <Label className="entry-key-label text-[13px] font-semibold text-slate-500 mb-1 block">Customer <span className="text-red-500">*</span></Label>
            <div className="flex gap-1.5">
              <SalesInvoiceCustomerPicker
                {...customerPickerProps}
                trigger={
                  <Button
                    variant="outline"
                    role="combobox"
                    aria-expanded={openCustomerSearch}
                    className="flex-1 min-w-0 justify-between h-11 text-base font-semibold"
                    title={selectedCustomer ? `${selectedCustomer.customer_name}${selectedCustomer.phone ? ` - ${selectedCustomer.phone}` : ''}` : undefined}
                  >
                    {selectedCustomer ? (
                      <span className="truncate">{selectedCustomer.customer_name}{selectedCustomer.phone ? ` - ${selectedCustomer.phone}` : ''}</span>
                    ) : (
                      <span className="truncate text-muted-foreground">Search customer by name, phone...</span>
                    )}
                    <Search className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                }
              />
              <Button variant="outline" size="icon" className="h-9 w-9 shrink-0" onClick={() => setOpenCustomerDialog(true)}>
                <Plus className="h-4 w-4" />
              </Button>
              {selectedCustomerId && (
                <>
                  <Button
                    variant="outline"
                    size="icon"
                    className="sale-bill-history-btn h-9 w-9 shrink-0 text-blue-600 border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                    onClick={() => setShowCustomerHistory(true)}
                    title="Customer history: all bills, payments, returns and credit notes"
                    aria-label="Customer history"
                  >
                    <HistoryIcon className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    className="sale-bill-analysis-btn h-9 shrink-0 gap-1 px-2.5 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold shadow-sm hover:from-violet-500 hover:to-indigo-500"
                    onClick={() => setShowCustomerAnalysis(true)}
                    title="Advance analysis: what this customer buys, prices paid, payment record"
                    aria-label="Customer analysis"
                  >
                    <BarChart3 className="h-4 w-4" />
                    <span className="hidden min-[1700px]:inline">Analysis</span>
                  </Button>
                </>
              )}
            </div>
            {selectedCustomerId &&
              selectedCustomer?.discount_percent > 0 &&
              !hasBrandDiscounts &&
              !isBrandDiscountsLoading && (
              <span className="inline-flex text-xs font-semibold px-1.5 py-0.5 rounded bg-primary/10 text-primary mt-1">
                {selectedCustomer.discount_percent}% Disc
              </span>
            )}
            {/* Ship-to branch: blank = customer's main address */}
            {selectedCustomerId && (shippingAddressOptions.length > 0 || shippingAddress.trim()) && (
              <div className="entry-key-extra mt-1.5 flex items-center gap-1.5">
                <span className="text-xs text-muted-foreground shrink-0">Ship to:</span>
                <Select
                  value={shippingAddress.trim() ? shippingAddress : "__main__"}
                  onValueChange={(v) => setShippingAddress(v === "__main__" ? "" : v)}
                >
                  <SelectTrigger className="h-7 text-xs flex-1 min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__main__" className="text-xs">Main address</SelectItem>
                    {shippingAddressOptions.map((opt) => (
                      <SelectItem key={opt} value={opt} className="text-xs">{opt}</SelectItem>
                    ))}
                    {shippingAddress.trim() && !shippingAddressOptions.includes(shippingAddress) && (
                      <SelectItem value={shippingAddress} className="text-xs">{shippingAddress}</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            )}
            {/* Brand discounts / transport */}
            {/* Only when there is something to show: an empty box here took the premium 3rem box
                height and left a ~55px blank band under the Customer row (Tausif, 22 Dec 2026). */}
            {selectedCustomer && (isBrandDiscountsLoading || (hasBrandDiscounts && brandDiscounts.length > 0) || selectedCustomer.discount_percent > 0) && (
              <div className="entry-key-extra mt-1.5">
                {isBrandDiscountsLoading ? (
                  <span className="text-xs text-muted-foreground flex items-center gap-1">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Loading brand discounts...
                  </span>
                ) : hasBrandDiscounts && brandDiscounts.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    <div className="flex flex-nowrap gap-1 items-center overflow-x-auto whitespace-nowrap">
                      <span
                        className="text-[13px] font-medium text-muted-foreground shrink-0"
                        title={editingInvoiceId ? "Line items below use the discount saved at time of sale — may differ from current rates" : undefined}
                      >
                        {editingInvoiceId ? "Current Brand Rates" : "Brand Discounts"}
                        {editingInvoiceId && <span className="ml-0.5 cursor-help text-sky-600">ⓘ</span>}:
                      </span>
                      {brandDiscounts.map((bd, idx) => (
                        <span
                          key={idx}
                          className="shrink-0 text-[14px] leading-5 bg-primary/10 text-primary px-2 py-0.5 rounded font-bold"
                        >
                          {bd.brand}: {bd.discount_percent}%
                        </span>
                      ))}
                      {Number(selectedCustomer.discount_percent) > 0 && (
                        <span className="shrink-0 text-[11px] text-muted-foreground" title="Customer master discount is ignored — brand rates apply">
                          (master {selectedCustomer.discount_percent}% ignored)
                        </span>
                      )}
                      {editingInvoiceId && lineItemsWithStaleBrandDiscount > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-[11px] gap-1 ml-1"
                          onClick={() => setShowRefreshDiscountsDialog(true)}
                        >
                          <RefreshCw className="h-3 w-3" />
                          Refresh discounts to current rates
                        </Button>
                      )}
                    </div>
                  </div>
                ) : selectedCustomer.discount_percent > 0 ? (
                  <div className="flex items-center gap-1">
                    <span className="text-[13px] font-medium text-muted-foreground">Customer Discount:</span>
                    <span className="text-[14px] bg-green-500/10 text-green-600 px-2 py-0.5 rounded font-bold">
                      {selectedCustomer.discount_percent}%
                    </span>
                  </div>
                ) : null}
              </div>
            )}
            {selectedCustomer?.transport_details && (
              <div className="entry-key-extra mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="font-medium">Transport:</span>
                <span>{selectedCustomer.transport_details}</span>
              </div>
            )}
          </div>

          {/* Invoice No */}
          <div className="entry-key-field entry-key-field--doc-no">
            <label className="entry-key-label text-[13px] font-medium text-muted-foreground mb-1 block">
              Invoice No
              {!editingInvoiceId && pickedInvoiceNumber ? (
                <span className="ml-1.5 rounded bg-amber-100 px-1 text-[11px] font-bold text-amber-800" data-testid="invoice-no-reused">
                  free no.
                </span>
              ) : null}
            </label>
            <div className="relative">
              <Input
                value={
                  typedInvoiceNumber ??
                  (editingInvoiceId ? (savedInvoiceData?.sale_number || '') : pickedInvoiceNumber || nextInvoicePreview)
                }
                readOnly={!isManualInvoiceNumberOn(settingsData?.sale_settings)}
                onChange={(e) => {
                  setTypedInvoiceNumber(e.target.value);
                  setPickedInvoiceNumber(null);
                }}
                className={cn(
                  "font-mono font-bold text-base h-11 px-2",
                  !editingInvoiceId && pickedInvoiceNumber && typedInvoiceNumber === null
                    ? "bg-amber-50 border-amber-400 text-amber-900"
                    : isManualInvoiceNumberOn(settingsData?.sale_settings)
                      ? "bg-background"
                      : "bg-muted",
                  !editingInvoiceId && isInvoiceNumberReuseOn(settingsData?.sale_settings) && "pr-10",
                )}
                placeholder="Auto-generated"
                data-testid="invoice-no"
              />
              {!editingInvoiceId && currentOrganization?.id && isInvoiceNumberReuseOn(settingsData?.sale_settings) ? (
                <FreeInvoiceNumberPicker
                  orgId={currentOrganization.id}
                  saleSettings={settingsData?.sale_settings as Record<string, unknown> | null | undefined}
                  picked={pickedInvoiceNumber}
                  nextNumber={nextInvoicePreview}
                  onPick={(n) => {
                    setPickedInvoiceNumber(n);
                    setTypedInvoiceNumber(null);
                  }}
                />
              ) : null}
            </div>
          </div>

          {/* Invoice Date */}
          <div className="entry-key-field entry-key-field--date">
            <label className="entry-key-label text-[13px] font-medium text-muted-foreground mb-1 block">Invoice Date</label>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" className={cn("w-full justify-start text-left font-semibold h-11 text-base px-2.5")}>
                  <CalendarIcon className="mr-1.5 h-4 w-4 shrink-0" />
                  {format(invoiceDate, "dd MMM yyyy")}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 z-50">
                <Calendar mode="single" selected={invoiceDate} onSelect={(d) => d && setInvoiceDate(d)} />
              </PopoverContent>
            </Popover>
          </div>

          {/* Tax Type */}
          <div className="entry-key-field">
            <label className="entry-key-label text-[13px] font-medium text-muted-foreground mb-1 block">Tax Type</label>
            <Select value={taxType} onValueChange={(v: "exclusive" | "inclusive") => setTaxType(v)}>
              <SelectTrigger className="h-10 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="z-50">
                <SelectItem value="exclusive">Exclusive GST</SelectItem>
                <SelectItem value="inclusive">Inclusive GST</SelectItem>
              </SelectContent>
            </Select>
          </div>

           {/* Salesman */}
          <div className="entry-key-field">
            <label className="entry-key-label text-[13px] font-medium text-muted-foreground mb-1 block">Salesman</label>
            <Select value={salesman || "none"} onValueChange={(v) => setSalesman(v === "none" ? "" : v)}>
              <SelectTrigger className="h-10 text-sm">
                <SelectValue placeholder="Select salesman" />
              </SelectTrigger>
              <SelectContent className="z-50">
                <SelectItem value="none">None</SelectItem>
                {salesman && !employeesData?.some((emp) => emp.employee_name === salesman) && (
                  <SelectItem value={salesman}>{salesman}</SelectItem>
                )}
                {employeesData?.map(emp => (
                  <SelectItem key={emp.id} value={emp.employee_name}>
                    {emp.employee_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Sale Order No. (customer's open orders): marks the order Invoiced on save. Always in the
              header row, so it can be found; usable once the customer has an open order. */}
          {(() => {
            const canPickOrder = !!selectedCustomerId && (linkableSaleOrders.length > 0 || !!linkedSaleOrderId);
            const hint = !selectedCustomerId ? "Select customer" : "No open orders";
            return (
            <div className="entry-key-field">
              <label className="entry-key-label text-[13px] font-medium text-muted-foreground mb-1 block">Sale Order No.</label>
              <Select
                disabled={!canPickOrder}
                value={canPickOrder ? linkedSaleOrderId || "none" : ""}
                onValueChange={(v) => {
                  if (!v) return;
                  const id = v === "none" ? "" : v;
                  setLinkedSaleOrderId(id);
                  // Salesman follows the picked order (field app orders save the login email, so
                  // the staff name is looked up the same way the Sale Order dashboard does).
                  const order = linkableSaleOrders.find((o) => o.id === id);
                  const orderSalesman = order ? saleOrderSalesmanName(order, saleOrderStaff) : "";
                  if (orderSalesman) setSalesman(orderSalesman);
                }}
              >
                <SelectTrigger
                  className="h-10 text-sm"
                  data-testid="sale-bill-order-no"
                  title={canPickOrder ? undefined : hint}
                >
                  <SelectValue placeholder={canPickOrder ? "Select sale order" : hint} />
                </SelectTrigger>
                <SelectContent className="z-50">
                  <SelectItem value="none">None</SelectItem>
                  {linkableSaleOrders.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {linkableSaleOrderLabel({ ...o, salesman: saleOrderSalesmanName(o, saleOrderStaff) || null })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            );
          })()}

          {industrialMode.enabled && (
            <SaleSupplyTypeField
              value={b2bForm.supply_type || "B2B"}
              onChange={(v) => setB2bForm((f) => ({ ...f, supply_type: v }))}
            />
          )}

          {saleGodown.visible && (
            <DocGodownField
              label="Dispatch from"
              choices={saleGodown.choices}
              value={saleGodown.value}
              mainId={saleGodown.mainId}
              onChange={saleGodown.setValue}
              loading={saleGodown.loading}
              disabled={isSaving}
              mainHint="Goods go out of the shop stock (Main), as before."
              godownHint={(name) => `When you save, the goods on this bill go out of ${name}.`}
            />
          )}

        </div>
        {industrialMode.enabled && (
          <SaleB2BDetailsBand
            className="mt-2"
            value={b2bForm}
            onChange={setB2bForm}
            customerTransport={selectedCustomer?.transport_details}
            customerGstin={selectedCustomer?.gst_number}
            billGst={totalGST}
            onZeroGst={() =>
              setLineItems((prev) =>
                prev.map((item) =>
                  item.productId && Number(item.gstPercent) !== 0
                    ? calculateLineTotal({ ...item, gstPercent: 0, purchaseGstPercent: 0 })
                    : item,
                ),
              )
            }
          />
        )}
      </section>

      {/* Product Entry Bar */}
      <section className={cn("sale-bill-toolbar bg-slate-50 border-b border-slate-200 py-2 shrink-0", entryPageSectionX)}>
          <div className="flex items-center gap-3 flex-wrap">
            {/* Entry Mode Toggle */}
            {sizeGridEnabled && (
            <div className="flex items-center gap-2 shrink-0">
              <span className={`text-sm ${entryMode === "grid" ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                Size Grid
              </span>
              <Switch
                checked={entryMode === "inline"}
                onCheckedChange={(checked) => setEntryMode(checked ? "inline" : "grid")}
              />
              <span className={`text-sm ${entryMode === "inline" ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                Inline
              </span>
            </div>
            )}

            {/* Barcode Scan Input */}
            <div className="flex gap-1 w-[214px] 2xl:w-[234px] shrink-0">
              <div className="relative flex-1">
                <Scan className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={barcodeInputRef}
                  data-sale-scan-box
                  placeholder="Scan barcode..."
                  value={searchInput}
                  onChange={handleBarcodeInputChange}
                  onKeyDown={handleBarcodeSearch}
                  className="pl-10 pr-4 h-10 font-mono bg-card border-border"
                  autoFocus
                />
              </div>
              <CameraScanButton
                onBarcodeScanned={(barcode) => {
                  const trimmed = barcode.trim();
                  if (!trimmed) return;
                  markSubmitted(trimmed);
                  cancelAutoSubmit();
                  setSearchInput("");
                  searchAndAddProduct(trimmed);
                  setTimeout(() => barcodeInputRef.current?.focus(), 50);
                }}
                className="h-10 w-10 shrink-0"
              />
            </div>

            {/* Divider */}
            <div className="text-muted-foreground/30 text-lg font-light select-none">|</div>

            {/* Browse Products Search Bar */}
            <Popover open={openProductSearch} onOpenChange={setOpenProductSearch}>
              <PopoverTrigger asChild>
                <div className="relative flex-1 min-w-[150px] max-w-[380px] cursor-pointer">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Browse products by name, brand, category, size..."
                    className="pl-10 pr-4 h-10 bg-card border-border cursor-pointer text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary"
                    readOnly
                    onClick={() => setOpenProductSearch(true)}
                  />
                </div>
              </PopoverTrigger>
              <PopoverContent
                className="w-[600px] p-0 z-50"
                align="start"
                // Closing the list put the cursor back on its box, stealing it from the Qty that
                // "Cursor to Qty after adding a product" had just opened.
                onCloseAutoFocus={(e) => {
                  if (saleEditQtyOnAdd) e.preventDefault();
                }}
              >
                <Command shouldFilter={false}>
                  <CommandInput placeholder="Search by name, barcode, brand, style..." value={searchInput} onValueChange={setSearchInput} />
                  <CommandList className="max-h-[400px]">
                    {isSearching ? (
                      <div className="flex items-center justify-center py-6">
                        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                      </div>
                    ) : productSearchResults.length === 0 && searchInput.length >= 2 ? (
                      <CommandEmpty>No products found</CommandEmpty>
                    ) : productSearchResults.length === 0 ? (
                      <div className="py-6 text-center text-sm text-muted-foreground">
                        Start typing to search products...
                      </div>
                    ) : (
                      <>
                        {(wholesaleSearchOn ? wholesaleSearchGroups.length : productSearchResults.length) > productDisplayLimit && (
                          <div className="px-3 py-2 text-sm text-muted-foreground bg-muted/50 border-b flex items-center justify-between">
                            <span>Showing {productDisplayLimit} of {wholesaleSearchOn ? wholesaleSearchGroups.length : productSearchResults.length} results</span>
                            <Button
                              variant="link"
                              size="sm"
                              className="h-auto p-0 text-primary"
                              onClick={(e) => {
                                e.stopPropagation();
                                setProductDisplayLimit(prev => prev + 100);
                              }}
                            >
                              Load More
                            </Button>
                          </div>
                        )}
                        {wholesaleSearchOn ? (
                        <CommandGroup>
                          {wholesaleSearchGroups.slice(0, productDisplayLimit).map((group) => {
                            const { product } = group.first;
                            const stockDisp = displaySaleStockQty(product.product_type, group.totalStock);
                            return (
                          <CommandItem
                            key={group.key}
                            value={group.key}
                            onSelect={() => pickWholesaleSearchGroup(group)}
                            className={SEARCH_COMMAND_ROW}
                            data-testid="sale-wholesale-search-row"
                          >
                            {/* Simple row (Tausif, 21 Dec): product name, size groups and MRPs (25 Dec); colours,
                                prices and stock by size are in the window after picking it. */}
                            <div className="flex w-full items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <span className="truncate text-[16px] font-bold">{product.product_name}</span>
                                {group.sizeGroups.map((sg) => (
                                  <span key={sg.key} className={SEARCH_CHIP.size}>
                                    {sg.label}
                                  </span>
                                ))}
                                {group.mrps.length > 0 && (
                                  <span className={cn(SEARCH_CHIP.mrpCount, "tabular-nums")} data-testid="sale-wholesale-search-mrps">
                                    {formatSearchMrpList(group.mrps)}
                                  </span>
                                )}
                              </div>
                              <span className={cn("whitespace-nowrap", searchStockChip(stockDisp))}>
                                Stock: {stockDisp}
                              </span>
                            </div>
                          </CommandItem>
                            );
                          })}
                        </CommandGroup>
                        ) : (
                        <CommandGroup>
                          {productSearchResults.slice(0, productDisplayLimit).map(({ product, variant }) => (
                          <CommandItem
                            key={variant.id}
                            value={variant.id}
                            onSelect={() => {
                              lastAddFromBrowseRef.current = true;
                              void addProductToInvoice(product, variant);
                            }}
                            className={SEARCH_COMMAND_ROW}
                          >
                            <div className="flex flex-col w-full gap-1">
                              <div className="flex justify-between items-center">
                                <div className="flex items-center gap-2">
                                  <span className="text-[16px] font-bold">{product.product_name}</span>
                                  <WebsiteOnlineTag held={websiteHeld[variant.id]} className={ONLINE_TAG_IN_PICKED_ROW} />
                                  {product.size_range && (
                                    <span className={SEARCH_CHIP.size}>
                                      {product.size_range}
                                    </span>
                                  )}
                                </div>
                                <span className={cn("text-xl font-black tabular-nums", SEARCH_COMMAND_PRICE)}>₹{variant.sale_price}</span>
                              </div>
                              <div className="flex justify-between items-center text-[13px] font-semibold">
                                <div className="flex gap-1 flex-wrap">
                                  {product.brand && <span className={SEARCH_CHIP.brand}>{product.brand}</span>}
                                  {product.category && <span className={SEARCH_CHIP.category}>{product.category}</span>}
                                  {product.style && <span className={SEARCH_CHIP.style}>{product.style}</span>}
                                  {(variant.color || product.color) && (
                                    <span className={SEARCH_CHIP.color}>{variant.color || product.color}</span>
                                  )}
                                  <span className={SEARCH_CHIP.size}>Size: {variant.size}</span>
                                </div>
                                <div className="flex gap-2 items-center">
                                  {variant.mrp && variant.mrp !== variant.sale_price && (
                                    <span className="line-through">MRP: ₹{variant.mrp}</span>
                                  )}
                                  {(() => {
                                    const stockDisp = displaySaleStockQty(product.product_type, variant.stock_qty);
                                    return (
                                  <span className={searchStockChip(stockDisp)}>
                                    Stock: {stockDisp}
                                  </span>
                                    );
                                  })()}
                                </div>
                              </div>
                            </div>
                          </CommandItem>
                          ))}
                        </CommandGroup>
                        )}
                      </>
                    )}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>

            {/* Show / hide line columns and where new products go (this user, this computer). */}
            <SaleBillColumnsButton
              prefs={saleViewPrefs}
              onChange={setSaleViewPrefs}
              available={allowedColSet}
              defaultOn={saleMarginDefaultOn}
              labels={{
                hsn: productFieldSettings.hsn_code?.label?.trim() || "HSN",
                color: productFieldSettings.color?.label?.trim() || "Colour",
              }}
            />

            {/* Packed by: staff who packed this bill (shows on the Sale dashboard's Packed by column). */}
            <div className="flex items-center gap-1.5">
              <label htmlFor="sale-bill-packed-by" className="hidden 2xl:inline text-[13px] font-medium text-muted-foreground whitespace-nowrap">
                Packed by
              </label>
              <Select value={packedBy || "none"} onValueChange={(v) => setPackedBy(v === "none" ? "" : v)}>
                <SelectTrigger id="sale-bill-packed-by" className="h-10 w-[150px] 2xl:w-[160px] text-sm gap-1" data-testid="sale-bill-packed-by" title="Packed by">
                  {/* Under 1536px the name sits inside the box ("Packed …") instead of beside it. An <em>, not a
                      <span>: the trigger's [&>span]:line-clamp-1 would override 2xl:hidden. */}
                  <em className="not-italic 2xl:hidden text-muted-foreground text-[12px] font-medium shrink-0">Packed</em>
                  <SelectValue placeholder="Select staff" />
                </SelectTrigger>
                <SelectContent className="z-50">
                  <SelectItem value="none">None</SelectItem>
                  {packedBy && !employeesData?.some((emp) => emp.employee_name === packedBy) && (
                    <SelectItem value={packedBy}>{packedBy}</SelectItem>
                  )}
                  {employeesData?.map((emp) => (
                    <SelectItem key={emp.id} value={emp.employee_name}>
                      {emp.employee_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {saleCols.enabled && linesView === "barcode" ? (
              <BillColumnOrderReset isCustom={saleCols.isCustom} onReset={saleCols.reset} testId="sale-col-order-reset" />
            ) : null}
            {sizeGridCols.enabled && linesView === "size_grid" ? (
              <BillColumnOrderReset isCustom={sizeGridCols.isCustom} onReset={sizeGridCols.reset} testId="sale-size-col-order-reset" />
            ) : null}

            {/* Lines view: barcode wise / size wise (default from Settings → Sale). */}
            <div
              className="ml-auto flex items-center rounded-lg bg-slate-100 p-1 ring-1 ring-slate-200"
              role="radiogroup"
              aria-label="Lines view"
              data-testid="sale-lines-view"
            >
              {saleBillLinesViewsFor(defaultLinesView, linesView).map((v) => {
                const Icon = v.id === "barcode" ? ScanBarcode : v.id === "simple" ? ListOrdered : Grid3x3;
                const on = linesView === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setLinesViewPicked(v.id)}
                    className={cn(
                      "flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold transition-all",
                      on ? "bg-white text-blue-700 shadow-sm ring-1 ring-slate-200" : "text-slate-500 hover:text-slate-800",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {v.label}
                  </button>
                );
              })}
            </div>

            {/* Simple view: the bill's net amount, big, as the old wholesale software showed it. */}
            {linesView === "simple" ? (
              <div className="flex items-baseline gap-2 rounded-lg bg-slate-900 px-4 py-1.5" data-testid="sale-simple-net">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Net</span>
                <span className="font-mono text-[24px] font-black leading-none tabular-nums text-emerald-400">
                  ₹{netAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            ) : null}

            {/* Total Qty Pill */}
            <div className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 px-4 py-2 rounded-lg cursor-default transition-colors">
              <span className="text-[12px] font-semibold text-white/80">Total Qty</span>
              <span className="text-[18px] font-black text-white tabular-nums font-mono leading-none">
                {lineItems.reduce((sum, item) => sum + (item.productId ? item.quantity : 0), 0)}
              </span>
            </div>
          </div>
      </section>

      {/* Line Items Table — fills remaining space; only this area scrolls */}
      <section className={cn("sale-bill-lines-panel flex-1 min-h-0 pb-2 overflow-hidden bg-slate-100 relative w-full min-w-0", entryPageSectionX)}>
        <div
          ref={tableContainerRef}
          className="sale-bill-lines-scroll h-full w-full min-w-0 overflow-x-auto overflow-y-auto isolate rounded-lg border border-slate-200 shadow-sm bg-white"
          onKeyDown={linesView === "barcode" ? lineGrid.handleGridKeyDown : undefined}
        >
         {linesView === "simple" ? (
          <SaleBillSimpleLines
            lines={displayLineItems}
            showMrp={!!showCol.mrp}
            showDiscPercent={!!showCol.disc_percent}
            showGst={!!showCol.gst}
            actions={sizeGridActions}
            orderLines={showOrderQtyCol ? linkedOrderLines : null}
          />
         ) : linesView === "size_grid" ? (
          <SaleBillSizeGrid
            lines={displayLineItems}
            showMrp={!!showCol.mrp}
            showDiscPercent={!!showCol.disc_percent}
            showGst={!!showCol.gst}
            showHsn={!!showCol.hsn}
            actions={sizeGridActions}
            orderLines={showOrderQtyCol ? linkedOrderLines : null}
            colOrder={sizeGridCols.order}
            colDragProps={sizeGridCols.enabled ? sizeGridCols.dragProps : undefined}
          />
         ) : (
         <div className="w-full min-w-full">
          <table
            className="w-full min-w-full table-fixed border-separate border-spacing-0 erp-desktop-table erp-entry-lines-table sale-bill-grid"
            style={lineTableMinWidth ? { minWidth: lineTableMinWidth } : undefined}
            role="grid"
            aria-label="Invoice line items"
          >
            <thead className="sticky top-0 z-10">
              <tr ref={lineTableHeadRowRef} className="bg-slate-800 border-b-2 border-blue-600">
                <th className="text-center text-[14px] uppercase tracking-[.06em] font-bold h-12 text-white px-1 w-[44px] rounded-tl-lg">#</th>
                <th className="col-product text-left text-[14px] uppercase tracking-[.06em] font-bold h-12 text-white px-3">PRODUCT</th>
                {(() => {
                  const th = "text-[14px] uppercase tracking-[.06em] font-bold h-12 text-white";
                  const heads: Record<SaleBillMovableCol, ReactNode> = {
                    stock: showCol.stock ? <th className={`text-center ${th} px-1 w-[150px]`} title="Live stock of the barcode (screen only, not printed). The clock icon: older stock of the same item.">STOCK</th> : null,
                    size: showCol.size ? <th className={`text-center ${th} px-1 w-[84px]`}>SIZE</th> : null,
                    color: showCol.color ? <th className={`text-center ${th} px-2 w-[120px] min-[1700px]:w-[136px]`}>{colorColLabel}</th> : null,
                    barcode: showCol.barcode ? <th className={`text-center ${th} px-2 w-[116px]`}>BARCODE</th> : null,
                    hsn: showCol.hsn ? <th className={`text-center ${th} px-1 w-[96px]`}>{hsnColLabel}</th> : null,
                    qty: <th className={`text-center ${th} px-2 sale-col-qty`}>QTY</th>,
                    order_qty: showOrderQtyCol ? (
                      <th
                        className="text-center text-[13px] uppercase tracking-[.04em] font-bold h-12 text-white px-1 w-[84px] leading-tight"
                        title="Quantity the selected sale order asks for (still to deliver)"
                      >
                        ORDER<br />QTY
                      </th>
                    ) : null,
                    box: showCol.box ? <th className={`text-center ${th} px-2 w-[64px]`}>BOX</th> : null,
                    mrp: showCol.mrp ? <th className={`text-right ${th} px-2 sale-col-mrp`}>MRP</th> : null,
                    price: <th className={`text-right ${th} px-2 sale-col-price`}>PRICE</th>,
                    markdown: showMarkdownCol ? <th className={`text-right ${th} px-2 w-[96px]`} title="Markdown % off the price, before Disc %">MKDN%</th> : null,
                    disc_percent: showCol.disc_percent ? <th className={`text-right ${th} px-2 w-[100px] min-[1700px]:w-[124px]`}>DISC%</th> : null,
                    disc_amount: showCol.disc_amount ? <th className={`text-right ${th} px-2 w-[112px]`}>DISC ₹</th> : null,
                    gst: showCol.gst ? <th className={`text-center ${th} px-2 w-[88px] min-[1700px]:w-[116px]`}>GST%</th> : null,
                    total: <th className={`text-right ${th} px-2 sale-col-total bg-blue-700`}>TOTAL</th>,
                    mrp_margin: showCol.mrp_margin ? (
                      <th
                        className="text-right text-[13px] uppercase tracking-[.04em] font-bold h-12 text-white px-2 w-[120px] leading-tight bg-teal-700"
                        title="MRP less the sale price: MRP × qty less the line total (with GST, after discount), in ₹ and % of MRP. Screen only, not printed."
                        data-testid="sale-col-mrp-margin-head"
                      >
                        MRP<br />MARGIN
                      </th>
                    ) : null,
                    margin: showCol.margin ? (
                      <th
                        className={`text-right ${th} px-2 w-[120px] bg-emerald-700`}
                        title="Line total less the purchase cost with GST (landing cost of the latest purchase bill). Screen only, not printed."
                        data-testid="sale-col-margin-head"
                      >
                        MARGIN
                      </th>
                    ) : null,
                  };
                  const shown = saleCols.order.filter((k) => heads[k]);
                  return shown.map((k, i) => {
                    const el = heads[k] as ReactElement<{ className?: string; title?: string }>;
                    const drag = saleCols.dragProps(k);
                    return cloneElement(el, {
                      key: k,
                      ...drag,
                      title: el.props.title ?? drag.title,
                      className: cn(el.props.className, saleCols.enabled && BILL_COL_DRAG_CLASS, i === shown.length - 1 && "rounded-tr-lg"),
                    });
                  });
                })()}
                <th className="col-action h-10 bg-slate-800" aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {(() => {
                if (filledLineItems.length === 0) {
                  // #, product, qty, price, total, action + stock, size, barcode when shown
                  const baseCols = 6 + (showCol.stock ? 1 : 0) + (showCol.size ? 1 : 0) + (showCol.barcode ? 1 : 0);
                  const optCols = [showCol.color, showCol.hsn, showOrderQtyCol, showCol.box, showCol.mrp, showMarkdownCol, showCol.disc_percent, showCol.disc_amount, showCol.gst, showCol.margin, showCol.mrp_margin].filter(Boolean).length;
                  const totalCols = baseCols + optCols;
                  return Array.from({ length: tablePadRowCount }, (_, i) => (
                    <tr key={`empty-${i}`} className="sale-bill-pad-row border-b border-muted/30">
                      <td className="text-center text-[12px] text-muted-foreground/40 px-3">{i + 1}</td>
                      {Array.from({ length: totalCols - 1 }, (_, j) => (
                        <td key={j} className="px-3"></td>
                      ))}
                    </tr>
                  ));
                }

                const baseCols = 6 + (showCol.stock ? 1 : 0) + (showCol.size ? 1 : 0) + (showCol.barcode ? 1 : 0);
                const optCols = [showCol.color, showCol.hsn, showOrderQtyCol, showCol.box, showCol.mrp, showMarkdownCol, showCol.disc_percent, showCol.disc_amount, showCol.gst, showCol.margin, showCol.mrp_margin].filter(Boolean).length;
                const totalCols = baseCols + optCols;
                const padCount = tablePadRowCount;

                const itemRows = displayLineItems.map((item, displayIndex) => {
                  const rowFocused = gridFocusRow === displayIndex;
                  const stock = liveStockFor(item);
                  const orderNeed = showOrderQtyCol && item.productId ? orderQtyFor(item) : null;
                  const margin = showCol.margin ? marginByLineId.get(item.id) : undefined;
                  const mrpMargin = showCol.mrp_margin ? mrpMarginByLineId.get(item.id) : undefined;
                  return (
                    <SaleBillLineRow
                      key={item.id}
                      item={item}
                      displayIndex={displayIndex}
                      srNo={(lineNumberById.get(item.id) ?? -1) + 1}
                      focusCol={rowFocused ? gridFocusCol : null}
                      editing={rowFocused && lineGrid.isEditing}
                      showCol={showCol}
                      showMarkdownCol={showMarkdownCol}
                      stockTone={stock?.tone ?? null}
                      stockLabel={stock?.label ?? null}
                      stockTitle={stock?.title ?? null}
                      historicalRate={
                        editingInvoiceId && item.productId && !customerHasMasterFlatDiscount
                          ? getCurrentBrandDiscountForLineItem(item)
                          : null
                      }
                      costOrganizationId={saleLineCostOrgId}
                      showMarginCol={!!showCol.margin}
                      belowCost={belowCostByLineId.get(item.id) ?? null}
                      marginAmount={margin ? margin.amount : null}
                      marginPercent={margin ? margin.percent : null}
                      marginCostEach={margin ? margin.costEachWithGst : null}
                      marginLoading={!margin && saleLineCostsLoading && !(item.variantId in saleLineCosts)}
                      showMrpMarginCol={!!showCol.mrp_margin}
                      mrpMarginAmount={mrpMargin ? mrpMargin.amount : null}
                      mrpMarginPercent={mrpMargin ? mrpMargin.percent : null}
                      olderStock={olderStockByLine.get(item.id)}
                      shortOfStock={!!duplicateOf && stock?.tone === "out"}
                      showOrderQtyCol={showOrderQtyCol}
                      orderRequired={orderNeed ? orderNeed.required : null}
                      orderBilled={orderNeed ? billedByOrderKey.get(orderNeed.key) ?? 0 : 0}
                      orderOrdered={orderNeed?.ordered ?? 0}
                      orderDelivered={orderNeed?.delivered ?? 0}
                      buildCellProps={lineGrid.buildCellProps}
                      editInputRef={lineGrid.editInputRef}
                      actions={saleRowActions}
                      colOrder={saleCols.order}
                      onlineHeld={item.variantId ? websiteHeld[item.variantId] : undefined}
                    />
                  );
                });

                const padRows = Array.from({ length: padCount }, (_, i) => {
                  const srNo = displayLineItems.length + i + 1;
                  return (
                    <tr key={`pad-${i}`} className="sale-bill-pad-row border-b border-border/40 bg-white">
                      <td className="text-center text-[12px] text-muted-foreground/40 px-3">{srNo}</td>
                      {Array.from({ length: totalCols - 1 }, (_, j) => (
                        <td key={j} className="px-3"></td>
                      ))}
                    </tr>
                  );
                });

                return [...itemRows, ...padRows];
              })()}
              {/* Total Row */}
              {lineItems.some(item => item.productId) && (
                <tr className="bg-muted/50 font-medium">
                  <td className="px-3 py-2" colSpan={2} />
                  {(() => {
                    const cellsOf: Partial<Record<SaleBillMovableCol, ReactNode>> = {
                      qty: (
                        <td className="sale-col-qty text-center font-bold text-primary text-sm tabular-nums px-1.5 py-2">
                    {lineItems.reduce((sum, item) => sum + (item.productId ? item.quantity : 0), 0)}
                  </td>
                      ),
                      order_qty: showOrderQtyCol ? (
                        <td
                      className="text-center font-bold text-slate-700 text-sm tabular-nums px-1.5 py-2"
                      data-testid="sale-order-qty-total"
                      title="Total the selected sale order asks for"
                    >
                      {orderRequiredTotal}
                    </td>
                      ) : null,
                      total: (
                        <td className="sale-col-total text-right font-bold text-sm tabular-nums px-2 py-2">₹{grossAmount.toFixed(2)}</td>
                      ),
                      mrp_margin: showCol.mrp_margin ? (
                        <td
                      className={cn(
                        "text-right font-bold text-sm tabular-nums px-2 py-2 leading-tight",
                        mrpMarginTotal.amount < 0 ? "text-red-600" : "text-teal-700",
                      )}
                      data-testid="sale-mrp-margin-total"
                      title={
                        mrpMarginTotal.known < filledLineItems.length
                          ? `Lines with an MRP only (${mrpMarginTotal.known} of ${filledLineItems.length})`
                          : "All lines, before the bill discount"
                      }
                    >
                      {mrpMarginTotal.known > 0 ? (
                        <>
                          <span className="block">₹{mrpMarginTotal.amount.toFixed(2)}</span>
                          {mrpMarginTotal.percent != null ? <span className="block text-[11px] font-semibold">{mrpMarginTotal.percent.toFixed(1)}%</span> : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                      ) : null,
                      margin: showCol.margin ? (
                        <td
                      className={cn(
                        "text-right font-bold text-sm tabular-nums px-2 py-2 leading-tight",
                        marginTotal.amount < 0 ? "text-red-600" : "text-emerald-700",
                      )}
                      data-testid="sale-margin-total"
                      title={
                        marginTotal.known < filledLineItems.length
                          ? `Lines with a known purchase cost only (${marginTotal.known} of ${filledLineItems.length})`
                          : "All lines, before the bill discount"
                      }
                    >
                      {marginTotal.known > 0 ? (
                        <>
                          <span className="block">₹{marginTotal.amount.toFixed(2)}</span>
                          {marginTotal.percent != null ? <span className="block text-[11px] font-semibold">{marginTotal.percent.toFixed(1)}%</span> : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                      ) : null,
                    };
                    const shownCol: Record<SaleBillMovableCol, boolean> = {
                      stock: !!showCol.stock, size: !!showCol.size, color: !!showCol.color, barcode: !!showCol.barcode, hsn: !!showCol.hsn,
                      qty: true, order_qty: showOrderQtyCol, box: !!showCol.box, mrp: !!showCol.mrp, price: true, markdown: showMarkdownCol,
                      disc_percent: !!showCol.disc_percent, disc_amount: !!showCol.disc_amount, gst: !!showCol.gst, total: true, margin: !!showCol.margin, mrp_margin: !!showCol.mrp_margin,
                    };
                    return saleCols.order
                      .filter((k) => shownCol[k])
                      .map((k) => <Fragment key={k}>{cellsOf[k] ?? <td className="px-3 py-2" />}</Fragment>);
                  })()}
                  <td className="px-1 py-2" />
                </tr>
              )}
            </tbody>
          </table>
         </div>
         )}
        </div>
      </section>

        {/* Collapsible Notes Section — sibling of table so it never pushes the footer */}
        {showNotesSection && (
          <div className={cn("shrink-0 py-3 bg-slate-50 border-t border-slate-200 max-h-[30vh] overflow-y-auto", entryPageSectionX)}>
            <div className="flex items-center gap-2 mb-2">
              <Label className="text-[12px] font-semibold text-slate-600">Notes / Remarks</Label>
              <Button variant="ghost" size="sm" className="h-6 w-6 p-0 ml-auto" onClick={() => setShowNotesSection(false)}>
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="text-[13px] bg-white" placeholder="Add notes or remarks..." />
          </div>
        )}

        {/* Financer Details (Mobile ERP) */}
        {mobileERP.enabled && mobileERP.financer_billing && (
          <div className={cn("shrink-0 py-3 border-t border-slate-200 max-h-[30vh] overflow-y-auto bg-white", entryPageSectionX)}>
            <FinancerDetailsForm
              value={financerDetails}
              onChange={(details) => setFinancerDetails(details)}
            />
          </div>
        )}

      </main>

      {/* Footer — sibling of <main>, locked above the global StatusBar.
          One row (Tausif, 22 Dec 2026): box names sit above the boxes; Cash/UPI/Mix, Import/Excel/PDF
          and Notes moved up from the old second row; Excel/PDF/Import/Notes show icons only under 2320px (29 Dec 2026, 1 Jan 2027 with the GST panel: at 1800-2130px the names, F-keys and Gross pushed Save off the screen). */}
      <footer className="entry-page-footer sale-bill-footer-one-row shrink-0 relative z-40 shadow-[0_-10px_30px_rgba(0,0,0,0.4)]" data-testid="sale-bill-footer">
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 text-white border-t-2 border-blue-600 w-full">
          <div className="flex flex-wrap lg:flex-nowrap items-center px-3 2xl:px-4 py-1.5 gap-x-2.5 gap-y-1.5 w-full min-w-0">
            <div className="flex items-end gap-2 shrink-0">
            <label className="sale-footer-field flex flex-col shrink-0">
              <span className="sale-footer-label">Flat Disc %</span>
              <Input
                type="number" min="0" max="100"
                aria-label="Flat Disc %"
                value={flatDiscountPercent || ""}
                placeholder="0"
                onChange={(e) => setFlatDiscountPercent(parseFloat(e.target.value) || 0)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className="sale-footer-box w-[76px] h-10 px-2 text-[17px] text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none bg-white text-slate-900 font-extrabold font-mono border-0 rounded-sm"
              />
            </label>
            <label className="sale-footer-field flex flex-col shrink-0">
              <span className="sale-footer-label">Flat Disc ₹</span>
              <Input
                type="number" min="0"
                aria-label="Flat Disc ₹"
                value={flatDiscountRupees || ""}
                placeholder="0"
                onChange={(e) => setFlatDiscountRupees(parseFloat(e.target.value) || 0)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className="sale-footer-box w-[112px] 2xl:w-[124px] h-10 px-2 text-[17px] text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none bg-white text-slate-900 font-extrabold font-mono border-0 rounded-sm"
              />
            </label>
            <label className="sale-footer-field flex flex-col shrink-0">
              <span className="sale-footer-label">Charges</span>
              <Input
                type="number" min="0"
                aria-label="Charges"
                value={otherCharges || ""}
                placeholder="0"
                onChange={(e) => setOtherCharges(parseFloat(e.target.value) || 0)}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className="sale-footer-box w-[104px] 2xl:w-[124px] h-10 px-2 text-[17px] text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none bg-white text-slate-900 font-extrabold font-mono border-0 rounded-sm"
              />
            </label>
            <label className="sale-footer-field flex flex-col shrink-0">
              <span className="sale-footer-label">Round</span>
              <Input
                type="number" step="0.01"
                aria-label="Round"
                value={roundOff || ""}
                placeholder="0"
                onChange={(e) => {
                  setRoundOff(parseFloat(e.target.value) || 0);
                  setIsManualRoundOff(true);
                }}
                onWheel={(e) => (e.target as HTMLInputElement).blur()}
                className="sale-footer-box w-[96px] h-10 px-2 text-[17px] text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none bg-white text-slate-900 font-extrabold font-mono border-0 rounded-sm"
              />
            </label>
            {/* Loyalty points + redeem (after Round Off) */}
            {showFooterPoints ? (
              <>
                <div className={footerSepCls} />
                <div className="flex items-center gap-2 shrink-0" data-testid="sale-points-redeem">
                  <div
                    className="flex flex-col justify-center leading-tight rounded-md bg-amber-500/15 ring-1 ring-amber-400/40 px-2 py-1"
                    title="Customer loyalty points"
                  >
                    <span className="flex items-center gap-1 text-[14px] font-extrabold text-amber-300 whitespace-nowrap tabular-nums">
                      <Coins className="h-3.5 w-3.5" />
                      {customerPointsData?.balance || 0} pts
                    </span>
                    {lineItems.some(i => i.productId) && (
                      <span className="text-[11px] font-bold text-amber-200/80 whitespace-nowrap tabular-nums">
                        +{calculatePoints(lineItems.reduce((s, i) => s + i.lineTotal, 0), pointsBillDiscount)} earn
                      </span>
                    )}
                  </div>
                  {isRedemptionEnabled &&
                   (customerPointsData?.balance || 0) >= (pointsSettings?.min_points_for_redemption || 10) ? (
                    <>
                      <label className="sale-footer-field flex flex-col shrink-0">
                      <span className="sale-footer-label">Redeem</span>
                      <Input
                        type="number"
                        aria-label="Redeem points"
                        className="sale-footer-box w-[76px] h-10 px-2 text-[17px] text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none bg-white text-slate-900 font-extrabold font-mono border-0 rounded-sm"
                        value={pointsToRedeem || ""}
                        placeholder="0"
                        onChange={(e) => {
                          const val = parseInt(e.target.value) || 0;
                          const max = calculateMaxRedeemablePoints(
                            grossAmount - lineItemDiscount - flatDiscountAmount,
                            customerPointsData?.balance || 0
                          );
                          setPointsToRedeem(Math.min(Math.max(0, val), max));
                        }}
                        onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        min={0}
                        max={calculateMaxRedeemablePoints(
                          grossAmount - lineItemDiscount - flatDiscountAmount,
                          customerPointsData?.balance || 0
                        )}
                      />
                      </label>
                      <span className="text-[15px] text-amber-300 font-extrabold whitespace-nowrap tabular-nums">
                        -₹{calculateRedemptionValue(pointsToRedeem).toFixed(0)}
                      </span>
                    </>
                  ) : pointsToRedeem > 0 ? (
                    <span className="text-[15px] text-amber-300 font-extrabold whitespace-nowrap tabular-nums">
                      Pts: -₹{pointsRedemptionValue.toFixed(0)}
                    </span>
                  ) : null}
                </div>
              </>
            ) : pointsToRedeem > 0 ? (
              <>
                <div className={footerSepCls} />
                <span className="text-[15px] text-amber-300 font-extrabold flex items-center gap-1 whitespace-nowrap">
                  <Coins className="h-4 w-4" />
                  Pts: -₹{pointsRedemptionValue.toFixed(0)}
                </span>
              </>
            ) : null}
            </div>

            {/* Under 1500px there is no room left in the one-row footer: the badge was cut to a
                small white sliver beside Round (29 Dec 2026). */}
            <div className="hidden min-[1500px]:flex items-center gap-2 min-w-0 shrink overflow-hidden">
            {selectedCustomerId && (
              <CustomerBalanceBadge
                grossOutstanding={customerGrossOutstanding}
                unusedAdvance={customerUnusedAdvanceTotal}
                pendingCn={customerPendingCn}
                netPosition={customerBalance}
                isLoading={isBalanceLoading}
                customerName={selectedCustomer?.customer_name}
              />
            )}
            {selectedCustomerId && creditControl.fieldsVisible && customerCreditTerms && (
              <CustomerCreditChip
                creditLimit={customerCreditTerms.credit_limit}
                creditDays={customerCreditTerms.credit_days}
                check={creditLimitCheck}
                dueDate={creditDays != null ? dueDate : null}
                overdue={creditControl.overdueAction !== "off" ? overdueSummary : null}
              />
            )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            {/* Settings → Sale "Cash on Delivery option": save this new bill as COD. */}
            {codEnabled && !editingInvoiceId && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleCodShortcut}
                disabled={isSaving || !lineItems.some(i => i.productId)}
                className={cn(
                  "h-9 px-2.5 text-[13.5px] gap-1.5 font-extrabold border text-white",
                  codSelected
                    ? "bg-orange-500 text-white border-orange-400 hover:bg-orange-500"
                    : "border-orange-500/60 hover:bg-orange-700/40 hover:text-white"
                )}
                title="Cash on Delivery: save with nothing paid, collect later from the dashboard"
              >
                <Truck className="hidden min-[1600px]:block h-4 w-4" />
                COD
              </Button>
            )}
            {/* Payment shortcuts: Cash F1 / UPI F2 / Mix F3 (default = Credit / pay_later).
                Settings → Sale "Hide payment buttons" leaves them out. */}
            {!hidePaymentButtons && (<>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handlePaymentShortcut('cash')}
              disabled={isSaving || !lineItems.some(i => i.productId)}
              className={cn(
                "h-9 px-2.5 text-[13.5px] gap-1.5 font-extrabold border text-white",
                paymentOverride?.method === 'cash'
                  ? "bg-emerald-500 text-white border-emerald-400 hover:bg-emerald-500"
                  : "border-emerald-500/60 hover:bg-emerald-700/40 hover:text-white"
              )}
              title="Cash payment (F1)"
            >
              <Banknote className="hidden min-[1600px]:block h-4 w-4" />
              Cash <kbd className="hidden min-[2320px]:inline ml-0.5 px-1 py-px rounded bg-black/20 text-[11px] font-mono">F1</kbd>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handlePaymentShortcut('upi')}
              disabled={isSaving || !lineItems.some(i => i.productId)}
              className={cn(
                "h-9 px-2.5 text-[13.5px] gap-1.5 font-extrabold border text-white",
                paymentOverride?.method === 'upi'
                  ? "bg-violet-500 text-white border-violet-400 hover:bg-violet-500"
                  : "border-violet-500/60 hover:bg-violet-700/40 hover:text-white"
              )}
              title="UPI payment (F2)"
            >
              <Smartphone className="hidden min-[1600px]:block h-4 w-4" />
              UPI <kbd className="hidden min-[2320px]:inline ml-0.5 px-1 py-px rounded bg-black/20 text-[11px] font-mono">F2</kbd>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handlePaymentShortcut('mix')}
              disabled={isSaving || !lineItems.some(i => i.productId)}
              className={cn(
                "h-9 px-2.5 text-[13.5px] gap-1.5 font-extrabold border text-white",
                paymentOverride?.method === 'multiple'
                  ? "bg-amber-500 text-white border-amber-400 hover:bg-amber-500"
                  : "border-amber-500/60 hover:bg-amber-700/40 hover:text-white"
              )}
              title="Mix payment (F3)"
            >
              <Wallet className="hidden min-[1600px]:block h-4 w-4" />
              Mix <kbd className="hidden min-[2320px]:inline ml-0.5 px-1 py-px rounded bg-black/20 text-[11px] font-mono">F3</kbd>
            </Button>
            {paymentOverride && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPaymentOverride(null)}
                className="h-9 px-2 text-[13.5px] text-slate-400 hover:bg-slate-800 hover:text-white"
                title="Clear payment selection (back to Credit)"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
            <div className="w-px h-7 bg-slate-600 mx-0.5" />
            </>)}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowSaleExcelImport(true)}
              disabled={isSaving}
              aria-label="Import"
              className="h-9 px-2 min-[2320px]:px-3 text-[13.5px] font-bold text-sky-300 hover:bg-sky-900/40 hover:text-sky-200 gap-1.5"
              title="Add many items at once from an Excel order sheet (Barcode or Item Name + Size, Qty, Rate)"
            >
              <Upload className="h-4 w-4" />
              <span className="hidden min-[2320px]:inline">Import</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!canExportInvoice || !!exportingAs || isSaving}
                  aria-label="Excel"
                  className="h-9 px-2 min-[2320px]:px-3 text-[13.5px] font-bold text-emerald-300 hover:bg-emerald-900/40 hover:text-emerald-200 gap-1.5"
                  title={hasSavedPrintData ? "Export this invoice to Excel" : "Export this bill to Excel (not saved yet: marked DRAFT)"}
                >
                  {exportingAs === "excel" || exportingAs === "purchase" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
                  <span className="hidden min-[2320px]:inline">Excel</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-72">
                <DropdownMenuItem onSelect={() => void handleExportExcel()} className="flex flex-col items-start gap-0.5">
                  <span className="font-semibold">Invoice Excel</span>
                  <span className="text-xs text-muted-foreground">The bill as printed, for records</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void handleExportPurchaseFile()} className="flex flex-col items-start gap-0.5">
                  <span className="font-semibold">Purchase file (PT) for customer</span>
                  <span className="text-xs text-muted-foreground">Customer imports it as a Purchase Bill in their software</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleExportPdf()}
              disabled={!canExportInvoice || !!exportingAs || isSaving}
              aria-label="PDF"
              className="h-9 px-2 min-[2320px]:px-3 text-[13.5px] font-bold text-rose-300 hover:bg-rose-900/40 hover:text-rose-200 gap-1.5"
              title={hasSavedPrintData ? "Export this invoice as PDF (same layout as Print)" : "Export this bill as PDF (not saved yet: marked DRAFT)"}
            >
              {exportingAs === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              <span className="hidden min-[2320px]:inline">PDF</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowNotesSection(prev => !prev)}
              aria-label="Notes"
              title="Notes"
              className="h-9 px-2 min-[2320px]:px-3 text-[13.5px] font-bold text-slate-200 hover:bg-slate-800 hover:text-white gap-1.5"
            >
              <FileText className="h-4 w-4" />
              <span className="hidden min-[2320px]:inline">Notes</span>
            </Button>
            </div>

            {/* Gross / Discount (wide screens), Subtotal + GST (Exclusive GST bills), Net Payable */}
            <div className="flex items-center gap-3 shrink-0">
              <div className={`${taxType === 'exclusive' && totalDiscount <= 0 ? 'hidden' : 'hidden min-[2320px]:flex'} flex-col gap-0.5 pl-3 border-l border-slate-600`} title={`Subtotal ₹${grossAmount.toFixed(0)} − Disc ₹${(lineItemDiscount + flatDiscountAmount).toFixed(0)} + GST ₹${taxType === 'exclusive' ? totalGST.toFixed(0) : '0'} = Net ₹${netAmount.toLocaleString('en-IN')}`}>
                <div className="flex items-center justify-between gap-3 min-w-[120px]">
                  <span className="sale-footer-mini text-slate-300">Gross</span>
                  <span className="sale-footer-mini-value text-slate-100">₹{grossAmount.toFixed(0)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 min-w-[120px]">
                  <span className="sale-footer-mini text-rose-400">Discount</span>
                  <span className="sale-footer-mini-value text-rose-400">-₹{(lineItemDiscount + flatDiscountAmount).toFixed(0)}</span>
                </div>
              </div>
              {/* Exclusive GST (Tausif, 1 Jan 2027): the rate is before GST, so show the amount
                  before GST and the GST added on it next to Net Payable (Subtotal + GST = Net). */}
              {taxType === 'exclusive' && (
                <div className="hidden min-[1800px]:flex flex-col gap-0.5 pl-3 border-l border-slate-600" data-testid="sale-footer-gst-panel" title={`Subtotal ₹${amountAfterDiscount.toFixed(2)} + GST ₹${totalGST.toFixed(2)}`}>
                  <div className="flex items-center justify-between gap-3 min-w-[128px]">
                    <span className="sale-footer-mini text-slate-300">Subtotal</span>
                    <span className="sale-footer-mini-value text-slate-100">₹{Math.round(amountAfterDiscount).toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 min-w-[128px]">
                    <span className="sale-footer-mini text-amber-300">GST</span>
                    <span className="sale-footer-mini-value text-amber-300">+₹{Math.round(totalGST).toLocaleString('en-IN')}</span>
                  </div>
                </div>
              )}
              <div
                className="pl-3 border-l-2 border-blue-600/60 flex flex-col items-end shrink-0"
                title={`Subtotal ₹${grossAmount.toFixed(0)} − Disc ₹${(lineItemDiscount + flatDiscountAmount).toFixed(0)} + GST ₹${taxType === 'exclusive' ? totalGST.toFixed(0) : '0'} = Net ₹${netAmount.toLocaleString('en-IN')}`}
              >
                <span className="sale-footer-label text-yellow-400 underline decoration-yellow-400/40 underline-offset-2">Net Payable</span>
                <span className="sale-footer-net font-black font-mono tabular-nums leading-none text-green-400 tracking-tighter">₹{netAmount.toLocaleString('en-IN')}</span>
                {/* Narrow screens: no room for the Subtotal / GST panel, so one small line under Net. */}
                {taxType === 'exclusive' && (
                  <span data-testid="sale-footer-gst-line" className="min-[1800px]:hidden mt-0.5 text-[11.5px] font-extrabold tabular-nums whitespace-nowrap text-slate-300">
                    ₹{Math.round(amountAfterDiscount).toLocaleString('en-IN')} <span className="text-amber-300">+ GST ₹{Math.round(totalGST).toLocaleString('en-IN')}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/sales-invoice-dashboard', { state: { refreshSalesList: true } })}
              aria-label="Cancel"
              title="Cancel"
              className="h-9 px-2 2xl:px-3 text-[13.5px] font-bold text-red-300 hover:bg-red-900/50 hover:text-red-200 gap-1.5"
            >
              <X className="h-4 w-4" />
              <span className="hidden 2xl:inline">Cancel</span>
            </Button>
            {(editingInvoiceId || savedInvoiceData) && (
              <Button
                size="sm"
                onClick={handlePrintInvoice}
                disabled={!savedInvoiceData || isSaving}
                className="h-9 px-3 text-[14px] bg-green-600 text-white hover:bg-green-500 font-extrabold gap-1.5 shadow-[0_0_12px_rgba(34,197,94,0.35)] active:scale-95 transition-all"
                title="Print invoice (Ctrl+P)"
              >
                <Printer className="h-4 w-4" />
                Print
              </Button>
            )}
            <Button
              size="sm"
              onClick={handleSaveInvoice}
              disabled={isSaving || savingLockRef.current || !lineItems.some(i => i.productId)}
              className="h-9 px-4 text-[14px] bg-green-600 text-white hover:bg-green-500 font-extrabold gap-1.5 shadow-[0_0_15px_rgba(34,197,94,0.4)] active:scale-95 transition-all"
            >
              {isSaving ? (
                <><Loader2 className="h-4 w-4 animate-spin" /> Saving...</>
              ) : (
                <><Check className="h-4 w-4" /> <span className="kbd-hint">Save Invoice <kbd className="hidden min-[2320px]:inline">Ctrl+S</kbd></span></>
              )}
            </Button>
            </div>
          </div>
        </div>
      </footer>

      {/* Mix Payment Dialog (F3) */}
      <MixPaymentDialog
        open={showMixPaymentDialog}
        onOpenChange={setShowMixPaymentDialog}
        billAmount={netAmount}
        initialBreakdown={
          paymentOverride?.method === 'multiple'
            ? paymentOverride
            : editingInvoiceId
              ? editTenderAtLoad
              : null
        }
        codEnabled={codEnabled && !editingInvoiceId}
        onSave={(payment) => {
          setShowMixPaymentDialog(false);
          // "Balance as COD": the unpaid rest is Cash on Delivery (needs the customer's mobile).
          if (payment.codBalance) {
            if (codMobileMissing(selectedCustomer?.phone)) {
              toast({ variant: 'destructive', title: 'Mobile number needed', description: 'Add the customer\'s mobile number for a Cash on Delivery bill.' });
              return;
            }
            setCodSelected(true);
            if (payment.totalPaid <= 0.005) {
              // Nothing paid now: the same as the COD button.
              setPaymentOverride(null);
              pendingCodSaveRef.current = true;
              return;
            }
          } else {
            setCodSelected(false);
          }
          setPaymentOverride({
            method: 'multiple',
            cashAmount: payment.cashAmount,
            upiAmount: payment.upiAmount,
            cardAmount: payment.cardAmount,
            bankAmount: payment.bankAmount,
            financeAmount: payment.financeAmount,
            totalPaid: payment.totalPaid,
          });
          pendingAutoSaveRef.current = true;
        }}
      />

      {/* Create Customer Dialog (shared with the phone layout) */}
      {createCustomerDialog}

      {/* Refresh brand discounts (edit mode — in-memory only until save) */}
      <AlertDialog open={showRefreshDiscountsDialog} onOpenChange={setShowRefreshDiscountsDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Refresh discounts to current rates?</AlertDialogTitle>
            <AlertDialogDescription>
              This will update {lineItemsWithStaleBrandDiscount} line item
              {lineItemsWithStaleBrandDiscount === 1 ? "" : "s"} from their saved discount to
              current brand rates. This does not save automatically — review and click Save Invoice
              to apply.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleRefreshDiscountsToCurrentRates();
              }}
            >
              Refresh line discounts
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {paidLineEditDialog}
      {creditLimitDialog}
      {saleExcelImportDialogs}

      {/* Print Confirmation Dialog (shared with the phone layout) */}
      {printConfirmDialog}

      {/* Size Grid Dialog */}
      {wholesaleSearchOn ? (
        // Wholesale search: the compact colour × size window of Purchase, each size group at its rate.
        <SaleColourSizeMatrixDialog
          open={showSizeGrid}
          onClose={() => { setShowSizeGrid(false); setSizeGridLoading(false); }}
          product={sizeGridProduct}
          variants={sizeGridVariants}
          onConfirm={(items) => void handleSizeGridConfirm(items)}
          sizeGroupNames={sizeGroupNames}
          sizeGroupParts={sizeGroupParts}
          validateStock={!allowNegativeStock}
          isLoading={sizeGridLoading}
        />
      ) : (
      <SizeGridDialog
        open={showSizeGrid}
        onClose={() => { setShowSizeGrid(false); setSizeGridLoading(false); }}
        product={sizeGridProduct}
        variants={sizeGridVariants}
        onConfirm={handleSizeGridConfirm}
        showStock={true}
        validateStock={!allowNegativeStock}
        title="Enter Size-wise Qty (Stock Validated)"
        isLoading={sizeGridLoading}
        // Wholesale (no barcode): every colour of the product in one grid, like Purchase.
        allowMultiColor={noBarcodeMode}
      />
      )}



      {/* Hidden Invoice for Printing */}
      <div style={{ position: 'absolute', left: '-9999px', top: 0 }}>
        {printInvoiceData?.invoiceNumber && (printInvoiceData?.filledItems?.length ?? 0) > 0 ? (
          <InvoiceWrapper
            customerId={printInvoiceData?.customer?.id || selectedCustomer?.id || null}
            ref={printRef}
            template={effectiveInvoicePrintTemplate}
            billNo={printInvoiceData.invoiceNumber}
          date={invoiceDate}
          dueDate={dueDate}
          customerName={printInvoiceData?.customer.customer_name || selectedCustomer?.customer_name || ""}
          customerAddress={printInvoiceData?.customer.address || selectedCustomer?.address || ""}
          shippingAddress={printInvoiceData?.shippingAddress || ""}
          customerMobile={printInvoiceData?.customer.phone || selectedCustomer?.phone || ""}
          customerGSTIN={printInvoiceData?.customer.gst_number || selectedCustomer?.gst_number || ""}
          customerTransportDetails={(printInvoiceData?.customer as any)?.transport_details || (selectedCustomer as any)?.transport_details || ""}
          b2bDetails={printInvoiceData?.b2bDetails as SaleB2BDetails | null | undefined}
            items={(printInvoiceData.filledItems).map((item: any, index: number) => ({
              sr: index + 1,
              particulars: item.productName,
              productId: item.productId,
              size: item.size,
              barcode: item.barcode || "",
              hsn: item.hsnCode || "",
              sp: item.salePrice,
              mrp: item.mrp,
              qty: item.quantity,
              rate: item.salePrice,
              total: item.lineTotal,
              color: item.color || "",
              gstPercent: item.gstPercent || 0,
              discountPercent: item.discountPercent || 0,
            }))}
            subTotal={printInvoiceData?.grossAmount ?? grossAmount}
            discount={printInvoiceData?.totalDiscount ?? totalDiscount}
            grandTotal={printInvoiceData?.netAmount ?? netAmount}
            notes={printInvoiceData?.notes ?? notes}
            pointsBalance={printInvoiceData?.pointsBalance}
            pointsRedeemed={printInvoiceData?.pointsRedeemed}
            otherCharges={printInvoiceData?.otherCharges ?? otherCharges}
            roundOff={printInvoiceData?.roundOff ?? roundOff}
            paymentMethod={formatInvoicePaymentModeFallback(printInvoiceData?.paymentMethod)}
            taxType={printInvoiceData?.taxType ?? taxType}
            financerDetails={financerDetails}
          />
        ) : <div ref={printRef} />}
        </div>

      {/* Selected customer: all transactions + purchase analysis */}
      {selectedCustomerId && currentOrganization && (
        <>
          <CustomerHistoryDialog
            open={showCustomerHistory}
            onOpenChange={setShowCustomerHistory}
            customerId={selectedCustomerId}
            customerName={selectedCustomer?.customer_name || ""}
            organizationId={currentOrganization.id}
            onViewInvoice={(saleId) => {
              // Opening an old invoice here replaces the bill on screen: only when it is empty.
              if (lineItems.some((i) => i.productId) && saleId !== editingInvoiceId) {
                toast({
                  title: "Finish this bill first",
                  description: "Save or clear the current bill, then open the invoice from History.",
                });
                return;
              }
              setShowCustomerHistory(false);
              navigate(`/sales-invoice${location.search}`, { state: { editInvoiceId: saleId } });
            }}
          />
          {customerAnalysisUsed && (
          <Suspense fallback={null}>
          <CustomerAnalysisDialog
            open={showCustomerAnalysis}
            onOpenChange={setShowCustomerAnalysis}
            organizationId={currentOrganization.id}
            customerId={selectedCustomerId}
            customerName={selectedCustomer?.customer_name || ""}
            customerPhone={selectedCustomer?.phone || null}
            balance={{
              grossOutstanding: customerGrossOutstanding,
              unusedAdvance: customerUnusedAdvanceTotal,
              pendingCn: customerPendingCn,
              netPosition: customerBalance,
              isLoading: isBalanceLoading,
            }}
            onOpenHistory={() => {
              setShowCustomerAnalysis(false);
              setShowCustomerHistory(true);
            }}
          />
          </Suspense>
          )}
        </>
      )}

      {/* Product History Dialog */}
      {historyProduct && currentOrganization && (
        <ProductHistoryDialog
          isOpen={!!historyProduct}
          onClose={() => setHistoryProduct(null)}
          productId={historyProduct.id}
          productName={historyProduct.name}
          organizationId={currentOrganization.id}
        />
      )}

      {/* MRP tier selection (shared EAN / Jockey-style relabel) */}
      <MrpTierSelectionDialog
        open={mrpTierPicker != null}
        enableMrp={(settingsData as { purchase_settings?: { show_mrp?: boolean } } | null)?.purchase_settings?.show_mrp === true}
        onOpenChange={(open) => {
          if (!open) {
            setMrpTierPicker(null);
            setTimeout(() => barcodeInputRef.current?.focus(), 50);
          }
        }}
        barcode={mrpTierPicker?.barcode ?? ""}
        choices={toMrpTierSelectionChoices(mrpTierPicker?.choices ?? [])}
        onSelect={(choiceId) => {
          const pick = mrpTierPicker?.choices.find((c) => c.variant.id === choiceId);
          setMrpTierPicker(null);
          if (!pick) {
            setTimeout(() => barcodeInputRef.current?.focus(), 50);
            return;
          }
          addProductToInvoice(pick.product, pick.variant);
          setSearchInput("");
          setTimeout(() => barcodeInputRef.current?.focus(), 50);
        }}
      />

      {/* Price Selection Dialog */}
      {pendingPriceSelection && (
        <PriceSelectionDialog
          open={showPriceSelectionDialog}
          onOpenChange={(open) => {
            setShowPriceSelectionDialog(open);
            if (!open) setPendingPriceSelection(null);
          }}
          productName={pendingPriceSelection.product?.product_name || ''}
          size={pendingPriceSelection.variant?.size || ''}
          masterPrice={pendingPriceSelection.masterPrice}
          lastPurchasePrice={pendingPriceSelection.lastPurchasePrice}
          customerPrice={pendingPriceSelection.customerPrice}
          onSelect={(source, prices) => {
            const { product, variant, addOptions } = pendingPriceSelection;
            setShowPriceSelectionDialog(false);
            setPendingPriceSelection(null);
            addProductToInvoice(product, variant, prices, addOptions);
          }}
        />
      )}

      <QuickServiceProductDialog
        open={showQuickServiceDialog}
        onOpenChange={(open) => {
          setShowQuickServiceDialog(open);
          if (!open) {
            setQuickServiceProductForAdd(null);
            setQuickServiceCode("");
            setTimeout(() => barcodeInputRef.current?.focus(), 50);
          }
        }}
        serviceCode={quickServiceCode}
        productName={quickServiceProductForAdd?.product?.product_name}
        {...quickQtyDialogValues}
        onAdd={handleQuickQtyDialogAdd}
      />

      <StockIssueAlertDialog
        open={showStockIssueDialog}
        onOpenChange={(open) => {
          setShowStockIssueDialog(open);
          if (!open) setTimeout(() => barcodeInputRef.current?.focus(), 50);
        }}
        issue={stockIssuePresentation}
      />
    </div>
    </TooltipProvider>
  );
}
