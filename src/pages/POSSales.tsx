import { pgFilterValue } from "@/lib/postgrestFilterValue";
import { COD_PAYMENT_LABEL, codMobileMissing, isCashOnDeliveryEnabled } from "@/utils/cashOnDelivery";
import { takeEscBackTarget } from "@/lib/escapeHistory";
import { posSaveBegin, posSaveMark } from "@/lib/posSaveTiming";
import { PosMobileRequiredDialog } from "@/components/pos/PosMobileRequiredDialog";
import { PosAmountReceivedDialog } from "@/components/pos/PosAmountReceivedDialog";
import { isPosAskAmountReceived, type PosAmountReceivedMethod } from "@/components/pos/posAmountReceived";
import { isPosMobileRequired, isValidPosMobile } from "@/utils/posRequiredMobile";
import { reportIfFails } from "@/lib/reportIfFails";
import { PosActionBar } from "@/components/pos/PosActionBar";
import { PosShortcutBar } from "@/components/pos/PosShortcutBar";
import { PosFooterInfo } from "@/components/pos/PosFooterInfo";
import { PosNetAmountBox } from "@/components/pos/PosNetAmountBox";
import { PosFlatDiscountField } from "@/components/pos/PosFlatDiscountField";
import { PosRoundOffField } from "@/components/pos/PosRoundOffField";
import { PosSrAdjustField } from "@/components/pos/PosSrAdjustField";
import { PosAdvanceField, PosLegacyCreditField, PosPointsField } from "@/components/pos/PosFooterCreditFields";
import { PosSalesmanPicker, type PosSalesmanOption } from "@/components/pos/PosSalesmanPicker";
import { PosCustomerPicker } from "@/components/pos/PosCustomerPicker";
import { PosCartRow, type PosCartRowActions } from "@/components/pos/PosCartRow";
import { CustomerBalanceBadge } from "@/components/CustomerBalanceBadge";
import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, lazy, Suspense } from "react";
import { createPortal, flushSync } from "react-dom";
import { logError } from "@/lib/errorLogger";
import { cn } from "@/lib/utils";
import { SEARCH_CHIP, SEARCH_ROW_IDLE, SEARCH_ROW_PICKED, searchStockChip } from "@/lib/searchRowStyles";
import { mobileNumberError } from "@/utils/mobileNumberValidation";
import {
  encodePosLinePurchaseCode,
  resolvePosPurchaseCodeEnabled,
  type PosPurchaseCodeSettings,
} from "@/utils/purchaseCodeEncoder";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useMobileERP, usePosEmiOption, validateIMEI } from "@/hooks/useMobileERP";
import { getUniversalCodeScanWarning } from "@/utils/imeiValidation";
import { productRequiresImei } from "@/utils/productRequiresImei";
import { canResolvePosPurchaseBarcode, isPosPriceSearchToken, shouldUsePartialPosBarcodeMatch } from "@/utils/posBarcodeLookup";
import {
  divergentPurchaseBarcodeMessage,
  skuIdsServingScan,
  resolvePurchaseBarcodesForStockReport,
  type DivergentPurchaseBarcode,
  type PurchaseBarcodeStockClient,
} from "@/utils/stockReportPurchaseBarcodeResolve";
import { expandBarcodeScanCandidates } from "@/utils/barcodeScanResolve";
import { findCatalogRowsByBarcode, isNetworkFailure, searchCatalogRows } from "@/lib/offlinePos/offlinePosCore";
import {
  getOfflineCatalogIndex,
  getOfflineCatalogRows,
  noteNetworkFailure,
  offlineAvailableStock,
  offlineCatalogUsable,
  shouldUseOfflineCatalog,
} from "@/lib/offlinePos/offlinePosStore";
import { lookupVariantRowsByScan } from "@/utils/lookupVariantByScan";
import { splitCardAndFinance } from "@/utils/salesFinanceColumn";
import { pickBestVariantScanRow } from "@/utils/lookupVariantByScan";
import {
  posVariantDisplayMrp,
  shouldPromptPosPriceSelection,
} from "@/utils/posScanPriceSelection";
import { resolveBarcodeScanPicker } from "@/utils/barcodeMrpPicker";
import {
  pickLastPurchaseScanPrice,
  resolveSaleScanPriceSource,
  shouldApplyLastPurchaseScanOverride,
} from "@/utils/saleScanPricePreference";
import {
  isCompleteNumericBarcodeForPosCart,
  isPosPureNumericSearchTerm,
  POS_BARCODE_CART_LOOKUP_EXACT,
  POS_NUMERIC_BARCODE_MIN_LENGTH,
  isPosExactBarcodeRow,
  parsePosBarcodePriceTerm,
  posVariantHasPrice,
  posEnterShouldUseExactBarcode,
  posSearchRowsExactBarcodeFirst,
  shouldPosEnterUseExactBarcodeLookup,
} from "@/utils/posBarcodeCartLookup";
import {
  fetchPosQuickPriceCodeMatches,
  parsePosQuickPriceCode,
  posVariantEffectiveSalePrice,
  resolvePosQuickPriceCartOverride,
} from "@/utils/posQuickPriceCode";
import {
  posFastBillingUsesDropdownPick,
  expandFastBillingCompoundSearchTerm,
  posFastBillingMetaLabel,
} from "@/utils/posFastBillingMode";
import { useSettings } from "@/hooks/useSettings";
import { STALE_SETTINGS } from "@/lib/queryStaleTimes";
import { usePosBilling } from "@/hooks/usePosBilling";
import { useCategoryTierPricingRules } from "@/hooks/useCategoryTierPricingRules";
import { isCategoryTierAutoCalculateEnabled, isCategoryTierPricingEnabled } from "@/lib/posBilling/categoryTierPricing";
import { POS_APPLY_CREDIT_BANNER_ENABLED } from "@/lib/posBilling/creditBannerFlag";
import { posPrintSaleReturnAdjust, posPrintTotals } from "@/lib/posBilling/printFigures";
import { saleBillFigures, saleRefundForPrint } from "@/utils/saleBillFigures";
import {
  isPosGoodsAskQtyDialogEnabled,
  resolveGoodsQtyDialogDefaultPrice,
} from "@/utils/posGoodsAskQtyDialog";
import type { CartItem, PosGrossBasis } from "@/lib/posBilling";
import {
  posHasRefundDue,
  posMixDialogBillAmount,
  posPaymentKeyRoute,
  posRefundDueAmount,
} from "@/lib/posBilling/refundRoute";
import { posCartItemsForStockCheck } from "@/lib/posBilling/stockCheckItems";
import { buildPosInvoicePrintBase } from "@/lib/posBilling/invoicePrintBase";
import { resolveWhatsAppCustomerName } from "@/lib/posBilling/buildSaleData";
import {
  applyPosGarmentGstToItem,
  calculatePosCartLineNet,
  findPosServiceMergeIndex,
  findPosGoodsMergeIndex,
  posCartQtyForVariant,
  posPickedPriceKey,
  minUnitPriceForDiscountCap,
  posLineNetUnitPrice,
  resolveBillFlatForPosEdit,
  computePosLiveMargin,
  applyPurchasePricesToPosCart,
  fetchVariantPurchasePrices,
  fetchVariantPurchaseCodeMeta,
  type VariantPurchaseCodeMeta,
} from "@/lib/posBilling";
import { displaySaleStockQty } from "@/utils/productStockDisplay";
import { useLocation, useSearchParams } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { POS_WEBSITE_ENQUIRY_PARAM, websiteEnquiryBillPrefill } from "@/lib/websiteEnquiryBill";
import { isWebsiteOrder, orderNeedsApproval, parseWebsiteOrderMessage } from "@/lib/websiteOrderBook";
import { fillCustomerAddressFromWebsiteOrder, markWebsiteOrderBilled } from "@/lib/websiteOrderBookIo";
import { websiteFrom } from "@/lib/websiteDb";
import { supabase } from "@/integrations/supabase/client";
import { createPackPcsLookup } from "@/lib/data/packPcsLookup";
import { readPacketBarcodesEnabled } from "@/utils/packetBarcodes";
import { assignSameBillReturnsToCustomer, linkSameBillReturnsToSale } from "@/utils/assignSameBillReturnsToCustomer";
import { addSameBillReturnToSr } from "@/utils/billAdjustedReturns";
import { isJwtExpiredError, withJwtRetry } from "@/lib/jwtRetry";
import { useVisibilityRefetch } from "@/hooks/useVisibilityRefetch";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { requestOpenShift, usePosShift } from "@/hooks/usePosShift";
import { PosShiftControl } from "@/components/pos/PosShiftControl";
import { discountLimitProblem, readPosDiscountLimit } from "@/lib/data/posShifts";
import { usePOS } from "@/contexts/POSContext";
import { useCustomerBalance } from "@/hooks/useCustomerBalance";
import { useCustomerSearch, useCustomerBalances } from "@/hooks/useCustomerSearch";
import { useNavPerfPage, useNavPerfQueryWatch } from "@/hooks/useNavigationPerf";
import { useEntryViewportSync } from "@/hooks/useEntryViewportSync";
import { applyWebPosCompactScale } from "@/components/UIScaleSelector";
import { useAuth } from "@/contexts/AuthContext";
import { useCreditNotes } from "@/hooks/useCreditNotes";
import { fetchCustomerOpeningBalanceRemaining } from "@/utils/customerOpeningBalanceRemaining";
import { invalidateCustomerFinancialSnapshot, fetchCustomerFinancialSnapshot } from "@/utils/customerFinancialSnapshot";
import {
  applyExistingAdvanceToSale,
  capPosAdvanceApplyAmount,
  posAdvanceApplyBlockReason,
  posAdvanceApplyBlockToast,
  posTenderDueAfterAdvance,
  advanceBeyondTender,
  fetchSaleAdvanceAdjusted,
  savedSaleTenderPaid,
  unusedAdvanceFromBookings,
} from "@/utils/posApplyAdvance";
import { posFooterCustomerBalance } from "@/utils/customerAccountFacets";
import { fetchInvoicePrintAccountFacets } from "@/utils/customerAccountStateView";
import { heldCartFromSale, posBillHasExchangeRefundDue } from "@/utils/posHoldBill";
import { isHoldLikePosSale } from "@/utils/posDashboardSettlement";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import {
  recordPosBarcodeScanSuccess,
  shouldSwallowPosRepeatBarcodeScan,
} from "@/utils/posBarcodeRepeatGuard";
import { useIsMobile, useIsTablet } from "@/hooks/use-mobile";
import { isElectronShell } from "@/lib/electronShell";
import { isPosFKeyBlocked, isPosSalesRoute } from "@/lib/keyboardShortcuts";
import {
  POS_OPEN_SALESMAN_PICKER_EVENT,
  shouldClearPosSalesmanAfterSave,
} from "@/utils/posSalesmanRetain";
import {
  effectiveCartLineSalesman,
  withDefaultLineSalesman,
} from "@/utils/posLineSalesman";
import { posFocusMovedToOtherField } from "@/utils/posBarcodeRefocus";
import { TabletPOSLayout } from "@/components/tablet/TabletPOSLayout";
import { WindowTabsBar } from "@/components/WindowTabsBar";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Scan, Plus, Trash2, CreditCard, Printer, ChevronLeft, FileText, Check, UserPlus, MessageCircle, Link2, Wallet, IndianRupee, ArrowUp, Pause, Play, Loader2, Coins, Package, History, Search, Gift, Lock, BarChart3, Calendar as CalendarIcon } from "lucide-react";
import { MobilePOSLayout } from "@/components/mobile/MobilePOSLayout";
import { FloatingPOSReports } from "@/components/FloatingPOSReports";
import { FloatingSaleReturn } from "@/components/FloatingSaleReturn";
import { CameraScanButton } from "@/components/CameraBarcodeScannerDialog";

import { toast } from "sonner";
import { useCustomerCreditControl, useCustomerCreditTerms, useCustomerOpenBills } from "@/hooks/useIndustrialMode";
import { summarizeOverdueBills } from "@/utils/customerCreditControl";
import { checkCreditLimit, formatInr } from "@/utils/industrialMode";
import { expiredStockGate, readExpirySettings, type BatchExpiryDb } from "@/lib/data/batchExpiry";
import { useSaveSale } from "@/hooks/useSaveSale";
import { openCartHasUnsavedItems, openCartLeaveMessage } from "@/utils/posOpenCartGuard";
import { useOfflinePosSync } from "@/hooks/useOfflinePosSync";
import { useStockValidation, type KnownVariantStock } from "@/hooks/useStockValidation";
import { useWebsiteHeldOrders, websiteHeldStock } from "@/lib/websiteHeldStock";
import { ONLINE_TAG_IN_PICKED_ROW, WebsiteOnlineTag } from "@/components/WebsiteOnlineTag";
import { useOpenSettlementVariantIds, SETTLEMENT_LOCK_TOAST_DURATION_MS, settlementLockedAddToast, getSettlementLockedCartItems, settlementLockedSaveToast } from "@/hooks/useOpenSettlementVariantIds";
import { useWhatsAppSend } from "@/hooks/useWhatsAppSend";
import { useCustomerPoints, useCustomerPointsBalance } from "@/hooks/useCustomerPoints";
import { checkBillPointsAvailable, notEnoughPointsMessage, type BillPointsDb } from "@/lib/data/customerPoints";
import { useCustomerBrandDiscounts } from "@/hooks/useCustomerBrandDiscounts";
import { useBeepSound } from "@/hooks/useBeepSound";
import { useCashDrawer } from "@/hooks/useCashDrawer";
import { isDecimalUOM } from "@/constants/uom";
import { findVariantIdByExtraBarcode, type VariantBarcodesDb } from "@/lib/data/variantBarcodes";
import {
  parseScaleBarcode,
  readScaleBarcodeConfig,
  scaleItemBarcodeCandidates,
  scaleQuantity,
} from "@/lib/scaleBarcode";
import { useSoftDelete } from "@/hooks/useSoftDelete";
import { waitForPrintReady } from "@/utils/printReady";
import {
  resolvePosBillFormat,
  resolvePosDirectPrintPaper,
  resolvePosInvoiceTemplate,
  resolvePosThermalPaper,
  posThermalPageCss,
  toInvoiceWrapperFormat,
  getRealTastA4PrintPageStyle,
  getKrishnaA5HorizontalPrintPageStyle,
  getPosDocumentPrintPageStyle,
  isA5PortraitInvoiceTemplate,
  type PosBillFormat,
} from "@/utils/invoicePrintFormat";
import { resolveWappConnectPdfInvoiceTemplate } from "@/utils/resolveWappConnectPdfInvoiceTemplate";
import { coalesceCrmPointsPrint, crmPointsFromSaveResult, crmPointsPrintSnapshot } from "@/utils/retailErpInvoicePrint";
import {
  getThermalReceiptPageStyleFragment,
  INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS,
} from "@/utils/thermalReceiptPrintDocument";
import { buildPublicInvoiceViewUrl } from "@/utils/publicInvoiceLink";
import { localDayBounds, todayLocalYmd, saleDateIsoIstForDay, istCalendarYmd } from "@/lib/localDayBounds";
import { istYmdOfTimestamp, posPickerDayFromSaleDate, samePickerDay } from "@/lib/posInvoiceDate";
import { usePosBusinessDay } from "@/hooks/usePosBusinessDay";
import { PosPendingDayCloseBanner } from "@/components/pos/PosPendingDayCloseBanner";
import { usePineLabsCollect } from "@/hooks/usePineLabsCollect";
import { linkPineLabsPayment, type PineLabsCollectOutcome } from "@/lib/data/pineLabsTerminal";
import { dateFromYmd, formatBillDay } from "@/lib/data/posDayClose";
import { ymdToDdMmYyyy } from "@/lib/dateDisplay";
import { syncFinanceDiscountVoucher } from "@/utils/financeDiscountVoucher";
import {
  readPersistedLastPosHint,
  persistLastPosHint,
  type LastCompletedPosHint,
} from "@/lib/posLastBillHint";
import {
  notifyPosSalesChanged,
  POS_FOCUS_BARCODE_EVENT,
} from "@/utils/posSalesRefresh";
import {
  persistPosEditCreditAdjust,
  posEditCreditSaveMessage,
} from "@/utils/posEditCreditSave";
import {
  clearPosCartSnapshot,
  readPosCartSnapshot,
  writePosCartSnapshot,
  type PosCartSnapshot,
} from "@/lib/posCartPersistence";
import { useDashboardInvalidation } from "@/hooks/useDashboardInvalidation";
import { POS_DEFERRED_INVALIDATION_OPTS, type PosWhatsAppPdfCaptureMeta } from "@/utils/saveSaleRuntimeOptions";
import { invalidatePosDashboardQueries } from "@/utils/posDashboardSales";
import { autoCorrectFY, generateOrgEstimateNumber, minSequenceFromSeriesStart, saleFormatToLikePattern } from "@/utils/saleNumber";
import { Checkbox } from "@/components/ui/checkbox";
import { fetchSalePrintFirm, normalizePrintFirm, resolveSecondFirm, type PrintFirm } from "@/utils/secondFirm";
import { posLineDisplayTotal } from "@/utils/posGstTotals";
import { getAvailableCN } from "@/utils/saleSettlement";
import {
  findCreditNoteByNumber,
  moveWalkInCreditNoteToCustomer,
  planCreditNoteByNumber,
  type CreditNoteByNumberPlan,
} from "@/utils/creditNoteByNumber";
import { clampQty, minQtyForUom } from "@/utils/qtyInput";
import { fetchProductQtyMeta } from "@/utils/productQtyMeta";
import {
  normalizeGstTaxType,
  resolvePosDefaultTaxType,
  type GstTaxType,
} from "@/utils/gstRegisterUtils";
import { CreditNotePrint } from "@/components/CreditNotePrint";
import { StockIssueAlertDialog } from "@/components/StockIssueAlertDialog";
import { createManualSaleReturnCredit, manualSrShortfall } from "@/utils/manualSaleReturnCredit";
import { srOverBillPrompt, type ManualSrPrompt } from "@/components/pos/posSrAdjust";
import {
  buildInsufficientStockIssue,
  buildMultipleStockIssues,
  type StockIssuePresentation,
} from "@/utils/stockErrorMessages";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InvoiceWrapper } from "@/components/InvoiceWrapper";
import { PrintPreviewDialog } from "@/components/PrintPreviewDialog";
import { MixPaymentDialog } from "@/components/MixPaymentDialog";
import { MIX_CREDIT_MIN_RUPEE } from "@/utils/mixPaymentAllocation";
import { PriceSelectionDialog } from "@/components/PriceSelectionDialog";
import { MrpTierSelectionDialog, toMrpTierSelectionChoices } from "@/components/MrpTierSelectionDialog";
import { QuickServiceProductDialog } from "@/components/QuickServiceProductDialog";
import { resolveServiceDefaultQty } from "@/utils/serviceDefaultQty";
import { printInvoicePDF, generateInvoiceFromHTML, printInvoiceDirectly, printA5BillFormat, generateInvoiceBase64 } from "@/utils/pdfGenerator";
import { captureElementToPdfBase64 } from "@/utils/captureInvoicePdf";
import { trackCounterInput, waitForInputIdle } from "@/utils/waitForInputIdle";
import type { SaveSaleRuntimeOptions } from "@/utils/saveSaleRuntimeOptions";
import { isWappConnectSendProvider } from "@/constants/whatsappSendProvider";
import { billDiscountForPoints, buildSalesInvoiceWhatsAppCaption } from "@/utils/whatsappInvoiceCaption";
import {
  appendSpinLinkLine,
  checkSpinCode,
  fetchSpinCampaignForLink,
  looksLikeSpinCode,
  redeemSpinCode,
  spinDiscountForBill,
  spinLinkForBill,
} from "@/lib/spinAndWin";
import { useWhatsAppAPI } from "@/hooks/useWhatsAppAPI";
import { format } from "date-fns";
import { useReactToPrint } from "@/hooks/useGuardedReactToPrint";
import { useDirectPrint } from "@/hooks/useDirectPrint";
import { ProductHistoryDialog } from "@/components/ProductHistoryDialog";
import { DcSaleTransferDialog } from "@/components/DcSaleTransferDialog";
import { FinancerDetailsForm, FinancerDetails, saveFinancerDetails } from "@/components/FinancerDetailsForm";
import { AddAdvanceBookingDialog } from "@/components/AddAdvanceBookingDialog";
import { RedeemGiftVoucherDialog } from "@/components/pos/RedeemGiftVoucherDialog";
// Charts library: load only when the cashier opens Customer Analysis, not with POS.
const CustomerAnalysisDialog = lazy(() =>
  import("@/components/customers/CustomerAnalysisDialog").then((m) => ({ default: m.CustomerAnalysisDialog })),
);
import { listCustomerGiftVouchers, type GiftVoucherLookup } from "@/utils/giftVoucher";
import { isGiftVoucherEnabled } from "@/utils/whatsappFeatureSwitches";
import {
  CustomerPhoneLookupInput,
  type CustomerPhoneLookupRow,
} from "@/components/CustomerPhoneLookupInput";
import { phonesMatchExactly } from "@/utils/posCustomerPhoneMatch";
import { searchSaleOrderVariants } from "@/utils/saleOrderProductSearch";
import { useActiveStaff } from "@/lib/data/employees";
import { recordPosSalesmanCommission } from "@/utils/posSalesmanCommission";

interface PendingPriceSelection {
  product: any;
  variant: any;
  masterPrice: { sale_price: number; mrp: number; date?: Date };
  lastPurchasePrice: { sale_price: number; mrp: number; date?: Date };
}

interface POSBarcodeRuntimeSettings {
  pos_barcode_price_mode: 'mrp' | 'sale_price';
  enable_mrp: boolean;
  pos_quick_price_code: boolean;
  pos_goods_ask_qty_dialog: boolean;
}

const POS_CART_BARCODE_COL_MIN = 128;
const POS_CART_BARCODE_COL_MAX = 190;
/** Stable empty list while employees load (keeps the memo salesman picker from redrawing). */
const EMPTY_POS_EMPLOYEES: PosSalesmanOption[] = [];
const POS_CART_MIN_DISPLAY_ROWS = 5;
/** Approximate row height for viewport-fill blank rows (px). */
const POS_CART_ROW_HEIGHT_PX = 44;

function formatPosCartBarcode(barcode: string | null | undefined): string {
  return (barcode || "").trim();
}

function posCartBarcodeColumnWidth(items: { barcode?: string | null }[]): number {
  const longest = items.reduce((max, item) => {
    const len = formatPosCartBarcode(item.barcode).length;
    return len > max ? len : max;
  }, 0);
  if (longest <= 0) return POS_CART_BARCODE_COL_MIN;
  // Mono digits at the readable 16px ≈ 10px; pad for the cell's own padding (grid lines, no gap).
  return Math.min(
    POS_CART_BARCODE_COL_MAX,
    Math.max(POS_CART_BARCODE_COL_MIN, Math.ceil(longest * 10 + 26)),
  );
}

function posCartGridColumns(
  barcodeColPx: number,
  showMrpColumn: boolean,
  showSalesmanColumn: boolean,
  showPurchaseCodeColumn = false,
): string {
  // Sr | Barcode | Product | [P.Code] | Size | Color | [Salesman] | Qty | [MRP] | Tax% | Disc% | Disc Rs | Unit | Net
  // Fixed px per column (sized to its content, grid lines between cells); Product takes the rest.
  const mrpCol = showMrpColumn ? " 100px" : "";
  const salesmanCol = showSalesmanColumn ? " 150px" : "";
  const purchaseCodeCol = showPurchaseCodeColumn ? " 76px" : "";
  return `52px ${barcodeColPx}px minmax(200px, 1fr)${purchaseCodeCol} 76px 100px${salesmanCol} 76px${mrpCol} 84px 84px 100px 116px 148px`;
}

/** Default POS service price from variant master (MRP, else sale price from product entry). */
function resolveServiceVariantDefaultMrp(variant: {
  sale_price?: number | string | null;
  mrp?: number | string | null;
}): number {
  const salePrice = parseFloat(String(variant.sale_price || 0)) || 0;
  const rawMrp = variant.mrp ? parseFloat(String(variant.mrp)) : 0;
  return rawMrp > 0 ? rawMrp : salePrice;
}

/** Columns required by POS add-to-cart (barcode scan + price-selection dialog). */
const POS_VARIANT_LOOKUP_SELECT =
  'id, barcode, size, color, stock_qty, sale_price, mrp, pur_price, product_id, active, last_purchase_sale_price, last_purchase_mrp, last_purchase_date, updated_at, is_dc_product, products!inner(id, product_name, brand, default_sale_price, hsn_code, gst_per, sale_gst_percent, purchase_gst_percent, category, style, color, product_type, organization_id, sale_discount_type, sale_discount_value, status, deleted_at, uom, requires_imei)';

/**
 * Id-only variant lookups still go through baseFilters, which filters on products.*.
 * PostgREST answers 400 ("not an embedded resource") unless products is embedded.
 */
const POS_VARIANT_ID_LOOKUP_SELECT = 'id, product_id, products!inner(id)';

interface PosVariantRow {
  id: string;
  barcode?: string | null;
  size?: string | null;
  color?: string | null;
  stock_qty?: number | null;
  sale_price?: number | string | null;
  mrp?: number | string | null;
  pur_price?: number | string | null;
  product_id?: string;
  active?: boolean;
  last_purchase_sale_price?: number | string | null;
  last_purchase_mrp?: number | string | null;
  last_purchase_date?: string | null;
  updated_at?: string | null;
  is_dc_product?: boolean | null;
  [key: string]: unknown;
}

interface PosProductRow {
  id: string;
  product_name: string;
  product_type?: string;
  requires_imei?: boolean | null;
  default_sale_price?: string | number;
  [key: string]: unknown;
}

/** Barcodes currently going through searchAndAddProduct (prevents Enter + debounce double-add). */
const posSearchAndAddInFlight = new Set<string>();

/** POS dropdown: wait this long after the last keystroke before searching again. */
/**
 * How long the scan box waits after the last key before telling the screen what was typed.
 * Scanner keys arrive 5–20 ms apart, so a whole scan is one update; a person typing a name
 * pauses longer than this between most keys.
 */
const POS_SCAN_BOX_SETTLE_MS = 80;
/** Typing pause before a search while the list is open: 250 ms in all, the settle time included. */
const POS_PRODUCT_SEARCH_TYPING_PAUSE_MS = 250 - POS_SCAN_BOX_SETTLE_MS;

function posVariantBaseQuery(orgId: string) {
  return supabase
    .from('product_variants')
    .select(POS_VARIANT_LOOKUP_SELECT)
    .eq('organization_id', orgId)
    .is('deleted_at', null)
    .is('products.deleted_at', null)
    .eq('products.organization_id', orgId)
    .eq('products.status', 'active');
}

/**
 * When each looked-up variant row came back from the server. A barcode scan reads the row,
 * stock included, and adds it at once: the add-to-cart stock check then uses that figure
 * instead of reading the same row a second time (speed review item L4).
 */
const posVariantRowReadAt = new WeakMap<object, number>();
/** Longer than a scan takes to reach the cart, far shorter than stock takes to matter. */
const POS_SCAN_STOCK_FRESH_MS = 5000;

function mapPosVariantLookupRow(
  row: (PosVariantRow & { products?: PosProductRow }) | undefined,
) {
  if (!row?.products) return null;
  posVariantRowReadAt.set(row, Date.now());
  return { product: row.products, variant: row };
}

/** The row's stock when it was read from the server within the last few seconds, else null. */
function posJustReadVariantStock(
  product: { product_name?: string | null; product_type?: string | null } | null | undefined,
  variant: object | null | undefined,
): KnownVariantStock | null {
  if (!variant) return null;
  const readAt = posVariantRowReadAt.get(variant);
  if (readAt === undefined || Date.now() - readAt > POS_SCAN_STOCK_FRESH_MS) return null;
  const row = variant as { stock_qty?: number | null; size?: string | null };
  return {
    stockQty: Number(row.stock_qty) || 0,
    productName: product?.product_name || "Product",
    size: String(row.size ?? ""),
    productType: product?.product_type,
  };
}

/** Offline billing: exact barcode hits from this computer's saved item list. */
function offlinePosBarcodeMatches(
  barcode: string,
): Array<{ product: PosProductRow; variant: PosVariantRow }> {
  return findCatalogRowsByBarcode(getOfflineCatalogIndex(), barcode).map((row) => ({
    product: row.products as unknown as PosProductRow,
    variant: { ...row, stock_qty: offlineAvailableStock(row.id).stock } as unknown as PosVariantRow,
  }));
}

async function fetchPosExactBarcodeMatches(
  orgId: string,
  barcode: string,
): Promise<Array<{ product: PosProductRow; variant: PosVariantRow }>> {
  const trimmed = barcode.trim();
  if (!trimmed) return [];
  if (shouldUseOfflineCatalog(orgId)) return offlinePosBarcodeMatches(trimmed);

  const { data, error } = await posVariantBaseQuery(orgId)
    .eq("barcode", trimmed)
    .order("stock_qty", { ascending: false })
    .limit(50);
  if (error) throw error;

  const out: Array<{ product: PosProductRow; variant: PosVariantRow }> = [];
  for (const row of data || []) {
    const mapped = mapPosVariantLookupRow(
      row as unknown as (PosVariantRow & { products?: PosProductRow }) | undefined,
    );
    if (mapped) out.push(mapped);
  }
  return out;
}

/**
 * A barcode that is not in the item master is looked for on purchase bills. One scan asks
 * this twice (the scan lookup, then the add-to-cart lookup), so the answer is shared for a
 * few seconds instead of being fetched again.
 */
const POS_PURCHASE_RESOLVE_REUSE_MS = 3000;
const posPurchaseResolveRecent = new Map<
  string,
  { at: number; result: ReturnType<typeof resolvePurchaseBarcodesForStockReport> }
>();
const resolvePosPurchaseBarcodes: typeof resolvePurchaseBarcodesForStockReport = (
  client,
  organizationId,
  barcode,
  options,
) => {
  const key = `${organizationId}\0${barcode}\0${options?.exactOnly ? 1 : 0}`;
  const now = Date.now();
  const recent = posPurchaseResolveRecent.get(key);
  if (recent && now - recent.at <= POS_PURCHASE_RESOLVE_REUSE_MS) return recent.result;
  if (posPurchaseResolveRecent.size > 40) posPurchaseResolveRecent.clear();
  const result = resolvePurchaseBarcodesForStockReport(client, organizationId, barcode, options);
  posPurchaseResolveRecent.set(key, { at: now, result });
  // A failed lookup is not remembered: the next scan asks again.
  result.catch(() => {
    if (posPurchaseResolveRecent.get(key)?.result === result) posPurchaseResolveRecent.delete(key);
  });
  return result;
};

type PosBarcodeLookupOptions = {
  exactOnly?: boolean;
  /** The item master was just asked for this code (every form of it) and had nothing. */
  skipMasterExact?: boolean;
};

/** Same barcode resolution chain as POS add-to-cart (exact master → scan RPC). */
async function resolvePosBarcodeLookupMatchesOnce(
  orgId: string,
  trimmedTerm: string,
): Promise<{
  matches: Array<{ product: PosProductRow; variant: PosVariantRow }>;
  mismatch: DivergentPurchaseBarcode | null;
}> {
  const scanCandidates = expandBarcodeScanCandidates(trimmedTerm);
  const exactBarcodeMatches: Array<{ product: PosProductRow; variant: PosVariantRow }> = [];
  const seen = new Set<string>();

  // Every form of the code (12 ↔ 13 digit EAN, doubled scan) is asked for at the same time;
  // the answers are still used in candidate order.
  const hitsPerCandidate = await Promise.all(
    scanCandidates.map((candidate) => fetchPosExactBarcodeMatches(orgId, candidate)),
  );
  for (const hits of hitsPerCandidate) {
    for (const mapped of hits) {
      if (seen.has(mapped.variant.id)) continue;
      seen.add(mapped.variant.id);
      exactBarcodeMatches.push(mapped);
    }
  }

  if (exactBarcodeMatches.length === 0) {
    const scan = await lookupVariantRowsByScan(
      orgId,
      trimmedTerm,
      POS_VARIANT_LOOKUP_SELECT,
      supabase,
      { exactOnly: true, resolvePurchaseBarcodes: resolvePosPurchaseBarcodes },
    );
    if (scan.purchaseBarcodeMismatch) {
      return { matches: [], mismatch: scan.purchaseBarcodeMismatch };
    }
    for (const row of scan.rows) {
      const mapped = mapPosVariantLookupRow(
        row as unknown as (PosVariantRow & { products?: PosProductRow }) | undefined,
      );
      if (mapped && !seen.has(mapped.variant.id)) {
        seen.add(mapped.variant.id);
        exactBarcodeMatches.push(mapped);
      }
    }
  }

  return { matches: exactBarcodeMatches, mismatch: null };
}

async function resolvePosBarcodeLookupMatches(
  orgId: string,
  trimmedTerm: string,
): Promise<{
  matches: Array<{ product: PosProductRow; variant: PosVariantRow }>;
  mismatch: DivergentPurchaseBarcode | null;
}> {
  const offline = () => ({
    matches: expandBarcodeScanCandidates(trimmedTerm).flatMap(offlinePosBarcodeMatches),
    mismatch: null,
  });
  if (shouldUseOfflineCatalog(orgId)) return offline();
  try {
    return await withJwtRetry(() => resolvePosBarcodeLookupMatchesOnce(orgId, trimmedTerm));
  } catch (err) {
    if (!isNetworkFailure(err) || !offlineCatalogUsable(orgId)) throw err;
    noteNetworkFailure();
    return offline();
  }
}

async function fetchPosVariantByBarcodeOnce(
  orgId: string,
  trimmed: string,
  mobileERPConfig?: Parameters<typeof productRequiresImei>[1],
  lookupOptions: PosBarcodeLookupOptions = POS_BARCODE_CART_LOOKUP_EXACT,
): Promise<{
  product: PosProductRow;
  variant: PosVariantRow;
  remappedLiveBarcode?: string;
  purchaseBarcodeMismatch?: DivergentPurchaseBarcode;
} | null> {
  if (!trimmed) return null;

  // skipMasterExact: the caller has just asked the item master for this code and got nothing.
  if (!lookupOptions.skipMasterExact) {
    const { data: exactData, error: exactError } = await posVariantBaseQuery(orgId)
      .eq('barcode', trimmed)
      .order('stock_qty', { ascending: false })
      .limit(25);
    if (exactError) throw exactError;

    const exactRow = pickBestVariantScanRow(
      (exactData || []) as Record<string, unknown>[],
      [trimmed],
    );
    const exact = mapPosVariantLookupRow(
      exactRow as unknown as (PosVariantRow & { products?: PosProductRow }) | undefined,
    );
    if (exact) return exact;
  }

  // Extra barcode of an item (Product Dashboard → Extra barcodes): only after the main
  // barcode missed, so a normal scan costs nothing more.
  const extraVariantId = await findVariantIdByExtraBarcode(
    supabase as unknown as VariantBarcodesDb,
    orgId,
    trimmed,
  );
  if (extraVariantId) {
    const { data: byExtra, error: byExtraError } = await posVariantBaseQuery(orgId)
      .eq('id', extraVariantId)
      .limit(1);
    if (byExtraError) throw byExtraError;
    const mappedExtra = mapPosVariantLookupRow(
      byExtra?.[0] as unknown as (PosVariantRow & { products?: PosProductRow }) | undefined,
    );
    if (mappedExtra) return mappedExtra;
  }

  const exactOnly = lookupOptions.exactOnly !== false;

  if (!exactOnly) {
    const escaped = trimmed.replace(/[%_,]/g, '');
    if (escaped && shouldUsePartialPosBarcodeMatch(trimmed)) {
      const { data: partialData, error: partialError } = await posVariantBaseQuery(orgId)
        .ilike('barcode', `%${escaped}%`)
        .order('stock_qty', { ascending: false })
        .limit(1);
      if (partialError) throw partialError;

      const partial = mapPosVariantLookupRow(
        partialData?.[0] as unknown as (PosVariantRow & { products?: PosProductRow }) | undefined,
      );

      // Serialized (IMEI) units are unique pieces and share long common prefixes.
      // A substring match would silently add a DIFFERENT phone — exact match only.
      if (partial && productRequiresImei(partial.product, mobileERPConfig)) return null;
      if (partial) return partial;
    }
  }

  // Post-merge drift: purchase_items still has the scanned barcode; live master
  // may carry a different barcode (KS Footwear / duplicate-master consolidate).
  if (!canResolvePosPurchaseBarcode(trimmed)) return null;
  if (exactOnly && !isCompleteNumericBarcodeForPosCart(trimmed)) return null;
  try {
    const resolutions = await resolvePosPurchaseBarcodes(
      supabase as unknown as PurchaseBarcodeStockClient,
      orgId,
      trimmed,
      { exactOnly },
    );
    // A label printed from a purchase bill still opens the item when the bill line names the
    // same product; a line that points at a different product is not sold.
    const hitSkuId = skuIdsServingScan(resolutions, trimmed)[0];
    if (!hitSkuId) return null;

    const { data: bySku, error: bySkuError } = await posVariantBaseQuery(orgId)
      .eq('id', hitSkuId)
      .limit(1);
    if (bySkuError) throw bySkuError;

    const mapped = mapPosVariantLookupRow(
      bySku?.[0] as unknown as (PosVariantRow & { products?: PosProductRow }) | undefined,
    );
    if (!mapped) return null;

    return {
      product: mapped.product,
      variant: mapped.variant,
    };
  } catch (err) {
    if (isJwtExpiredError(err)) throw err;
    console.error('POS purchase-barcode resolve failed:', err);
    return null;
  }
}

async function fetchPosVariantByBarcodeOnceAcrossCandidates(
  orgId: string,
  barcode: string,
  mobileERPConfig?: Parameters<typeof productRequiresImei>[1],
  lookupOptions: PosBarcodeLookupOptions = POS_BARCODE_CART_LOOKUP_EXACT,
): Promise<{
  product: PosProductRow;
  variant: PosVariantRow;
  remappedLiveBarcode?: string;
  purchaseBarcodeMismatch?: DivergentPurchaseBarcode;
} | null> {
  for (const candidate of expandBarcodeScanCandidates(barcode)) {
    const hit = await fetchPosVariantByBarcodeOnce(orgId, candidate, mobileERPConfig, lookupOptions);
    if (hit) return hit;
  }
  return null;
}

function fetchPosVariantByBarcode(
  orgId: string,
  barcode: string,
  mobileERPConfig?: Parameters<typeof productRequiresImei>[1],
  lookupOptions: PosBarcodeLookupOptions = POS_BARCODE_CART_LOOKUP_EXACT,
) {
  type Hit = Awaited<ReturnType<typeof fetchPosVariantByBarcodeOnceAcrossCandidates>>;
  const offline = (): Hit =>
    expandBarcodeScanCandidates(barcode).flatMap(offlinePosBarcodeMatches)[0] ?? null;
  if (shouldUseOfflineCatalog(orgId)) return Promise.resolve(offline());
  return withJwtRetry(() =>
    fetchPosVariantByBarcodeOnceAcrossCandidates(orgId, barcode, mobileERPConfig, lookupOptions),
  ).catch((err): Hit => {
    if (!isNetworkFailure(err) || !offlineCatalogUsable(orgId)) throw err;
    noteNetworkFailure();
    return offline();
  });
}

function isStockTrackedPosProduct(product: { product_type?: string | null } | null | undefined): boolean {
  return product?.product_type !== 'service' && product?.product_type !== 'combo';
}

async function fetchUnavailablePosVariantByProductNameOnce(
  orgId: string,
  searchTerm: string,
  productTypeFilter: string,
) {
  const term = searchTerm.trim();
  if (!term || productTypeFilter === 'service' || productTypeFilter === 'combo') return null;

  let query = supabase
    .from('product_variants')
    .select(POS_VARIANT_LOOKUP_SELECT)
    .eq('organization_id', orgId)
    .eq('products.organization_id', orgId)
    .eq('products.status', 'active')
    .eq('active', true)
    .is('deleted_at', null)
    .is('products.deleted_at', null)
    .ilike('products.product_name', `%${term}%`);

  if (productTypeFilter !== 'all') {
    query = query.eq('products.product_type', productTypeFilter);
  }

  const { data, error } = await query.order('stock_qty', { ascending: false }).limit(20);
  if (error) throw error;

  const rows = (data || []) as unknown as Array<PosVariantRow & { products?: PosProductRow }>;
  const row = rows.find((item) => {
    const product = item.products;
    return isStockTrackedPosProduct(product) && Number(item.stock_qty || 0) <= 0;
  });

  if (!row?.products) return null;
  return { product: row.products, variant: row };
}

function fetchUnavailablePosVariantByProductName(
  orgId: string,
  searchTerm: string,
  productTypeFilter: string,
) {
  return withJwtRetry(() =>
    fetchUnavailablePosVariantByProductNameOnce(orgId, searchTerm, productTypeFilter),
  );
}

/**
 * The product's own name and details of a cart line, for bills that print the description from
 * its parts (Settings → Sale → Invoice description sequence). Lines scanned in this bill carry
 * them; a line loaded from a saved bill does not, and the print looks the product up.
 */
function posPrintDescriptionParts(item: Pick<CartItem, "baseProductName" | "descriptionParts">) {
  const parts = item.descriptionParts;
  if (!parts || !item.baseProductName) return {};
  return {
    productName: item.baseProductName,
    brand: parts.brand,
    category: parts.category,
    style: parts.style,
    descriptionColor: parts.color,
    descriptionPartsKnown: true,
  };
}

function mapPosPrintItem(item: any, index: number, taxType: GstTaxType = "inclusive") {
  const taxableUnit = posLineNetUnitPrice(item as CartItem);
  const taxableTotal = Number(item.netAmount) || 0;
  const printTotal = posLineDisplayTotal(taxableTotal, item.gstPer || 0, taxType);
  const billedUnit = Number(item.unitCost) || taxableUnit;
  const displayMrp = Math.max(
    Number(item?.originalMrp) || 0,
    Number(item?.mrp) || 0,
    Number(billedUnit) || 0
  );
  return {
    sr: index + 1,
    particulars: item.productName,
    productId: item.productId,
    ...posPrintDescriptionParts(item),
    size: item.size,
    barcode: item.barcode || "",
    hsn: item.hsnCode || "",
    color: item.color || "",
    sp: billedUnit,
    mrp: displayMrp,
    qty: item.quantity,
    rate: billedUnit,
    total: printTotal,
    gstPercent: item.gstPer || 0,
    discountPercent: item.discountPercent || 0,
    itemNotes: item.itemNotes || "",
  };
}

async function resolvePosInvoiceAccountFacets(opts: {
  organizationId?: string | null;
  customerId?: string | null;
  billTotal: number;
  receivedToday: number;
  accountIncludesThisBill: boolean;
  fallback?: number;
  fallbackUnusedAdvance?: number;
}): Promise<{ previousBalance: number; unusedAdvance: number }> {
  const fallback = Math.round(Number(opts.fallback) || 0);
  const fallbackUnusedAdvance = Math.max(0, Math.round(Number(opts.fallbackUnusedAdvance) || 0));
  if (!opts.customerId || !opts.organizationId) {
    return { previousBalance: fallback, unusedAdvance: fallbackUnusedAdvance };
  }
  try {
    return await fetchInvoicePrintAccountFacets(
      supabase,
      opts.organizationId,
      opts.customerId,
      {
        billTotal: opts.billTotal,
        receivedToday: opts.receivedToday,
        accountIncludesThisBill: opts.accountIncludesThisBill,
      },
    );
  } catch {
    return { previousBalance: fallback, unusedAdvance: fallbackUnusedAdvance };
  }
}

const PERF_PATH = "pos-sales";

/** What to run again once the required mobile is entered. */
/** creditConfirmed: F4 confirm answered. amountReceivedConfirmed: "Ask amount received" window answered. */
type PosPayOpts = {
  creditConfirmed?: boolean;
  amountReceivedConfirmed?: boolean;
  /** COD button (Settings → Sale "Cash on Delivery option"): credit bill tagged sales.is_cod. */
  cod?: boolean;
};

type PosMobileIntent =
  | { kind: "pay"; method: "cash" | "card" | "upi" | "pay_later"; opts?: PosPayOpts }
  | { kind: "save"; forcePaymentMethod?: "cash" | "card" | "upi" | "multiple" | "pay_later" }
  | { kind: "mix" };

export default function POSSales() {
  useNavPerfPage(PERF_PATH);
  useEntryViewportSync();
  const { user } = useAuth();
  const { currentOrganization, organizationRole } = useOrganization();
  const { hasSpecialPermission, isAdmin: isFullAccessAdmin, permissions: userPermissionsRow } = useUserPermissions();
  // Counter shifts and the cashier's discount limit (supermarket phase 2, step 4).
  const posShift = usePosShift();
  // Counter shift chip in the bottom bar (Settings → POS → Counter shifts; nothing when off). One
  // element for the life of the screen, so the memoised bar is not redrawn on every keystroke.
  const posShiftControlEl = useMemo(() => <PosShiftControl />, []);
  const posDiscountLimit = organizationRole === "admin" ? null : readPosDiscountLimit(userPermissionsRow);
  const { setOnNewSale, setOnClearCart, setOnOpenCashierReport, setOnOpenStockReport, setOnOpenSaleReturn, setOnSaveChanges, setOnEstimatePrint, setHasItems, setIsEditing, setIsSavingChanges } = usePOS();
  const { saveSale, updateSale, holdSale, resumeHeldSale, isSaving } = useSaveSale();
  const { flushScheduledSalesInvalidation } = useDashboardInvalidation();
  // Ref-based lock to prevent duplicate saves from rapid keyboard + click combos
  const paymentLockRef = useRef(false);
  const { createCreditNote, getAvailableCreditBalance, applyCredit, isCreating: isCreatingCreditNote, isApplying: isApplyingCredit } = useCreditNotes();
  const isMobile = useIsMobile();
  const isTablet = useIsTablet();
  const isIPadSafari = typeof navigator !== 'undefined' && (/iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && "ontouchend" in document));
  const isIOS = typeof navigator !== 'undefined' && (/iPhone/.test(navigator.userAgent) || isIPadSafari);
  const { settings: waSettings, sendMessageAsync } = useWhatsAppAPI();
  const [isHeldSale, setIsHeldSale] = useState(false);
  const [availableCreditBalance, setAvailableCreditBalance] = useState(0);
  const [availableAdvanceBalance, setAvailableAdvanceBalance] = useState(0);
  const [advanceApplied, setAdvanceApplied] = useState(0);
  /**
   * Edit mode: advance / gift voucher already adjusted on this saved bill (advance_adjustment
   * receipts). Lowers what is left to collect; never re-applied on save (only advanceApplied is).
   */
  const [billAdvanceOnSale, setBillAdvanceOnSale] = useState(0);
  const [openingBalanceRemaining, setOpeningBalanceRemaining] = useState(0);
  const [pendingSaleReturnCredits, setPendingSaleReturnCredits] = useState<Array<{ id: string; return_number: string; net_amount: number; credit_note_id: string | null }>>([]);
  /** S/R typed above the customer's saved return credit → confirm recording an old return. */
  const [manualSrPrompt, setManualSrPrompt] = useState<ManualSrPrompt | null>(null);
  const [creatingManualSr, setCreatingManualSr] = useState(false);
  const [recentAdjustedSaleReturnCredits, setRecentAdjustedSaleReturnCredits] = useState<Array<{ id: string; return_number: string; net_amount: number; linked_sale_id: string | null; linked_sale_number?: string }>>([]);
  /** Full return value from same-bill S/R dialog this session — may exceed bill (exchange excess). */
  const [sameBillReturnGross, setSameBillReturnGross] = useState(0);
  /** Exchange returns saved from this bill's S/R dialog, to attach to the bill's customer on save. */
  const sameBillExchangeReturnIdsRef = useRef<string[]>([]);
  useEffect(() => {
    if (sameBillReturnGross <= 0.005) sameBillExchangeReturnIdsRef.current = [];
  }, [sameBillReturnGross]);
  /** Held cart / tab-switch snapshot: this bill's exchange returns come back with the cart. */
  const restoreSameBillExchangeReturns = (saved: { sameBillExchangeReturnIds?: unknown; sameBillReturnGross?: unknown } | null | undefined) => {
    const ids = Array.isArray(saved?.sameBillExchangeReturnIds)
      ? (saved!.sameBillExchangeReturnIds as unknown[]).filter((id): id is string => typeof id === "string" && !!id)
      : [];
    if (!ids.length) return;
    sameBillExchangeReturnIdsRef.current = ids;
    const gross = Number(saved?.sameBillReturnGross) || 0;
    if (gross > 0.005) setSameBillReturnGross(gross);
  };
  /**
   * Before the save: move this bill's exchange returns to the picked customer. Returns the step to
   * run after the save: with no customer picked (walk-in, or a mobile linked only inside the save)
   * the returns are tied to the saved bill, else they stayed "Exchange Credit Pending".
   */
  const attachSameBillReturnsToCustomer = async (): Promise<
    (saved: { id?: string | null; customer_id?: string | null; customer_name?: string | null } | null | undefined) => Promise<void>
  > => {
    const orgId = currentOrganization?.id;
    const returnIds = [...sameBillExchangeReturnIdsRef.current];
    if (!returnIds.length || !orgId) return async () => {};
    await assignSameBillReturnsToCustomer(supabase, {
      organizationId: orgId,
      customerId,
      customerName,
      returnIds,
    });
    if (customerId) return async () => {};
    return async (saved) => {
      if (!saved?.id) return;
      await linkSameBillReturnsToSale(supabase, {
        organizationId: orgId,
        saleId: saved.id,
        customerId: saved.customer_id ?? null,
        customerName: saved.customer_name ?? null,
        returnIds,
      });
    };
  };
  /** Website order being billed (Order Book → Make bill); cleared on save / new bill / clear. */
  const websiteOrderBillRef = useRef<string | null>(null);
  /** Delivery address of that website order: saved to the bill's customer when blank there. */
  const websiteOrderAddressRef = useRef<{ address: string | null; pincode: string | null } | null>(null);
  // Its own held pieces are the ones this bill sells: no "held for a website order" warning.
  const { checkStock, validateCartStock, allowNegativeStock } = useStockValidation({
    billingWebsiteOrderId: () => websiteOrderBillRef.current,
  });
  // "ONLINE" tag on sizes booked on the website (search list and bill lines). Same cached read
  // as the stock check's warning.
  const websiteHeldOrdersQuery = useWebsiteHeldOrders(currentOrganization?.id);
  const websiteHeld = useMemo(() => websiteHeldStock(websiteHeldOrdersQuery.data), [websiteHeldOrdersQuery.data]);
  const { lockedVariantIds, isLocked: isVariantLockedForSettlement } = useOpenSettlementVariantIds();
  const queryClient = useQueryClient();

  const refreshPosAfterBillPrint = useCallback(() => {
    flushScheduledSalesInvalidation(currentOrganization?.id);
    if (currentOrganization?.id) {
      queryClient.invalidateQueries({ queryKey: ['todays-sales', currentOrganization.id] });
      invalidatePosDashboardQueries(queryClient, currentOrganization.id);
    }
  }, [currentOrganization?.id, flushScheduledSalesInvalidation, queryClient]);

  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const { orgNavigate: orgNavigatePOS } = useOrgNavigation();
  const _savedCart = readPosCartSnapshot(currentOrganization?.id || "default");

  const [customerId, setCustomerId] = useState<string>(_savedCart?.customerId || "");
  const [customerName, setCustomerName] = useState(_savedCart?.customerName || "");
  const [customerPhone, setCustomerPhone] = useState(_savedCart?.customerPhone || "");
  /** Phone that produced the current customerId link (combobox or phone match). */
  const linkedCustomerPhoneRef = useRef(_savedCart?.customerPhone || "");
  const [searchInput, setSearchInputState] = useState("");
  const [showMobilePaymentSheet, setShowMobilePaymentSheet] = useState(false);
  const [selectedProductType, setSelectedProductType] = useState<string>("all");
  
  // Invoice leftover for receipts and the customer search badge. Unused advance stays in Adv.
  const {
    grossOutstanding: customerLedgerBalance,
    unusedAdvanceTotal: customerUnusedAdvance,
    openingBalance: customerOpeningBalance,
    netPosition: customerNetBalance,
    cnAvailableTotal: customerPendingCn,
    isLoading: isCustomerBalanceLoading,
  } = useCustomerBalance(
    customerId || null,
    currentOrganization?.id || null
  );
  const customerBalance = posFooterCustomerBalance(customerLedgerBalance);
  // Customer credit limit & due days (Settings → Sale): checked when a bill goes on Credit (F4).
  const creditControl = useCustomerCreditControl();
  const { data: customerCreditTerms } = useCustomerCreditTerms(customerId || null, creditControl.fieldsVisible);
  const { data: customerOpenBills } = useCustomerOpenBills(
    customerId || null,
    creditControl.overdueAction !== "off" && customerCreditTerms?.credit_days != null,
  );
  
  // Customer points hooks
  const { calculatePoints, isPointsEnabled, isRedemptionEnabled, calculateMaxRedeemablePoints, calculateRedemptionValue, pointsSettings } = useCustomerPoints();
  const { data: customerPointsData } = useCustomerPointsBalance(customerId || null);
  const { getBrandDiscountForProduct, hasBrandDiscounts, brandDiscounts, isLoading: isBrandDiscountsLoading } = useCustomerBrandDiscounts(customerId || null);

  // Settings first so grossBasis / garment GST are explicit params into the billing engine.
  const { data: settingsData } = useSettings();
  // Packet barcodes (Settings → Purchase, SQL 217): a scan of a packet line adds its pieces.
  const packPcsLookupRef = useRef<ReturnType<typeof createPackPcsLookup> | null>(null);
  if (!packPcsLookupRef.current) {
    packPcsLookupRef.current = createPackPcsLookup((variantId) =>
      supabase.from("product_variants").select("pack_pcs").eq("id", variantId).maybeSingle() as unknown as PromiseLike<{
        data: { pack_pcs?: number | null } | null;
        error: unknown;
      }>,
    );
  }
  const _posSaleSettings = (settingsData as any)?.sale_settings || {};
  // Settings → Sale "Cash on Delivery option": COD button for new bills.
  const posCodEnabled = isCashOnDeliveryEnabled(_posSaleSettings);
  const giftVouchersOn = isGiftVoucherEnabled(_posSaleSettings);
  // 2nd firm header (Settings > Reports). Per bill; resets to the main firm after each bill.
  const secondFirm = useMemo(() => resolveSecondFirm(settingsData as Record<string, any> | null), [settingsData]);
  const serviceDefaultQty = useMemo(() => resolveServiceDefaultQty(settingsData as Record<string, any> | null), [settingsData]);
  const [useSecondFirm, setUseSecondFirm] = useState(false);
  // undefined = feature off, so saves never write sales.print_firm.
  const posPrintFirm: PrintFirm | undefined = secondFirm ? (useSecondFirm ? "second" : null) : undefined;
  // Owner (admin without custom User Rights) also sees it when the org opted in; new orgs start opted in.
  const showPosMarginIndicator =
    hasSpecialPermission("pos_margin_indicator") ||
    (isFullAccessAdmin && _posSaleSettings.pos_margin_indicator_for_owner === true);
  // Settings → POS: when "Default POS flat discount in rupees" is on, every fresh
  // bill starts with the Flat Disc box in ₹ mode. The cashier can still tap %/₹
  // to switch per bill; edit/held/customer restores keep their saved mode.
  const defaultFlatDiscountMode = useCallback(
    (): "percent" | "amount" =>
      (settingsData as any)?.sale_settings?.default_discount_in_rupees === true ? "amount" : "percent",
    [settingsData],
  );
  // Ref mirror for one-time-registered handlers (header New Sale action) that would
  // otherwise close over the pre-settings default.
  const defaultFlatDiscountModeRef = useRef(defaultFlatDiscountMode);
  defaultFlatDiscountModeRef.current = defaultFlatDiscountMode;
  const posPerLineSalesman = _posSaleSettings.pos_per_line_salesman === true;
  const retainPosSalesman = _posSaleSettings.pos_retain_salesman === true;
  const [posRuntimeSettings, setPosRuntimeSettings] = useState<POSBarcodeRuntimeSettings | null>(null);
  const posRuntimeSettingsRef = useRef<POSBarcodeRuntimeSettings | null>(null);

  useEffect(() => {
    if (!settingsData) return;
    const saleSettings = (settingsData as any)?.sale_settings || {};
    const purchaseSettings = (settingsData as any)?.purchase_settings || {};
    const next: POSBarcodeRuntimeSettings = {
      pos_barcode_price_mode: saleSettings.pos_barcode_price_mode === 'mrp' ? 'mrp' : 'sale_price',
      enable_mrp: purchaseSettings.show_mrp === true,
      pos_quick_price_code: saleSettings.pos_quick_price_code === true,
      pos_goods_ask_qty_dialog: saleSettings.pos_goods_ask_qty_dialog === true,
    };
    setPosRuntimeSettings(next);
    posRuntimeSettingsRef.current = next;
  }, [settingsData]);

  useEffect(() => {
    posRuntimeSettingsRef.current = posRuntimeSettings;
  }, [posRuntimeSettings]);

  const garmentGstSettings = useMemo(
    () => ({
      garment_gst_rule_enabled: ((settingsData as any)?.purchase_settings?.garment_gst_rule_enabled === true),
      garment_gst_threshold: (settingsData as any)?.purchase_settings?.garment_gst_threshold,
      garment_gst_below_rate: (settingsData as any)?.purchase_settings?.garment_gst_below_rate,
    }),
    [settingsData],
  );

  /** Call-site settings lookup — engine must not read settings context. */
  const grossBasis: PosGrossBasis =
    posRuntimeSettings?.enable_mrp === true && posRuntimeSettings?.pos_barcode_price_mode === "mrp"
      ? "mrp"
      : "sale_price";

  const defaultPosTaxTypeEarly = resolvePosDefaultTaxType(
    ((settingsData as any)?.sale_settings || {}) as {
      default_tax_type?: string;
      default_pos_tax_type?: string;
    },
  );

  const categoryTierPricingEnabled = isCategoryTierPricingEnabled(
    (settingsData as any)?.sale_settings,
  );
  const categoryTierAutoCalculate = isCategoryTierAutoCalculateEnabled(
    (settingsData as any)?.sale_settings,
  );
  const activeDiscountSchemeId =
    (settingsData as any)?.sale_settings?.active_discount_scheme_id ?? null;
  const { data: categoryTierRules = [] } = useCategoryTierPricingRules(
    currentOrganization?.id,
    activeDiscountSchemeId,
  );

  const billing = usePosBilling({
    grossBasis,
    // Settings loaded and MRP off → sale price is the MRP (old hidden item MRPs ignored).
    ignoreMrp: posRuntimeSettings != null && posRuntimeSettings.enable_mrp !== true,
    garmentGstSettings,
    calculateRedemptionValue,
    initialTaxType: defaultPosTaxTypeEarly,
    initialItems: _savedCart?.items?.length ? (_savedCart.items as CartItem[]) : [],
    categoryTierPricing: {
      enabled: categoryTierPricingEnabled,
      rules: categoryTierRules,
      autoCalculateDiscount: categoryTierAutoCalculate,
    },
  });

  const {
    items,
    itemsRef,
    setItems,
    flatDiscountValue,
    flatDiscountMode,
    setFlatDiscountMode,
    setFlatDiscountValue,
    handleFlatDiscountValueChange,
    taxType,
    setTaxType,
    saleReturnAdjust,
    setSaleReturnAdjust,
    creditApplied,
    setCreditApplied,
    roundOff,
    setRoundOff,
    isManualRoundOff,
    setIsManualRoundOff,
    handleRoundOffChange,
    handleFinalAmountChange,
    handleResetRoundOff,
    pointsToRedeem,
    setPointsToRedeem,
    totals: billingTotals,
    addLine: billingAddLine,
    updateQty: billingUpdateQty,
    updatePrice: billingUpdatePrice,
    updateDiscountPercent: billingUpdateDiscountPercent,
    updateDiscountAmount: billingUpdateDiscountAmount,
    updateMrp: billingUpdateMrp,
    updateGstPer: billingUpdateGstPer,
    removeLine: billingRemoveLine,
    clearCart: billingClearCart,
    loadFromSaleEdit,
    loadHeldCart,
    buildSaleData,
    maxSrFromBill: billingMaxSrFromBill,
  } = billing;

  const hydrateCartPurchasePrices = useCallback(
    async (variantIds: Array<string | null | undefined>) => {
      const orgId = currentOrganization?.id;
      if (!orgId) return;
      try {
        const map = await fetchVariantPurchasePrices(supabase, orgId, variantIds as string[]);
        if (Object.keys(map).length === 0) return;
        setItems((prev) => applyPurchasePricesToPosCart(prev, map));
      } catch (err) {
        console.warn("POS live margin: could not load purchase prices", err);
      }
    },
    [currentOrganization?.id, setItems],
  );

  /** Restored lines carry no product type; without it service lines can't take 0.5 qty. */
  const hydrateCartQtyMeta = useCallback(
    async (productIds: Array<string | null | undefined>) => {
      try {
        const meta = await fetchProductQtyMeta(supabase, productIds);
        if (meta.size === 0) return;
        setItems((prev) =>
          prev.map((item) => {
            const m = meta.get(item.productId);
            if (!m || item.productType || !m.productType) return item;
            return { ...item, productType: m.productType };
          }),
        );
      } catch (err) {
        console.warn("POS edit: could not load product type", err);
      }
    },
    [setItems],
  );

  const [currentInvoiceIndex, setCurrentInvoiceIndex] = useState(0);
  const [openProductSearch, setOpenProductSearch] = useState(false);
  const [selectedProductIndex, setSelectedProductIndex] = useState(0);
  const [productSearchResults, setProductSearchResults] = useState<any[]>([]);
  const [isProductSearchLoading, setIsProductSearchLoading] = useState(false);
  const [quickServiceDialogDefaultMrp, setQuickServiceDialogDefaultMrp] = useState<number | undefined>();
  const productCommandListRef = useRef<HTMLDivElement | null>(null);
  const [openCustomerSearch, setOpenCustomerSearch] = useState(false);
  const [currentSaleId, setCurrentSaleId] = useState<string | null>(null);
  /** When an invoice is loaded for view/edit, show its stored time in the footer; cleared for new bills. */
  const [footerLoadedInvoiceTime, setFooterLoadedInvoiceTime] = useState<string | null>(null);
  const isInitializingEditRef = useRef(false);
  const hasManuallyAddedNewItemRef = useRef(false);
  const [originalItemsForEdit, setOriginalItemsForEdit] = useState<Array<{ variantId: string; quantity: number }>>([]);
  // Edit mode: stock already on the saved bill comes back on save, so it counts as available
  // for that SKU (ref keeps memoised scan handlers from reading a stale list).
  const originalItemsForEditRef = useRef(originalItemsForEdit);
  originalItemsForEditRef.current = originalItemsForEdit;
  const editFreedQty = (variantId: string | undefined | null): number => {
    if (!variantId) return 0;
    return originalItemsForEditRef.current.reduce(
      (sum, o) => (o.variantId === variantId ? sum + (Number(o.quantity) || 0) : sum),
      0,
    );
  };
  const [showPrintDialog, setShowPrintDialog] = useState(false);
  const [showPrintConfirmDialog, setShowPrintConfirmDialog] = useState(false);
  const [savedInvoiceData, setSavedInvoiceData] = useState<any>(null);
  const [currentInvoiceNumber, setCurrentInvoiceNumber] = useState("");
  const mixPaymentInitialBreakdown = useMemo(() => {
    if (
      !currentSaleId ||
      !savedInvoiceData?.saleId ||
      String(savedInvoiceData.saleId) !== String(currentSaleId)
    ) {
      return null;
    }
    return {
      cashAmount: Number(savedInvoiceData.cashAmount) || 0,
      // card_amount includes finance; the dialog has a separate Finance box.
      cardAmount: splitCardAndFinance(savedInvoiceData.cardAmount, savedInvoiceData.financeAmount).card,
      upiAmount: Number(savedInvoiceData.upiAmount) || 0,
      bankAmount: Number(savedInvoiceData.bankAmount) || 0,
      financeAmount: splitCardAndFinance(savedInvoiceData.cardAmount, savedInvoiceData.financeAmount).finance,
    };
  }, [
    currentSaleId,
    savedInvoiceData?.saleId,
    savedInvoiceData?.cashAmount,
    savedInvoiceData?.cardAmount,
    savedInvoiceData?.upiAmount,
    savedInvoiceData?.bankAmount,
    savedInvoiceData?.financeAmount,
  ]);
  const [nextInvoicePreview, setNextInvoicePreview] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'upi' | 'multiple' | 'pay_later'>('cash');
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  // POS bill format/template/preview are derived from cached useSettings() below.
  const printRef = useRef<HTMLDivElement>(null);
  const invoicePrintRef = useRef<HTMLDivElement>(null);
  const printBtnRef = useRef<HTMLButtonElement>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  /**
   * Text of the scan box. On the desktop layout the box is not driven by this state: it shows
   * what is typed by itself, and the screen hears about it after a short pause
   * (noteScanBoxTyped). A scanner sends about 13 characters in a burst, and each one used to
   * redraw the whole POS screen and the hidden invoice copy, so scans lagged on a long cart
   * (speed review item S3). Enter reads the box itself, so it never waits for this state.
   *
   * setSearchInput is for code (clear after an add, keep a search term): it sets the box and
   * the state together and drops a typing update that has not been delivered yet.
   */
  const scanBoxSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setSearchInput = useCallback((value: string) => {
    if (scanBoxSettleTimerRef.current) {
      clearTimeout(scanBoxSettleTimerRef.current);
      scanBoxSettleTimerRef.current = null;
    }
    const box = barcodeInputRef.current;
    if (box && box.value !== value) box.value = value;
    setSearchInputState(value);
  }, []);
  const noteScanBoxTyped = useCallback((value: string) => {
    if (scanBoxSettleTimerRef.current) clearTimeout(scanBoxSettleTimerRef.current);
    scanBoxSettleTimerRef.current = setTimeout(() => {
      scanBoxSettleTimerRef.current = null;
      setSearchInputState(value);
    }, POS_SCAN_BOX_SETTLE_MS);
  }, []);
  useEffect(
    () => () => {
      if (scanBoxSettleTimerRef.current) clearTimeout(scanBoxSettleTimerRef.current);
    },
    [],
  );
  const itemsContainerRef = useRef<HTMLDivElement>(null);
  const [cartPadRowCount, setCartPadRowCount] = useState(POS_CART_MIN_DISPLAY_ROWS);

  const syncCartPadRows = useCallback(() => {
    const el = itemsContainerRef.current;
    if (!el) return;
    const height = el.clientHeight;
    if (height <= 0) return;
    const itemCount = itemsRef.current.length;
    const targetTotal = Math.max(
      POS_CART_MIN_DISPLAY_ROWS,
      Math.floor(height / POS_CART_ROW_HEIGHT_PX),
      itemCount,
    );
    setCartPadRowCount(Math.max(0, targetTotal - itemCount));
    if (document.body.classList.contains("pos-web-desktop")) {
      const gutter = Math.max(0, el.offsetWidth - el.clientWidth);
      document.documentElement.style.setProperty("--pos-scrollbar-w", `${gutter}px`);
    }
  }, []);

  useLayoutEffect(() => {
    const el = itemsContainerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => syncCartPadRows());
    ro.observe(el);
    syncCartPadRows();
    return () => ro.disconnect();
  }, [syncCartPadRows]);

  useLayoutEffect(() => {
    syncCartPadRows();
  }, [items.length, syncCartPadRows]);

  // ── WhatsApp invoice PDF capture ──────────────────────────────────────────
  // A hidden off-screen InvoiceWrapper rendered with the user's selected A4
  // template (logo, header, columns, totals) so the WhatsApp auto-send
  // attaches the SAME design the customer would see when printing.
  const whatsappPdfRef = useRef<HTMLDivElement>(null);
  const [whatsappPdfSnapshot, setWhatsappPdfSnapshot] = useState<any>(null);
  const whatsappPdfQueueRef = useRef<Promise<string | null>>(Promise.resolve(null));
  // Note keys / clicks from the start so the first bill's WhatsApp PDF waits for a quiet counter.
  useEffect(() => {
    trackCounterInput();
  }, []);
  const whatsappPdfResolverRef = useRef<
    { resolve: (v: string | null) => void } | null
  >(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [highlightCartItemId, setHighlightCartItemId] = useState<string | null>(null);
  const highlightClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barcodeBlurRecoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const posCartRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const formatINR2 = useCallback((value: number) => {
    const parsed = Number(value);
    const safe = Number.isFinite(parsed) ? parsed : 0;
    return safe.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }, []);

  const [lastCompletedPosHint, setLastCompletedPosHint] = useState<LastCompletedPosHint | null>(null);

  const applyLastCompletedPosHint = useCallback((invoiceNumber: string, amount: number, qty: number) => {
    const hint: LastCompletedPosHint = {
      invoiceNumber,
      amount: Number(amount) || 0,
      qty: Number(qty) || 0,
    };
    setLastCompletedPosHint(hint);
    if (currentOrganization?.id) {
      persistLastPosHint(currentOrganization.id, hint);
    }
  }, [currentOrganization?.id]);

  const bumpCartHighlight = useCallback((id: string) => {
    setHighlightCartItemId(id);
    if (highlightClearTimerRef.current) clearTimeout(highlightClearTimerRef.current);
    highlightClearTimerRef.current = setTimeout(() => {
      setHighlightCartItemId(null);
      highlightClearTimerRef.current = null;
    }, 2800);
  }, []);

  useLayoutEffect(() => {
    if (!highlightCartItemId) return;
    const el = posCartRowRefs.current.get(highlightCartItemId);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [highlightCartItemId, items]);
  const [showAddCustomerDialog, setShowAddCustomerDialog] = useState(false);
  // Re-renders the screen once a minute so an idle print copy never shows a stale minute.
  const [, setPrintClockTick] = useState(0);
  // Optional backdated POS invoice date (only used when the admin setting is ON).
  const [posInvoiceDate, setPosInvoiceDate] = useState<Date>(new Date());
  // Day of the saved bill opened for edit (null = new bill). The picker shows this day
  // while editing so a payment-button re-save never silently moves an old bill to today.
  const loadedBillDayRef = useRef<Date | null>(null);
  // Picker value from before an edit started, restored when the shop goes back to a new bill.
  const newBillPickerDateRef = useRef<Date | null>(null);
  // Latest full-save handler, so "Save Changes" can re-save the bill when its date changed.
  const saveBillForDateChangeRef = useRef<(() => Promise<void>) | null>(null);
  const [invoiceSearchInput, setInvoiceSearchInput] = useState("");
  const [showMixPaymentDialog, setShowMixPaymentDialog] = useState(false);
  const [showCreditCustomerRequiredDialog, setShowCreditCustomerRequiredDialog] = useState(false);
  /** Pending Credit (F4) save waiting for the cashier to confirm — F4 sits next to S/R (F5). */
  const [creditConfirm, setCreditConfirm] = useState<{ customer: string; billAmount: number; due: number } | null>(null);
  const creditConfirmBtnRef = useRef<HTMLButtonElement>(null);
  /** Local draft for Unit Price cell (commit on blur — avoids mid-keystroke cap reject). */
  const [unitPriceDraft, setUnitPriceDraft] = useState<{ index: number; value: string } | null>(null);
  const [unitPriceConfirm, setUnitPriceConfirm] = useState<{
    index: number;
    value: number;
    mrp: number;
    pctOff: number;
    rupeesOff: number;
  } | null>(null);
  const [refundAmount, setRefundAmount] = useState(0);
  const [creditNoteData, setCreditNoteData] = useState<any>(null);
  const [showCreditNoteDialog, setShowCreditNoteDialog] = useState(false);
  const creditNotePrintRef = useRef<HTMLDivElement>(null);
  const [openSalesmanSearch, setOpenSalesmanSearch] = useState(false);
  const [selectedSalesman, setSelectedSalesman] = useState("");
  const [salesmanSearchInput, setSalesmanSearchInput] = useState("");
  const [saleNotes, setSaleNotes] = useState(_savedCart?.saleNotes || "");
  const [newCustomerForm, setNewCustomerForm] = useState({
    customer_name: "",
    phone: "",
    email: "",
    address: "",
    gst_number: "",
  });
  const newCustomerPhoneError = mobileNumberError(newCustomerForm.phone);
  
  // Helper to open Add Customer dialog with phone pre-filled from search
  const openAddCustomerDialog = () => {
    const searchText = customerName.trim();
    const isPhone = /^\d{7,15}$/.test(searchText);
    setNewCustomerForm({
      customer_name: "",
      phone: isPhone ? searchText : "",
      email: "",
      address: "",
      gst_number: "",
    });
    setShowAddCustomerDialog(true);
  };

  // Price selection dialog state
  const [showPriceSelectionDialog, setShowPriceSelectionDialog] = useState(false);
  const [pendingPriceSelection, setPendingPriceSelection] = useState<PendingPriceSelection | null>(null);
  const [mrpTierPicker, setMrpTierPicker] = useState<{
    barcode: string;
    choices: Array<{ product: PosProductRow; variant: PosVariantRow }>;
  } | null>(null);
  
  // Stock issue dialog state (insufficient / out-of-stock on add or payment)
  const [showStockIssueDialog, setShowStockIssueDialog] = useState(false);
  const [stockIssuePresentation, setStockIssuePresentation] = useState<StockIssuePresentation | null>(null);

  // Floating reports state
  const [showFloatingCashierReport, setShowFloatingCashierReport] = useState(false);
  const [showFloatingStockReport, setShowFloatingStockReport] = useState(false);
  const [showFloatingSaleReturn, setShowFloatingSaleReturn] = useState(false);
  const [showAdvanceBooking, setShowAdvanceBooking] = useState(false);
  const [showRedeemVoucher, setShowRedeemVoucher] = useState(false);
  const [showCustomerAnalysis, setShowCustomerAnalysis] = useState(false);
  /** Gift voucher picked in POS: applied once that customer's advance balance has loaded. */
  const pendingVoucherRef = useRef<{ customerId: string; amount: number; code: string; advanceId: string } | null>(null);
  /** Gift vouchers applied on this bill: their advances are used first on save (not the oldest advance). */
  const giftVoucherAdvanceIdsRef = useRef<string[]>([]);
  // Quick service product dialog state
  const [showQuickServiceDialog, setShowQuickServiceDialog] = useState(false);
  const [quickServiceCode, setQuickServiceCode] = useState("");
  const [quickServiceProductForAdd, setQuickServiceProductForAdd] = useState<{product: any; variant: any} | null>(null);

  // Financer / EMI details state (for Mobile ERP)
  const [financerDetails, setFinancerDetails] = useState<FinancerDetails | null>(null);
  const [showFinancerDialog, setShowFinancerDialog] = useState(false);

  // Out-of-stock product history dialog state
  const [showOutOfStockHistory, setShowOutOfStockHistory] = useState(false);
  const [outOfStockProduct, setOutOfStockProduct] = useState<{ productId: string; productName: string } | null>(null);

  const { playSuccessBeep, playErrorBeep } = useBeepSound();

  const openStockIssueDialog = useCallback((
    issue: StockIssuePresentation,
    historyProduct?: { productId: string; productName: string },
  ) => {
    playErrorBeep();
    setOutOfStockProduct(historyProduct ?? null);
    setStockIssuePresentation(issue);
    setShowStockIssueDialog(true);
  }, [playErrorBeep]);

  const clearPosScanInput = useCallback(() => {
    setSearchInput("");
    if (barcodeInputRef.current) {
      barcodeInputRef.current.value = "";
    }
    barcodeInputRef.current?.focus();
  }, []);

  const blockSettlementLockedVariant = useCallback(
    (variant: { id?: string } | null | undefined, productName: string, barcode: string): boolean => {
      if (!variant?.id || !isVariantLockedForSettlement(variant.id)) return false;
      const locked = settlementLockedAddToast(productName, barcode);
      toast.error(locked.title, { description: locked.description, duration: SETTLEMENT_LOCK_TOAST_DURATION_MS });
      playErrorBeep();
      clearPosScanInput();
      return true;
    },
    [isVariantLockedForSettlement, playErrorBeep, clearPosScanInput],
  );

  const validateCartSettlementLocks = useCallback(
    (cartItems: Array<{ variantId: string; productName: string; barcode?: string }>): boolean => {
      const locked = getSettlementLockedCartItems(cartItems, lockedVariantIds);
      if (locked.length === 0) return true;
      const lockedToast = settlementLockedSaveToast(locked);
      toast.error(lockedToast.title, {
        description: lockedToast.description,
        duration: SETTLEMENT_LOCK_TOAST_DURATION_MS,
      });
      playErrorBeep();
      return false;
    },
    [lockedVariantIds, playErrorBeep],
  );

  // Cash drawer hook
  const { openDrawer: openCashDrawer } = useCashDrawer();
  const { softDelete } = useSoftDelete();

  // Persist cart in sessionStorage — survives minimize / in-app tab switch, not app quit.
  useEffect(() => {
    const orgId = currentOrganization?.id || "default";
    // Don't snapshot a loaded/edited invoice — only unsaved new-sale work belongs in the snapshot.
    if (currentSaleId) {
      clearPosCartSnapshot(orgId);
      return;
    }
    if (items.length === 0) {
      clearPosCartSnapshot(orgId);
      return;
    }
    const snapshot: PosCartSnapshot = {
      items,
      customerId,
      customerName,
      customerPhone,
      saleNotes,
      saleReturnAdjust,
      sameBillReturnGross,
      sameBillExchangeReturnIds: sameBillReturnGross > 0.005 ? [...sameBillExchangeReturnIdsRef.current] : undefined,
      selectedSalesman: posPerLineSalesman ? selectedSalesman : undefined,
      savedAt: Date.now(),
    };
    writePosCartSnapshot(orgId, snapshot);
  }, [
    items,
    customerId,
    customerName,
    customerPhone,
    saleNotes,
    saleReturnAdjust,
    sameBillReturnGross,
    selectedSalesman,
    posPerLineSalesman,
    currentOrganization?.id,
    currentSaleId,
  ]);

  // Org may load after first paint — restore in-session cart once per org (not after app quit).
  const posCartHydratedOrgRef = useRef<string | null>(null);
  useEffect(() => {
    const orgId = currentOrganization?.id;
    if (!orgId || posCartHydratedOrgRef.current === orgId) return;
    if (items.length > 0 || currentSaleId) {
      posCartHydratedOrgRef.current = orgId;
      return;
    }
    const saved = readPosCartSnapshot(orgId);
    posCartHydratedOrgRef.current = orgId;
    if (!saved?.items?.length) return;
    setItems(saved.items as CartItem[]);
    void hydrateCartPurchasePrices((saved.items as CartItem[]).map((i) => i.variantId));
    if (saved.customerId) setCustomerId(saved.customerId);
    if (saved.customerName) setCustomerName(saved.customerName);
    if (saved.customerPhone) {
      setCustomerPhone(saved.customerPhone);
      linkedCustomerPhoneRef.current = saved.customerPhone;
    }
    if (saved.saleNotes) setSaleNotes(saved.saleNotes);
    if (saved.selectedSalesman) setSelectedSalesman(saved.selectedSalesman);
    if (Number(saved.saleReturnAdjust) > 0.005) {
      setSaleReturnAdjust(Number(saved.saleReturnAdjust) || 0);
    }
    if (Number(saved.sameBillReturnGross) > 0.005) {
      setSameBillReturnGross(Number(saved.sameBillReturnGross) || 0);
    }
    restoreSameBillExchangeReturns(saved);
  }, [currentOrganization?.id, items.length, currentSaleId, setItems, setSaleReturnAdjust, hydrateCartPurchasePrices]);

  // Barcode scanner detection for instant cart add
  const {
    recordKeystroke,
    reset: resetScannerDetection,
    cancelAutoSubmit,
    markSubmitted,
  } = useBarcodeScanner({ minBarcodeLength: POS_NUMERIC_BARCODE_MIN_LENGTH, autoSubmitDelay: 0 });
  const mobileERP = useMobileERP();
  const showEmiOption = usePosEmiOption();
  const dropdownDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const productSearchWasOpenRef = useRef(false);
  const productSearchSeqRef = useRef(0);

  const clearPosBarcodeSubmitTimers = useCallback(() => {
    if (dropdownDebounceTimer.current) {
      clearTimeout(dropdownDebounceTimer.current);
      dropdownDebounceTimer.current = null;
    }
    cancelAutoSubmit();
  }, [cancelAutoSubmit]);
  
  // Visibility-based polling - pauses when tab is hidden
  const posRefetchInterval = useVisibilityRefetch(300000); // 5 minutes (reduced from 1 min for multi-tab perf)
  
  // Ref to skip customer re-search after dropdown selection
  const customerJustSelected = useRef(false);

  const applyCustomerFromPhoneLookup = useCallback((customer: CustomerPhoneLookupRow) => {
    customerJustSelected.current = true;
    setCustomerId(customer.id);
    setCustomerName(customer.customer_name);
    setCustomerPhone(customer.phone || "");
    linkedCustomerPhoneRef.current = customer.phone || "";
    setTimeout(() => {
      customerJustSelected.current = false;
    }, 500);
  }, []);

  const handleInlinePhoneChange = useCallback(
    (value: string) => {
      setCustomerPhone(value);
      if (!customerId || !linkedCustomerPhoneRef.current) return;
      if (!phonesMatchExactly(value, linkedCustomerPhoneRef.current)) {
        setCustomerId("");
        linkedCustomerPhoneRef.current = "";
      }
    },
    [customerId],
  );

  useEffect(() => {
    if (!customerPhone) linkedCustomerPhoneRef.current = "";
  }, [customerPhone]);

  // Load sale data if saleId is in URL (edit mode)
  useEffect(() => {
    const saleId = searchParams.get('saleId');
    if (saleId && currentOrganization?.id) {
      loadSaleForEdit(saleId).finally(() => {
        // Strip ?saleId so reactivating the POS tab (or reloading) does not reload this invoice.
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete('saleId');
          return next;
        }, { replace: true });
      });
    }
  }, [searchParams, currentOrganization?.id]);

  // Website order → new bill: Website → Enquiries → "Make bill" opens /pos-sales?websiteEnquiry=<id>.
  // Fills the shopper's name + mobile (POS links the customer with that mobile, or creates one on
  // save, so the bill shows in their app and earns points), the booked pieces and the order note.
  const websiteEnquiryLoadRef = useRef<string | null>(null);
  useEffect(() => {
    const enquiryId = searchParams.get(POS_WEBSITE_ENQUIRY_PARAM);
    const orgId = currentOrganization?.id;
    if (!enquiryId || !orgId || websiteEnquiryLoadRef.current === enquiryId) return;
    websiteEnquiryLoadRef.current = enquiryId;
    const clearParam = () => {
      websiteEnquiryLoadRef.current = null;
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete(POS_WEBSITE_ENQUIRY_PARAM);
        return next;
      }, { replace: true });
    };
    if (currentSaleId || itemsRef.current.length > 0 || (readPosCartSnapshot(orgId)?.items?.length ?? 0) > 0) {
      toast.error("Finish or clear the current bill first, then press Make bill again.");
      clearParam();
      return;
    }
    void (async () => {
      try {
        const { data, error } = await websiteFrom("website_enquiries")
          // "*": order_lines / kind exist only once SQL 190 has run.
          .select("*")
          .eq("id", enquiryId)
          .eq("organization_id", orgId)
          .maybeSingle();
        if (error || !data) {
          toast.error("Could not open this website order");
          return;
        }
        const orderRow = data as { kind?: string | null; message?: string | null; status?: string | null };
        // Website Order Book: bill only after the shop approved the payment (status contacted).
        if (isWebsiteOrder(orderRow) && orderNeedsApproval(orderRow.status)) {
          toast.error("Approve the payment first", {
            description: "Website → Order Book → Approve payment, after you see the money in your bank.",
          });
          return;
        }
        const prefill = websiteEnquiryBillPrefill(data as unknown as Parameters<typeof websiteEnquiryBillPrefill>[0]);
        setCustomerId("");
        setCustomerName(prefill.customerName);
        setCustomerPhone(prefill.customerPhone);
        setSaleNotes(prefill.notes);
        // Website Order Book: saving this new bill marks the order Billed (frees its held stock).
        // Set before the pieces are added: they are this order's own held pieces.
        websiteOrderBillRef.current = isWebsiteOrder(orderRow) ? enquiryId : null;
        const shipping = parseWebsiteOrderMessage(orderRow.message);
        websiteOrderAddressRef.current = { address: shipping.address, pincode: shipping.pincode };
        for (const barcode of prefill.barcodes) {
          await searchAndAddProduct(barcode);
          const qty = prefill.qtyByBarcode[barcode];
          if (qty && qty > 1) {
            const idx = itemsRef.current.findIndex((it) => String(it.barcode ?? "").trim() === barcode);
            if (idx >= 0 && itemsRef.current[idx].quantity !== qty) billingUpdateQty(idx, qty);
          }
        }
        toast.success("Website order loaded", {
          description: "Check quantities, then apply the offer code and reward points shown in the note before saving.",
        });
      } finally {
        clearParam();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, currentOrganization?.id]);

  // Auto-reset POS to a fresh new sale when the POS tab re-activates while an old invoice is still loaded.
  // Skip when the user has unsaved edits (item list differs from originally loaded items).
  const wasOnPosSalesRef = useRef(false);
  useEffect(() => {
    const isOnPosSales = location.pathname.endsWith('/pos-sales');
    const wasOn = wasOnPosSalesRef.current;
    wasOnPosSalesRef.current = isOnPosSales;
    if (!isOnPosSales || wasOn) return;
    if (searchParams.get('saleId')) return; // explicit edit URL — leave it alone
    if (!currentSaleId) return;
    // Detect unsaved edits relative to the originally loaded invoice.
    const sameLength = items.length === originalItemsForEdit.length;
    const sameContents = sameLength && items.every((it, i) => {
      const orig = originalItemsForEdit[i];
      return orig && orig.variantId === it.variantId && Number(orig.quantity) === Number(it.quantity);
    });
    if (!sameContents) return; // user has unsaved work — keep the loaded invoice
    handleNewInvoice();
  }, [location.pathname, searchParams, currentSaleId, items, originalItemsForEdit]);

  const focusBarcodeScanInput = useCallback(() => {
    if (isIOS) return;

    const tryFocus = () => {
      const el = barcodeInputRef.current;
      if (!el) return false;

      const tabPane = el.closest('[data-tab-cache-path]');
      if (tabPane?.classList.contains('hidden') || tabPane?.getAttribute('aria-hidden') === 'true') {
        return false;
      }
      if (document.querySelector('[role="dialog"][data-state="open"]')) {
        return false;
      }

      el.focus({ preventScroll: true });
      return document.activeElement === el;
    };

    const scheduleRetries = () => {
      const delays = isElectronShell() ? [120, 300] : [120];
      delays.forEach((ms) => window.setTimeout(() => tryFocus(), ms));
    };

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!tryFocus()) scheduleRetries();
      });
    });
  }, [isIOS]);

  const shouldSkipBarcodeFocusRecovery = useCallback((active: Element | null) => {
    if (!active || active === barcodeInputRef.current) return true;
    const tag = active.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return true;
    if (active.closest('button, [role="dialog"], [role="listbox"], [data-radix-collection-item]')) return true;
    if (document.querySelector('[role="dialog"][data-state="open"]')) return true;
    return false;
  }, []);

  const handleBarcodeInputBlur = useCallback(() => {
    if (isIOS) return;
    if (barcodeBlurRecoveryTimerRef.current) clearTimeout(barcodeBlurRecoveryTimerRef.current);
    barcodeBlurRecoveryTimerRef.current = setTimeout(() => {
      barcodeBlurRecoveryTimerRef.current = null;
      if (shouldSkipBarcodeFocusRecovery(document.activeElement)) return;
      focusBarcodeScanInput();
    }, isElectronShell() ? 120 : 80);
  }, [isIOS, focusBarcodeScanInput, shouldSkipBarcodeFocusRecovery]);

  /**
   * Header Salesperson picker closed: back to the barcode box, unless the cashier closed it by
   * clicking into another field. Taking focus from a cart line's salesman list shut that list
   * as soon as it opened, so the line salesman could not be picked on the first click.
   */
  const refocusBarcodeAfterSalesmanPicker = useCallback(() => {
    requestAnimationFrame(() => {
      if (posFocusMovedToOtherField(document.activeElement, barcodeInputRef.current, "[data-pos-salesman-picker]")) return;
      focusBarcodeScanInput();
    });
  }, [focusBarcodeScanInput]);

  // Focus barcode when POS opens, tab becomes visible, or New Sale is clicked.
  useEffect(() => {
    if (isIOS) return;
    if (!location.pathname.includes('/pos-sales')) return;
    focusBarcodeScanInput();
  }, [location.pathname, location.search, isIOS, focusBarcodeScanInput]);

  useEffect(() => {
    if (isIOS) return;

    const onFocusRequest = () => focusBarcodeScanInput();
    window.addEventListener(POS_FOCUS_BARCODE_EVENT, onFocusRequest);

    let observer: IntersectionObserver | null = null;
    let setupTimer: ReturnType<typeof setTimeout> | undefined;

    const attachVisibilityObserver = () => {
      const el = barcodeInputRef.current;
      const tabPane = el?.closest('[data-tab-cache-path]');
      if (!el || !tabPane) return false;

      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            focusBarcodeScanInput();
          }
        },
        { threshold: 0.12 },
      );
      observer.observe(tabPane);
      return true;
    };

    if (!attachVisibilityObserver()) {
      setupTimer = setTimeout(() => attachVisibilityObserver(), 200);
    }

    return () => {
      window.removeEventListener(POS_FOCUS_BARCODE_EVENT, onFocusRequest);
      if (setupTimer) window.clearTimeout(setupTimer);
      observer?.disconnect();
    };
  }, [isIOS, focusBarcodeScanInput]);

  // Keep focus on barcode when user clicks empty areas (continuous scanning).
  useEffect(() => {
    if (isIOS) return;

    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'BUTTON' ||
        target.closest('button') ||
        target.closest('[role="dialog"]') ||
        target.closest('[role="listbox"]') ||
        target.closest('[data-radix-collection-item]')
      ) {
        return;
      }
      window.setTimeout(() => focusBarcodeScanInput(), 50);
    };

    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, [isIOS, focusBarcodeScanInput]);

  // Refocus barcode when the desktop window regains focus (Electron alt-tab back).
  useEffect(() => {
    if (isIOS) return;

    const onWindowFocus = () => {
      if (!location.pathname.includes('/pos-sales')) return;
      focusBarcodeScanInput();
    };

    window.addEventListener('focus', onWindowFocus);
    return () => window.removeEventListener('focus', onWindowFocus);
  }, [isIOS, location.pathname, focusBarcodeScanInput]);

  /** Point the invoice-date picker at the opened bill's own day (kept until a new bill starts). */
  const showLoadedBillDate = (sale: { sale_date?: string | null; created_at?: string | null }) => {
    const day = posPickerDayFromSaleDate(sale.sale_date ?? sale.created_at);
    if (!day) return;
    loadedBillDayRef.current = day;
    setPosInvoiceDate((prev) => {
      if (!newBillPickerDateRef.current) newBillPickerDateRef.current = prev;
      return day;
    });
  };

  const loadSaleForEdit = async (saleId: string) => {
    isInitializingEditRef.current = true;
    hasManuallyAddedNewItemRef.current = false;
    setAdvanceApplied(0);
    setBillAdvanceOnSale(0);
    // Drop any unsaved-cart snapshot — we're now viewing a specific saved invoice.
    clearPosCartSnapshot(currentOrganization?.id || "default");
    try {
      // Fetch sale data
      const { data: sale, error: saleError } = await supabase
        .from('sales')
        .select('*')
        .eq('id', saleId)
        .eq('organization_id', currentOrganization?.id)
        .single();

      if (saleError) throw saleError;

      // Check if this is a held sale (support legacy pending Hold/* rows)
      const isHeld = isHoldLikeBill(sale);
      setIsHeldSale(isHeld);
      const loadedPrintFirm = normalizePrintFirm((sale as { print_firm?: unknown }).print_firm);
      setUseSecondFirm(loadedPrintFirm === "second");

      // Populate form with sale data
      if (!isHeld) showLoadedBillDate(sale);
      setCurrentSaleId(saleId);
      setCurrentInvoiceNumber(sale.sale_number);
      // Points used on this bill come back with it. Without this an edit dropped the points
      // discount (the bill was saved dearer) and the points stayed used.
      const pointValue = calculateRedemptionValue(1);
      const billPointsUsed =
        sale.customer_id && pointValue > 0 ? Math.round((Number(sale.points_redeemed_amount) || 0) / pointValue) : 0;
      pointsOnLoadedBillRef.current = billPointsUsed;
      pointsCustomerRef.current = sale.customer_id || "";
      setPointsToRedeem(billPointsUsed);
      setCustomerId(sale.customer_id || "");
      setCustomerName(sale.customer_name);
      setCustomerPhone(sale.customer_phone || "");
      linkedCustomerPhoneRef.current = sale.customer_phone || "";
      setSaleReturnAdjust(sale.sale_return_adjust || 0);
      setRoundOff(Number(sale.round_off) || 0);
      setIsManualRoundOff(true);
      setPaymentMethod(sale.payment_method as any);
      setSelectedSalesman(sale.salesman || "");

      if (isHeld) {
        const savedFlatPercent = Number(sale.flat_discount_percent) || 0;
        const savedFlatAmount = Number(sale.flat_discount_amount) || 0;
        const percentLooksClean =
          savedFlatPercent > 0 &&
          Math.abs(savedFlatPercent * 100 - Math.round(savedFlatPercent * 100)) < 0.0001;
        if (percentLooksClean) {
          handleFlatDiscountValueChange(savedFlatPercent);
          setFlatDiscountMode("percent");
        } else if (savedFlatAmount > 0) {
          handleFlatDiscountValueChange(savedFlatAmount);
          setFlatDiscountMode("amount");
        } else {
          setFlatDiscountValue(0);
          setFlatDiscountMode("percent");
        }
        // A held bill has no sale_items: its cart is in held_cart_data, or (older bills) as
        // JSON in notes. Reading only held_cart_data resumed those older bills empty.
        const holdData = heldCartFromSale(sale as { held_cart_data?: unknown; notes?: string | null });
        if (holdData) {
          loadHeldCart(holdData as Parameters<typeof loadHeldCart>[0]);
          restoreSameBillExchangeReturns(holdData as { sameBillExchangeReturnIds?: unknown; sameBillReturnGross?: unknown });
          void hydrateCartPurchasePrices(
            (holdData.items as Array<{ variantId?: string }>).map((i) => i.variantId),
          );
        }
        // The bill's own note (kept on Hold) was not restored, so completing the bill cleared it.
        // An older bill whose notes field is the cart JSON has no note of its own.
        const heldNoteIsCart = !(sale as { held_cart_data?: unknown }).held_cart_data && !!holdData;
        setSaleNotes(heldNoteIsCart ? "" : sale.notes || "");

        toast.success("Held Bill Loaded", {
          description: `Bill ${sale.sale_number} loaded. Complete the sale with a payment method.`,
        });
      } else {
        const { data: saleItems, error: itemsError } = await supabase
          .from("sale_items")
          .select("*")
          .eq("sale_id", saleId);

        if (itemsError) throw itemsError;

        const { flat: flatRes, items: cartItems } = loadFromSaleEdit(sale, saleItems || []);
        void hydrateCartPurchasePrices((saleItems || []).map((item) => item.variant_id));

        // Load sale notes for regular sales
        setSaleNotes(sale.notes || "");

        // Store original items for stock validation in edit mode
        setOriginalItemsForEdit(
          (saleItems || []).map((item) => ({
            variantId: item.variant_id,
            quantity: item.quantity,
          })),
        );

        toast.success(`Invoice ${sale.sale_number} loaded for editing`);

        const loadedTaxType = normalizeGstTaxType((sale as { tax_type?: string }).tax_type);
        setTaxType(loadedTaxType);

        const effectiveFlat =
          flatRes.percentLooksClean ? Number(sale.flat_discount_amount) || 0 : flatRes.value;
        const loadedAdvance = advanceBeyondTender(
          sale,
          currentOrganization?.id
            ? await fetchSaleAdvanceAdjusted(supabase, currentOrganization.id, sale.id).catch(() => 0)
            : 0,
        );
        setBillAdvanceOnSale(isHeld ? 0 : loadedAdvance);
        const loadedAccount = await resolvePosInvoiceAccountFacets({
          organizationId: currentOrganization?.id,
          customerId: sale.customer_id,
          billTotal: Number(sale.net_amount) || 0,
          receivedToday: Number(sale.paid_amount) || 0,
          accountIncludesThisBill: true,
          fallback: 0,
          fallbackUnusedAdvance: customerUnusedAdvance,
        });
        setSavedInvoiceData({
          invoiceNumber: sale.sale_number,
          saleId: sale.id,
          items: cartItems,
          totals: {
            quantity: cartItems.reduce((sum, item) => sum + item.quantity, 0),
            mrp: Number(sale.gross_amount),
            discount: Number(sale.discount_amount),
            // Gross, like the live bill: the print lists Discount on its own line.
            subtotal: Number(sale.gross_amount),
          },
          flatDiscountAmount: effectiveFlat,
          saleReturnAdjust: Number(sale.sale_return_adjust) || 0,
          refundCash: saleRefundForPrint(sale),
          finalAmount: saleBillFigures(sale).payable,
          billNetAmount: saleBillFigures(sale).billAmount,
          method: sale.payment_method,
          customerName: sale.customer_name,
          customerPhone: sale.customer_phone,
          paidAmount: savedSaleTenderPaid(sale, loadedAdvance),
          advanceAdjusted: loadedAdvance,
          previousBalance: loadedAccount.previousBalance,
          unusedAdvance: loadedAccount.unusedAdvance,
          cashAmount: Number(sale.cash_amount) || 0,
          upiAmount: Number(sale.upi_amount) || 0,
          cardAmount: Number(sale.card_amount) || 0,
          financeAmount: Number((sale as any).finance_amount) || 0,
          creditAmount: Number((sale as any).credit_amount) || 0,
          salesman: sale.salesman || null,
          roundOff: Number(sale.round_off) || 0,
          notes: sale.notes || null,
          taxType: loadedTaxType,
          printFirm: loadedPrintFirm,
        });
      }

      const { data: financer } = await supabase
        .from('sale_financer_details')
        .select('*')
        .eq('sale_id', saleId)
        .maybeSingle();
      if (financer) {
        setFinancerDetails({
          financer_name: financer.financer_name,
          loan_number: financer.loan_number || '',
          emi_amount: financer.emi_amount || 0,
          tenure: financer.tenure || 0,
          down_payment: financer.down_payment || 0,
          down_payment_mode: (financer as any).down_payment_mode || 'cash',
          bank_transfer_amount: (financer as any).bank_transfer_amount || 0,
          finance_discount: (financer as any).finance_discount || 0,
        });
      }
    } catch (error: any) {
      console.error('Error loading sale:', error);
      toast.error("Error", { description: "Failed to load invoice for editing" });
    } finally {
      isInitializingEditRef.current = false;
    }
  };

  // Display gate only — computations (mrpTotal / savings / discount cap) stay unconditional.
  const enableMrp = posRuntimeSettings?.enable_mrp === true;
  // Purchase code column (Settings → Purchase). Display only — never sent to the invoice.
  const posPurchaseCodeSettings = (settingsData as any)?.purchase_settings as
    | PosPurchaseCodeSettings
    | undefined;
  const showPosPurchaseCode = resolvePosPurchaseCodeEnabled(posPurchaseCodeSettings);
  // The code is built from the product row (purchase GST + purchase discount), the same
  // inputs the barcode label uses. Cart lines carry no purchase discount, and reopened /
  // restored lines carry no purchase GST. null = lookup failed (offline): fall back to the line.
  const [purchaseCodeMetaByVariant, setPurchaseCodeMetaByVariant] = useState<
    Record<string, VariantPurchaseCodeMeta | null>
  >({});
  const posPurchaseCodeMetaMissingKey = useMemo(() => {
    if (!showPosPurchaseCode) return "";
    const ids = new Set<string>();
    for (const item of items) {
      if (item.variantId && !(item.variantId in purchaseCodeMetaByVariant)) ids.add(item.variantId);
    }
    return [...ids].sort().join(",");
  }, [items, showPosPurchaseCode, purchaseCodeMetaByVariant]);
  useEffect(() => {
    const orgId = currentOrganization?.id;
    if (!orgId || !posPurchaseCodeMetaMissingKey) return;
    const ids = posPurchaseCodeMetaMissingKey.split(",");
    let cancelled = false;
    const remember = (map: Record<string, VariantPurchaseCodeMeta>) => {
      if (cancelled) return;
      // Remember misses too so a deleted variant is not re-queried on every render.
      const next: Record<string, VariantPurchaseCodeMeta | null> = {};
      for (const id of ids) next[id] = map[id] ?? null;
      setPurchaseCodeMetaByVariant((prev) => ({ ...prev, ...next }));
    };
    void fetchVariantPurchaseCodeMeta(supabase, orgId, ids)
      .then(remember)
      .catch((err) => {
        console.warn("POS purchase code: could not load purchase GST / discount", err);
        remember({});
      });
    return () => {
      cancelled = true;
    };
  }, [currentOrganization?.id, posPurchaseCodeMetaMissingKey]);
  const posPurchaseCodeFor = useCallback(
    (line: { purPrice?: number | null; purchaseGstPer?: number | null; variantId?: string | null }) => {
      const vid = line.variantId || "";
      // Still loading: show nothing rather than a code that is about to change.
      if (vid && !(vid in purchaseCodeMetaByVariant)) return "";
      const meta = vid ? purchaseCodeMetaByVariant[vid] : null;
      return encodePosLinePurchaseCode(
        {
          purPrice: line.purPrice,
          purchaseGstPer: meta ? meta.gstPer : line.purchaseGstPer,
          purchaseDiscount: meta?.discount,
        },
        posPurchaseCodeSettings,
      );
    },
    [posPurchaseCodeSettings, purchaseCodeMetaByVariant],
  );
  const posCartGridCols = useMemo(
    () =>
      posCartGridColumns(
        posCartBarcodeColumnWidth(items),
        enableMrp,
        posPerLineSalesman,
        showPosPurchaseCode,
      ),
    [items, enableMrp, posPerLineSalesman, showPosPurchaseCode],
  );

  // Optional POS invoice-date override (admin-gated). When OFF, POS silently uses today.
  const posAllowDateChange = (settingsData as any)?.sale_settings?.pos_allow_date_change === true;

  // Settings → POS "Mobile number compulsory" (default off): ask for the customer's mobile
  // after a payment mode is chosen, then save the bill with it.
  const posMobileRequired = isPosMobileRequired((settingsData as any)?.sale_settings);
  /** Settings → POS "Ask amount received": F1 / F2 / F3 first open a window for the amount given. */
  const posAskAmountReceived = isPosAskAmountReceived((settingsData as any)?.sale_settings);
  const [amountReceivedPrompt, setAmountReceivedPrompt] = useState<{
    method: PosAmountReceivedMethod;
    due: number;
    opts?: PosPayOpts;
  } | null>(null);
  const [mobilePromptIntent, setMobilePromptIntent] = useState<PosMobileIntent | null>(null);
  const [mobileRetryIntent, setMobileRetryIntent] = useState<PosMobileIntent | null>(null);
  /** False (and opens the mobile box) when the setting is on and the bill has no valid mobile. */
  const ensurePosMobile = (intent: PosMobileIntent): boolean => {
    if (!posMobileRequired || isValidPosMobile(customerPhone)) return true;
    setMobilePromptIntent(intent);
    return false;
  };

  /** Master switch — default off. Existing orgs unchanged until explicitly enabled. */
  const allowPosEditUnitPrice =
    (settingsData as any)?.sale_settings?.allow_pos_edit_unit_price === true;
  const posUnitPriceOverrideConfirmPct = (() => {
    const raw = Number((settingsData as any)?.sale_settings?.pos_unit_price_override_confirm_pct);
    if (!Number.isFinite(raw)) return 30;
    return Math.min(99, Math.max(1, Math.round(raw)));
  })();
  const canEditPosUnitPrice =
    allowPosEditUnitPrice &&
    (organizationRole === "admin" ||
      organizationRole === "manager" ||
      hasSpecialPermission("pos_edit_unit_price"));

  // Settings → POS "Close day": today closed in Account Tally → new bills go to the next open day.
  // An existing bill being edited keeps its own day.
  const posDayClose = usePosBusinessDay();
  // Pine Labs card machine (Settings → Payment): Card / UPI are collected on the machine first.
  const pineLabs = usePineLabsCollect(posShift.shift?.counter_name ?? null);
  /** A machine payment already approved for this bill (kept if the save failed, so a retry does not charge again). */
  const pineLabsPaidRef = useRef<{ amount: number; outcome: Extract<PineLabsCollectOutcome, { kind: "approved" }> } | null>(null);
  // A new bill (empty cart) never reuses the last bill's machine payment.
  useEffect(() => {
    if (items.length === 0) pineLabsPaidRef.current = null;
  }, [items.length]);
  // New bills, and a held (parked) bill being completed now: after "Close the day" they are dated
  // the next open day. (A completed held bill used to stay on the day already closed.)
  const closedDayBillDay = !currentSaleId || isHeldSale ? posDayClose.billDay : null;

  // sale_date to persist for the current bill: backdated ISO when the setting is
  // ON, otherwise undefined so useSaveSale falls back to today-in-IST (unchanged).
  const buildPosSaleDate = useCallback((): string | undefined => {
    if (posAllowDateChange) return saleDateIsoIstForDay(posInvoiceDate);
    if (closedDayBillDay) return saleDateIsoIstForDay(dateFromYmd(closedDayBillDay));
    return undefined;
  }, [posAllowDateChange, posInvoiceDate, closedDayBillDay]);

  // Voucher/ledger day (YYYY-MM-DD): picked day when ON, else current behavior.
  const buildPosVoucherDate = useCallback((): string => {
    if (posAllowDateChange) return format(posInvoiceDate, "yyyy-MM-dd");
    return closedDayBillDay ?? istCalendarYmd();
  }, [posAllowDateChange, posInvoiceDate, closedDayBillDay]);

  // With the date picker on, a new bill starts on the next open day once today is closed.
  useEffect(() => {
    if (!posAllowDateChange || !closedDayBillDay) return;
    setPosInvoiceDate((prev) => (format(prev, "yyyy-MM-dd") < closedDayBillDay ? dateFromYmd(closedDayBillDay) : prev));
  }, [posAllowDateChange, closedDayBillDay]);

  // Derive POS bill format / invoice template / preview flag from cached settings (no extra DB call)
  const posBillFormatSetting: PosBillFormat =
    (_posSaleSettings.pos_bill_format as PosBillFormat) || 'thermal';
  const posInvoiceTemplate: string = resolvePosInvoiceTemplate(_posSaleSettings);
  const posBillFormat = resolvePosBillFormat(
    posInvoiceTemplate,
    posBillFormatSetting,
    (settingsData as any)?.sale_settings?.invoice_paper_format,
  );
  const posInvoiceWrapperFormat = toInvoiceWrapperFormat(posBillFormat);
  const posThermalPaper = resolvePosThermalPaper(
    (settingsData as any)?.bill_barcode_settings?.direct_print_pos_paper,
  );
  const posPrintSourceStyle = useMemo(() => {
    const thermalCss =
      posBillFormat === 'thermal' ? posThermalPageCss(posThermalPaper) : null;
    const width =
      posBillFormat === 'a4'
        ? '210mm'
        : posBillFormat === 'a5-horizontal'
          ? '210mm'
          : thermalCss
            ? thermalCss.sourceWidth
            : '148mm';
    const minHeight =
      posInvoiceTemplate === 'real-tast'
        ? 'auto'
        : posBillFormat === 'a4'
          ? '297mm'
          : posBillFormat === 'a5-horizontal'
            ? '148mm'
            : posBillFormat === 'thermal'
              ? 'auto'
              : 'auto';
    const maxHeight =
      posInvoiceTemplate === 'real-tast' ||
      posInvoiceTemplate === 'tally-tax-invoice' ||
      posBillFormat === 'thermal'
        ? 'none'
        : posBillFormat === 'a4'
          ? '297mm'
          : posBillFormat === 'a5-horizontal'
            ? '148mm'
            : '210mm';
    return { width, minHeight, maxHeight, overflow: 'visible' as const };
  }, [posBillFormat, posThermalPaper, posInvoiceTemplate]);
  // Invoice Preview Dialog setting removed (Dec 2026): POS always prints directly.
  const defaultPosTaxType = resolvePosDefaultTaxType(_posSaleSettings);

  const clearSalesmanAfterSaveIfNeeded = useCallback(() => {
    if (shouldClearPosSalesmanAfterSave(retainPosSalesman)) {
      setSelectedSalesman("");
    }
  }, [retainPosSalesman]);

  const stampDefaultSalesmanOnLine = useCallback(
    (lineId: string | undefined) => {
      if (!posPerLineSalesman || !lineId || !selectedSalesman.trim()) return;
      setItems((prev) =>
        prev.map((item) =>
          item.id === lineId && !(item.salesman ?? "").trim()
            ? withDefaultLineSalesman(item, selectedSalesman)
            : item,
        ),
      );
    },
    [posPerLineSalesman, selectedSalesman, setItems],
  );

  const updateLineSalesman = useCallback(
    (index: number, salesmanName: string) => {
      setItems((prev) => {
        const next = [...prev];
        const line = next[index];
        if (!line) return prev;
        next[index] = {
          ...line,
          salesman: salesmanName.trim() || null,
        };
        return next;
      });
    },
    [setItems],
  );

  useEffect(() => {
    setTaxType(defaultPosTaxType);
  }, [defaultPosTaxType, setTaxType]);

  const invoiceTaxType: GstTaxType = savedInvoiceData?.taxType
    ? normalizeGstTaxType(savedInvoiceData.taxType)
    : taxType;

  // Direct print hook
  const { isDirectPrintEnabled, isAutoPrintEnabled, directPrint } = useDirectPrint(
    (settingsData as any)?.bill_barcode_settings
  );

  const triggerPosAutoPrintIfEnabled = useCallback(
    (onFallback: () => void) => {
      if (!isDirectPrintEnabled || !isAutoPrintEnabled) {
        onFallback();
        return;
      }
      waitForPrintReady(invoicePrintRef, async () => {
        const paperSize = resolvePosDirectPrintPaper(
          posBillFormat,
          (settingsData as any)?.bill_barcode_settings?.direct_print_pos_paper,
        );
        await directPrint(invoicePrintRef.current, {
          context: 'pos',
          paperSize,
          onFallback,
          onSuccess: async () => {
            refreshPosAfterBillPrint();
            setSavedInvoiceData(null);
            clearSalesmanAfterSaveIfNeeded();
            const billBarcodeSettings = (settingsData as any)?.bill_barcode_settings;
            if (billBarcodeSettings?.enable_cash_drawer) {
              const drawerPin = billBarcodeSettings?.cash_drawer_pin || 'pin2';
              await openCashDrawer(undefined, { pin: drawerPin, showToast: false });
            }
            setTimeout(() => barcodeInputRef.current?.focus(), 100);
          },
        });
      });
    },
    [isDirectPrintEnabled, isAutoPrintEnabled, posBillFormat, directPrint, settingsData, refreshPosAfterBillPrint, clearSalesmanAfterSaveIfNeeded],
  );

  // Alt+M (via useGlobalNavigationShortcuts) — open salesman picker from barcode field
  useEffect(() => {
    const onOpenSalesman = () => {
      if (!isPosSalesRoute(location.pathname)) return;
      setSalesmanSearchInput("");
      setOpenSalesmanSearch(true);
      window.setTimeout(() => {
        const input = document.querySelector(
          "[data-pos-salesman-picker] [cmdk-input]",
        ) as HTMLInputElement | null;
        input?.focus();
        input?.select();
      }, 0);
    };
    window.addEventListener(POS_OPEN_SALESMAN_PICKER_EVENT, onOpenSalesman);
    return () => window.removeEventListener(POS_OPEN_SALESMAN_PICKER_EVENT, onOpenSalesman);
  }, [location.pathname]);

  // Keyboard shortcuts for POS actions.
  // The handler is refreshed every render through a ref so F1–F11 always see the
  // latest bill state. A dependency list here left F-key saves using an old
  // closure — e.g. a salesman picked with Alt+M after scanning was not saved.
  const posShortcutKeyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  posShortcutKeyHandlerRef.current = (e: KeyboardEvent) => {
    // Tab cache keeps POS mounted while other screens are open — only handle keys on active POS route.
    if (!isPosSalesRoute(location.pathname)) return;
    if (isSaving) return;
    // F1–F11: a dialog that is closing (data-state="closed" while it fades out) no longer counts, so
    // F1 right after Esc on a message saves. Every other key (Esc = Clear!) still waits until the
    // dialog is gone: the Esc that closes a message must never also clear the cart.
    // A pop-up that is closing (the customer list just picked from) does not block F-keys either.
    const fKey = /^F\d{1,2}$/.test(e.key);
    if (
      fKey
        ? isPosFKeyBlocked()
        : document.querySelector('[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]')
    ) {
      return;
    }

    // F1 - Cash Payment (Save & Print)
    if (e.key === 'F1') {
      e.preventDefault();
      reportIfFails(handlePaymentAndPrint('cash'), "save the bill");
    }
    // F2 - UPI Payment (Save & Print)
    else if (e.key === 'F2') {
      e.preventDefault();
      reportIfFails(handlePaymentAndPrint('upi'), "save the bill");
    }
    // F3 - Card Payment (Save & Print)
    else if (e.key === 'F3') {
      e.preventDefault();
      reportIfFails(handlePaymentAndPrint('card'), "save the bill");
    }
    // F4 - Credit (Pay Later)
    else if (e.key === 'F4') {
      e.preventDefault();
      reportIfFails(handlePaymentAndPrint('pay_later'), "save the bill");
    }
    // F5 - Sale Return
    else if (e.key === 'F5') {
      e.preventDefault();
      setShowFloatingSaleReturn(true);
    }
    // F6 - Mix Payment
    else if (e.key === 'F6') {
      e.preventDefault();
      handleMixPayment();
    }
    // F7 - Hold Bill
    else if (e.key === 'F7') {
      e.preventDefault();
      if (items.length === 0) {
        setShowHoldPanel(prev => !prev);
      } else {
        requestHoldBill();
      }
    }
    // F8 - Cashier Report
    else if (e.key === 'F8') {
      e.preventDefault();
      setShowFloatingCashierReport(true);
    }
    // F9 - Print Estimate (no save)
    else if (e.key === 'F9') {
      e.preventDefault();
      if (items.length > 0) {
        handleEstimatePrintRef.current?.();
      }
    }
    // Esc - Clear cart or go to POS Dashboard
    else if (e.key === 'Escape') {
      e.preventDefault();
      const hasItems = items.some(i => i.productId !== '');
      if (hasItems) {
        handleClearAll();
      } else {
        // Empty cart: back to the page visited before POS (POS Dashboard if none).
        const slug = window.location.pathname.split("/").filter(Boolean)[0] || "";
        orgNavigatePOS(takeEscBackTarget(slug, window.location.pathname) ?? '/pos-dashboard');
      }
    }
    // Ctrl+P - Print saved invoice
    else if (e.ctrlKey && e.key === 'p') {
      e.preventDefault();
      if (savedInvoiceData) {
        reportIfFails(handlePrintFromDialog(), "print the bill");
      }
    }
    // F10 - Add New Customer
    else if (e.key === 'F10') {
      e.preventDefault();
      openAddCustomerDialog();
    }
    // F11 - Size-wise Stock Report
    else if (e.key === 'F11') {
      e.preventDefault();
      setShowFloatingStockReport(true);
    }
  };

  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => posShortcutKeyHandlerRef.current(e);
    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, []);

  // Apply defaults when settings load — only for empty new bills (never stomp an active cart
  // or force Flat Disc mode back to % after the cashier toggles %/₹).
  useEffect(() => {
    if (!settingsData || currentSaleId || items.length > 0) return;
    const saleSettings = (settingsData as any).sale_settings;
    if (!saleSettings) return;
    // Mode default applies even with no default value, so the Flat Disc box opens
    // in ₹ when the rupees setting is on and the cashier toggles to % per bill.
    setFlatDiscountMode(defaultFlatDiscountMode());
    if (saleSettings.default_discount) {
      handleFlatDiscountValueChange(saleSettings.default_discount);
    }
  }, [settingsData, currentSaleId, items.length, handleFlatDiscountValueChange, defaultFlatDiscountMode]);

  // Every empty new bill starts on the shop's default tender (or Cash). Save, clear, hold,
  // New Invoice and credit-note Done all empty the cart without resetting paymentMethod, so a
  // Pay Later from a loaded/resumed bill used to carry into the next bill. Credit is never a
  // default: it must be chosen per bill (F4 + confirm).
  useEffect(() => {
    if (currentSaleId || items.length > 0) return;
    const raw = String((settingsData as any)?.sale_settings?.default_payment_method || "").toLowerCase();
    setPaymentMethod(raw === "card" || raw === "upi" ? raw : "cash");
  }, [settingsData, currentSaleId, items.length]);

  // The footer clock ticks inside <PosWallClock /> on its own. This screen only needs a
  // fresh time for the hidden print copy: every action before a print (save, reprint,
  // estimate, dialog) already redraws it, and this minute tick covers an idle screen.
  useEffect(() => {
    const timer = setInterval(() => setPrintClockTick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  const [webDesktopPos, setWebDesktopPos] = useState(
    () => !isElectronShell() && typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches,
  );

  useEffect(() => {
    if (isElectronShell()) return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setWebDesktopPos(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Hide toast popups while POS is open (less distraction for cashier workflow)
  useEffect(() => {
    document.body.classList.add("pos-hide-toasts");
    if (webDesktopPos) {
      document.body.classList.add("pos-web-desktop");
    } else {
      document.body.classList.add("pos-large-ui");
    }
    return () => {
      document.body.classList.remove("pos-hide-toasts");
      document.body.classList.remove("pos-large-ui");
      document.body.classList.remove("pos-web-desktop");
    };
  }, [webDesktopPos]);

  // Web PWA desktop: compact 16px — no CSS zoom (zoom misaligns grid/footer on browsers).
  useEffect(() => {
    if (!webDesktopPos) return;
    return applyWebPosCompactScale();
  }, [webDesktopPos]);

  // Refs for print handlers (to avoid hoisting issues)
  const handleEstimatePrintRef = useRef<(() => void) | null>(null);
  const handlePrintRef = useRef<(() => void) | null>(null);

  // Register POS header actions
  useEffect(() => {
    setOnNewSale(() => () => {
      hasManuallyAddedNewItemRef.current = false;
      setItems([]);
      setCustomerName("");
      setCustomerId("");
      setCustomerPhone("");
      setFlatDiscountValue(0);
      setFlatDiscountMode(defaultFlatDiscountModeRef.current());
      setSaleReturnAdjust(0);
      setSameBillReturnGross(0);
      setRoundOff(0);
      setIsManualRoundOff(false);
      setPointsToRedeem(0);
      setIsHeldSale(false);
      setRefundAmount(0);
      setCreditApplied(0);
      setAvailableCreditBalance(0);
      setAdvanceApplied(0);
      setAvailableAdvanceBalance(0);
      setOpeningBalanceRemaining(0);
      setSearchInput("");
      setCurrentInvoiceIndex(0);
      setCurrentSaleId(null);
      setCurrentInvoiceNumber("");
      setSelectedSalesman("");
      setSaleNotes("");
      setUseSecondFirm(false);
      setFinancerDetails(null);
      toast.success("New Invoice", { description: "Cart cleared. Ready for new sale." });
      setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 100);
    });
    
    setOnClearCart(() => () => {
      hasManuallyAddedNewItemRef.current = false;
      setItems([]);
      setSaleNotes("");
      setUseSecondFirm(false);
      toast.success("Cart Cleared", { description: "All items removed from cart" });
    });

    // Register floating report handlers
    setOnOpenCashierReport(() => () => {
      setShowFloatingCashierReport(true);
    });
    
    setOnOpenStockReport(() => () => {
      setShowFloatingStockReport(true);
    });

    setOnOpenSaleReturn(() => () => {
      setShowFloatingSaleReturn(true);
    });

    return () => {
      setOnNewSale(null);
      setOnClearCart(null);
      setOnOpenCashierReport(null);
      setOnOpenStockReport(null);
      setOnOpenSaleReturn(null);
    };
  }, [setOnNewSale, setOnClearCart, setOnOpenCashierReport, setOnOpenStockReport, setOnOpenSaleReturn, toast]);

  // Update hasItems in header
  useEffect(() => {
    setHasItems(items.length > 0);
  }, [items.length, setHasItems]);

  // Update isEditing state when currentSaleId changes
  useEffect(() => {
    setIsEditing(!!currentSaleId);
    if (!currentSaleId) {
      hasManuallyAddedNewItemRef.current = false;
      isInitializingEditRef.current = false;
      setFooterLoadedInvoiceTime(null);
      loadedBillDayRef.current = null;
      if (newBillPickerDateRef.current) {
        setPosInvoiceDate(newBillPickerDateRef.current);
        newBillPickerDateRef.current = null;
      }
    }
  }, [currentSaleId, setIsEditing]);

  // Save customer, salesman, notes, and a changed pending credit-note (S/R) adjust.
  const handleSaveMetadataChanges = useCallback(async () => {
    if (!currentSaleId || !currentOrganization?.id) return;

    // Invoice date changed in the picker: Save Changes alone only updates customer /
    // salesman / notes, so re-save the whole bill (same path as the payment buttons)
    // so the bill, its ledger and its payment move to the new day together.
    if (
      posAllowDateChange &&
      !isHeldSale &&
      loadedBillDayRef.current &&
      !samePickerDay(posInvoiceDate, loadedBillDayRef.current)
    ) {
      await saveBillForDateChangeRef.current?.();
      return;
    }
    
    setIsSavingChanges(true);
    try {
      let creditDescription = "";
      if (!isHeldSale) {
        const credit = await persistPosEditCreditAdjust(supabase, {
          organizationId: currentOrganization.id,
          saleId: currentSaleId,
          customerId: customerId || null,
          requested: saleReturnAdjust,
          adjustedBy: user?.id ?? null,
          customerName,
        });
        if (credit.ok === false) {
          toast.error("Save Failed", { description: (credit as { message?: string }).message });
          return;
        }
        if (credit.changed) {
          creditDescription = posEditCreditSaveMessage(credit);
        }
      }

      const { error } = await supabase
        .from('sales')
        .update({
          customer_id: customerId || null,
          customer_name: customerName || 'Walk-in Customer',
          customer_phone: customerPhone || null,
          salesman: selectedSalesman || null,
          notes: saleNotes || null,
        })
        .eq('id', currentSaleId)
        .eq('organization_id', currentOrganization.id);

      if (error) throw error;

      toast.success("Changes Saved", {
        description: creditDescription
          ? `Customer, salesman and notes saved. ${creditDescription}`
          : "Customer, salesman & notes updated successfully.",
      });

      queryClient.invalidateQueries({ queryKey: ['todays-sales', currentOrganization?.id] });
      notifyPosSalesChanged({ organizationId: currentOrganization?.id });
    } catch (error: any) {
      logError(
        {
          operation: 'pos_save_metadata',
          organizationId: currentOrganization?.id,
          additionalContext: { currentSaleId, hasCustomer: !!customerId },
        },
        error
      );
      toast.error("Save Failed", { description: error.message || "Failed to save changes" });
    } finally {
      setIsSavingChanges(false);
    }
  }, [currentSaleId, currentOrganization?.id, customerId, customerName, customerPhone, selectedSalesman, saleNotes, saleReturnAdjust, isHeldSale, user?.id, toast, queryClient, setIsSavingChanges, posAllowDateChange, posInvoiceDate]);

  // Save changes for the POS header: one fixed function that calls the latest handler, so a
  // new handler does not redraw POS through the header context (see Estimate print below).
  const handleSaveMetadataChangesRef = useRef(handleSaveMetadataChanges);
  useEffect(() => {
    handleSaveMetadataChangesRef.current = handleSaveMetadataChanges;
  }, [handleSaveMetadataChanges]);
  useEffect(() => {
    setOnSaveChanges(() => () => {
      void handleSaveMetadataChangesRef.current();
    });
    return () => setOnSaveChanges(null);
  }, [setOnSaveChanges]);

  // Preview next invoice number when not editing existing sale
  useEffect(() => {
    const previewNextInvoice = async () => {
      if (currentSaleId || !currentOrganization?.id) return;
      
      try {
        const saleSettings = (settingsData as any)?.sale_settings;

        // Check for custom POS format or series start
        if (saleSettings?.pos_numbering_format || saleSettings?.pos_series_start) {
          const rawFormat = saleSettings.pos_numbering_format || saleSettings.pos_series_start;
          const rawSeriesStart = saleSettings.pos_series_start;
          const format = autoCorrectFY(rawFormat);
          const seriesStart = rawSeriesStart ? autoCorrectFY(rawSeriesStart) : rawSeriesStart;

          let safeFormat = format;
          if (!/\{#+\}/.test(safeFormat)) {
            safeFormat = /\d+$/.test(safeFormat) ? safeFormat.replace(/\d+$/, "{###}") : `${safeFormat}{###}`;
          }
          const likePattern = saleFormatToLikePattern(safeFormat);
          const minSequence = minSequenceFromSeriesStart(seriesStart);

          const { data: lastSale } = await supabase
            .from('sales')
            .select('sale_number')
            .eq('organization_id', currentOrganization.id)
            .is('deleted_at', null)
            .like('sale_number', likePattern)
            .order('created_at', { ascending: false })
            .limit(50);

          let sequence = minSequence;
          if (lastSale && lastSale.length > 0) {
            let maxSeq = 0;
            for (const s of lastSale) {
              const matches = s.sale_number.match(/(\d+)$/);
              if (matches) maxSeq = Math.max(maxSeq, parseInt(matches[1], 10));
            }
            sequence = Math.max(maxSeq + 1, minSequence);
          }

          const basePattern = safeFormat.replace(/\{#+\}/, "");
          const padLen = (safeFormat.match(/\{(#+)\}/)?.[1]?.length ?? 0);
          const seqStr = padLen > 0 ? String(sequence).padStart(padLen, "0") : String(sequence);
          setNextInvoicePreview(`${basePattern}${seqStr}`);
        } else {
          // Preview = MAX(active POS seq) + 1 — matches generate_pos_number_atomic
          const ist = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
          const m = ist.getMonth() + 1;
          const y = ist.getFullYear();
          const fyStart = m >= 4 ? y : y - 1;
          const fyEnd = fyStart + 1;
          const series = `POS/${String(fyStart).slice(-2)}-${String(fyEnd).slice(-2)}`;

          const { data: lastSales } = await supabase
            .from('sales')
            .select('sale_number')
            .eq('organization_id', currentOrganization.id)
            .is('deleted_at', null)
            .like('sale_number', `${series}/%`)
            .order('created_at', { ascending: false })
            .limit(50);

          let maxSeq = 0;
          for (const s of lastSales || []) {
            const matches = s.sale_number.match(/(\d+)$/);
            if (matches) maxSeq = Math.max(maxSeq, parseInt(matches[1], 10));
          }
          setNextInvoicePreview(`${series}/${maxSeq + 1}`);
        }
      } catch (error) {
        console.error('Error previewing next invoice:', error);
        setNextInvoicePreview('POS/??-??/?');
      }
    };
    
    reportIfFails(previewNextInvoice(), "preview the next bill number", { silent: true });
  }, [currentSaleId, currentOrganization?.id, settingsData]);

  // Fetch today's sales
  const { data: todaysSales, isLoading: todaysSalesLoading, isFetching: todaysSalesFetching } = useQuery({
    queryKey: ['todays-sales', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      const todayYmd = todayLocalYmd();
      const { startIso, endIso } = localDayBounds(todayYmd, todayYmd);

      const { data, error } = await (supabase as any)
        .from('sales')
        // Only what Previous / Next and the last-bill hint use: this list is re-read after every
        // bill and every 5 minutes, so 19 columns per bill was mostly unused weight.
        .select('id, sale_number, net_amount, total_qty')
        .eq('organization_id', currentOrganization.id)
        .eq('sale_type', 'pos')
        .is('deleted_at', null)
        .neq('payment_status', 'hold')
        .gte('sale_date', startIso)
        .lte('sale_date', endIso)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data || [];
    },
    enabled: !!currentOrganization?.id,
    staleTime: 30_000,
    refetchInterval: posRefetchInterval,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!currentOrganization?.id) return;
    const cached = readPersistedLastPosHint(currentOrganization.id);
    if (cached) setLastCompletedPosHint(cached);
  }, [currentOrganization?.id]);

  useEffect(() => {
    const latest = todaysSales?.[0];
    if (!latest?.sale_number) return;
    applyLastCompletedPosHint(
      latest.sale_number,
      Number(latest.net_amount) || 0,
      Number(latest.total_qty) || 0,
    );
  }, [todaysSales, applyLastCompletedPosHint]);

  const isHoldLikeBill = (sale: any) => isHoldLikePosSale(sale);

  const [showHoldPanel, setShowHoldPanel] = useState(false);
  // Hold (F7 / Hold button) asks first: one stray key used to park the cart and clear the screen.
  const [showHoldConfirm, setShowHoldConfirm] = useState(false);
  const [holdSearchQuery, setHoldSearchQuery] = useState('');

  // Held bills query (all-time, not just today). On open only the count is shown, so the list
  // is read without each bill's saved cart (held_cart_data / notes can be large); the hold panel
  // reads the full rows for its item counts. Resuming a bill loads it again either way.
  const { data: heldBills = [], refetch: refetchHeldBills } = useQuery({
    queryKey: ['held-bills', currentOrganization?.id, showHoldPanel ? 'full' : 'light'],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      const columns = showHoldPanel
        ? 'id, sale_number, sale_date, net_amount, customer_name, customer_phone, notes, held_cart_data, created_at, payment_status, payment_method'
        : 'id, sale_number, sale_date, net_amount, customer_name, customer_phone, created_at, payment_status, payment_method';
      const { data, error } = await (supabase as any)
        .from('sales')
        .select(columns)
        .eq('organization_id', currentOrganization.id)
        .eq('sale_type', 'pos')
        .is('deleted_at', null)
        .or('payment_status.eq.hold,sale_number.like.Hold/%')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data || []).filter((sale: any) => isHoldLikeBill(sale));
    },
    enabled: !!currentOrganization?.id,
    staleTime: 5 * 60 * 1000,   // Cache 5 minutes
    refetchInterval: false,       // No auto-poll — refetch on hold/resume action only
  });

  useEffect(() => {
    if (showHoldPanel) {
      void refetchHeldBills();
    }
  }, [showHoldPanel, refetchHeldBills]);

  /**
   * After hold / resume / delete: refresh both cached held-bill lists (the badge's light list
   * and the panel's full list). refetch() only reloaded the one on screen, so the badge could
   * keep a count from before the panel was used.
   */
  const refreshHeldBills = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: ['held-bills', currentOrganization?.id],
      }),
    [queryClient, currentOrganization?.id],
  );

  // Fetch employees for salesman dropdown
  const { data: employees } = useActiveStaff();

  // Fetch commission rules for salesman commission calculation
  const { data: commissionRules = [] } = useQuery({
    queryKey: ['commission-rules', currentOrganization?.id],
    queryFn: async () => {
      if (!currentOrganization?.id) return [];
      const { data, error } = await (supabase.from('commission_rules' as any) as any)
        .select('id, employee_id, employee_name, rule_type, rule_value, commission_percent')
        .eq('organization_id', currentOrganization.id)
        .eq('is_active', true);
      if (error) {
        // If this logs "relation does not exist", the migration hasn't run
        console.error('[commission_rules] Query failed — migration may not have run:', error.message);
        return [];
      }
      return data || [];
    },
    enabled: !!currentOrganization?.id,
    // Settings-like data: read once per shop, not on every open of POS.
    staleTime: STALE_SETTINGS,
    refetchOnWindowFocus: false,
  });


  useEffect(() => {
    const handleNavigationKeyPress = (e: KeyboardEvent) => {
      if (!isPosSalesRoute(location.pathname)) return;
      // Page Up - Previous Invoice (older)
      if (e.key === 'PageUp') {
        e.preventDefault();
        if (todaysSales && todaysSales.length > 0 && currentInvoiceIndex < todaysSales.length - 1) {
          handlePreviousInvoice();
        }
      }
      // Page Down - Next Invoice (newer)
      else if (e.key === 'PageDown') {
        e.preventDefault();
        if (todaysSales && todaysSales.length > 0 && currentInvoiceIndex > 0) {
          handleNextInvoice();
        }
      }
      // End - Last (newest) Invoice
      else if (e.key === 'End') {
        e.preventDefault();
        if (todaysSales && todaysSales.length > 0) {
          handleLastInvoice();
        }
      }
    };

    window.addEventListener('keydown', handleNavigationKeyPress);
    return () => window.removeEventListener('keydown', handleNavigationKeyPress);
  }, [todaysSales, currentInvoiceIndex, location.pathname]);

  // DC Sale Transfer dialog state
  const [showDcTransferDialog, setShowDcTransferDialog] = useState(false);
  const [dcTransferItems, setDcTransferItems] = useState<any[]>([]);
  const [dcTransferSaleId, setDcTransferSaleId] = useState("");

  // Use reliable customer search hook - pass customerName directly as search term
  const { 
    customers = [], 
    filteredCustomers,
    isLoading: isCustomersLoading,
    isError: isCustomersError,
    refetch: refetchCustomers,
    hasMore: hasMoreCustomers,
  } = useCustomerSearch(customerName, {
    // A blank name only feeds the picker list (first 200 customers), so fetch it
    // when the picker opens, not on every POS open / bill reset. A typed or
    // selected name still loads: address, GSTIN and Disc % read these rows.
    enabled:
      !customerJustSelected.current && (openCustomerSearch || customerName.trim() !== ""),
  });

  const visibleCustomerIds = useMemo(
    () => filteredCustomers.map((c: { id: string }) => c.id).filter(Boolean),
    [filteredCustomers],
  );
  
  const {
    getCustomerAdvance,
    getCustomerCreditNote,
    getCustomerSnapshot,
    balancesLoading,
    balancesFetching,
  } = useCustomerBalances({
    enabled: openCustomerSearch,
    customerIds: visibleCustomerIds,
  });

  // Stable handlers for the memo header customer box.
  const clearPosCustomer = useCallback(() => {
    setCustomerName("");
    setCustomerId("");
    setCustomerPhone("");
    linkedCustomerPhoneRef.current = "";
  }, []);
  const pickPosCustomer = useCallback((customer: { id: string; customer_name: string; phone?: string | null }) => {
    customerJustSelected.current = true;
    setCustomerId(customer.id);
    setCustomerName(customer.customer_name);
    setCustomerPhone(customer.phone || "");
    linkedCustomerPhoneRef.current = customer.phone || "";
    setOpenCustomerSearch(false);
    setTimeout(() => { customerJustSelected.current = false; }, 500);
  }, []);
  const openAddCustomerDialogRef = useRef(openAddCustomerDialog);
  useLayoutEffect(() => {
    openAddCustomerDialogRef.current = openAddCustomerDialog;
  });
  const openAddCustomerDialogStable = useCallback(() => openAddCustomerDialogRef.current(), []);

  useNavPerfQueryWatch("todays-sales", PERF_PATH, {
    isLoading: todaysSalesLoading,
    isFetching: todaysSalesFetching,
    rowCount: todaysSales?.length,
  });
  useNavPerfQueryWatch("customer-balances", PERF_PATH, {
    isLoading: balancesLoading,
    isFetching: balancesFetching,
  });

  // Redeemed points belong to one customer: drop them when the customer changes or is cleared,
  // or the next customer's / walk-in bill is reduced by points that are not theirs.
  const pointsCustomerRef = useRef(customerId);
  /** Points the bill being edited already used when it was saved (0 for a new bill). */
  const pointsOnLoadedBillRef = useRef(0);
  useEffect(() => {
    if (pointsCustomerRef.current === customerId) return;
    pointsCustomerRef.current = customerId;
    pointsOnLoadedBillRef.current = 0;
    setPointsToRedeem(0);
  }, [customerId, setPointsToRedeem]);

  // Fetch credit balance and pending sale return credit notes when customer changes.
  // The three reads run together, and an answer for a customer who is no longer selected is
  // dropped: switching customer quickly could otherwise show (and let the cashier apply) the
  // previous customer's credit on this bill.
  useEffect(() => {
    let cancelled = false;
    const fetchCreditBalance = async () => {
      if (!customerId) {
        setAvailableCreditBalance(0);
        setCreditApplied(0);
        setPendingSaleReturnCredits([]);
        setRecentAdjustedSaleReturnCredits([]);
        return;
      }
      const orgId = currentOrganization?.id;
      const [balance, cnResult, adjustedResult] = await Promise.all([
        getAvailableCreditBalance(customerId),
        // Same pool billing consumes from (useSaveSale.consumeSaleReturnAdjustments):
        // pending / partially adjusted CNs plus exchange returns whose bill was never
        // saved (credit_status "adjusted", no linked sale). Using a narrower query here
        // hid redeemable credit that the customer badge and balance already show.
        orgId
          ? getAvailableCN(supabase, customerId, orgId, { includeUnlinkedAdjusted: true }).then(
              (r) => ({ ok: true as const, returns: r.returns }),
              (err) => {
                console.error("Failed to load sale return credits:", err);
                return { ok: false as const, returns: [] as Awaited<ReturnType<typeof getAvailableCN>>["returns"] };
              },
            )
          : Promise.resolve(null),
        // Customer-wise CN redeem trace: recently adjusted sale returns with invoice linkage.
        orgId
          ? supabase
              .from("sale_returns")
              .select("id, return_number, net_amount, linked_sale_id")
              .eq("organization_id", orgId)
              .eq("customer_id", customerId)
              .is("deleted_at", null)
              .eq("refund_type", "credit_note")
              .eq("credit_status", "adjusted")
              .not("linked_sale_id", "is", null)
              .order("updated_at", { ascending: false })
              .limit(8)
          : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setAvailableCreditBalance(balance);
      if (!orgId) return;

      setPendingSaleReturnCredits(
        [...(cnResult?.returns ?? [])]
          .sort((x, y) => String(y.return_date || "").localeCompare(String(x.return_date || "")))
          .map((r) => ({
            id: r.id,
            return_number: r.return_number || "",
            net_amount: r.available,
            credit_note_id: null,
          })),
      );

      const adjustedRows = adjustedResult?.data || [];
      const linkedSaleIds = adjustedRows.map((r: any) => r.linked_sale_id).filter((id: any) => !!id);
      if (linkedSaleIds.length === 0) {
        setRecentAdjustedSaleReturnCredits([]);
        return;
      }
      const { data: linkedSales } = await supabase
        .from("sales")
        .select("id, sale_number")
        .eq("organization_id", orgId)
        .in("id", linkedSaleIds as any);
      if (cancelled) return;
      const saleNumberMap = new Map<string, string>(
        (linkedSales || []).map((sale: any) => [String(sale.id), String(sale.sale_number || "")]),
      );
      setRecentAdjustedSaleReturnCredits(
        adjustedRows.map((row: any) => ({
          ...row,
          linked_sale_number: row.linked_sale_id ? saleNumberMap.get(String(row.linked_sale_id)) || "" : "",
        })),
      );
    };
    reportIfFails(fetchCreditBalance(), "load the customer's credit", { silent: true });
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  useEffect(() => {
    let cancelled = false;
    const fetchAdvanceBalance = async () => {
      if (!customerId || !currentOrganization?.id) {
        setAvailableAdvanceBalance(0);
        setAdvanceApplied(0);
        setOpeningBalanceRemaining(0);
        return;
      }
      try {
        const [{ data: advRows }, obRemaining] = await Promise.all([
          supabase
            .from("customer_advances")
            .select("amount, used_amount")
            .eq("customer_id", customerId)
            .eq("organization_id", currentOrganization.id),
          fetchCustomerOpeningBalanceRemaining(
            supabase,
            currentOrganization.id,
            customerId,
            queryClient,
          ),
        ]);
        if (cancelled) return;
        setAvailableAdvanceBalance(unusedAdvanceFromBookings(advRows || []));
        setOpeningBalanceRemaining(obRemaining);
        setAdvanceApplied(0);
      } catch {
        if (!cancelled) {
          setAvailableAdvanceBalance(0);
          setOpeningBalanceRemaining(0);
          setAdvanceApplied(0);
        }
      }
    };
    void fetchAdvanceBalance();
    return () => {
      cancelled = true;
    };
  }, [customerId, currentOrganization?.id, queryClient]);

  // Brand-wise takes precedence: master Disc % is bill flat only with no brand rows.
  // Wait for brand query so master 3% is never race-applied over brand 7%.
  useEffect(() => {
    // Preserve historical invoice pricing while opening an existing bill in edit mode.
    if (isInitializingEditRef.current) return;
    if (currentSaleId && !hasManuallyAddedNewItemRef.current) return;
    if (isBrandDiscountsLoading) return;
    if (!customerId || !customers) return;

    const customer = customers.find((c: any) => c.id === customerId);
    if (!customer) return;

    if (hasBrandDiscounts) {
      setFlatDiscountValue(0);
      setFlatDiscountMode("percent");
      return;
    }

    if (customer.discount_percent && customer.discount_percent > 0) {
      handleFlatDiscountValueChange(customer.discount_percent);
      setFlatDiscountMode("percent");
    }
  }, [customerId, customers, hasBrandDiscounts, isBrandDiscountsLoading, currentSaleId, handleFlatDiscountValueChange]);

  // Handle barcode/product search on Enter - reads DOM value to avoid React state lag
  const handleSearch = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Go' || e.keyCode === 13) {
      // Read directly from the input element to avoid stale React state
      const rawValue = (e.currentTarget || e.target as HTMLInputElement)?.value?.trim();
      if (!rawValue) return;
      e.preventDefault();
      if (takeSpinCodeFromScanBox(rawValue)) return;

      clearPosBarcodeSubmitTimers();
      markSubmitted(rawValue);

      // "195 1499" / "195-1499": barcode + sale price.
      if (parsePosBarcodePriceTerm(rawValue)) {
        setOpenProductSearch(false);
        void searchAndAddProduct(rawValue);
        resetScannerDetection();
        return;
      }

      const fastBilling = posRuntimeSettingsRef.current?.pos_quick_price_code === true;
      if (posFastBillingUsesDropdownPick(rawValue, fastBilling)) {
        setOpenProductSearch(true);
        if (productSearchResults.length === 0) {
          toast.message("Pick a product from the list", {
            description: "Fast billing: type name (e.g. Jeans), then click or press Enter on the row.",
          });
        }
        return;
      }

      // Numeric / SKU barcode — exact add (all orgs, fast billing on or off).
      if (shouldPosEnterUseExactBarcodeLookup(rawValue)) {
        setOpenProductSearch(false);
        void searchAndAddProduct(rawValue);
        resetScannerDetection();
        return;
      }

      // Close dropdown immediately for scanner input
      setOpenProductSearch(false);

      // Search and add product directly (refocus happens after add completes)
      void searchAndAddProduct(rawValue);

      // Reset scanner detection for next input
      resetScannerDetection();
    }
  }, [resetScannerDetection, clearPosBarcodeSubmitTimers, markSubmitted, searchAndAddProduct, productSearchResults.length]);

  // ── Spin & Win prize code on this bill ──────────────────────────────────────
  // The code is checked and its prize applied now; it is marked used when the bill saves.
  const spinCouponRef = useRef<{ code: string; label: string } | null>(null);
  const billingTotalsRef = useRef(billingTotals);
  billingTotalsRef.current = billingTotals;
  const applySpinCoupon = async (raw: string) => {
    const orgId = currentOrganization?.id;
    if (!orgId) return;
    if (spinCouponRef.current) {
      toast.error("One Spin & Win code per bill", { description: `${spinCouponRef.current.code} is already on this bill.` });
      return;
    }
    const res = await checkSpinCode(supabase as never, orgId, raw);
    if (!res.ok) {
      toast.error("Spin & Win code", { description: "error" in res ? res.error : "Code not valid." });
      return;
    }
    const subtotal = Number(billingTotalsRef.current?.subtotal) || 0;
    if (res.min_redeem_amount > 0 && subtotal < res.min_redeem_amount) {
      toast.error("Bill too small for this prize", {
        description: `Add items first: ${res.code} needs a bill of ₹${res.min_redeem_amount} or more.`,
      });
      return;
    }
    if (res.type === "gift_item") {
      if (!res.variant_id) {
        toast.error("Spin & Win code", { description: "The gift product for this prize was removed. Give it by hand." });
        return;
      }
      const { data: row, error } = await supabase
        .from("product_variants")
        .select("*, products(*)")
        .eq("id", res.variant_id)
        .maybeSingle();
      const variant = row as (Record<string, unknown> & { products?: Record<string, unknown> | null; mrp?: number; sale_price?: number }) | null;
      if (error || !variant?.products) {
        toast.error("Spin & Win code", { description: "Could not load the gift product." });
        return;
      }
      const mrp = Number(variant.mrp) || Number(variant.sale_price) || 0;
      await addItemToCart(variant.products, variant, { sale_price: 0, mrp }, "manual");
    } else {
      const amount = spinDiscountForBill(res, subtotal);
      if (res.type === "discount_percent" && !res.max_discount) {
        setFlatDiscountMode("percent");
        handleFlatDiscountValueChange(res.value);
      } else {
        setFlatDiscountMode("amount");
        handleFlatDiscountValueChange(amount);
      }
    }
    spinCouponRef.current = { code: res.code, label: res.label };
    setSaleNotes((n: string) => (n ? `${n} | Spin & Win ${res.code}` : `Spin & Win ${res.code}`));
    toast.success(`Spin & Win: ${res.label}`, {
      description:
        res.type === "gift_item"
          ? "Gift added at ₹0. The code is used when this bill is saved."
          : "Discount applied. The code is used when this bill is saved.",
    });
  };
  const applySpinCouponRef = useRef(applySpinCoupon);
  applySpinCouponRef.current = applySpinCoupon;
  /** Enter in the scan box with a Spin & Win code: apply it, clear the box. True = handled. */
  const takeSpinCodeFromScanBox = (rawValue: string): boolean => {
    if (!looksLikeSpinCode(rawValue)) return false;
    // Stop the scanner's auto-submit for this text, or it fires on the next thing typed.
    clearPosBarcodeSubmitTimers();
    cancelAutoSubmit();
    setSearchInput("");
    if (barcodeInputRef.current) barcodeInputRef.current.value = "";
    setOpenProductSearch(false);
    // Keep the cashier in the scan box for the next item (closing the product list moves focus).
    const refocus = () => barcodeInputRef.current?.focus();
    window.setTimeout(refocus, 0);
    void applySpinCouponRef.current(rawValue).finally(() => window.setTimeout(refocus, 0));
    return true;
  };
  const redeemSpinCouponAfterSave = (saleId: string) => {
    const coupon = spinCouponRef.current;
    spinCouponRef.current = null;
    if (!coupon || !currentOrganization?.id) return;
    void redeemSpinCode(supabase as never, currentOrganization.id, coupon.code, saleId)
      .then((ok) => {
        if (!ok) toast.warning("Spin & Win code not marked used", { description: `${coupon.code} was already used or has expired.` });
      })
      .catch(() => {
        toast.warning("Spin & Win code not marked used", { description: `Mark ${coupon.code} used on the Spin & Win page.` });
      });
  };

  const handlePosBarcodeSubmit = useCallback(() => {
    const rawValue = barcodeInputRef.current?.value?.trim() || searchInput.trim();
    if (!rawValue) return;
    clearPosBarcodeSubmitTimers();
    markSubmitted(rawValue);
    // Spin & Win prize code typed / scanned into the scan box (SW-XXXXX).
    if (takeSpinCodeFromScanBox(rawValue)) return;
    const fastBilling = posRuntimeSettingsRef.current?.pos_quick_price_code === true;
    if (posFastBillingUsesDropdownPick(rawValue, fastBilling)) {
      setOpenProductSearch(true);
      setSearchInput(rawValue);
      if (productSearchResults.length === 0) {
        toast.message("Pick a product from the list", {
          description: "Fast billing: matching products show brand and price — tap a row to add.",
        });
      }
      return;
    }
    if (shouldPosEnterUseExactBarcodeLookup(rawValue)) {
      void searchAndAddProduct(rawValue);
      return;
    }
    void searchAndAddProduct(rawValue);
  }, [clearPosBarcodeSubmitTimers, markSubmitted, searchInput, productSearchResults.length]);

  // Optimized input change handler — manual typing never auto-adds; press Enter (or scan gun Enter suffix).
  const handleBarcodeInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    
    recordKeystroke();
    noteScanBoxTyped(value);
    
    if (dropdownDebounceTimer.current) {
      clearTimeout(dropdownDebounceTimer.current);
      dropdownDebounceTimer.current = null;
    }
    cancelAutoSubmit();
    
    if (value.length >= 2) {
      dropdownDebounceTimer.current = setTimeout(() => {
        setOpenProductSearch(true);
      }, 300);
    } else {
      setOpenProductSearch(false);
      // Keep the same empty list: a new one would redraw the screen on every first character.
      setProductSearchResults((prev) => (prev.length === 0 ? prev : []));
      setIsProductSearchLoading(false);
    }
  }, [recordKeystroke, cancelAutoSubmit, noteScanBoxTyped]);

  useEffect(() => {
    const term = searchInput.trim();

    if (!openProductSearch || term.length < 2 || !currentOrganization?.id) {
      productSearchWasOpenRef.current = false;
      setProductSearchResults([]);
      setIsProductSearchLoading(false);
      return;
    }

    // Opening the dropdown already waited 300 ms (handleBarcodeInputChange), so the
    // first search runs at once. While it stays open, wait for a typing pause so
    // "shirt" is one search, not one per letter.
    const justOpened = !productSearchWasOpenRef.current;
    productSearchWasOpenRef.current = true;

    const requestSeq = ++productSearchSeqRef.current;
    setIsProductSearchLoading(true);

    const runSearch = async () => {
      const variantSelect = POS_VARIANT_LOOKUP_SELECT;
      const isNumeric = /^\d+$/.test(term);

      const baseFilters = (q: any) => {
        q = q
          .eq('organization_id', currentOrganization.id)
          .eq('products.organization_id', currentOrganization.id)
          .eq('products.status', 'active')
          .eq('active', true)
          .is('deleted_at', null)
          .is('products.deleted_at', null);
        if (selectedProductType !== 'all') {
          q = q.eq('products.product_type', selectedProductType);
        }
        return q;
      };

      let allData: any[] = [];
      let tokens: string[] = [];
      let quickPriceCode: { letters: string; price: number } | null = null;

      const fetchVariantsForToken = async (token: string): Promise<Set<string>> => {
        const escToken = token.replace(/[%_,]/g, '');
        const isNumericToken = /^\d+$/.test(escToken);

        const matchedVariantIds = new Set<string>();

        if (isNumericToken) {
          const strictBarcode = isCompleteNumericBarcodeForPosCart(escToken);

          const exactQ = baseFilters(
            supabase.from('product_variants').select(POS_VARIANT_ID_LOOKUP_SELECT),
          ).eq('barcode', escToken);
          const exactRes = await exactQ.limit(500);
          if (exactRes.error) throw exactRes.error;
          if (!exactRes.error && exactRes.data?.length) {
            exactRes.data.forEach((v: { id: string }) => matchedVariantIds.add(v.id));
          } else if (!strictBarcode && !exactRes.error && shouldUsePartialPosBarcodeMatch(escToken)) {
            const partialQ = baseFilters(
              supabase.from('product_variants').select(POS_VARIANT_ID_LOOKUP_SELECT),
            ).ilike('barcode', `%${escToken}%`);
            const partialRes = await partialQ.limit(500);
            if (!partialRes.error && partialRes.data) {
              partialRes.data.forEach((v: { id: string }) => matchedVariantIds.add(v.id));
            }
          }
          // Purchase-label barcode may differ from live master after merge
          if (matchedVariantIds.size === 0 && strictBarcode && canResolvePosPurchaseBarcode(escToken)) {
            try {
              const resolutions = await resolvePurchaseBarcodesForStockReport(
                supabase as unknown as PurchaseBarcodeStockClient,
                currentOrganization.id,
                escToken,
                { exactOnly: true },
              );
              for (const skuId of skuIdsServingScan(resolutions, escToken)) {
                matchedVariantIds.add(skuId);
              }
            } catch (err) {
              if (isJwtExpiredError(err)) throw err;
              console.error('POS dropdown purchase-barcode resolve failed:', err);
            }
          }

          // Complete barcode scan — never widen to name/price partial matches (shared 0040… prefixes).
          if (strictBarcode) {
            return matchedVariantIds;
          }
        }

        const variantOrParts = [
          ...(isNumericToken ? [] : [`barcode.ilike.${pgFilterValue(`%${escToken}%`)}`]),
          `size.ilike.${pgFilterValue(`%${escToken}%`)}`,
          `color.ilike.${pgFilterValue(`%${escToken}%`)}`,
        ];
        if (isPosPriceSearchToken(escToken)) {
          variantOrParts.push(`sale_price.eq.${escToken}`);
          variantOrParts.push(`mrp.eq.${escToken}`);
        }

        // Capped like the other lookups: a short size / colour word ("m") could match thousands.
        const variantQ = baseFilters(
          supabase.from('product_variants').select(POS_VARIANT_ID_LOOKUP_SELECT),
        ).or(variantOrParts.join(',')).limit(500);

        const productQ = supabase
          .from('products')
          .select('id')
          .eq('organization_id', currentOrganization.id)
          .eq('status', 'active')
          .is('deleted_at', null)
          .or(`product_name.ilike.${pgFilterValue(`%${escToken}%`)},brand.ilike.${pgFilterValue(`%${escToken}%`)},category.ilike.${pgFilterValue(`%${escToken}%`)},style.ilike.${pgFilterValue(`%${escToken}%`)},hsn_code.ilike.${pgFilterValue(`%${escToken}%`)},color.ilike.${pgFilterValue(`%${escToken}%`)}`);

        if (selectedProductType !== 'all') {
          productQ.eq('product_type', selectedProductType);
        }

        const [vRes, pRes] = await Promise.all([variantQ, productQ.limit(500)]);
        if (vRes.error) throw vRes.error;
        if (pRes.error) throw pRes.error;

        if (!vRes.error && vRes.data) {
          vRes.data.forEach((v: any) => matchedVariantIds.add(v.id));
        }

        if (!pRes.error && pRes.data && pRes.data.length > 0) {
          const prodIds = pRes.data.map((p: any) => p.id);
          const { data: pVariants, error: pVariantsError } = await supabase
            .from('product_variants')
            .select('id')
            .eq('organization_id', currentOrganization.id)
            .in('product_id', prodIds)
            .eq('active', true)
            .is('deleted_at', null)
            .limit(1000);
          if (pVariantsError) throw pVariantsError;
          if (pVariants) {
            pVariants.forEach((v: any) => matchedVariantIds.add(v.id));
          }
        }

        return matchedVariantIds;
      };

      // "195 1299" / "195-1299": the items of barcode 195 at that price (all its prices when none
      // is at that price). Word by word, "1299" was read as a barcode and the list came up empty.
      const barcodePriceTerm = parsePosBarcodePriceTerm(term);
      let barcodePriceRows: Array<Record<string, unknown>> | null = null;
      if (barcodePriceTerm) {
        const byCode = await resolvePosBarcodeLookupMatches(currentOrganization.id, barcodePriceTerm.code);
        if (requestSeq !== productSearchSeqRef.current) return;
        if (byCode.matches.length > 0) {
          const atPrice = byCode.matches.filter((m) => posVariantHasPrice(m.variant, m.product, barcodePriceTerm.price));
          barcodePriceRows = (atPrice.length > 0 ? atPrice : byCode.matches).map(({ product, variant }) => ({
            ...variant,
            products: product,
          }));
        }
      }

      if (barcodePriceRows) {
        tokens = [barcodePriceTerm!.code];
        allData = barcodePriceRows;
      } else if (isNumeric) {
        tokens = [term];
        if (isCompleteNumericBarcodeForPosCart(term)) {
          const barcodeLookup = await resolvePosBarcodeLookupMatches(
            currentOrganization.id,
            term,
          );
          if (requestSeq !== productSearchSeqRef.current) return;
          if (barcodeLookup.mismatch && barcodeLookup.matches.length === 0) {
            const msg = divergentPurchaseBarcodeMessage(barcodeLookup.mismatch);
            toast.error(msg.title, { description: msg.description });
            allData = [];
          } else {
            allData = barcodeLookup.matches.map(({ product, variant }) => ({
              ...variant,
              products: product,
            }));
          }
        } else {
          const matchedIds = await fetchVariantsForToken(term);
          if (requestSeq !== productSearchSeqRef.current) return;
          if (matchedIds.size === 0) {
            allData = [];
          } else {
            const finalIds = Array.from(matchedIds).slice(0, 50);
            const { data: finalVariants, error } = await baseFilters(
              supabase.from('product_variants').select(variantSelect)
            )
              .in('id', finalIds)
              .order('stock_qty', { ascending: false });
            if (requestSeq !== productSearchSeqRef.current) return;
            if (error) throw error;
            allData = finalVariants || [];
          }
        }
      } else {
        quickPriceCode =
          posRuntimeSettingsRef.current?.pos_quick_price_code === true
            ? parsePosQuickPriceCode(term)
            : null;
        if (quickPriceCode) {
          const hits = await fetchPosQuickPriceCodeMatches(
            currentOrganization.id,
            quickPriceCode.letters,
            quickPriceCode.price,
            variantSelect,
          );
          if (requestSeq !== productSearchSeqRef.current) return;
          allData = hits.map((h) => h.variant);
          tokens = [quickPriceCode.letters, String(quickPriceCode.price)];
        } else {
        const fastBillingSearch =
          posRuntimeSettingsRef.current?.pos_quick_price_code === true;
        const textSearchTerm = fastBillingSearch
          ? expandFastBillingCompoundSearchTerm(term)
          : term;
        // Text / mixed search — reuse sale-order product search (name, brand, style, category, barcode)
        const saleOrderHits = await searchSaleOrderVariants(currentOrganization.id, textSearchTerm);
        if (requestSeq !== productSearchSeqRef.current) return;

        let ids = saleOrderHits.map((r) => r.id).filter(Boolean).slice(0, 50);

        if (ids.length === 0) {
          // Fallback: legacy multi-token AND search
          tokens = textSearchTerm.toLowerCase().split(/\s+/).filter((t) => t.length > 0);

          if (tokens.length === 0) {
            allData = [];
          } else {
            const tokenSets = await Promise.all(tokens.map(fetchVariantsForToken));

            if (requestSeq !== productSearchSeqRef.current) return;

            let intersection = tokenSets[0];
            for (let i = 1; i < tokenSets.length; i++) {
              intersection = new Set([...intersection].filter((id) => tokenSets[i].has(id)));
            }

            ids = Array.from(intersection).slice(0, 50);
          }
        } else {
          tokens = textSearchTerm.toLowerCase().split(/\s+/).filter((t) => t.length > 0);
        }

        if (ids.length === 0) {
          allData = [];
        } else {
          const { data: finalVariants, error } = await baseFilters(
            supabase.from('product_variants').select(variantSelect),
          )
            .in('id', ids)
            .order('stock_qty', { ascending: false });

          if (requestSeq !== productSearchSeqRef.current) return;
          if (error) throw error;
          allData = finalVariants || [];
        }
        }
      }

      const formatted = allData
        .filter((item: any) => {
          const product = item.products;
          if (!product) return false;
          if (product.status !== 'active') return false;
          if (selectedProductType !== 'all' && product.product_type !== selectedProductType) {
            return false;
          }
          // Show matches in dropdown even when out of stock; add-to-cart still validates stock.
          return true;
        })
        .map((item: any) => {
          const p = item.products || {};
          const matches: string[] = [];

          const check = (label: string, value: any) => {
            if (value == null) return;
            const v = String(value).toLowerCase();
            tokens.forEach(tok => {
              if (v.includes(tok) && !matches.includes(label)) matches.push(label);
            });
          };

          check('Name', p.product_name);
          check('Brand', p.brand);
          check('Category', p.category);
          check('Style', p.style);
          check('HSN', p.hsn_code);
          check('Color', item.color || p.color);
          check('Size', item.size);
          check('Barcode', item.barcode);
          if (isNumeric && isCompleteNumericBarcodeForPosCart(term) && !matches.includes('Barcode')) {
            matches.push('Barcode');
          }
          tokens.forEach(tok => {
            if (isPosPriceSearchToken(tok)) {
              if (Number(item.sale_price) === Number(tok) && !matches.includes('Price')) matches.push('Price');
              if (Number(item.mrp) === Number(tok) && !matches.includes('MRP')) matches.push('MRP');
            }
          });

          return {
            product: p,
            variant: item,
            matchedOn: matches,
            displaySalePrice: posVariantEffectiveSalePrice(item, p),
            displayBarcode:
              isNumeric && isCompleteNumericBarcodeForPosCart(term) ? term : item.barcode,
            searchText: `${p.product_name || ''} ${item.size || ''} ${item.color || p.color || ''} ${item.barcode || ''} ${p.brand || ''} ${p.category || ''}`.toLowerCase(),
            quickPriceOverride: undefined as { sale_price: number; mrp: number } | undefined,
          };
        });

      const fastBillingDropdown = posRuntimeSettingsRef.current?.pos_quick_price_code === true;
      if (fastBillingDropdown && quickPriceCode) {
        for (const row of formatted) {
          row.quickPriceOverride = resolvePosQuickPriceCartOverride(
            row.product,
            row.variant,
            quickPriceCode.price,
          );
        }
      }

      setProductSearchResults(formatted);
    };

    const runOfflineSearch = () => {
      const rows = searchCatalogRows(getOfflineCatalogRows(), term, {
        productType: selectedProductType,
        limit: 100,
      });
      setProductSearchResults(
        rows.map((row) => {
          const p = row.products as any;
          const item = { ...row, stock_qty: offlineAvailableStock(row.id).stock } as any;
          return {
            product: p,
            variant: item,
            matchedOn: [],
            displaySalePrice: posVariantEffectiveSalePrice(item, p),
            displayBarcode: item.barcode,
            searchText: `${p.product_name || ''} ${item.size || ''} ${item.color || p.color || ''} ${item.barcode || ''} ${p.brand || ''} ${p.category || ''}`.toLowerCase(),
            quickPriceOverride: undefined as { sale_price: number; mrp: number } | undefined,
          };
        }),
      );
    };

    const startSearch = () => {
      const orgId = currentOrganization.id;
      if (shouldUseOfflineCatalog(orgId)) {
        runOfflineSearch();
        setIsProductSearchLoading(false);
        return;
      }
      withJwtRetry(() => runSearch())
        .catch((error) => {
          if (requestSeq !== productSearchSeqRef.current) return;
          if (isNetworkFailure(error) && offlineCatalogUsable(orgId)) {
            noteNetworkFailure();
            runOfflineSearch();
            return;
          }
          console.error('POS product search failed:', error);
          setProductSearchResults([]);
        })
        .finally(() => {
          if (requestSeq === productSearchSeqRef.current) {
            setIsProductSearchLoading(false);
          }
        });
    };

    if (justOpened) {
      startSearch();
      return;
    }
    const typingPauseTimer = setTimeout(startSearch, POS_PRODUCT_SEARCH_TYPING_PAUSE_MS);
    return () => clearTimeout(typingPauseTimer);
  }, [openProductSearch, searchInput, selectedProductType, currentOrganization?.id]);

  useEffect(() => {
    if (!showQuickServiceDialog || quickServiceProductForAdd || !quickServiceCode || !currentOrganization?.id) {
      if (!showQuickServiceDialog) {
        setQuickServiceDialogDefaultMrp(undefined);
      }
      return;
    }

    let cancelled = false;
    fetchPosVariantByBarcode(currentOrganization.id, quickServiceCode)
      .then((match) => {
        if (cancelled || !match) return;
        setQuickServiceDialogDefaultMrp(resolveServiceVariantDefaultMrp(match.variant));
      })
      .catch(() => {
        if (!cancelled) setQuickServiceDialogDefaultMrp(undefined);
      });

    return () => {
      cancelled = true;
    };
  }, [showQuickServiceDialog, quickServiceCode, quickServiceProductForAdd, currentOrganization?.id]);

  async function searchAndAddProduct(searchTerm: string) {
    const orgId = currentOrganization?.id;
    if (!orgId) return;

    const trimmedTerm = searchTerm.trim();
    if (!trimmedTerm) return;

    // Reject incomplete numeric barcodes — prefix match used to add wrong SKU mid-type.
    // 1–9 and 2–7 digit service codes (10, 18, 501) are complete; leading-zero EAN prefixes are not.
    if (/^\d+$/.test(trimmedTerm) && !isCompleteNumericBarcodeForPosCart(trimmedTerm)) {
      toast.message("Barcode incomplete", {
        description: `Enter at least ${POS_NUMERIC_BARCODE_MIN_LENGTH} digits or press Enter when done.`,
      });
      return;
    }

    if (shouldSwallowPosRepeatBarcodeScan(trimmedTerm)) {
      setSearchInput("");
      focusBarcodeScanInput();
      return;
    }

    if (posSearchAndAddInFlight.has(trimmedTerm)) {
      setSearchInput("");
      focusBarcodeScanInput();
      return;
    }

    posSearchAndAddInFlight.add(trimmedTerm);

    try {
      const fastBilling = posRuntimeSettingsRef.current?.pos_quick_price_code === true;

      // Fast billing name search (e.g. "Jeans") — dropdown pick only, no silent first-hit add.
      if (posFastBillingUsesDropdownPick(trimmedTerm, fastBilling)) {
        setOpenProductSearch(true);
        setSearchInput(trimmedTerm);
        if (productSearchResults.length === 0) {
          toast.message("Pick a product from the list", {
            description: "Matching products show brand and price — click the row to add.",
          });
        }
        return;
      }

      // Fast-counter price-shorthand: "J300" -> name starting with J at ₹300
      // (sale_price or MRP). Org opt-in (Settings → Sale → POS quick price-code).
      const quickCode = posRuntimeSettingsRef.current?.pos_quick_price_code
        ? parsePosQuickPriceCode(trimmedTerm)
        : null;
      if (quickCode) {
        const codeMatches = await fetchPosQuickPriceCodeMatches(
          orgId,
          quickCode.letters,
          quickCode.price,
          POS_VARIANT_LOOKUP_SELECT,
        );
        if (codeMatches.length > 0) {
          const distinctProducts = new Map<string, { product: PosProductRow; variant: PosVariantRow }>();
          for (const m of codeMatches) {
            const product = m.product as PosProductRow;
            const variant = m.variant as PosVariantRow;
            const existing = distinctProducts.get(product.id);
            if (!existing || (Number(variant.stock_qty) || 0) > (Number(existing.variant.stock_qty) || 0)) {
              distinctProducts.set(product.id, { product, variant });
            }
          }
          const choices = Array.from(distinctProducts.values());
          if (choices.length === 1) {
            setSearchInput("");
            const override = resolvePosQuickPriceCartOverride(
              choices[0].product,
              choices[0].variant,
              quickCode.price,
            );
            await addItemToCart(choices[0].product, choices[0].variant, override, "barcode");
            recordPosBarcodeScanSuccess(trimmedTerm);
            return;
          }
          // Ambiguous — more than one product starts with these letters at this price.
          setProductSearchResults(
            choices.map((c) => ({
              product: c.product,
              variant: c.variant,
              quickPriceOverride: resolvePosQuickPriceCartOverride(
                c.product,
                c.variant,
                quickCode.price,
              ),
            })),
          );
          setOpenProductSearch(true);
          setSearchInput(trimmedTerm);
          toast.message("Multiple products match this code", {
            description: `Pick which "${quickCode.letters.toUpperCase()}" product you mean.`,
          });
          return;
        }
        playErrorBeep();
        toast.error("Product not found", {
          description: `No product starting with "${quickCode.letters.toUpperCase()}" at ₹${quickCode.price}. Check the name's first letters and the sale price or MRP.`,
        });
        setSearchInput("");
        focusBarcodeScanInput();
        return;
      }

      // Quick service shortcodes (1-9): open dialog only when no real product has this barcode.
      // A real barcode (shops with 1-digit codes) goes through the lookup below, so several
      // prices on it open the price window like any other barcode.
      if (/^[1-9]$/.test(trimmedTerm)) {
        const shortMatch = await fetchPosVariantByBarcode(orgId, trimmedTerm, mobileERP);
        if (!shortMatch) {
          setQuickServiceCode(trimmedTerm);
          setShowQuickServiceDialog(true);
          setSearchInput("");
          return;
        }
      }

      // Weighing-scale label (Settings → Sale → Weighing scale): item code + weight / price
      // inside the barcode. Not a scale label, or item code not found → the normal lookup below.
      const scaleScan = parseScaleBarcode(
        trimmedTerm,
        readScaleBarcodeConfig((settingsData as { sale_settings?: unknown } | null)?.sale_settings),
      );
      if (scaleScan) {
        let scaleHit: Awaited<ReturnType<typeof fetchPosVariantByBarcode>> = null;
        for (const candidate of scaleItemBarcodeCandidates(scaleScan.itemCode)) {
          scaleHit = await fetchPosVariantByBarcode(orgId, candidate, mobileERP, POS_BARCODE_CART_LOOKUP_EXACT);
          if (scaleHit) break;
        }
        if (scaleHit) {
          const rate = Number(scaleHit.variant.sale_price) || Number(scaleHit.variant.mrp) || 0;
          const qty = scaleQuantity(scaleScan, rate);
          if (qty == null) {
            playErrorBeep();
            toast.error("Scale label: no rate on this item", {
              description: `${scaleHit.product.product_name}: set its sale price to bill a price label.`,
            });
          } else {
            await addWeighedItemToCart(scaleHit.product, scaleHit.variant, qty);
            recordPosBarcodeScanSuccess(trimmedTerm);
          }
          setSearchInput("");
          focusBarcodeScanInput();
          return;
        }
      }

      // Lookup barcode first. Non-serialized accessories (shared EAN) must add/merge
      // even when org IMEI min-length would reject a 13-digit retail code.
      // Branded EANs may exist at multiple MRP tiers — ask the cashier to pick.
      // "195 1499" / "195-1499": barcode + sale price. A code that is itself a barcode with a
      // hyphen ("AB-12") is looked up whole first.
      const barcodePrice = parsePosBarcodePriceTerm(trimmedTerm);
      let lookupCode = trimmedTerm;
      let barcodeLookup = barcodePrice?.spaced ? null : await resolvePosBarcodeLookupMatches(orgId, trimmedTerm);
      let priceFilter: number | null = null;
      if (barcodePrice && (!barcodeLookup || barcodeLookup.matches.length === 0)) {
        const byCode = await resolvePosBarcodeLookupMatches(orgId, barcodePrice.code);
        if (byCode.matches.length > 0) {
          barcodeLookup = byCode;
          lookupCode = barcodePrice.code;
          priceFilter = barcodePrice.price;
        }
      }
      if (!barcodeLookup) barcodeLookup = await resolvePosBarcodeLookupMatches(orgId, trimmedTerm);
      if (barcodeLookup.mismatch && barcodeLookup.matches.length === 0) {
        playErrorBeep();
        const msg = divergentPurchaseBarcodeMessage(barcodeLookup.mismatch);
        toast.error(msg.title, { description: msg.description });
        setSearchInput("");
        setProductSearchResults([]);
        setOpenProductSearch(false);
        focusBarcodeScanInput();
        return;
      }
      let exactBarcodeMatches = barcodeLookup.matches;
      if (exactBarcodeMatches.length > 1) {
        const seen = new Set<string>();
        exactBarcodeMatches = exactBarcodeMatches.filter((m) => {
          if (seen.has(m.variant.id)) return false;
          seen.add(m.variant.id);
          return true;
        });
      }
      if (priceFilter != null) {
        const atPrice = exactBarcodeMatches.filter((m) => posVariantHasPrice(m.variant, m.product, priceFilter!));
        if (atPrice.length > 0) {
          exactBarcodeMatches = atPrice;
        } else {
          playErrorBeep();
          if (exactBarcodeMatches.length <= 1) {
            // One item, at another price: nothing is added (the cashier typed a price on purpose).
            const only = exactBarcodeMatches[0];
            const its = only ? Number(only.variant.sale_price) || Number(only.variant.mrp) || 0 : 0;
            toast.error(`Barcode ${lookupCode} has no item at ₹${priceFilter}`, {
              description: its > 0 ? `Its price is ₹${its}. Check the tag, or scan the barcode alone.` : "Check the tag, or scan the barcode alone.",
            });
            setSearchInput("");
            focusBarcodeScanInput();
            return;
          }
          toast.error(`Barcode ${lookupCode} has no item at ₹${priceFilter}`, { description: "Pick its price from the list." });
        }
      }
      let barcodeMatch:
        | { product: PosProductRow; variant: PosVariantRow; remappedLiveBarcode?: string }
        | null = null;

      if (exactBarcodeMatches.length > 1) {
        const picker = resolveBarcodeScanPicker(exactBarcodeMatches, (m) =>
          Number(m.variant.stock_qty || 0) > 0 ||
          !isStockTrackedPosProduct(m.product) ||
          productRequiresImei(m.product, mobileERP),
        );
        if (picker.showMrpDialog) {
          setMrpTierPicker({ barcode: lookupCode, choices: picker.mrpDialogChoices });
          setSearchInput("");
          setOpenProductSearch(false);
          return;
        }
        if (picker.showProductPicker) {
          setProductSearchResults(
            picker.productPickerChoices.map((m) => {
              const p = m.product;
              const v = m.variant;
              const tier = posVariantDisplayMrp(v, p);
              return {
                product: p,
                variant: v,
                searchText: `${p.product_name} ${v.size} ${v.barcode} ${tier}`,
                matchLabels: ["Barcode", tier > 0 ? `₹${tier}` : "Price"].filter(Boolean),
              };
            }),
          );
          setOpenProductSearch(true);
          setSearchInput(trimmedTerm);
          toast.message("Multiple products share this barcode", {
            description: "Pick the correct product from the list.",
          });
          return;
        }
        barcodeMatch = picker.autoPick;
      } else if (exactBarcodeMatches.length === 1) {
        barcodeMatch = exactBarcodeMatches[0];
      } else {
        // The lookup above already asked the item master for every form of this code.
        barcodeMatch = await fetchPosVariantByBarcode(orgId, trimmedTerm, mobileERP, {
          ...POS_BARCODE_CART_LOOKUP_EXACT,
          skipMasterExact: true,
        });
      }

      if (barcodeMatch) {
        const prod = barcodeMatch.product;
        const dbVariant = barcodeMatch.variant;
        const stockQty = dbVariant.stock_qty || 0;
        const needsImei = productRequiresImei(prod, mobileERP);

        if (needsImei) {
          if (!validateIMEI(trimmedTerm, mobileERP.imei_min_length, mobileERP.imei_max_length)) {
            toast.error("Invalid IMEI", { description: `Please scan a valid barcode (${mobileERP.imei_min_length}-${mobileERP.imei_max_length} characters)` });
            setSearchInput("");
            focusBarcodeScanInput();
            return;
          }
          const universalWarning = getUniversalCodeScanWarning(trimmedTerm);
          if (universalWarning) {
            toast.warning("Possible wrong barcode", { description: universalWarning });
          }
        }

        setSearchInput("");
        setProductSearchResults([]);
        setOpenProductSearch(false);
        if (barcodeMatch.remappedLiveBarcode) {
          toast.info("Matched purchase barcode", {
            description: `Label ${trimmedTerm} → live SKU ${barcodeMatch.remappedLiveBarcode} (${prod.product_name})`,
          });
        }
        // Serialized units are unique pieces — a zero-stock IMEI is already sold.
        if (stockQty + editFreedQty(dbVariant.id) > 0 || ((allowNegativeStock || !isStockTrackedPosProduct(prod)) && !needsImei)) {
          // Same barcode again → addItemToCart merges qty (+1), not a duplicate line.
          await addItemToCart(prod, dbVariant, undefined, 'barcode');
          recordPosBarcodeScanSuccess(trimmedTerm);
          return;
        }

        openStockIssueDialog(
          buildInsufficientStockIssue(prod.product_name, dbVariant.size, 1, stockQty),
          { productId: prod.id, productName: prod.product_name },
        );
        return;
      }

      // No variant match — Mobile ERP IMEI format gate before name / legacy fallback
      if (mobileERP.enabled && mobileERP.imei_scan_enforcement) {
        if (!validateIMEI(trimmedTerm, mobileERP.imei_min_length, mobileERP.imei_max_length)) {
          toast.error("Invalid IMEI", { description: `Please scan a valid barcode (${mobileERP.imei_min_length}-${mobileERP.imei_max_length} characters)` });
          setSearchInput("");
          focusBarcodeScanInput();
          return;
        }
        const universalWarning = getUniversalCodeScanWarning(trimmedTerm);
        if (universalWarning) {
          toast.warning("Possible wrong barcode", { description: universalWarning });
        }
      }

      // Try product name search via DB if not IMEI mode (standard orgs — fast billing uses dropdown).
      // Never treat pure numeric input as a name — that path is barcode-only.
      if (
        !isPosPureNumericSearchTerm(trimmedTerm) &&
        !(mobileERP.enabled && mobileERP.imei_scan_enforcement) &&
        !posRuntimeSettingsRef.current?.pos_quick_price_code
      ) {
        const { data: nameResults, error: nameError } = await withJwtRetry(() =>
          supabase
            .from('product_variants')
            .select(POS_VARIANT_LOOKUP_SELECT)
            .eq('organization_id', orgId)
            .eq('products.organization_id', orgId)
            .ilike('products.product_name', `%${trimmedTerm}%`)
            .is('deleted_at', null)
            .is('products.deleted_at', null)
            .eq('products.status', 'active')
            .gt('stock_qty', 0)
            .limit(1),
        );

        if (nameError) throw nameError;

        if (nameResults && nameResults.length > 0) {
          const match = nameResults[0] as any;
          const prod = match.products;
          setSearchInput("");
          await addItemToCart(prod, match, undefined, 'manual');
          return;
        }

        const unavailableMatch = await fetchUnavailablePosVariantByProductName(
          orgId,
          trimmedTerm,
          selectedProductType,
        );
        if (unavailableMatch) {
          setSearchInput("");
          if (allowNegativeStock) {
            await addItemToCart(unavailableMatch.product, unavailableMatch.variant, undefined, 'manual');
            return;
          }
          openStockIssueDialog(
            buildInsufficientStockIssue(
              unavailableMatch.product.product_name,
              unavailableMatch.variant.size,
              1,
              Number(unavailableMatch.variant.stock_qty || 0),
            ),
            { productId: unavailableMatch.product.id, productName: unavailableMatch.product.product_name },
          );
          return;
        }
      }

      // Fallback: search purchase_items for IMEI barcode (for legacy IMEI purchases).
      // Scope to current org via purchase_bills — purchase_items has no organization_id column.
      if (mobileERP.enabled) {
        const { data: purchaseItem, error: purchaseError } = await withJwtRetry(() =>
          supabase
            .from('purchase_items')
            .select('sku_id, barcode, product_name, size, purchase_bills!inner(organization_id)')
            .eq('purchase_bills.organization_id', orgId)
            .is('purchase_bills.deleted_at', null)
            .eq('barcode', trimmedTerm)
            .is('deleted_at', null)
            .limit(1)
            .maybeSingle(),
        );

        if (purchaseError) throw purchaseError;

        if (purchaseItem?.sku_id) {
          // Same products.status gate as fetchPosVariantByBarcode — legacy IMEI→sku
          // must not re-open deactivated masters that still have units on hand.
          // Do not gate product_variants.active here (semantics held).
          const { data: variant, error: variantError } = await withJwtRetry(() =>
            supabase
              .from('product_variants')
              .select(POS_VARIANT_LOOKUP_SELECT)
              .eq('id', purchaseItem.sku_id)
              .eq('organization_id', orgId)
              .eq('products.organization_id', orgId)
              .eq('products.status', 'active')
              .is('deleted_at', null)
              .is('products.deleted_at', null)
              .maybeSingle(),
          );

          if (variantError) throw variantError;

          const typedVariant = variant as unknown as PosVariantRow & { products?: PosProductRow };
          if (typedVariant?.products) {
            const prod = typedVariant.products;
            setSearchInput("");
            const variantWithIMEI = { ...typedVariant, barcode: trimmedTerm };
            const stockQty = Number(typedVariant.stock_qty || 0);
            if (isStockTrackedPosProduct(prod) && stockQty <= 0) {
              openStockIssueDialog(
                buildInsufficientStockIssue(prod.product_name, typedVariant.size, 1, stockQty),
                { productId: prod.id, productName: prod.product_name },
              );
              return;
            }
            await addItemToCart(prod, variantWithIMEI, undefined, 'barcode');
            recordPosBarcodeScanSuccess(trimmedTerm);
            return;
          }
        }
      }

      setSearchInput("");
      setProductSearchResults([]);
      playErrorBeep();
      toast.error("Product not found", {
        description: `No active product for barcode ${trimmedTerm}. Check service barcode on product master.`,
      });
      focusBarcodeScanInput();
    } catch (error: any) {
      console.error('POS scan/search failed:', error);
      toast.error(isJwtExpiredError(error) ? 'Session expired' : 'Lookup failed', {
        description: isJwtExpiredError(error)
          ? 'Please sign in again, then scan the product once more.'
          : error.message || 'Could not search products. Try again.',
      });
      focusBarcodeScanInput();
    } finally {
      posSearchAndAddInFlight.delete(trimmedTerm);
      setIsProductSearchLoading(false);
    }
  }

  const handleQuickServiceAdd = useCallback(async ({
    code,
    quantity,
    mrp,
    discountAmount,
    description,
  }: {
    code: string;
    quantity: number;
    mrp: number;
    discountAmount?: number;
    description?: string;
  }) => {
    const closeDialog = () => {
      setShowQuickServiceDialog(false);
      setQuickServiceCode("");
      setQuickServiceProductForAdd(null);
      setTimeout(() => barcodeInputRef.current?.focus(), 100);
    };

    const applyDiscRsToServiceItem = (item: CartItem, discRs?: number): CartItem => {
      // Garment/service GST auto-bump must run on every add — not only when a
      // line discount was also entered. It used to sit behind the `!discRs`
      // early return below, so a service added at a price above the org's
      // threshold with no discount kept the product master's slab GST (e.g.
      // 5%) instead of bumping to 18% at add-time.
      let working = item;
      if (discRs && discRs > 0) {
        const baseAmount = item.mrp * item.quantity;
        const mappedPercent = baseAmount > 0 ? Math.min(100, (discRs / baseAmount) * 100) : 0;
        working = {
          ...item,
          discountPercent: Number(mappedPercent.toFixed(4)),
          discountAmount: 0,
          rateAuthority: "discount" as const,
        };
      }
      const withGst = applyPosGarmentGstToItem(working, garmentGstSettings);
      return { ...withGst, netAmount: calculatePosCartLineNet(withGst) };
    };

    const finishQuickServiceAdd = (newItem: CartItem, lineDiscountRs?: number) => {
      let itemToAdd = applyDiscRsToServiceItem(newItem, lineDiscountRs);
      if (posPerLineSalesman) {
        itemToAdd = withDefaultLineSalesman(itemToAdd, selectedSalesman);
      }
      const existingIndex = findPosServiceMergeIndex(itemsRef.current, {
        barcode: itemToAdd.barcode,
        variantId: itemToAdd.variantId,
        mrp: itemToAdd.mrp,
        unitCost: itemToAdd.unitCost,
        itemNotes: itemToAdd.itemNotes,
      });

      if (existingIndex >= 0) {
        const mergedLineId = itemsRef.current[existingIndex]?.id;
        setItems((prev) => {
          const updated = [...prev];
          const merged = {
            ...updated[existingIndex],
            // Round so 0.5 + 0.3 stays 0.8 (not 0.7999…) for decimal service qty.
            quantity: Math.round((updated[existingIndex].quantity + itemToAdd.quantity) * 1000) / 1000,
          };
          updated[existingIndex] = applyDiscRsToServiceItem(merged, lineDiscountRs);
          return updated;
        });
        if (mergedLineId) bumpCartHighlight(mergedLineId);
      } else {
        setItems((prev) => [...prev, itemToAdd]);
        bumpCartHighlight(itemToAdd.id);
      }

      playSuccessBeep();
      closeDialog();
    };

    // Pre-identified product (barcode scan service, or goods qty dialog from dropdown)
    if (quickServiceProductForAdd) {
      const { product, variant } = quickServiceProductForAdd;
      if (blockSettlementLockedVariant(variant, product.product_name || "Product", variant.barcode || code)) {
        return;
      }

      const isServiceProduct = product.product_type === "service";

      if (!isServiceProduct) {
        const masterSalePrice = parseFloat(String(variant.sale_price || 0)) || 0;
        const rawMrp = variant.mrp ? parseFloat(String(variant.mrp)) : 0;
        const masterMrp = rawMrp > 0 ? rawMrp : masterSalePrice;
        const defaultPrice = resolveGoodsQtyDialogDefaultPrice(variant, grossBasis);
        const overridePrice =
          Math.abs(mrp - defaultPrice) > 0.01
            ? { sale_price: mrp, mrp: Math.max(masterMrp, mrp) }
            : undefined;
        // Same SKU at another price is its own line.
        const pickedKey = posPickedPriceKey(overridePrice);

        const beforeIdx = findPosGoodsMergeIndex(itemsRef.current, variant.id, pickedKey);
        const beforeQty = beforeIdx >= 0 ? itemsRef.current[beforeIdx].quantity : 0;
        const targetQty = beforeQty > 0 ? beforeQty + quantity : quantity;
        // Stock covers every line of this SKU, not only the one being changed.
        const stockQtyNeeded = posCartQtyForVariant(itemsRef.current, variant.id) - beforeQty + targetQty;

        const stockCheck = await checkStock(variant.id, stockQtyNeeded, editFreedQty(variant.id));
        if (!stockCheck.isAvailable) {
          openStockIssueDialog(
            buildInsufficientStockIssue(stockCheck.productName, stockCheck.size, stockQtyNeeded, stockCheck.availableStock),
            stockCheck.availableStock <= 0 ? { productId: product.id, productName: stockCheck.productName } : undefined,
          );
          return;
        }

        const brandDiscount = getBrandDiscountForProduct(product.brand, product.product_name);
        hasManuallyAddedNewItemRef.current = true;
        const addResult = billingAddLine({
          product,
          variant,
          overridePrice,
          brandDiscountPercent: brandDiscount,
        });

        const lineIdx = findPosGoodsMergeIndex(itemsRef.current, variant.id, pickedKey);
        if (lineIdx < 0) {
          playErrorBeep();
          return;
        }

        if (itemsRef.current[lineIdx].quantity !== targetQty) {
          billingUpdateQty(lineIdx, targetQty);
        }

        if (discountAmount && discountAmount > 0) {
          billingUpdateDiscountAmount(lineIdx, discountAmount);
        }

        if (description) {
          const lineId = itemsRef.current[lineIdx]?.id;
          if (lineId) {
            setItems((prev) =>
              prev.map((it) => (it.id === lineId ? { ...it, itemNotes: description } : it)),
            );
          }
        }

        const highlightId = addResult.mergedItemId || addResult.addedItemId;
        if (highlightId) {
          stampDefaultSalesmanOnLine(highlightId);
          bumpCartHighlight(highlightId);
        }
        playSuccessBeep();
        closeDialog();
        setOpenProductSearch(false);
        setSearchInput("");
        focusBarcodeScanInput();
        return;
      }

      const baseServiceGst = product.sale_gst_percent || product.gst_per || 0;
      const newItem: CartItem = {
        id: `service-${variant.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        barcode: variant.barcode || code,
        productName: product.product_name,
        baseProductName: product.product_name,
        size: variant.size || '-',
        color: variant.color || product.color || '',
        quantity,
        mrp,
        originalMrp: null,
        purchaseGstPer: product.purchase_gst_percent ?? product.gst_per ?? baseServiceGst,
        gstPer: baseServiceGst,
        discountPercent: 0,
        discountAmount: 0,
        unitCost: mrp,
        netAmount: quantity * mrp,
        productId: product.id,
        variantId: variant.id,
        purPrice: Number(variant.pur_price) || 0,
        hsnCode: product.hsn_code || '',
        productType: 'service',
        itemNotes: description || null,
      };
      finishQuickServiceAdd(newItem, discountAmount);
      return;
    }

    // Existing shortcode logic (1-9) — find product by barcode
    let productName = `Service Item ${code}`;
    let productId = '';
    let variantId = '';
    let matchedServiceGst = 0;
    let matchedPurPrice = 0;
    if (currentOrganization?.id) {
      try {
        const match = await fetchPosVariantByBarcode(currentOrganization.id, code);
        if (match) {
          productName = match.product.product_name as string;
          productId = match.product.id as string;
          variantId = match.variant.id as string;
          matchedServiceGst = Number(match.product.sale_gst_percent || match.product.gst_per || 0);
          matchedPurPrice = Number(match.variant.pur_price) || 0;
        }
      } catch (error) {
        console.error('Quick service lookup failed:', error);
        toast.error(isJwtExpiredError(error) ? 'Session expired' : 'Lookup failed', {
          description: isJwtExpiredError(error)
            ? 'Please sign in again, then add the service once more.'
            : 'Could not resolve service product. Try again.',
        });
        return;
      }
    }

    // If no matching product found, we cannot save to sale_items (product_id/variant_id are required UUID columns)
    if (!productId || !variantId) {
      playErrorBeep();
      setShowQuickServiceDialog(false);
      setQuickServiceCode("");
      return;
    }

    if (blockSettlementLockedVariant({ id: variantId }, productName, code)) {
      return;
    }

    const newItem: CartItem = {
      id: `service-${code}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      barcode: code,
      productName,
      size: '-',
      color: '',
      quantity,
      mrp,
      originalMrp: null,
      purchaseGstPer: matchedServiceGst,
      gstPer: matchedServiceGst,
      discountPercent: 0,
      discountAmount: 0,
      unitCost: mrp,
      netAmount: quantity * mrp,
      productId,
      variantId,
      purPrice: matchedPurPrice,
      hsnCode: '',
      productType: 'service',
      itemNotes: description || null,
    };
    finishQuickServiceAdd(newItem, discountAmount);
  }, [
    setItems,
    playSuccessBeep,
    playErrorBeep,
    currentOrganization?.id,
    toast,
    quickServiceProductForAdd,
    bumpCartHighlight,
    garmentGstSettings,
    blockSettlementLockedVariant,
    billingAddLine,
    billingUpdateQty,
    billingUpdateDiscountAmount,
    grossBasis,
    getBrandDiscountForProduct,
    checkStock,
    openStockIssueDialog,
    buildInsufficientStockIssue,
    focusBarcodeScanInput,
  ]);

  /** Batch & expiry: warn (default) or block when the stock that sells next has expired. Off: no await at all. */
  const expiryGateOn = readExpirySettings(settingsData).action !== "off";
  const passExpiredStockGate = (product: { product_name?: string | null; name?: string | null }, variant: { id?: string | null; size?: string | null }) =>
    expiredStockGate({
      db: supabase as unknown as BatchExpiryDb,
      orgId: currentOrganization?.id,
      settings: settingsData,
      variantId: variant.id,
      productName: `${product.product_name || product.name || "Item"}${variant.size && variant.size !== "None" ? ` ${variant.size}` : ""}`,
      todayYmd: istCalendarYmd(),
      notify: (kind, message) => (kind === "block" ? toast.error(message, { duration: 6000 }) : toast.warning(message, { duration: 5000 })),
    });

  const addItemToCart = async (
    product: any,
    variant: any,
    overridePrice?: { sale_price: number; mrp: number },
    addSource: 'manual' | 'barcode' = 'manual'
  ) => {
    // Block variants currently in an open Stock Settlement session
    if (blockSettlementLockedVariant(variant, product.product_name || product.name || "Product", variant.barcode || "")) {
      return;
    }
    // Packet barcodes: a packet line (e.g. 5 pcs) goes on the bill with its pieces, and a
    // repeat scan adds another packet. Same path as a scale label's weight.
    if (
      product.product_type !== 'service' &&
      !overridePrice &&
      readPacketBarcodesEnabled((settingsData as { purchase_settings?: unknown } | null)?.purchase_settings)
    ) {
      const packPcs = await packPcsLookupRef.current!.get(variant.id, variant);
      if (packPcs) {
        await addWeighedItemToCart(product, variant, packPcs);
        setOpenProductSearch(false);
        setSearchInput("");
        focusBarcodeScanInput();
        return;
      }
    }
    if (product.product_type !== 'service' && expiryGateOn && !(await passExpiredStockGate(product, variant))) return;

    // Service products: merge same barcode + price into one line; different MRP stays separate (saree pieces).
    const isServiceProduct = product.product_type === 'service';

    // Regular goods from search dropdown or barcode scan: optional qty/discount dialog
    // (Trendzo opt-in). IMEI / serial units stay one piece per scan.
    if (
      !isServiceProduct &&
      (addSource === "manual" || !productRequiresImei(product, mobileERP)) &&
      isPosGoodsAskQtyDialogEnabled((settingsData as any)?.sale_settings) &&
      !overridePrice
    ) {
      setQuickServiceCode(variant.barcode || product.product_name);
      setQuickServiceProductForAdd({ product, variant });
      setQuickServiceDialogDefaultMrp(resolveGoodsQtyDialogDefaultPrice(variant, grossBasis));
      setShowQuickServiceDialog(true);
      setSearchInput("");
      setOpenProductSearch(false);
      return;
    }

    // Service products: ask for actual price before adding — unless the org turned
    // the quick-entry dialog OFF (Settings → Product), in which case we add the item
    // straight to the cart using the price already defined at product entry.
    if (isServiceProduct && !overridePrice) {
      const serviceQuickEntryEnabled =
        (settingsData as any)?.product_settings?.service_quick_entry_dialog !== false;
      const svcSalePrice = parseFloat(variant.sale_price || 0) || 0;
      const svcMrp = resolveServiceVariantDefaultMrp(variant);
      const hasPredefinedPrice = svcMrp > 0 || svcSalePrice > 0;

      // Default behaviour, or fall back to the dialog when no price was defined.
      if (serviceQuickEntryEnabled || !hasPredefinedPrice) {
        setQuickServiceCode(variant.barcode || product.product_name);
        setQuickServiceProductForAdd({ product, variant });
        setShowQuickServiceDialog(true);
        setSearchInput("");
        return;
      }

      // Dialog disabled + price predefined → add directly using the master price.
      setSearchInput("");
      await addItemToCart(
        product,
        variant,
        { sale_price: svcSalePrice || svcMrp, mrp: svcMrp || svcSalePrice },
        addSource,
      );
      return;
    }
    
    let existingItemIndex = -1;
    if (isServiceProduct && overridePrice) {
      const svcMrp = overridePrice.mrp || overridePrice.sale_price;
      const svcUnit = overridePrice.sale_price || svcMrp;
      existingItemIndex = findPosServiceMergeIndex(itemsRef.current, {
        barcode: variant.barcode || '',
        variantId: variant.id,
        mrp: svcMrp,
        unitCost: svcUnit,
      });
    } else if (!isServiceProduct) {
      // A line picked at another price (price window / last purchase) is not this line.
      existingItemIndex = findPosGoodsMergeIndex(itemsRef.current, variant.id, posPickedPriceKey(overridePrice));
    }

    if (existingItemIndex >= 0) {
      // Real-time stock validation before incrementing (skip for service — unlimited virtual stock)
      const newQty = itemsRef.current[existingItemIndex].quantity + 1;
      if (!isServiceProduct) {
        // All lines of this SKU count (one SKU can be on two lines at two prices).
        const stockQtyNeeded = posCartQtyForVariant(itemsRef.current, variant.id) + 1;
        const stockCheck = await checkStock(
          variant.id,
          stockQtyNeeded,
          editFreedQty(variant.id),
          posJustReadVariantStock(product, variant),
        );

        if (!stockCheck.isAvailable) {
          openStockIssueDialog(
            buildInsufficientStockIssue(stockCheck.productName, stockCheck.size, stockQtyNeeded, stockCheck.availableStock),
            stockCheck.availableStock <= 0 ? { productId: product.id, productName: stockCheck.productName } : undefined,
          );
          setSearchInput("");
          return;
        }
      }

      // Play success beep for quantity increment
      playSuccessBeep();

      const mergedLineId = itemsRef.current[existingItemIndex]?.id;

      // Increment quantity if already in cart — via billing engine
      billingUpdateQty(existingItemIndex, newQty);
      if (mergedLineId) bumpCartHighlight(mergedLineId);
    } else {
      // Real-time stock validation before adding new item (skip for service)
      if (!isServiceProduct) {
        const stockQtyNeeded = posCartQtyForVariant(itemsRef.current, variant.id) + 1;
        const stockCheck = await checkStock(
          variant.id,
          stockQtyNeeded,
          editFreedQty(variant.id),
          posJustReadVariantStock(product, variant),
        );

        if (!stockCheck.isAvailable) {
          openStockIssueDialog(
            buildInsufficientStockIssue(stockCheck.productName, stockCheck.size, stockQtyNeeded, stockCheck.availableStock),
            stockCheck.availableStock <= 0 ? { productId: product.id, productName: stockCheck.productName } : undefined,
          );
          setSearchInput("");
          return;
        }
      }
      
      // Check if last_purchase prices differ from master prices
      const masterSalePrice = parseFloat(variant.sale_price || 0);
      // Use sale_price as MRP fallback when MRP is 0 or null
      const rawMrp = variant.mrp ? parseFloat(variant.mrp) : 0;
      const masterMrp = rawMrp > 0 ? rawMrp : masterSalePrice;
      const lastPurchaseSalePrice = variant.last_purchase_sale_price ? parseFloat(variant.last_purchase_sale_price) : null;
      const lastPurchaseMrp = variant.last_purchase_mrp ? parseFloat(variant.last_purchase_mrp) : null;

      const scanPriceSource = resolveSaleScanPriceSource({
        orgSlug: currentOrganization?.slug,
        askPriceOnScan: (settingsData as any)?.sale_settings?.ask_price_on_scan ?? true,
        autoUseLastPurchasePrice: (settingsData as any)?.sale_settings?.auto_use_last_purchase_price,
      });
      if (
        !overridePrice &&
        shouldApplyLastPurchaseScanOverride({
          scanPriceSource,
          posUsesMrpAsPrice: grossBasis === "mrp",
        })
      ) {
        const picked = pickLastPurchaseScanPrice({
          masterSalePrice,
          masterMrp,
          lastPurchaseSalePrice,
          lastPurchaseMrp,
        });
        if (picked) {
          overridePrice = picked;
        }
      }
      
      // If no override provided and last purchase prices differ, show dialog (unless disabled in settings)
      const askPriceOnScan = scanPriceSource === "ask";
      if (
        shouldPromptPosPriceSelection({
          askPriceOnScan,
          hasOverridePrice: !!overridePrice,
          posUsesMrpAsPrice: grossBasis === "mrp",
          masterSalePrice,
          masterMrp,
          lastPurchaseSalePrice,
          lastPurchaseMrp,
        })
      ) {
        setPendingPriceSelection({
          product,
          variant,
          masterPrice: {
            sale_price: masterSalePrice,
            mrp: masterMrp,
            date: variant.updated_at ? new Date(variant.updated_at) : undefined,
          },
          lastPurchasePrice: { 
            sale_price: lastPurchaseSalePrice, 
            mrp: lastPurchaseMrp || lastPurchaseSalePrice,
            date: variant.last_purchase_date ? new Date(variant.last_purchase_date) : undefined
          }
        });
        setShowPriceSelectionDialog(true);
        return;
      }
      
      // Brand-wise always applies when configured (even if customer master Disc % is set).
      // Master is bill-level flat only when there are zero brand-discount rows.
      const brandDiscount = getBrandDiscountForProduct(product.brand, product.product_name);

      hasManuallyAddedNewItemRef.current = true;
      const addResult = billingAddLine({
        product,
        variant,
        overridePrice,
        brandDiscountPercent: brandDiscount,
      });
      const highlightId = addResult.mergedItemId || addResult.addedItemId;
      if (highlightId) {
        stampDefaultSalesmanOnLine(highlightId);
        bumpCartHighlight(highlightId);
      }

      // Play success beep for new item added
      playSuccessBeep();
      
      // Show toast if brand discount was applied (quirk: may toast even when mrp basis zeros Disc%).
      if (brandDiscount > 0) {
        toast.success(`Brand discount applied: ${brandDiscount}%`, { description: `${product.brand} discount for this customer` });
      }
    }
    
    // Close search dropdown and clear input
    setOpenProductSearch(false);
    setSearchInput("");
    focusBarcodeScanInput();
  };

  /**
   * Add a weighed item from a scale label: the weight is the quantity (merges onto the same
   * item's line). Skips the qty window and price prompts — the label already says how much.
   */
  const addWeighedItemToCart = async (product: PosProductRow, variant: PosVariantRow, weight: number) => {
    if (blockSettlementLockedVariant(variant, product.product_name || "Product", variant.barcode || "")) return;
    if (expiryGateOn && !(await passExpiredStockGate(product, variant))) return;
    const beforeIdx = findPosGoodsMergeIndex(itemsRef.current, variant.id, "");
    const beforeQty = beforeIdx >= 0 ? itemsRef.current[beforeIdx].quantity : 0;
    const targetQty = Math.round((beforeQty + weight) * 1000) / 1000;
    if (isStockTrackedPosProduct(product)) {
      const stockQtyNeeded = posCartQtyForVariant(itemsRef.current, variant.id) - beforeQty + targetQty;
      const stockCheck = await checkStock(
        variant.id,
        stockQtyNeeded,
        editFreedQty(variant.id),
        posJustReadVariantStock(product, variant),
      );
      if (!stockCheck.isAvailable) {
        openStockIssueDialog(
          buildInsufficientStockIssue(stockCheck.productName, stockCheck.size, stockQtyNeeded, stockCheck.availableStock),
          stockCheck.availableStock <= 0 ? { productId: product.id, productName: stockCheck.productName } : undefined,
        );
        return;
      }
    }
    hasManuallyAddedNewItemRef.current = true;
    if (beforeIdx < 0) {
      billingAddLine({
        product,
        variant,
        brandDiscountPercent: getBrandDiscountForProduct(String(product.brand ?? ""), String(product.product_name ?? "")),
      });
    }
    const lineIdx = findPosGoodsMergeIndex(itemsRef.current, variant.id, "");
    if (lineIdx < 0) {
      playErrorBeep();
      return;
    }
    if (itemsRef.current[lineIdx].quantity !== targetQty) billingUpdateQty(lineIdx, targetQty);
    const lineId = itemsRef.current[lineIdx]?.id;
    if (lineId) {
      if (beforeIdx < 0) stampDefaultSalesmanOnLine(lineId);
      bumpCartHighlight(lineId);
    }
    playSuccessBeep();
  };

  const handlePosProductPick = useCallback(
    (product: PosProductRow, variant: PosVariantRow, quickOverride?: { sale_price: number; mrp: number }) => {
      void addItemToCart(product, variant, quickOverride);
    },
    // addItemToCart is stable enough for pick handler; eslint may warn on exhaustive deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Handle price selection from dialog
  const handlePriceSelection = (source: "master" | "last_purchase", prices: { sale_price: number; mrp: number }) => {
    if (pendingPriceSelection) {
      hasManuallyAddedNewItemRef.current = true;
      void addItemToCart(pendingPriceSelection.product, pendingPriceSelection.variant, prices, 'manual');
      setPendingPriceSelection(null);
      setShowPriceSelectionDialog(false);
    }
  };

  // Totals from headless engine (aliases preserve existing POSSales call sites).
  const totals = {
    quantity: billingTotals.quantity,
    mrp: billingTotals.mrp,
    discount: billingTotals.discount,
    subtotal: billingTotals.subtotal,
    savings: billingTotals.savings,
    billAmount: billingTotals.billAmount,
  };
  const flatDiscountAmount = billingTotals.flatDiscountAmount;
  const flatDiscountPercent = billingTotals.flatDiscountPercent;
  const flatDiscountCapped = billingTotals.flatDiscountCapped;
  const maxFlatDiscountForGross = billingTotals.maxFlatDiscountForGross;
  const amountBeforeRoundOff = billingTotals.amountBeforeRoundOff;
  const calculatedRoundOff = billingTotals.calculatedRoundOff;
  const pointsRedemptionValue = billingTotals.pointsRedemptionValue;
  const finalAmount = billingTotals.finalAmount;
  // The bill's discounts, for the shop's "no points on a discounted bill" option.
  const pointsBillDiscount = billDiscountForPoints(items, flatDiscountAmount);
  const posCrmPointsForPrint = crmPointsPrintSnapshot({
    crmEnabled: isPointsEnabled,
    customerId,
    balanceBefore: customerPointsData?.balance || 0,
    pointsToRedeem,
    pointsEarned: calculatePoints(finalAmount, pointsBillDiscount),
  });
  const amountBeforeCredit = billingTotals.amountBeforeCredit;
  const posGst = {
    taxableSubtotal: billingTotals.taxableSubtotal,
    totalGst: billingTotals.totalGst,
  };
  /** Max S/R that keeps bill net ≥ 0 (gross/subtotal after other discounts/credits). */
  const maxSrFromBill = billingMaxSrFromBill;

  const liveMargin = useMemo(
    () => computePosLiveMargin({ items, billNet: finalAmount }),
    [items, finalAmount],
  );

  const removeItem = (index: number) => {
    billingRemoveLine(index);
    // Keep focus on barcode search bar
    setTimeout(() => barcodeInputRef.current?.focus(), 50);
  };

  const updateQuantity = async (index: number, newQty: number) => {
    const item = items[index];
    const clampedQty = clampQty(newQty, item);
    if (clampedQty < minQtyForUom(item)) return;

    // Real-time stock validation before updating quantity (every line of this SKU counts)
    const stockQtyNeeded = posCartQtyForVariant(items, item.variantId) - (Number(item.quantity) || 0) + clampedQty;
    const stockCheck = await checkStock(item.variantId, stockQtyNeeded, editFreedQty(item.variantId));
    
    if (!stockCheck.isAvailable) {
      openStockIssueDialog(
        buildInsufficientStockIssue(item.productName, item.size, stockQtyNeeded, stockCheck.availableStock),
      );
      return;
    }
    
    billingUpdateQty(index, clampedQty);
  };

  const updateDiscountPercent = (index: number, discountPercent: number) => {
    const result = billingUpdateDiscountPercent(index, discountPercent);
    if (result.error?.code === "DISCOUNT_CAP") {
      toast.warning(result.error.message);
    }
  };

  const updateDiscountAmount = (index: number, discountAmount: number) => {
    const result = billingUpdateDiscountAmount(index, discountAmount);
    if (result.error?.code === "DISCOUNT_CAP") {
      toast.warning(result.error.message);
    }
  };

  /** Apply typed unit price. Returns false if rejected (cap / invalid). */
  const applyUnitPriceToCart = (index: number, rawValue: number): boolean => {
    const result = billingUpdatePrice(index, rawValue);
    if (result.error) {
      toast.warning(result.error.message);
      return false;
    }
    return true;
  };

  const requestUnitPriceCommit = (index: number, rawValue: number) => {
    if (!canEditPosUnitPrice) return;
    if (index < 0 || index >= items.length) return;
    if (!Number.isFinite(rawValue) || rawValue < 0) {
      setUnitPriceDraft(null);
      return;
    }
    const mrp = Number(items[index].mrp) || 0;
    const unitCost = Math.max(0, rawValue);
    // Above-MRP rate raises MRP in the mutator — no cap check needed for that direction.
    const raisesMrp = mrp > 0 ? unitCost > mrp + 0.005 : true;
    const minUnit = minUnitPriceForDiscountCap(items, index, flatDiscountAmount);
    if (!raisesMrp && unitCost + 0.005 < minUnit) {
      toast.warning(
        `Minimum ₹${minUnit.toLocaleString("en-IN", { maximumFractionDigits: 2 })} on this line.`,
      );
      // Keep draft so cashier can correct; do not snap cart.
      return;
    }
    const rupeesOff = Math.max(0, (mrp - unitCost) * (Number(items[index].quantity) || 0));
    const pctOff = mrp > 0.005 ? ((mrp - unitCost) / mrp) * 100 : 0;
    if (!raisesMrp && mrp > 0.005 && pctOff > posUnitPriceOverrideConfirmPct + 0.001) {
      setUnitPriceConfirm({
        index,
        value: unitCost,
        mrp,
        pctOff,
        rupeesOff,
      });
      return;
    }
    if (applyUnitPriceToCart(index, unitCost)) {
      setUnitPriceDraft(null);
    }
  };

  const updateMrp = (index: number, newMrp: number) => {
    const result = billingUpdateMrp(index, newMrp);
    if (result.error) {
      toast.warning(result.error.message);
    }
  };

  const updateGstPer = (index: number, newGstPer: number) => {
    billingUpdateGstPer(index, newGstPer);
  };

  // Cart line actions for the memo PosCartRow: one stable object, always calling the latest functions.
  const cartRowFnsRef = useRef({
    updateQuantity,
    updateMrp,
    updateGstPer,
    updateDiscountPercent,
    updateDiscountAmount,
    removeItem,
    requestUnitPriceCommit,
  });
  useLayoutEffect(() => {
    cartRowFnsRef.current = {
      updateQuantity,
      updateMrp,
      updateGstPer,
      updateDiscountPercent,
      updateDiscountAmount,
      removeItem,
      requestUnitPriceCommit,
    };
  });
  const cartRowActions = useMemo<PosCartRowActions>(
    () => ({
      registerRow: (id, el) => {
        if (el) posCartRowRefs.current.set(id, el);
        else posCartRowRefs.current.delete(id);
      },
      updateQuantity: (index, qty) => cartRowFnsRef.current.updateQuantity(index, qty),
      updateMrp: (index, mrp) => cartRowFnsRef.current.updateMrp(index, mrp),
      updateGstPer: (index, gstPer) => cartRowFnsRef.current.updateGstPer(index, gstPer),
      updateDiscountPercent: (index, pct) => cartRowFnsRef.current.updateDiscountPercent(index, pct),
      updateDiscountAmount: (index, amount) => cartRowFnsRef.current.updateDiscountAmount(index, amount),
      updateLineSalesman,
      removeItem: (index) => cartRowFnsRef.current.removeItem(index),
      setUnitPriceDraft,
      requestUnitPriceCommit: (index, value) => cartRowFnsRef.current.requestUnitPriceCommit(index, value),
    }),
    [updateLineSalesman],
  );

  const availableSrCredit = pendingSaleReturnCredits.reduce(
    (s, sr) => s + (Number(sr.net_amount) || 0),
    0,
  );
  // Same-bill exchange: allow S/R above bill (excess → Mix refund/CN).
  // Also treat live S/R > bill as exchange so we don't wipe credit after a line delete
  // when sameBillReturnGross was not set (manual entry / restored cart).
  // Any POS user may record a customer's old (never entered) sale return from S/R Adj
  // (old credit-note balance, or a return taken at the other shop): it is saved as an
  // amount-only sale return + credit note (visible in Sale Returns), then used on the bill.
  // Typed S/R above the bill is an exchange only for walk-in or a return saved from this
  // bill's S/R dialog (sameBillReturnGross). For a named customer a typed amount is old
  // credit and is capped to the bill, so it can never save unbacked.
  const isSameBillExchangeSr =
    sameBillReturnGross > 0.005 || (!customerId && saleReturnAdjust > maxSrFromBill + 0.005);
  const maxSrAllowed = isSameBillExchangeSr
    ? Math.max(
        Math.round(Math.max(sameBillReturnGross, saleReturnAdjust) * 100) / 100,
        Math.round(availableSrCredit * 100) / 100,
      )
    : availableSrCredit > 0.005
      ? Math.min(maxSrFromBill, Math.round(availableSrCredit * 100) / 100)
      : maxSrFromBill;

  const exchangeSrApplied = Math.min(
    Math.max(0, saleReturnAdjust),
    Math.max(0, maxSrFromBill),
  );
  const exchangeRefundDue = Math.max(0, Math.round((saleReturnAdjust - exchangeSrApplied) * 100) / 100);
  /** Mix dialog bill: negative refund amount when exchange excess exists (even if net is 0). */
  /** Advance on this bill: applied now + already adjusted on the saved bill (edit). */
  const totalBillAdvance = advanceApplied + billAdvanceOnSale;
  const posTenderDue = posTenderDueAfterAdvance(finalAmount, totalBillAdvance);

  /** Credit limit / overdue problems if this bill is saved on Credit (none when editing a saved bill). */
  const posCreditProblems = (() => {
    const out: { text: string; block: boolean }[] = [];
    if (!customerId || (currentSaleId && !isHeldSale) || posTenderDue <= 0.5) return out;
    if (creditControl.limitAction !== "off") {
      const lim = checkCreditLimit({
        creditLimit: customerCreditTerms?.credit_limit,
        currentBalance: customerNetBalance || 0,
        billAmount: posTenderDue,
      });
      if (lim.exceeded) {
        out.push({
          text: `Credit limit ${formatInr(customerCreditTerms?.credit_limit || 0)}: balance after this bill ${formatInr(lim.balanceAfter)}, over by ${formatInr(lim.overBy)}.`,
          block: creditControl.limitAction === "block",
        });
      }
    }
    if (creditControl.overdueAction !== "off") {
      const od = summarizeOverdueBills(customerOpenBills ?? [], customerCreditTerms?.credit_days, {
        balanceCap: customerNetBalance || 0,
      });
      if (od.count > 0) {
        out.push({
          text: `${formatInr(od.amount)} unpaid in ${od.count} bill(s) past ${customerCreditTerms?.credit_days ?? 0} credit days${od.oldestBillNo ? ` (oldest ${od.oldestBillNo}, ${od.maxDays} days late)` : ""}.`,
          block: creditControl.overdueAction === "block",
        });
      }
    }
    return out;
  })();
  /** False (with a message) when a lock setting stops this user saving the bill on Credit. */
  const posCreditAllowed = (): boolean => {
    const blocked = posCreditProblems.filter((p) => p.block);
    if (blocked.length === 0 || organizationRole === "admin") return true;
    toast.error("Credit not allowed for this customer", {
      description: `${blocked.map((p) => p.text).join(" ")} Take Cash / UPI or ask an admin to save it.`,
    });
    return false;
  };
  /** Advance / gift voucher on the bill: the total box shows what is left to collect (bill net is unchanged). */
  const showToCollect = totalBillAdvance > 0.01 && finalAmount > 0.005 && exchangeRefundDue <= 0.005;
  useEffect(() => {
    if (!currentSaleId) setBillAdvanceOnSale(0);
  }, [currentSaleId]);
  const mixDialogBillAmount = posMixDialogBillAmount(finalAmount, exchangeRefundDue, posTenderDue);

  useEffect(() => {
    if (exchangeRefundDue > 0.005 && advanceApplied > 0) {
      setAdvanceApplied(0);
    }
  }, [exchangeRefundDue, advanceApplied]);

  const clampSaleReturnAdjust = (requested: number, opts?: { silent?: boolean }) => {
    const raw = Math.max(0, Math.round((Number(requested) || 0) * 100) / 100);
    const capped = Math.min(raw, maxSrAllowed);
    if (!opts?.silent && raw > capped + 0.01) {
      toast.warning(
        isSameBillExchangeSr
          ? `Only ₹${maxSrAllowed.toLocaleString("en-IN", { maximumFractionDigits: 2 })} return credit is available`
          : `Only ₹${maxSrAllowed.toLocaleString("en-IN", { maximumFractionDigits: 2 })} of credit can be applied to this bill`,
      );
    }
    setSaleReturnAdjust(capped);
    return capped;
  };

  // Stable handles for the memo footer S/R box: always call the latest function (called on clicks only).
  const clampSaleReturnAdjustRef = useRef(clampSaleReturnAdjust);
  const loadSaleForEditRef = useRef(loadSaleForEdit);
  useLayoutEffect(() => {
    clampSaleReturnAdjustRef.current = clampSaleReturnAdjust;
    loadSaleForEditRef.current = loadSaleForEdit;
  });
  const clampSaleReturnAdjustStable = useCallback(
    (requested: number, opts?: { silent?: boolean }) => clampSaleReturnAdjustRef.current(requested, opts),
    [],
  );
  const loadSaleForEditStable = useCallback((saleId: string) => loadSaleForEditRef.current(saleId), []);

  // S/R Adj → "CN No." (Patel R Choice SR/26-27/1): use a credit note by its number. One saved
  // without a customer moves to this bill's customer first, then it is used like any of the
  // customer's credit notes (apply_pos_credit_fifo on save), so it cannot be spent twice.
  const posCnCustomerIdRef = useRef(customerId);
  const findCreditNoteNumber = async (number: string): Promise<CreditNoteByNumberPlan | null> => {
    if (!currentOrganization?.id) return null;
    try {
      const found = await findCreditNoteByNumber(supabase, currentOrganization.id, number);
      return planCreditNoteByNumber(found, { customerId });
    } catch (err) {
      console.error("POS: credit note lookup failed", err);
      toast.error("Could not look up the credit note. Check the connection and try again.");
      return null;
    }
  };
  const applyCreditNoteNumber = async (plan: Extract<CreditNoteByNumberPlan, { kind: "use" }>): Promise<boolean> => {
    const orgId = currentOrganization?.id;
    const billCustomerId = customerId;
    if (!orgId || !billCustomerId) return false;
    if (maxSrFromBill <= 0.005) {
      toast.warning("Add the items to the bill first, then use the credit note.");
      return false;
    }
    if (isSameBillExchangeSr) {
      toast.warning("This bill already has an exchange return. Save it first, then use the credit note on the next bill.");
      return false;
    }
    const num = plan.found.returnNumber;
    try {
      if (plan.moveToCustomer) {
        const moved = await moveWalkInCreditNoteToCustomer(supabase, {
          organizationId: orgId,
          returnId: plan.found.returnId,
          creditNoteId: plan.found.creditNoteId,
          customerId: billCustomerId,
          customerName: customerName || "Customer",
        });
        if (!moved) {
          toast.error(`${num} was just moved or used on another counter. Find it again.`);
          return false;
        }
      }
      const { returns: cnPool } = await getAvailableCN(supabase, billCustomerId, orgId, {
        includeUnlinkedAdjusted: true,
      });
      if (posCnCustomerIdRef.current !== billCustomerId) return false;
      setPendingSaleReturnCredits(
        [...cnPool]
          .sort((x, y) => String(y.return_date || "").localeCompare(String(x.return_date || "")))
          .map((r) => ({ id: r.id, return_number: r.return_number || "", net_amount: r.available, credit_note_id: null })),
      );
      const poolTotal = cnPool.reduce((sum, r) => sum + (Number(r.available) || 0), 0);
      const thisCredit = cnPool.find((r) => r.id === plan.found.returnId)?.available ?? plan.amount;
      const target =
        Math.round(Math.min(saleReturnAdjust + thisCredit, maxSrFromBill, poolTotal) * 100) / 100;
      setSaleReturnAdjust(target);
      const left = Math.round((saleReturnAdjust + thisCredit - target) * 100) / 100;
      toast.success(
        `${num}${plan.moveToCustomer ? ` moved to ${customerName || "the customer"} —` : " —"} ₹${formatINR2(Math.max(0, target - saleReturnAdjust))} used on this bill`,
        left > 0.01 ? { description: `₹${formatINR2(left)} stays on the customer's credit for a later bill.` } : undefined,
      );
      return true;
    } catch (err) {
      console.error("POS: use credit note by number failed", err);
      toast.error(`Could not use ${num}. Try again.`);
      return false;
    }
  };
  const findCreditNoteNumberRef = useRef(findCreditNoteNumber);
  const applyCreditNoteNumberRef = useRef(applyCreditNoteNumber);
  useLayoutEffect(() => {
    posCnCustomerIdRef.current = customerId;
    findCreditNoteNumberRef.current = findCreditNoteNumber;
    applyCreditNoteNumberRef.current = applyCreditNoteNumber;
  });
  const findCreditNoteNumberStable = useCallback((n: string) => findCreditNoteNumberRef.current(n), []);
  const applyCreditNoteNumberStable = useCallback(
    (plan: Extract<CreditNoteByNumberPlan, { kind: "use" }>) => applyCreditNoteNumberRef.current(plan),
    [],
  );

  const handleSaleReturnSavedToBill = (
    amount: number,
    returnNumber: string,
    refundType: string,
    saleReturnId?: string,
  ) => {
    const raw = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
    if (refundType === "exchange" && saleReturnId) {
      sameBillExchangeReturnIdsRef.current = [...sameBillExchangeReturnIdsRef.current, saleReturnId];
    }
    // Same-bill exchange / CN-from-return: keep full return on the S/R field so
    // finalAmount can go negative and Mix Payment offers refund vs credit note.
    if (refundType === "exchange" || refundType === "credit_note") {
      // Adds to the S/R the bill already holds (bill opened again to edit, or a second return on
      // this bill). Before, the new return replaced it and the first return dropped off the bill.
      const next = addSameBillReturnToSr({
        currentSaleReturnAdjust: saleReturnAdjust,
        currentSameBillReturnGross: sameBillReturnGross,
        newReturnAmount: raw,
      });
      setSameBillReturnGross(next.sameBillReturnGross);
      setSaleReturnAdjust(next.saleReturnAdjust);
      const total = next.saleReturnAdjust;
      const applied = Math.min(total, maxSrFromBill);
      const refundDue = Math.max(0, Math.round((total - applied) * 100) / 100);
      const earlier = Math.round((total - raw) * 100) / 100;
      toast.success(refundType === "exchange" ? "Exchange Applied" : "Credit Note Created", {
        description:
          refundDue > 0.01
            ? `${returnNumber} — Return ₹${Math.round(raw)}${earlier > 0.01 ? ` + earlier S/R ₹${Math.round(earlier)}` : ""} · Applied ₹${Math.round(applied)} · Refund due ₹${Math.round(refundDue)}. Open Mix Payment (F6) to refund cash or issue C/Note.`
            : `${returnNumber} — ₹${Math.round(amount)} ${refundType === "exchange" ? "deducted from new bill" : "credit note issued"}${earlier > 0.01 ? ` · bill S/R now ₹${Math.round(total)}` : ""}`,
      });
      return;
    }
    // Pre-existing / cash-adjust path: keep bill-only cap (excess for a future bill).
    const applyAmount = () => {
      const capped = Math.min(raw, maxSrFromBill);
      if (raw > capped + 0.01) {
        toast.warning(
          `Only ₹${maxSrFromBill.toLocaleString("en-IN", { maximumFractionDigits: 2 })} of credit can be applied to this bill`,
        );
      }
      setSaleReturnAdjust(capped);
      const leftover = Math.max(0, Math.round((raw - capped) * 100) / 100);
      return { capped, leftover };
    };
    if (items.length > 0) {
      const { capped, leftover } = applyAmount();
      toast.success("Cash Refund Adjusted", {
        description:
          leftover > 0.01
            ? `${returnNumber} — ₹${Math.round(capped)} on this bill; ₹${Math.round(leftover)} remains. Save to finalize.`
            : `${returnNumber} — ₹${Math.round(amount)} adjusted in current bill. Save to finalize.`,
      });
      return;
    }
    toast.success("Cash Refund Processed", {
      description: `${returnNumber} — ₹${Math.round(amount)} cash refunded to customer`,
    });
  };

  // ── WhatsApp invoice PDF capture wiring ──────────────────────────────────
  // When `whatsappPdfSnapshot` is set the off-screen <InvoiceWrapper> mounts
  // with the just-saved sale's props. Once React commits + the logo loads we
  // rasterize that DOM with html2canvas + jsPDF and resolve the pending
  // capture promise. The pending promise was created by `captureWhatsAppPdf`.
  useEffect(() => {
    if (!whatsappPdfSnapshot) return;
    let cancelled = false;
    const runCapture = async () => {
      try {
        const waPageFormat =
          posBillFormat === "thermal"
            ? "thermal"
            : posBillFormat === "a5" || posBillFormat === "a5-horizontal"
              ? "a5"
              : "a4";
        const base64 = await new Promise<string | null>((resolve) => {
          waitForPrintReady(
            whatsappPdfRef,
            async () => {
              if (cancelled || !whatsappPdfRef.current) {
                resolve(null);
                return;
              }
              try {
                const captured =
                  (await captureElementToPdfBase64(whatsappPdfRef.current, {
                    extraSettleMs: 300,
                    pageFormat: waPageFormat,
                    thermalPaper: posThermalPaper,
                    wappConnectPdf: true,
                    // Clone only this off-screen bill, not the whole POS + cached tabs.
                    isolateClone: true,
                  })) || null;
                resolve(captured);
              } catch (err) {
                console.error("WhatsApp PDF capture failed:", err);
                resolve(null);
              }
            },
            { maxWait: 8000 },
          );
        });
        if (cancelled) return;
        whatsappPdfResolverRef.current?.resolve(base64);
      } catch (err) {
        console.error("WhatsApp PDF capture failed:", err);
        whatsappPdfResolverRef.current?.resolve(null);
      } finally {
        whatsappPdfResolverRef.current = null;
        if (!cancelled) setWhatsappPdfSnapshot(null);
      }
    };
    void runCapture();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whatsappPdfSnapshot]);

  const captureWhatsAppPdf = useCallback(
    async (meta: PosWhatsAppPdfCaptureMeta): Promise<string | null> => {
      try {
        const snap = meta.snapshot;
        const lineItems = snap?.items ?? items;
        const snapCustomerName = snap?.customerName ?? customerName;
        const snapCustomerId = snap?.customerId ?? customerId;
        const snapCustomerPhone = snap?.customerPhone ?? customerPhone;
        const snapTaxType = normalizeGstTaxType(snap?.taxType ?? invoiceTaxType);
        const snapPaymentMethod = snap?.paymentMethod ?? paymentMethod;
        const snapGrandTotal = snap?.grandTotal ?? finalAmount;
        const snapSubTotal = snap?.subTotal ?? totals.mrp;
        const snapDiscount = snap?.discount ?? totals.discount + flatDiscountAmount;
        const snapSaleReturnAdjust =
          snap?.saleReturnAdjust ?? posPrintSaleReturnAdjust(saleReturnAdjust, creditApplied);
        const snapPaidAmount =
          snap?.paidAmount ?? (paymentMethod === "pay_later" ? 0 : finalAmount);
        const snapAccount = await resolvePosInvoiceAccountFacets({
          organizationId: currentOrganization?.id,
          customerId: snapCustomerId,
          billTotal: snapGrandTotal,
          receivedToday: snapPaidAmount,
          accountIncludesThisBill: true,
          fallback: customerBalance,
          fallbackUnusedAdvance: customerUnusedAdvance,
        });
        const snapRoundOff = snap?.roundOff ?? roundOff;
        const snapSalesman = snap?.salesman ?? selectedSalesman ?? "";
        const snapNotes = snap?.notes ?? saleNotes;
        const snapFinancerDetails = snap?.financerDetails ?? financerDetails;
        const snapEnableMrp = snap?.enableMrp ?? enableMrp;

        const props = {
          format: posInvoiceWrapperFormat,
          template: resolveWappConnectPdfInvoiceTemplate(
            posInvoiceTemplate,
            waSettings?.wappconnect_pdf_invoice_template,
          ),
          billNo: meta.saleNumber,
          date: meta.saleDate,
          customerId: snapCustomerId || null,
          customerName: snapCustomerName,
          customerAddress: customers.find((c) => c.id === snapCustomerId)?.address || "",
          customerMobile: snapCustomerPhone,
          customerGSTIN: customers.find((c) => c.id === snapCustomerId)?.gst_number || "",
          items: lineItems.map((item, index) => ({
            sr: index + 1,
            particulars: item.productName,
            productId: item.productId,
            ...posPrintDescriptionParts(item),
            productNameOnly:
              item.baseProductName || item.productName.split("-")[0] || item.productName,
            itemNotes: item.itemNotes || "",
            size: item.size,
            barcode: item.barcode,
            hsn: item.hsnCode || "",
            sp: Number(item.unitCost) || posLineNetUnitPrice(item),
            mrp: item.originalMrp || item.mrp,
            qty: item.quantity,
            rate: Number(item.unitCost) || posLineNetUnitPrice(item),
            total: posLineDisplayTotal(item.netAmount, item.gstPer, snapTaxType),
            gstPercent: item.gstPer || 0,
            discountPercent: item.discountPercent || 0,
          })),
          subTotal: snapSubTotal,
          discount: snapDiscount,
          saleReturnAdjust: snapSaleReturnAdjust,
          grandTotal: snapGrandTotal,
          billNetAmount: snap?.billNetAmount,
          cashPaid:
            snap?.cashAmount ?? (snapPaymentMethod === "cash" ? snapGrandTotal : 0),
          upiPaid: snap?.upiAmount ?? (snapPaymentMethod === "upi" ? snapGrandTotal : 0),
          cashAmount: snap?.cashAmount ?? 0,
          cardAmount: snap?.cardAmount ?? 0,
          upiAmount: snap?.upiAmount ?? 0,
          cardPaid: snap?.cardAmount ?? 0,
          financeAmount: snap?.financeAmount ?? 0,
          paymentMethod: snapPaymentMethod,
          paidAmount: snapPaidAmount,
          refundCash: Number(snap?.refundCash) || 0,
          previousBalance: snapAccount.previousBalance,
          unusedAdvance: snapAccount.unusedAdvance,
          roundOff: snapRoundOff,
          salesman: snapSalesman,
          taxType: snapTaxType,
          financerDetails: snapFinancerDetails,
          notes: snapNotes,
          pointsBalance: snap?.pointsBalance,
          pointsRedeemed: snap?.pointsRedeemed,
          showMRP: snapEnableMrp,
          showYouSaved: snapEnableMrp ? undefined : false,
        };
        // One capture at a time (a quick second bill used to replace the first one's
        // off-screen invoice and its pending promise), and only once the counter is quiet:
        // the html2canvas pass blocks the page, so straight after Save it froze the next
        // customer's scans (JAI BHAVANI MOBILE / ASHA ELECTRONICS, Dec 2026). The WhatsApp
        // bill is fire-and-forget, so a few seconds' delay costs nothing.
        const run = async (): Promise<string | null> => {
          await waitForInputIdle({ quietMs: 1200, maxWaitMs: 12000 });
          return new Promise<string | null>((resolve) => {
            const entry = { resolve };
            whatsappPdfResolverRef.current = entry;
            flushSync(() => setWhatsappPdfSnapshot(props));
            // Safety: never hold the WhatsApp send more than 15s on PDF capture.
            setTimeout(() => {
              if (whatsappPdfResolverRef.current === entry) {
                whatsappPdfResolverRef.current = null;
                setWhatsappPdfSnapshot(null);
                resolve(null);
              }
            }, 15000);
          });
        };
        const job = whatsappPdfQueueRef.current.then(run, run);
        whatsappPdfQueueRef.current = job.catch(() => null);
        return job;
      } catch (err) {
        console.error('captureWhatsAppPdf failed to snapshot props:', err);
        return Promise.resolve(null);
      }
    },
    [
      posInvoiceTemplate,
      waSettings?.wappconnect_pdf_invoice_template,
      posInvoiceWrapperFormat,
      posBillFormat,
      customerName,
      customers,
      customerId,
      customerPhone,
      items,
      invoiceTaxType,
      totals,
      flatDiscountAmount,
      saleReturnAdjust,
      creditApplied,
      finalAmount,
      paymentMethod,
      customerBalance,
      customerUnusedAdvance,
      roundOff,
      selectedSalesman,
      financerDetails,
      saleNotes,
      enableMrp,
      currentOrganization?.id,
    ],
  );

  const creditIdempotencyKeyRef = useRef<string | null>(null);
  const [creditApplyFailure, setCreditApplyFailure] = useState<{
    saleId: string;
    customerId: string;
    customerName: string;
    amount: number;
    idempotencyKey: string;
    message: string;
  } | null>(null);

  const buildPosRuntimeOpts = useCallback((): SaveSaleRuntimeOptions => {
    if ((creditApplied > 0.01 || saleReturnAdjust > 0.01) && !creditIdempotencyKeyRef.current) {
      creditIdempotencyKeyRef.current = crypto.randomUUID();
    }
    return {
      ...POS_DEFERRED_INVALIDATION_OPTS,
      capturePdfBase64: captureWhatsAppPdf,
      creditIdempotencyKey: creditIdempotencyKeyRef.current,
    };
  }, [captureWhatsAppPdf, creditApplied, saleReturnAdjust]);

  const noteCreditApplyOutcome = (
    result: {
      id?: string;
      creditApplyError?: string | null;
      creditIdempotencyKey?: string | null;
      creditApplyAmount?: number | null;
    } | null,
    customerIdForCredit: string,
  ) => {
    if (!result?.creditApplyError || !result.id) {
      creditIdempotencyKeyRef.current = null;
      return;
    }
    const idempotencyKey = result.creditIdempotencyKey || creditIdempotencyKeyRef.current || "";
    creditIdempotencyKeyRef.current = null;
    setCreditApplyFailure({
      saleId: result.id,
      customerId: customerIdForCredit,
      customerName: customerName || "Customer",
      amount: Number(result.creditApplyAmount || 0),
      idempotencyKey,
      message: result.creditApplyError,
    });
    toast.error("Credit was not applied", {
      description: `${result.creditApplyError} The bill is saved and still pending. Retry to apply the same credit once.`,
    });
  };

  const retryFailedCreditApply = async () => {
    if (!creditApplyFailure || creditApplyFailure.amount <= 0.01) return;
    // S/R typed by hand with no saved return behind it (old CN balance / other shop's
    // return): record the missing part as an old sale return first, then apply.
    if (currentOrganization?.id) {
      try {
        const { total } = await getAvailableCN(supabase, creditApplyFailure.customerId, currentOrganization.id, {
          includeUnlinkedAdjusted: true,
        });
        const shortfall = manualSrShortfall(creditApplyFailure.amount, total);
        if (shortfall > 0) {
          const created = await createManualSaleReturnCredit(supabase, {
            organizationId: currentOrganization.id,
            customerId: creditApplyFailure.customerId,
            customerName: creditApplyFailure.customerName,
            amount: shortfall,
          });
          toast.info(`Old sale return ${created.returnNumber} recorded for ₹${formatINR2(shortfall)}`);
        }
      } catch (err) {
        console.error("Manual S/R credit on retry failed:", err);
        toast.error(err instanceof Error ? err.message : "Could not record the old sale return");
        return;
      }
    }
    const retry = await applyCredit(
      creditApplyFailure.customerId,
      creditApplyFailure.saleId,
      creditApplyFailure.amount,
      creditApplyFailure.idempotencyKey,
    );
    if (retry.success) {
      setCreditApplyFailure(null);
      toast.success("Credit applied", {
        description: `₹${Math.round(retry.appliedAmount).toLocaleString("en-IN")} applied to the saved bill.`,
      });
    }
  };

  const paymentModeLabel =
    paymentMethod === 'pay_later'
      ? 'Credit'
      : paymentMethod === 'upi'
        ? 'UPI'
        : paymentMethod === 'card'
          ? 'Card'
          : paymentMethod === 'multiple'
            ? 'Mix'
            : 'Cash';
  
  // Discount display should represent total discount (item-wise + flat), not SR/round/credit adjustments.
  const totalDiscountDisplay = totals.discount + flatDiscountAmount;
  const effectiveDiscountPercent = totals.mrp > 0 ? (totalDiscountDisplay / totals.mrp) * 100 : 0;

  // Handle Estimate Print (no save, cart stays intact)
  const handleEstimatePrint = useCallback(async () => {
    if (items.length === 0) return;
    if (!currentOrganization?.id) {
      toast.error("Organization not loaded");
      return;
    }

    let estimateNumber = "ESTIMATE";
    try {
      estimateNumber = await generateOrgEstimateNumber(currentOrganization.id);
    } catch (err) {
      console.error("Estimate number allocation failed:", err);
      toast.error("Could not assign estimate number", {
        description: err instanceof Error ? err.message : "Please try again",
      });
      return;
    }
    
    const estimateAccount = await resolvePosInvoiceAccountFacets({
      organizationId: currentOrganization?.id,
      customerId,
      billTotal: finalAmount,
      receivedToday: 0,
      accountIncludesThisBill: false,
      fallback: customerBalance,
      fallbackUnusedAdvance: customerUnusedAdvance,
    });

    const estimateData = {
      invoiceNumber: estimateNumber,
      saleId: null,
      items: items,
      totals: posPrintTotals(totals),
      flatDiscountAmount: flatDiscountAmount,
      saleReturnAdjust: posPrintSaleReturnAdjust(saleReturnAdjust, creditApplied),
      finalAmount: finalAmount,
      method: 'estimate',
      customerName: customerName || "Walk-in Customer",
      customerPhone: customerPhone,
      customerId: customerId,
      roundOff: roundOff,
      creditApplied: creditApplied,
      notes: saleNotes || null,
      paidAmount: 0,
      previousBalance: estimateAccount.previousBalance,
      unusedAdvance: estimateAccount.unusedAdvance,
      isEstimate: true,
      taxType,
      printFirm: posPrintFirm ?? null,
    };
    
    // flushSync: print portal must commit snapshot before waitForPrintReady polls DOM
    flushSync(() => setSavedInvoiceData(estimateData));
    
    // Wait for invoice to render, then directly open print dialog (no preview)
    const waitForContent = () => {
      const el = invoicePrintRef.current;
      if (!el) return false;
      const text = (el.textContent || '').trim();
      if (!text || text.length < 30) return false;
      if (/^loading\.?\.?\.?$/i.test(text) || /loading preview/i.test(text)) return false;
      return true;
    };

    const startedAt = Date.now();
    const pollInterval = setInterval(async () => {
      if (waitForContent() || Date.now() - startedAt > 5000) {
        clearInterval(pollInterval);
        if (isDirectPrintEnabled) {
          const paperSize = resolvePosDirectPrintPaper(
            posBillFormat,
            (settingsData as any)?.bill_barcode_settings?.direct_print_pos_paper,
          );
          await directPrint(invoicePrintRef.current, {
            context: 'pos',
            paperSize,
            onFallback: () => {
              handlePrintRef.current?.();
            },
            onSuccess: () => {
              setSavedInvoiceData(null);
              setTimeout(() => barcodeInputRef.current?.focus(), 100);
            },
          });
        } else {
          // Directly trigger browser print dialog without showing preview
          handlePrintRef.current?.();
        }
      }
    }, 150);
  }, [items, totals, flatDiscountAmount, saleReturnAdjust, finalAmount, customerName, customerPhone, customerId, roundOff, creditApplied, saleNotes, customerBalance, customerUnusedAdvance, isDirectPrintEnabled, posBillFormat, directPrint, currentOrganization?.id, taxType, posPrintFirm]);

  // Estimate print for the POS header and the keyboard shortcut. The header gets one fixed
  // function for as long as POS is open, which calls the latest handler: registering
  // handleEstimatePrint itself (new on every render, it follows the bill) redrew POS through
  // the header context on every registration — a redraw loop (Dec 2026: ~175 redraws a
  // second, POS hidden in a tab included, and Sale Bill opened after POS stayed on
  // "Loading bill screen…").
  useEffect(() => {
    handleEstimatePrintRef.current = handleEstimatePrint;
  }, [handleEstimatePrint]);
  useEffect(() => {
    setOnEstimatePrint(() => () => {
      void handleEstimatePrintRef.current?.();
    });
    return () => { setOnEstimatePrint(null); };
  }, [setOnEstimatePrint]);
  const handleApplyCredit = (amount: number) => {
    if (!customerId) {
      toast.error("Customer Required", { description: "Please select a customer to apply credit" });
      return;
    }
    
    const maxApplicable = Math.min(amount, availableCreditBalance, amountBeforeCredit);
    if (maxApplicable <= 0) {
      toast.error("Cannot Apply Credit", { description: "No credit available or bill amount is too low" });
      return;
    }
    setCreditApplied(maxApplicable);
  };

  const handleApplyAdvance = (amount: number) => {
    if (amount <= 0) {
      setAdvanceApplied(0);
      return;
    }
    const block = posAdvanceApplyBlockReason({
      customerId,
      availableAdvanceBalance,
      billRoom: Math.max(0, finalAmount),
      openingBalanceRemaining,
      exchangeRefundDue,
    });
    if (block) {
      toast.error("Cannot Apply Advance", { description: posAdvanceApplyBlockToast(block) });
      return;
    }
    const maxApplicable = capPosAdvanceApplyAmount({
      requested: amount,
      availableAdvanceBalance,
      billRoom: Math.max(0, finalAmount),
    });
    if (maxApplicable <= 0) {
      toast.error("Cannot Apply Advance", {
        description: "No unused advance or bill amount is too low",
      });
      return;
    }
    setAdvanceApplied(maxApplicable);
  };

  // Stable handles for the memo footer Cr / Adv boxes: always call the latest function.
  const handleApplyCreditRef = useRef(handleApplyCredit);
  const handleApplyAdvanceRef = useRef(handleApplyAdvance);
  useLayoutEffect(() => {
    handleApplyCreditRef.current = handleApplyCredit;
    handleApplyAdvanceRef.current = handleApplyAdvance;
  });
  const handleApplyCreditStable = useCallback((amount: number) => handleApplyCreditRef.current(amount), []);
  const handleApplyAdvanceStable = useCallback((amount: number) => handleApplyAdvanceRef.current(amount), []);
  const clearCreditApplied = useCallback(() => setCreditApplied(0), [setCreditApplied]);

  // Footer points box: old balance, the settings minimum and the most this bill allows.
  const customerPointsBalance = customerPointsData?.balance || 0;
  const minPointsForRedemption = pointsSettings?.min_points_for_redemption || 1;
  // Editing a saved bill: the points it already used are not in the balance any more.
  const pointsAlreadyOnThisBill = currentSaleId && !isHeldSale ? pointsOnLoadedBillRef.current : 0;
  const maxRedeemablePoints = calculateMaxRedeemablePoints(
    Math.max(0, totals.subtotal - saleReturnAdjust - flatDiscountAmount),
    customerPointsBalance + pointsAlreadyOnThisBill,
  );

  // Points typed earlier can never stay above what the customer has: the balance can drop
  // after they were typed (refetch, points used at another counter or shop).
  useEffect(() => {
    if (!customerId || !customerPointsData || pointsToRedeem <= 0) return;
    const cap = Math.max(0, Math.floor(customerPointsBalance + pointsAlreadyOnThisBill));
    if (pointsToRedeem <= cap) return;
    setPointsToRedeem(cap);
    toast.warning("Points lowered", {
      description: `This customer has only ${cap} points, so the points on this bill were set to ${cap}.`,
    });
  }, [customerId, customerPointsData, customerPointsBalance, pointsAlreadyOnThisBill, pointsToRedeem, setPointsToRedeem]);

  // Gift voucher: apply its amount (not more) as soon as the voucher customer's advance is loaded.
  useEffect(() => {
    const pending = pendingVoucherRef.current;
    if (!pending) return;
    if (pending.customerId !== customerId) {
      if (customerId) pendingVoucherRef.current = null;
      return;
    }
    if (availableAdvanceBalance <= 0.01 || finalAmount <= 0.01) return;
    pendingVoucherRef.current = null;
    giftVoucherAdvanceIdsRef.current = [pending.advanceId];
    handleApplyAdvance(Math.min(pending.amount, availableAdvanceBalance));
    toast.success(`Gift voucher ${pending.code} applied`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, availableAdvanceBalance, finalAmount]);

  // Gift vouchers the selected customer holds: badge on the Voucher button + one-tap list in the dialog.
  const { data: customerGiftVouchers = [] } = useQuery({
    queryKey: ["customer-gift-vouchers", currentOrganization?.id, customerId],
    queryFn: () => listCustomerGiftVouchers(currentOrganization!.id, customerId!),
    enabled: giftVouchersOn && !!currentOrganization?.id && !!customerId,
    staleTime: 30_000,
  });

  const handleUseGiftVoucher = (voucher: GiftVoucherLookup) => {
    if (voucher.customerId === customerId && availableAdvanceBalance > 0.01 && finalAmount > 0.01) {
      giftVoucherAdvanceIdsRef.current = [voucher.advanceId];
      handleApplyAdvance(Math.min(voucher.remaining, availableAdvanceBalance));
      toast.success(`Gift voucher ${voucher.code} applied`);
      return;
    }
    pendingVoucherRef.current = {
      customerId: voucher.customerId,
      amount: voucher.remaining,
      code: voucher.code,
      advanceId: voucher.advanceId,
    };
    applyCustomerFromPhoneLookup({ id: voucher.customerId, customer_name: voucher.customerName, phone: voucher.customerPhone });
    if (items.length === 0) toast.message(`Voucher for ${voucher.customerName} picked. It applies when you add items.`);
  };

  const applyAdvanceAfterSave = async (result: { id: string; sale_number?: string | null }) => {
    if (!(advanceApplied > 0.01 && customerId && result?.id && currentOrganization?.id)) return;
    const preferAdvanceIds = giftVoucherAdvanceIdsRef.current;
    giftVoucherAdvanceIdsRef.current = [];
    try {
      const { consumed } = await applyExistingAdvanceToSale({
        client: supabase,
        customerId,
        organizationId: currentOrganization.id,
        saleId: result.id,
        saleNumber: result.sale_number,
        requestedAmount: advanceApplied,
        voucherDate: buildPosVoucherDate(),
        createdBy: user?.id ?? null,
        preferAdvanceIds,
      });
      invalidateCustomerFinancialSnapshot(queryClient, currentOrganization.id, customerId);
      if (preferAdvanceIds.length) void queryClient.invalidateQueries({ queryKey: ["customer-gift-vouchers"] });
      if (consumed + 0.01 < advanceApplied) {
        toast.warning("Advance shortfall", {
          description: `Applied ₹${Math.round(consumed).toLocaleString("en-IN")} of ₹${Math.round(advanceApplied).toLocaleString("en-IN")}. Remaining due stays on the bill.`,
        });
      }
    } catch (err) {
      toast.error("Could not apply advance", {
        description:
          err instanceof Error
            ? err.message
            : "Apply from Payments if needed.",
      });
    }
  };

  // Tender excludes all advance on the bill; only the new advanceApplied is consumed after save.
  const withPosAdvance = <T extends { netAmount: number }>(saleData: T): T & { advanceApplied: number } => ({
    ...saleData,
    advanceApplied: totalBillAdvance,
  });

  const hasNamedPosCustomer = () =>
    !!customerName?.trim() && customerName.trim().toLowerCase() !== "walk-in customer";

  const showCustomerNameRequiredWindow = (reason: "pay_later" | "mix_credit" = "pay_later") => {
    const message =
      reason === "mix_credit"
        ? "Please enter customer name when mix payment includes a credit balance."
        : "Please enter customer name first for Credit / Pay Later invoice.";
    toast.error("Customer Name Required", { description: message });
    setOpenCustomerSearch(true);
    setShowCreditCustomerRequiredDialog(true);
  };

  /** Bill saved on a day other than today: say where it went, since the Daily list won't show it. */
  const announceOtherDayBill = (result: { sale_date?: string | null; sale_number?: string | null } | null | undefined) => {
    const ymd = istYmdOfTimestamp(result?.sale_date);
    if (!ymd || ymd === istCalendarYmd()) return;
    toast.info(`Bill ${result?.sale_number || ""} saved on ${ymdToDdMmYyyy(ymd)}`, {
      description: "POS Dashboard lists it under that date. Search the bill number to find it from any day.",
    });
  };

  // Handle save sale
  /**
   * After a bill is saved (F-key / Mix / edit save): back to a blank new bill. One function for
   * every save path, so a field cleared on one path can no longer be left set on another (the
   * redeemed points and held flag drifted apart before, Nov 2026). The salesman follows the
   * shop's "keep salesman after save" setting (clearSalesmanAfterSaveIfNeeded).
   */
  const resetPosBillAfterSave = () => {
    setItems([]);
    setCustomerId("");
    setCustomerName("");
    setCustomerPhone("");
    setFlatDiscountValue(0);
    setFlatDiscountMode(defaultFlatDiscountMode());
    setSaleReturnAdjust(0);
    setSameBillReturnGross(0);
    setRoundOff(0);
    setIsManualRoundOff(false);
    setCreditApplied(0);
    setAvailableCreditBalance(0);
    setAdvanceApplied(0);
    setAvailableAdvanceBalance(0);
    setOpeningBalanceRemaining(0);
    setSearchInput("");
    setCurrentSaleId(null);
    setOriginalItemsForEdit([]);
    clearSalesmanAfterSaveIfNeeded();
    setSaleNotes("");
    setUseSecondFirm(false);
    setFinancerDetails(null);
    setIsHeldSale(false);
    setPointsToRedeem(0);
  };

  /**
   * Counter shifts / discount limit (Settings → POS → Counter shifts; User Rights → max
   * discount): no bill without an open shift when one is required, and no discount above the
   * cashier's limit. Shows its own message; false = do not save.
   */
  const passesShiftAndDiscountChecks = (): boolean => {
    // Saving changes to a saved bill (loaded by Previous/Next/search) needs User Rights > Modify
    // Records, the same tick the POS Dashboard Edit button uses.
    if (currentSaleId && !isHeldSale && !hasSpecialPermission("modify_records")) {
      toast.error("No right to edit bills", {
        description: "Your login cannot change a saved bill. Ask the owner (User Rights > Modify Records).",
      });
      return false;
    }
    // Editing a saved bill needs no shift; a new or held bill does.
    if (posShift.blocksBilling && !(currentSaleId && !isHeldSale)) {
      // The Open shift window says why; an error box on top would hide it.
      requestOpenShift();
      return false;
    }
    const problem = discountLimitProblem(items, flatDiscountAmount, posDiscountLimit);
    if (problem) {
      toast.error("Discount above your limit", { description: problem });
      return false;
    }
    return true;
  };

  /** The open shift goes on a new bill (an edited bill keeps the shift it was made on). */
  const withPosShift = <T extends object>(saleData: T): T & { posShiftId?: string | null } =>
    posShift.shift ? { ...saleData, posShiftId: posShift.shift.id } : saleData;

  /**
   * Checks every F1–F5 and Mix save runs just before saving (same order as before):
   * 1. live stock — when editing, the bill's own original lines count as freed stock; a shortfall
   *    opens the stock dialog;
   * 2. settlement locks on the cart lines (validateCartSettlementLocks shows its own message).
   * Returns false when the bill must not be saved.
   */
  const passesPreSaveCartChecks = async (): Promise<boolean> => {
    const insufficientItems = await validateCartStock(
      posCartItemsForStockCheck(items),
      currentSaleId ? originalItemsForEdit : undefined,
    );
    posSaveMark("validate_stock");
    if (insufficientItems.length > 0) {
      openStockIssueDialog(buildMultipleStockIssues(insufficientItems));
      return false;
    }
    if (!validateCartSettlementLocks(items)) return false;
    return passesShiftAndDiscountChecks();
  };

  /**
   * After a save, every path: store the bill's financer details and keep its one finance-discount
   * voucher in step (an edited bill updates it instead of adding another). Nothing when the bill
   * has no financer. A voucher failure is logged and does not undo the saved bill.
   */
  const saveFinancerAfterSave = async (result: { id: string; sale_number: string }) => {
    if (!financerDetails?.financer_name) return;
    await saveFinancerDetails(result.id, currentOrganization?.id || '', financerDetails);
    if (currentOrganization?.id) {
      try {
        await syncFinanceDiscountVoucher({
          organizationId: currentOrganization.id,
          saleId: result.id,
          saleNumber: result.sale_number,
          financerName: financerDetails.financer_name,
          financeDiscount: Number(financerDetails.finance_discount) || 0,
          voucherDate: buildPosVoucherDate(),
        });
      } catch (vErr) { console.error("Finance discount voucher failed:", vErr); }
    }
  };

  /**
   * After a save, every path: book the salesman commission (not awaited, as before). Skipped for a
   * bill saved offline (useOfflinePosSync books it when the bill is sent). New and edited
   * bills alike (a held bill finished later is an edit): the bill's pending rows are rebuilt
   * from the saved bill, header or per-line salesman.
   */
  const recordCommissionAfterSave = (
    result: { id: string; sale_number: string; sale_date?: string | null; net_amount: number },
  ) => {
    if ((result as { offline?: boolean }).offline) return;
    void createCommissionRecords(result.id);
    // Spin & Win code applied to this bill: mark it used now that the bill is saved.
    redeemSpinCouponAfterSave(result.id);
    markWebsiteOrderBilledAfterSave(result.id);
  };

  const markWebsiteOrderBilledAfterSave = (saleId: string) => {
    const orderId = websiteOrderBillRef.current;
    websiteOrderBillRef.current = null;
    const shipping = websiteOrderAddressRef.current;
    websiteOrderAddressRef.current = null;
    if (!orderId || !currentOrganization?.id) return;
    // The bill's customer (found or added by mobile on save) keeps the order's delivery address.
    if (shipping) {
      void fillCustomerAddressFromWebsiteOrder(currentOrganization.id, { saleId }, shipping.address, shipping.pincode).then((ok) => {
        if (ok) void queryClient.invalidateQueries({ queryKey: ["customers"] });
      });
    }
    void markWebsiteOrderBilled(orderId, saleId).then((ok) => {
      if (ok) void queryClient.invalidateQueries({ queryKey: ["website_enquiries", currentOrganization.id] });
      else toast.warning("Website order not marked Billed", { description: "Set it to Billed in Website → Order Book." });
    });
  };

  /**
   * Print snapshot fields every save path shares (bill, customer, totals, account, CRM points,
   * tenders as saved, salesman, financer). Each path adds its own payment fields on top.
   */
  const buildSavedBillPrintBase = (
    result: {
      id: string;
      sale_number: string;
      cash_amount?: number | null;
      upi_amount?: number | null;
      card_amount?: number | null;
    } & Parameters<typeof crmPointsFromSaveResult>[0],
    account: { previousBalance: number; unusedAdvance: number },
    salesmanForPrint: string,
  ) =>
    buildPosInvoicePrintBase({
      saleNumber: result.sale_number,
      saleId: result.id,
      printFirm: posPrintFirm,
      items,
      totals,
      flatDiscountAmount,
      saleReturnAdjust,
      creditApplied,
      customerName,
      customerPhone,
      customerId,
      customer: customers.find((c) => c.id === customerId) as
        | { address?: string | null; gst_number?: string | null; transport_details?: string | null }
        | undefined,
      roundOff,
      notes: saleNotes,
      previousBalance: account.previousBalance,
      unusedAdvance: account.unusedAdvance,
      pointsRedemptionValue,
      crmPoints: coalesceCrmPointsPrint(
        crmPointsPrintSnapshot({
          crmEnabled: isPointsEnabled,
          customerId,
          balanceBefore: customerPointsData?.balance || 0,
          pointsToRedeem,
          pointsEarned: calculatePoints(finalAmount, pointsBillDiscount),
        }),
        crmPointsFromSaveResult(result),
      ),
      cashAmount: result.cash_amount,
      upiAmount: result.upi_amount,
      cardAmount: result.card_amount,
      salesman: salesmanForPrint,
      taxType,
      financerDetails,
    });

  /**
   * Points to use on this bill, checked against the balance as it is now (plus what this same
   * bill already used, when it is an edit). The figure on screen is from when the customer was
   * picked; another counter or shop may have used the points since. Every save path calls this
   * before any payment or write.
   */
  const posPointsStillAvailable = async (): Promise<boolean> => {
    if (!(pointsToRedeem > 0) || !customerId) return true;
    const points = await checkBillPointsAvailable(supabase as unknown as BillPointsDb, {
      customerId,
      points: pointsToRedeem,
      saleId: currentSaleId || null,
    });
    if (points.ok) return true;
    void queryClient.invalidateQueries({ queryKey: ["customer-points"] });
    toast.error("Not enough points", { description: notEnoughPointsMessage(points) });
    return false;
  };

  const handleSaveSale = async (forcePaymentMethod?: 'cash' | 'card' | 'upi' | 'multiple' | 'pay_later') => {
    // Same-bill exchange with refund due: force Mix so shop chooses cash refund vs CN.
    if (posHasRefundDue(finalAmount, exchangeRefundDue)) {
      handleMixPayment();
      return;
    }
    if (items.length === 0) {
      toast.error("No Items", { description: "Please add items to the cart before saving" });
      return;
    }
    if (!ensurePosMobile({ kind: "save", forcePaymentMethod })) return;

    // Validate no items have 0 or negative quantity
    const zeroQtyItems = items.filter(item => !item.quantity || item.quantity <= 0);
    if (zeroQtyItems.length > 0) {
      toast.error("Invalid Quantity", { description: `${zeroQtyItems.length} item(s) have zero or invalid quantity. Please fix before saving.` });
      return;
    }

    if (!validateCartSettlementLocks(items)) {
      return;
    }
    if (!passesShiftAndDiscountChecks()) return;
    if (!(await posPointsStillAvailable())) return;

    const effectiveMethod = forcePaymentMethod || paymentMethod;
    // Mix must go through F6 dialog — never save full paid with zero tender columns.
    if (effectiveMethod === 'multiple') {
      handleMixPayment();
      return;
    }
    // Credit / Pay Later must always have a named customer
    if (effectiveMethod === 'pay_later' && !hasNamedPosCustomer()) {
      showCustomerNameRequiredWindow();
      return;
    }
    if (effectiveMethod === 'pay_later') {
      if (!posCreditAllowed()) return;
      if (posCreditProblems.length > 0) {
        toast.warning("Customer credit warning", { description: posCreditProblems.map((p) => p.text).join(" ") });
      }
    }

    const saleData = {
      ...withPosAdvance(buildSaleData({
        customerId,
        customerName,
        customerPhone,
        salesman: selectedSalesman || null,
        notes: saleNotes || null,
        saleDate: buildPosSaleDate(),
      })),
      ...posCrmPointsForPrint,
      financerDetails: financerDetails || null,
      printFirm: posPrintFirm,
    };

    const linkReturnsAfterSave = await attachSameBillReturnsToCustomer();
    const result = isHeldSale && currentSaleId
      ? await resumeHeldSale(currentSaleId, withPosShift(saleData), effectiveMethod, undefined, buildPosRuntimeOpts())
      : currentSaleId
      ? await updateSale(currentSaleId, saleData, effectiveMethod, undefined, buildPosRuntimeOpts())
      : await saveSale(withPosShift(saleData), effectiveMethod, undefined, "pos", buildPosRuntimeOpts());
    
    if (result) {
      await linkReturnsAfterSave(result);
      announceOtherDayBill(result);
      // Save financer details if provided
      await saveFinancerAfterSave(result);
      // Store invoice number for printing
      setCurrentInvoiceNumber(result.sale_number);
      
      queryClient.invalidateQueries({ queryKey: ['todays-sales', currentOrganization?.id] });
      invalidatePosDashboardQueries(queryClient, currentOrganization?.id);
      notifyPosSalesChanged({
        organizationId: currentOrganization?.id,
        saleDate: result.sale_date,
        saleNumber: result.sale_number,
      });

      // Reset to show the newly saved invoice (index 0, as sales are sorted by created_at desc)
      setCurrentInvoiceIndex(0);
      setCurrentSaleId(result.id);
      
      // Silent operation - no toast for POS save
      
      noteCreditApplyOutcome(result, customerId);
      await applyAdvanceAfterSave(result);
      
      // Check for DC items — offer transfer to delivery challan for cash sales
      const effectivePayment = forcePaymentMethod || paymentMethod;
      const dcCartItems = items.filter(i => i.isDcProduct);
      if (dcCartItems.length > 0 && effectivePayment === 'cash' && !currentSaleId) {
        // Fetch the saved sale_items to get their IDs
        const { data: savedSaleItems } = await supabase
          .from('sale_items')
          .select('id, variant_id, product_name, size, quantity, line_total, product_id, barcode')
          .eq('sale_id', result.id)
          .eq('is_dc_item', true);
        
        if (savedSaleItems && savedSaleItems.length > 0) {
          setDcTransferSaleId(result.id);
          setDcTransferItems(savedSaleItems.map(si => ({
            saleItemId: si.id,
            productName: si.product_name,
            size: si.size,
            quantity: si.quantity,
            netAmount: si.line_total,
            variantId: si.variant_id,
            productId: si.product_id,
            barcode: si.barcode,
          })));
          setShowDcTransferDialog(true);
        }
      }
      
      // Auto-record salesman commission
      // Offline bills get their commission when they are sent (useOfflinePosSync).
      recordCommissionAfterSave(result);

      // Clear cart on success
      resetPosBillAfterSave();
    }
  };

  // Auto-create commission records after sale save
  // Same helper as the phone / offline POS, with this screen's cached staff and rules.
  const createCommissionRecords = async (saleId: string) => {
    if (!currentOrganization?.id) return;
    await recordPosSalesmanCommission({
      organizationId: currentOrganization.id,
      saleId,
      employees: employees || undefined,
      rules: commissionRules || [],
    });
  };

  // Offline billing: keep this counter's item list fresh and send bills saved without internet.
  useOfflinePosSync({
    organizationId: currentOrganization?.id,
    saveSale,
    isSaving,
    onBillSent: (sale) => {
      void createCommissionRecords(sale.id);
    },
    onRoundDone: () => refreshPosAfterBillPrint(),
  });

  const handlePaymentMethodChange = (method: 'cash' | 'card' | 'upi') => {
    setPaymentMethod(method);
    toast.success("Payment Method Selected", { description: `${method.toUpperCase()} payment selected` });
  };

  /**
   * Bill with a customer: S/R Adj must be backed by saved sale-return credit, because save
   * applies it from the customer's credit notes. The S/R box only checks on blur, and paying
   * straight from the box skipped that (bill saved "partial" with the S/R unapplied).
   * Returns true when payment must stop.
   *
   * An amount above the bill (new bill or edit) asks first: refund the rest, or use only what
   * the bill takes. It used to be cut to the bill, so the footer showed "Refund due" and Mix
   * Payment then opened at ₹0 with no refund to choose.
   */
  const blockUnbackedSaleReturnAdjust = (): boolean => {
    if (!customerId || isSameBillExchangeSr) return false;
    const overBill = srOverBillPrompt({ requested: saleReturnAdjust, maxSrFromBill, availableSrCredit });
    if (overBill) {
      setManualSrPrompt(overBill);
      return true;
    }
    if (currentSaleId) return false;
    const requested = Math.max(0, saleReturnAdjust);
    const shortfall = manualSrShortfall(requested, availableSrCredit);
    if (shortfall <= 0) return false;
    setManualSrPrompt({ requested, shortfall, refundDue: 0 });
    return true;
  };

  saveBillForDateChangeRef.current = () => handleSaveSale();

  const handlePaymentAndPrint = async (
    method: 'cash' | 'card' | 'upi' | 'pay_later',
    opts?: PosPayOpts,
  ) => {
    // Credit (F4) sits beside Sale Return (F5) on the keyboard and every POS layout; a mis-press
    // used to save the bill on credit at once. Ask first; the dialog calls back with creditConfirmed.
    // A refund-due exchange skips this: it falls through to Mix below, as before.
    const refundDue = posHasRefundDue(finalAmount, exchangeRefundDue);
    const isCod = opts?.cod === true && method === 'pay_later';
    if (isCod) {
      if (paymentLockRef.current || isSaving) return;
      if (items.length === 0) {
        toast.error("No Items", { description: "Please add items to the cart before processing payment" });
        return;
      }
      if (currentSaleId && !isHeldSale) {
        toast.error("COD is for new bills", { description: "Record the payment of a saved bill from the POS Dashboard." });
        return;
      }
      if (refundDue) {
        toast.error("Nothing to collect", { description: "This bill has a refund due, so it cannot be Cash on Delivery." });
        return;
      }
      if (!hasNamedPosCustomer()) {
        showCustomerNameRequiredWindow();
        return;
      }
      if (codMobileMissing(customerPhone)) {
        toast.error("Mobile number needed", { description: "Type the customer's mobile number for a Cash on Delivery bill." });
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        toast.error("No internet", { description: "A Cash on Delivery bill needs the internet to save." });
        return;
      }
    }
    if (method === 'pay_later' && opts?.creditConfirmed !== true && !refundDue && !isCod) {
      if (paymentLockRef.current || isSaving) return;
      if (items.length === 0) {
        toast.error("No Items", { description: "Please add items to the cart before processing payment" });
        return;
      }
      if (!hasNamedPosCustomer()) {
        showCustomerNameRequiredWindow();
        return;
      }
      if (!posCreditAllowed()) return;
      setCreditConfirm({ customer: customerName.trim(), billAmount: finalAmount, due: posTenderDue });
      return;
    }
    if (
      items.length > 0 &&
      !paymentLockRef.current &&
      !isSaving &&
      !ensurePosMobile({ kind: "pay", method, opts })
    ) {
      return;
    }
    // "Ask amount received" (Settings → POS): type what the customer gave; Cash shows the return
    // amount, then OK saves and prints. Not for exchange refunds (they go to Mix / cash refund),
    // a bill with nothing to collect, or Card / UPI on a Pine Labs machine (the machine takes the amount).
    if (
      posAskAmountReceived &&
      method !== 'pay_later' &&
      opts?.amountReceivedConfirmed !== true &&
      items.length > 0 &&
      !paymentLockRef.current &&
      !isSaving &&
      posTenderDue > 0.005 &&
      !refundDue &&
      !(method !== 'cash' && pineLabs.ready && (!currentSaleId || isHeldSale))
    ) {
      setAmountReceivedPrompt({ method, due: posTenderDue, opts });
      return;
    }
    // Ref-based lock prevents duplicate saves from rapid keyboard + click combos
    // (isSaving is React state and only updates on next render — too slow for rapid inputs)
    if (paymentLockRef.current || isSaving) {
      return;
    }
    paymentLockRef.current = true;
    posSaveBegin(`cash-path:${method}`);

    if (items.length === 0) {
      paymentLockRef.current = false;
      toast.error("No Items", { description: "Please add items to the cart before processing payment" });
      return;
    }

    if (blockUnbackedSaleReturnAdjust()) {
      paymentLockRef.current = false;
      return;
    }

    // Same-bill exchange: Cash pays the refund now (the net box used to show −200,
    // and clicking Cash left that ₹200 on the customer). UPI / card / credit still open Mix.
    const paymentRoute = posPaymentKeyRoute(method, finalAmount, exchangeRefundDue);
    if (paymentRoute.kind === "mix") {
      paymentLockRef.current = false;
      handleMixPayment();
      return;
    }
    const cashExchangeRefund = paymentRoute.cashExchangeRefund;

    if (!(await passesPreSaveCartChecks())) {
      paymentLockRef.current = false;
      return;
    }

    if (method === 'pay_later' && !hasNamedPosCustomer()) {
      paymentLockRef.current = false;
      showCustomerNameRequiredWindow();
      return;
    }

    if (!(await posPointsStillAvailable())) {
      paymentLockRef.current = false;
      return;
    }

    // Pine Labs card machine: the customer pays on the machine first; the bill is saved only once
    // the machine approves (or the cashier says it was paid on the machine by hand). New and
    // resumed bills only: editing a saved bill never charges again.
    let machinePayment: Extract<PineLabsCollectOutcome, { kind: "approved" }> | null = null;
    if ((method === 'card' || method === 'upi') && pineLabs.ready && (!currentSaleId || isHeldSale) && posTenderDue > 0.005) {
      const already = pineLabsPaidRef.current;
      if (already && Math.abs(already.amount - posTenderDue) < 0.01) {
        machinePayment = already.outcome;
      } else {
        const outcome = await pineLabs.collect(posTenderDue, method);
        if (outcome.kind === 'cancelled') {
          paymentLockRef.current = false;
          return;
        }
        if (outcome.kind === 'approved') {
          machinePayment = outcome;
          pineLabsPaidRef.current = { amount: posTenderDue, outcome };
        }
      }
      // The machine says how it was paid (a UPI scan on a "Card" press is saved as UPI).
      if (machinePayment) method = machinePayment.method;
    }

    // Save the sale with the selected payment method
    const saleData = {
      ...withPosAdvance(buildSaleData({
        customerId,
        customerName,
        customerPhone,
        salesman: selectedSalesman || null,
        notes: saleNotes || null,
        saleDate: buildPosSaleDate(),
      })),
      refundAmount: cashExchangeRefund,
      ...posCrmPointsForPrint,
      financerDetails: financerDetails || null,
      printFirm: posPrintFirm,
      ...(isCod ? { isCod: true } : {}),
    };
    const exchangeBreakdown =
      cashExchangeRefund > 0.005
        ? {
            cashAmount: 0,
            cardAmount: 0,
            upiAmount: 0,
            bankAmount: 0,
            totalPaid: 0,
            refundAmount: cashExchangeRefund,
            issueCreditNote: false,
            refundMode: "cash" as const,
          }
        : undefined;
    const saveMethod = exchangeBreakdown ? "multiple" : method;

    // Use resumeHeldSale if this is a held sale, updateSale if editing, otherwise create new
    const linkReturnsAfterSave = await attachSameBillReturnsToCustomer();
    posSaveMark("attach_returns");
    let result;
    if (isHeldSale && currentSaleId) {
      result = await resumeHeldSale(currentSaleId, withPosShift(saleData), saveMethod, exchangeBreakdown, buildPosRuntimeOpts());
    } else if (currentSaleId) {
      result = await updateSale(currentSaleId, saleData, saveMethod, exchangeBreakdown, buildPosRuntimeOpts());
    } else {
      result = await saveSale(withPosShift(saleData), saveMethod, exchangeBreakdown, 'pos', buildPosRuntimeOpts());
    }
    posSaveMark("save_sale_total");
    
    // Release lock after save attempt completes
    paymentLockRef.current = false;
    if (result) await linkReturnsAfterSave(result);

    if (machinePayment) {
      if (result) {
        pineLabsPaidRef.current = null;
        if (currentOrganization?.id) {
          void linkPineLabsPayment(supabase as never, currentOrganization.id, machinePayment.transactionId, result.id, result.sale_number);
        }
      } else {
        // Paid on the machine but the bill did not save: say so; pressing Card / UPI again saves
        // the bill against this payment without charging the customer again.
        toast.error(`₹${posTenderDue.toLocaleString("en-IN")} was paid on the card machine (ref ${machinePayment.ptrn}) but the bill was not saved`, {
          description: "Press the same payment button again to save the bill. The customer will not be charged again.",
          duration: 30_000,
        });
      }
    }

    if (result) {
      announceOtherDayBill(result);
      // Save financer details if provided
      await saveFinancerAfterSave(result);
      // Store invoice number and sale ID for printing
      setCurrentInvoiceNumber(result.sale_number);
      setCurrentSaleId(result.id);

      await applyAdvanceAfterSave(result);
      
      // Silent operation - no toast for POS save
      
      const salesmanForPrint = selectedSalesman || (result as any)?.salesman || '';

      const saveAccount = await resolvePosInvoiceAccountFacets({
        organizationId: currentOrganization?.id,
        customerId,
        billTotal: cashExchangeRefund > 0.005 ? 0 : finalAmount,
        receivedToday: cashExchangeRefund > 0.005 || method === "pay_later" ? 0 : posTenderDue,
        accountIncludesThisBill: true,
        fallback: customerBalance,
        fallbackUnusedAdvance: customerUnusedAdvance,
      });

      // Store invoice data for print dialog BEFORE clearing the form
      const invoiceDataForPrint = {
        ...buildSavedBillPrintBase(result, saveAccount, salesmanForPrint),
        finalAmount: cashExchangeRefund > 0.005 ? 0 : finalAmount,
        refundCash: cashExchangeRefund,
        method: cashExchangeRefund > 0.005 ? "multiple" : isCod ? COD_PAYMENT_LABEL : method,
        // Credit-note redemption prints on the S/R line above, not as Credit tender.
        creditAmount: 0,
        paidAmount: cashExchangeRefund > 0.005 ? 0 : method === 'pay_later' ? 0 : posTenderDue,
        // Advance / gift voucher on this bill: prints as its own payment line.
        advanceAdjusted: cashExchangeRefund > 0.005 ? 0 : totalBillAdvance,
      };
      
      // Auto-record salesman commission
      // Offline bills get their commission when they are sent (useOfflinePosSync).
      recordCommissionAfterSave(result);

      // WhatsApp invoice auto-send is handled by useSaveSale hook — do NOT send here to avoid duplicates
      // Set print snapshot first so hidden invoice re-renders with salesman before cart clears.
      // flushSync: commit portal DOM before cart clear + auto-print (avoids blank clone).
      flushSync(() => setSavedInvoiceData(invoiceDataForPrint));
      applyLastCompletedPosHint(result.sale_number, finalAmount, totals.quantity);

      // Clear the form immediately after successful save (reset to new blank invoice)
      resetPosBillAfterSave();
      
      posSaveMark("before_dialog");
      triggerPosAutoPrintIfEnabled(() => setShowPrintConfirmDialog(true));
      
      // Focus on barcode input for next sale
      setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 100);
    }
  };

  const handleMixPayment = () => {
    if (items.length === 0) {
      toast.error("No Items", { description: "Please add items to the cart before processing payment" });
      return;
    }
    if (blockUnbackedSaleReturnAdjust()) return;
    if (!ensurePosMobile({ kind: "mix" })) return;
    // Auto-set refund if final amount is negative (same-bill exchange excess)
    // (Threshold `< 0` kept as it was here; the amount is the shared rule.)
    if (finalAmount < 0 || exchangeRefundDue > 0.005) {
      setRefundAmount(posRefundDueAmount(finalAmount, exchangeRefundDue));
    } else if (Math.abs(mixDialogBillAmount) <= 0.005) {
      // S/R, advance or credit covers the whole bill: Mix Payment has nothing to split and
      // its Save stays disabled (it used to open at ₹0 and leave the cashier stuck).
      toast.info("Nothing to collect on this bill", {
        description: "It is fully covered. Press Cash (F1) to save it.",
      });
      return;
    }
    setShowMixPaymentDialog(true);
  };

  const handleMixPaymentSave = async (paymentData: {
    cashAmount: number;
    cardAmount: number;
    upiAmount: number;
    bankAmount?: number;
    /** Mix Payment Finance box (kept inside card_amount; shown as Finance on the bill). */
    financeAmount?: number;
    creditAmount: number;
    totalPaid: number;
    refundAmount: number;
    issueCreditNote?: boolean;
    refundMode?: 'cash' | 'upi' | 'bank_transfer';
    codBalance?: boolean;
  }) => {
    // Mix Payment "Balance as COD": the unpaid rest is Cash on Delivery (new bills only).
    const mixIsCod = paymentData.codBalance === true && (!currentSaleId || isHeldSale);
    if (mixIsCod) {
      if (codMobileMissing(customerPhone)) {
        toast.error("Mobile number needed", { description: "Type the customer's mobile number for a Cash on Delivery bill." });
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        toast.error("No internet", { description: "A Cash on Delivery bill needs the internet to save." });
        return;
      }
      // Nothing paid now: the same as the COD button.
      if ((Number(paymentData.totalPaid) || 0) <= 0.005) {
        await handlePaymentAndPrint('pay_later', { creditConfirmed: true, cod: true });
        return;
      }
    }
    // −200 in the refund box is ₹200 paid back to the customer, not a new charge.
    paymentData = {
      ...paymentData,
      refundAmount: Math.abs(Number(paymentData.refundAmount) || 0),
    };
    posSaveBegin("mix-path");
    // Customer name required only when mix payment leaves a credit balance on the bill.
    // Paise left by a sale return (under ₹1) are not credit; the bill still settles.
    const mixCreditAmount = Math.max(0, Number(paymentData.creditAmount) || 0);
    if (mixCreditAmount >= MIX_CREDIT_MIN_RUPEE && !hasNamedPosCustomer()) {
      showCustomerNameRequiredWindow("mix_credit");
      return;
    }
    // Cash refund after S/R excess is fine without a customer (walk-in).
    // Issue C/Note still needs a named customer so credit can be redeemed later.
    if (
      paymentData.issueCreditNote &&
      paymentData.refundAmount > 0.01 &&
      !hasNamedPosCustomer()
    ) {
      toast.error("Customer Name Required", {
        description: "Please enter customer name to issue a credit note. Cash refund does not require a customer.",
      });
      setOpenCustomerSearch(true);
      return;
    }

    if (!(await passesPreSaveCartChecks())) {
      return;
    }
    if (!(await posPointsStillAvailable())) return;

    // Rule B: netAmount stays the full bill from buildSaleData (never the after-return
    // finalAmount). Save caps S/R to the bill and settles the excess as refund / CN.
    // Passing the negative after-return figure zeroed the bill and left the return unused.
    // Explicit refundAmount (or issueCreditNote) tells save to settle excess instead of
    // toasting "remains for a future bill".
    const saleData = {
      ...withPosAdvance(buildSaleData({
        customerId,
        customerName,
        customerPhone,
        salesman: selectedSalesman || null,
        notes: saleNotes || null,
        saleDate: buildPosSaleDate(),
      })),
      refundAmount: paymentData.issueCreditNote ? 0 : paymentData.refundAmount,
      ...posCrmPointsForPrint,
      financerDetails: financerDetails || null,
      printFirm: posPrintFirm,
      ...(mixIsCod ? { isCod: true } : {}),
    };

    const paymentMethodType: 'multiple' = 'multiple';

    // ── Refund cash-flow audit fix ─────────────────────────────────────────
    // For refunds (negative net) where cash/upi/card amounts in the dialog
    // are 0 and the user picked a refundMode, persist the refund as NEGATIVE
    // cash/upi/card on the sale so cashier reports show the outflow and the
    // ledger can detect a true refund (vs phantom credit).
    let breakdownForSave = {
      ...paymentData,
      issueCreditNote: !!paymentData.issueCreditNote,
    };
    const isRefundOutflow =
      paymentData.refundAmount > 0 &&
      !paymentData.issueCreditNote &&
      paymentData.cashAmount === 0 &&
      paymentData.cardAmount === 0 &&
      paymentData.upiAmount === 0;
    if (isRefundOutflow) {
      const refund = paymentData.refundAmount;
      const mode = paymentData.refundMode || 'cash';
      breakdownForSave = {
        ...breakdownForSave,
        cashAmount: mode === 'cash' ? -refund : 0,
        upiAmount: mode === 'upi' ? -refund : 0,
        // 'bank_transfer' is treated as a card/bank outflow on the sale row
        cardAmount: mode === 'bank_transfer' ? -refund : 0,
      };
    }

    // Completing a parked Hold/ bill must assign a POS number (resumeHeldSale).
    const linkReturnsAfterSave = await attachSameBillReturnsToCustomer();
    posSaveMark("attach_returns");
    const result = isHeldSale && currentSaleId
      ? await resumeHeldSale(currentSaleId, withPosShift(saleData), paymentMethodType as any, breakdownForSave, buildPosRuntimeOpts())
      : currentSaleId
      ? await updateSale(currentSaleId, saleData, paymentMethodType as any, breakdownForSave, buildPosRuntimeOpts())
      : await saveSale(withPosShift(saleData), paymentMethodType as any, breakdownForSave, 'pos', buildPosRuntimeOpts());
    posSaveMark("save_sale_total");
    if (result) await linkReturnsAfterSave(result);
    
    if (result) {
      announceOtherDayBill(result);
      // Save financer details if provided
      await saveFinancerAfterSave(result);
      // Store invoice number and sale ID for printing
      setCurrentInvoiceNumber(result.sale_number);
      const wasEditing = !!currentSaleId;
      setCurrentSaleId(result.id);
      
      const isRefund = paymentData.refundAmount > 0 && !paymentData.issueCreditNote;
      const isCreditNote = paymentData.issueCreditNote && paymentData.refundAmount > 0;
      
      // If issuing credit note, create it
      if (isCreditNote) {
        const creditNote = await createCreditNote({
          saleId: result.id,
          saleNumber: result.sale_number,
          customerId: customerId || null,
          customerName: customerName || 'Walk in Customer',
          customerPhone: customerPhone || null,
          creditAmount: paymentData.refundAmount,
          notes: `Credit note issued against invoice ${result.sale_number}`,
        });
        
        if (creditNote) {
          setCreditNoteData(creditNote);
          setShowCreditNoteDialog(true);
        }
      }

      void (async () => {
        try {
          const billNet = Number((result as any).net_amount ?? 0);
          const alreadyLinkedCn = (result as any).credit_note_id;
          const srAdjOnBill = Number(saleData.saleReturnAdjust ?? 0);
          const skipAutoCnBecauseSrAdjust =
            srAdjOnBill > 0.01 && billNet < 0 && customerId && !alreadyLinkedCn;
          if (
            !isCreditNote &&
            !isRefund &&
            !wasEditing &&
            billNet < 0 &&
            customerId &&
            !alreadyLinkedCn &&
            currentOrganization?.id &&
            !skipAutoCnBecauseSrAdjust
          ) {
            const autoCnAmount = Math.abs(billNet);
            const autoCn = await createCreditNote({
              saleId: result.id,
              saleNumber: result.sale_number,
              customerId: customerId,
              customerName: customerName || "Walk in Customer",
              customerPhone: customerPhone || null,
              creditAmount: autoCnAmount,
              notes: `Auto-issued from S/R adjustment on invoice ${result.sale_number}`,
            });
            if (autoCn) {
              setAvailableCreditBalance((prev) => prev + autoCnAmount);
            }
          }
        } catch (autoCnErr) {
          console.error("Auto credit note creation failed:", autoCnErr);
        }
      })();
      
      // Silent operation - no toast for POS save
      
      // Credit and points operations moved to after print dialog (non-blocking, see below)
      
      const salesmanForPrint = selectedSalesman || (result as any)?.salesman || '';

      const mixAccount = await resolvePosInvoiceAccountFacets({
        organizationId: currentOrganization?.id,
        customerId,
        billTotal: isRefund ? 0 : finalAmount,
        receivedToday: paymentData.totalPaid,
        accountIncludesThisBill: true,
        fallback: customerBalance,
        fallbackUnusedAdvance: customerUnusedAdvance,
      });

      // Store invoice data BEFORE clearing the form (only for non-credit note cases)
      const invoiceDataForPrint = !isCreditNote ? {
        ...buildSavedBillPrintBase(result, mixAccount, salesmanForPrint),
        finalAmount: isRefund ? 0 : finalAmount,
        method: isRefund ? `refund_${paymentData.refundMode || 'cash'}` : 'multiple',
        paymentBreakdown: breakdownForSave,
        refundAmount: paymentData.refundAmount,
        refundCash: isRefund ? paymentData.refundAmount : 0,
        paidAmount: paymentData.totalPaid,
        advanceAdjusted: totalBillAdvance,
        financeAmount: Number((result as any).finance_amount) || Math.min(Number(result.card_amount) || 0, Number(paymentData.financeAmount) || 0),
        creditAmount: paymentData.creditAmount || 0,
      } : null;
      
      // Auto-record salesman commission
      // Offline bills get their commission when they are sent (useOfflinePosSync).
      recordCommissionAfterSave(result);

      // WhatsApp invoice auto-send is handled by useSaveSale hook — do NOT send here to avoid duplicates

      resetPosBillAfterSave();
      
      if (invoiceDataForPrint) {
        // flushSync: commit portal DOM before cart clear + auto-print (avoids blank clone).
        flushSync(() => setSavedInvoiceData(invoiceDataForPrint));
        applyLastCompletedPosHint(
          result.sale_number,
          isRefund ? 0 : finalAmount,
          totals.quantity,
        );
        posSaveMark("before_dialog");
        triggerPosAutoPrintIfEnabled(() => setShowPrintConfirmDialog(true));
      }
      
      // Focus on barcode input for next sale
      setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 100);
      
      if (!isCreditNote) {
        noteCreditApplyOutcome(result, customerId);
      }
      if (!isCreditNote && !isRefund) {
        await applyAdvanceAfterSave(result);
      }
    }
  };

  // Setup print handler using react-to-print
  const getPageStyle = () => {
    const format = posBillFormat;
    let size = 'A5 portrait';
    let margin = '5mm';

    if (posInvoiceTemplate === 'real-tast') {
      return `${getRealTastA4PrintPageStyle()}
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
    }

    if (posInvoiceTemplate === 'krishna-mobile-a5') {
      return `${getKrishnaA5HorizontalPrintPageStyle()}
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
    }

    if (posInvoiceTemplate === 'retail-erp-preprinted') {
      const isA5 = format === 'a5' || format === 'a5-horizontal';
      const isA5Landscape = format === 'a5-horizontal';
      // Exact mm sizes — more reliable than "A5 portrait" with Chrome / Print-to-PDF on Windows
      const pageSize = isA5Landscape
        ? '210mm 148mm'
        : isA5
          ? '148mm 210mm'
          : '210mm 297mm';
      const contentW = isA5Landscape ? '210mm' : isA5 ? '148mm' : '210mm';
      const contentH = isA5Landscape ? '148mm' : isA5 ? '210mm' : '297mm';
      return `
      @page {
        size: ${pageSize};
        margin: 0;
      }
      @media print {
        html, body {
          width: ${contentW} !important;
          height: ${contentH} !important;
          max-width: ${contentW} !important;
          max-height: ${contentH} !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
          background: #fff !important;
        }
        .invoice-print-source,
        .invoice-print-source-screen,
        .invoice-print-root,
        .retail-erp-all-pages {
          width: ${contentW} !important;
          max-width: ${contentW} !important;
          margin: 0 !important;
          padding: 0 !important;
          visibility: visible !important;
          opacity: 1 !important;
          display: block !important;
          overflow: hidden !important;
        }
        .retail-erp-invoice-template {
          width: ${contentW} !important;
          max-width: ${contentW} !important;
          height: ${contentH} !important;
          max-height: ${contentH} !important;
          margin: 0 !important;
          box-sizing: border-box !important;
          overflow: hidden !important;
          padding-left: ${isA5 ? "5.5mm" : "8mm"} !important;
          padding-right: ${isA5 ? "7mm" : "10mm"} !important;
          padding-bottom: ${isA5 ? "7mm" : "8mm"} !important;
          page-break-after: avoid !important;
          page-break-inside: avoid !important;
        }
      }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
    }

    if (isA5PortraitInvoiceTemplate(posInvoiceTemplate)) {
      return `
      @page {
        size: A5 portrait;
        margin: 4mm;
      }
      @media print {
        html, body {
          width: 100%;
          margin: 0;
          padding: 0;
        }
        .retail-tax-ezzy-page,
        .retail-erp-invoice-template {
          width: 100% !important;
          max-width: none !important;
          /* Keep hidden so A5 SN grid cannot paint over Note/totals (PDF/print align). */
          overflow: hidden !important;
        }
        .retail-erp-items-grow {
          overflow: hidden !important;
          min-height: 0 !important;
        }
        .invoice-print-source,
        .invoice-print-source-screen,
        .invoice-print-root,
        .thermal-print-80mm,
        .thermal-receipt-container {
          visibility: visible !important;
          opacity: 1 !important;
          display: block !important;
          clip: auto !important;
          clip-path: none !important;
          transform: none !important;
          overflow: visible !important;
        }
      }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
    }
    
    switch (format) {
      case 'a5-horizontal':
        size = 'A5 landscape';
        break;
      case 'a4':
        size = 'A4 portrait';
        margin = '10mm';
        break;
      case 'thermal': {
        const thermalPage = posThermalPageCss(posThermalPaper);
        return `
      @page {
        size: ${thermalPage.pageSize};
        margin: 0;
      }
      ${getThermalReceiptPageStyleFragment(posThermalPaper)}
      @media print {
        html, body {
          width: ${thermalPage.sourceWidth} !important;
          max-width: ${thermalPage.sourceWidth} !important;
          margin: 0 !important;
          padding: 0 !important;
          height: auto !important;
          overflow: visible !important;
        }
        .invoice-print-source,
        .invoice-print-source-screen,
        .invoice-print-root,
        .thermal-print-80mm,
        .thermal-receipt-container,
        .modern-thermal-receipt {
          visibility: visible !important;
          opacity: 1 !important;
          display: block !important;
          clip: auto !important;
          clip-path: none !important;
          transform: none !important;
          overflow: visible !important;
        }
        .invoice-print-source-screen,
        .invoice-print-source,
        .invoice-print-root {
          width: ${thermalPage.sourceWidth} !important;
          max-width: ${thermalPage.sourceWidth} !important;
          margin: 0 !important;
          padding: 0 !important;
          transform: none !important;
          zoom: 1 !important;
        }
      }
    `;
      }
      default: // a5-vertical
        size = 'A5 portrait';
        break;
    }
    
    return `
      @page {
        size: ${size};
        margin: ${margin};
      }
      @media print {
        html, body {
          width: 100%;
          margin: 0;
          padding: 0;
        }
        .invoice-print-source,
        .invoice-print-source-screen,
        .invoice-print-root,
        .thermal-print-80mm,
        .thermal-receipt-container,
        .modern-thermal-receipt {
          visibility: visible !important;
          opacity: 1 !important;
          display: block !important;
          clip: auto !important;
          clip-path: none !important;
          transform: none !important;
          overflow: visible !important;
        }
      }
      ${INVOICE_PRINT_VISIBILITY_OVERRIDE_CSS}
    `;
  };

  const getCreditNotePageStyle = (): string =>
    getPosDocumentPrintPageStyle(
      posBillFormat,
      posThermalPaper,
      getThermalReceiptPageStyleFragment(posThermalPaper),
    );

  const handlePrint = useReactToPrint({
    contentRef: invoicePrintRef,
    documentTitle: savedInvoiceData?.invoiceNumber || "Invoice",
    pageStyle: getPageStyle(),
    onBeforePrint: () =>
      new Promise<void>((resolve) => {
        waitForPrintReady(invoicePrintRef, resolve, { maxWait: 8000 });
      }),
    onAfterPrint: async () => {
      refreshPosAfterBillPrint();
      toast.success("Success", { description: "Invoice printed successfully" });

      // Clear saved invoice data so screen is ready for new invoice
      setSavedInvoiceData(null);
      setShowPrintPreview(false);

      // Open cash drawer if enabled in settings
      const billBarcodeSettings = (settingsData as any)?.bill_barcode_settings;
      if (billBarcodeSettings?.enable_cash_drawer) {
        const drawerPin = billBarcodeSettings?.cash_drawer_pin || 'pin2';
        await openCashDrawer(undefined, { pin: drawerPin, showToast: false });
      }

      // Focus barcode input for next sale
      setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 100);
    },
  });

  const handlePrintCreditNote = useReactToPrint({
    contentRef: creditNotePrintRef,
    documentTitle: creditNoteData?.credit_note_number || "Credit Note",
    pageStyle: getCreditNotePageStyle(),
    expectedMaxPages: 1,
    onBeforePrint: () =>
      new Promise<void>((resolve) => {
        waitForPrintReady(creditNotePrintRef, resolve, { maxWait: 8000 });
      }),
    onPrintError: (_location, error) => {
      console.error("[POSSales] credit note print failed", error);
      toast.error("Print failed", {
        description: "Could not open the print dialog. Try again or check your printer settings.",
      });
    },
  });

  const triggerCreditNotePrint = useCallback(() => {
    if (!creditNoteData) {
      toast.error("Nothing to print", { description: "Credit note is not loaded yet." });
      return;
    }
    if (!creditNotePrintRef.current) {
      toast.error("Print failed", { description: "Credit note layout is not ready. Try again." });
      return;
    }
    waitForPrintReady(creditNotePrintRef, () => handlePrintCreditNote(), { maxWait: 8000 });
  }, [creditNoteData, handlePrintCreditNote]);

  // Keep ref in sync for estimate print (handlePrint defined after estimate handler)
  handlePrintRef.current = handlePrint;

  const handleTriggerBrowserPrint = useCallback(() => {
    // HARD GUARD: never print an unsaved cart. Only allow when either:
    //  (a) a real sale has been saved (savedInvoiceData.saleId present), or
    //  (b) user explicitly chose Estimate (savedInvoiceData.isEstimate === true)
    if (!savedInvoiceData || (!savedInvoiceData.saleId && !savedInvoiceData.isEstimate)) {
      toast.error("Cannot print unsaved bill", {
        description: "Complete payment to save the invoice, or press F9 for Estimate.",
      });
      return;
    }
    waitForPrintReady(invoicePrintRef, () => handlePrint(), { maxWait: 8000 });
  }, [handlePrint, savedInvoiceData]);

  const renderPosPrintSource = () => {
    // Only a saved bill or an estimate is ever printed (see handleTriggerBrowserPrint's guard;
    // every print path sets savedInvoiceData first, with flushSync). Drawing the live cart here
    // re-rendered the whole invoice template with every line on each scan and keystroke: a
    // 50–80 line supermarket bill slowed down with every item (Nov 2026).
    if (!savedInvoiceData) return null;
    return (
      <div
        className={`invoice-print-source-screen invoice-print-source${posBillFormat === 'thermal' ? ' thermal-print-page' : ''}${posBillFormat === 'thermal' && posThermalPaper === '58mm' ? ' thermal-paper-58' : ''}`}
        data-print-format={posBillFormat === 'thermal' ? 'thermal' : undefined}
        style={posPrintSourceStyle}
      >
        <div ref={invoicePrintRef} className="invoice-print-source" style={{ position: 'relative' }}>
          {savedInvoiceData?.isEstimate && (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%) rotate(-30deg)',
                fontSize: posBillFormat === 'thermal' ? '28px' : '60px',
                fontWeight: 'bold',
                color: 'rgba(0, 0, 0, 0.08)',
                letterSpacing: '8px',
                pointerEvents: 'none',
                zIndex: 10,
                whiteSpace: 'nowrap',
              }}
            >
              ESTIMATE
            </div>
          )}
          <InvoiceWrapper
            customerId={savedInvoiceData?.customerId || customerId || null}
            template={posInvoiceTemplate}
            format={posInvoiceWrapperFormat}
            thermalPaper={posThermalPaper}
            showMRP={enableMrp}
            showYouSaved={enableMrp ? undefined : false}
            // Only show a real invoice number when we actually have a saved sale or are editing one.
            // Falling back to nextInvoicePreview here caused unsaved cart prints to carry a real-looking
            // sequential number (e.g. POS/26-27/1576) that the next saved sale then reused.
            billNo={
              savedInvoiceData?.invoiceNumber
                || currentInvoiceNumber
                || 'DRAFT'
            }
            date={new Date()}
            customerName={savedInvoiceData?.customerName || customerName || 'Walk in Customer'}
            customerAddress={savedInvoiceData?.customerAddress || customers.find((c) => c.id === customerId)?.address || ''}
            customerMobile={savedInvoiceData?.customerPhone || customerPhone || ''}
            customerGSTIN={savedInvoiceData?.customerGstNumber || customers.find((c) => c.id === customerId)?.gst_number || ''}
            customerTransportDetails={savedInvoiceData?.customerTransportDetails || (customers.find((c) => c.id === customerId) as any)?.transport_details || ''}
            items={
              savedInvoiceData
                ? savedInvoiceData.items.map((item: any, index: number) =>
                    mapPosPrintItem(item, index, invoiceTaxType),
                  )
                : items.map((item, index) => mapPosPrintItem(item, index, invoiceTaxType))
            }
            subTotal={savedInvoiceData?.totals.subtotal || totals.mrp}
            discount={
              savedInvoiceData
                ? savedInvoiceData.totals.discount + savedInvoiceData.flatDiscountAmount
                : totals.discount + flatDiscountAmount
            }
            saleReturnAdjust={
              savedInvoiceData?.saleReturnAdjust ||
              posPrintSaleReturnAdjust(saleReturnAdjust, creditApplied)
            }
            grandTotal={savedInvoiceData ? savedInvoiceData.finalAmount : finalAmount}
            billNetAmount={savedInvoiceData?.billNetAmount ?? totals.billAmount}
            cashPaid={
              savedInvoiceData
                ? savedInvoiceData.method === "cash"
                  ? (savedInvoiceData.paidAmount ?? savedInvoiceData.finalAmount)
                  : savedInvoiceData.cashAmount || 0
                : paymentMethod === "cash"
                  ? posTenderDue
                  : 0
            }
            upiPaid={
              savedInvoiceData
                ? savedInvoiceData.method === "upi"
                  ? (savedInvoiceData.paidAmount ?? savedInvoiceData.finalAmount)
                  : savedInvoiceData.upiAmount || 0
                : paymentMethod === "upi"
                  ? posTenderDue
                  : 0
            }
            paymentMethod={savedInvoiceData?.method || paymentMethod}
            cashAmount={savedInvoiceData?.cashAmount || 0}
            upiAmount={savedInvoiceData?.upiAmount || 0}
            cardAmount={savedInvoiceData?.cardAmount || 0}
            creditAmount={savedInvoiceData?.creditAmount || 0}
            financeAmount={savedInvoiceData?.financeAmount || savedInvoiceData?.paymentBreakdown?.financeAmount || 0}
            refundCash={savedInvoiceData?.refundCash || 0}
            advanceAdjusted={savedInvoiceData ? savedInvoiceData.advanceAdjusted || 0 : totalBillAdvance}
            notes={
              savedInvoiceData?.isEstimate
                ? `** ESTIMATE - NOT A FINAL INVOICE **${savedInvoiceData?.notes ? '\n' + savedInvoiceData.notes : ''}`
                : savedInvoiceData?.notes || saleNotes
            }
            pointsBalance={savedInvoiceData ? savedInvoiceData.pointsBalance : undefined}
            pointsRedeemed={savedInvoiceData ? savedInvoiceData.pointsRedeemed : undefined}
            pointsRedemptionValue={savedInvoiceData ? savedInvoiceData.pointsRedemptionValue : undefined}
            paidAmount={savedInvoiceData?.paidAmount ?? (paymentMethod === 'pay_later' ? 0 : finalAmount)}
            previousBalance={savedInvoiceData?.previousBalance ?? customerBalance ?? 0}
            unusedAdvance={savedInvoiceData?.unusedAdvance ?? customerUnusedAdvance ?? 0}
            roundOff={savedInvoiceData?.roundOff ?? roundOff}
            salesman={savedInvoiceData?.salesman || selectedSalesman || ''}
            taxType={invoiceTaxType}
            financerDetails={savedInvoiceData?.financerDetails || financerDetails}
            printFirm={savedInvoiceData ? normalizePrintFirm(savedInvoiceData.printFirm) : (posPrintFirm ?? null)}
          />
        </div>
      </div>
    );
  };

  const posPrintPortal =
    typeof document !== 'undefined' ? createPortal(renderPosPrintSource(), document.body) : null;

  const handlePrintFromDialog = async () => {

    setShowPrintConfirmDialog(false);

    // Try QZ Tray direct print first
    if (isDirectPrintEnabled) {
      // Wait for invoice to fully render before direct printing
      waitForPrintReady(invoicePrintRef, async () => {
        const paperSize = resolvePosDirectPrintPaper(
          posBillFormat,
          (settingsData as any)?.bill_barcode_settings?.direct_print_pos_paper,
        );
        const success = await directPrint(invoicePrintRef.current, {
          context: 'pos',
          paperSize,
          onFallback: () => {
            // Fallback to browser print
            handleTriggerBrowserPrint();
          },
          onSuccess: async () => {
            refreshPosAfterBillPrint();
            setSavedInvoiceData(null);
            setShowPrintPreview(false);
            // Open cash drawer if enabled
            const billBarcodeSettings = (settingsData as any)?.bill_barcode_settings;
            if (billBarcodeSettings?.enable_cash_drawer) {
              const drawerPin = billBarcodeSettings?.cash_drawer_pin || 'pin2';
              await openCashDrawer(undefined, { pin: drawerPin, showToast: false });
            }
            setTimeout(() => barcodeInputRef.current?.focus(), 100);
          },
        });
      });
      return;
    }
    
    // Direct print without preview - wait for data + DOM + images
    handleTriggerBrowserPrint();
  };

  const handleClosePrintConfirmDialog = () => {
    refreshPosAfterBillPrint();
    setShowPrintConfirmDialog(false);
    setSavedInvoiceData(null);
    
    // Focus on barcode input for next sale
    setTimeout(() => {
      barcodeInputRef.current?.focus();
    }, 100);
  };

  const { sendWhatsApp } = useWhatsAppSend();

  const handleWhatsAppShare = async (useCurrentData: boolean = false) => {
    const phone = useCurrentData ? customerPhone : savedInvoiceData?.customerPhone;
    const invoiceNo = useCurrentData ? currentInvoiceNumber : savedInvoiceData?.invoiceNumber;
    const name = useCurrentData ? customerName : savedInvoiceData?.customerName;
    const itemsToUse = useCurrentData ? items : savedInvoiceData?.items;
    const totalAmount = useCurrentData ? finalAmount : savedInvoiceData?.finalAmount;
    const discountAmount = useCurrentData ? (totals.discount + flatDiscountAmount) : ((savedInvoiceData?.totals?.discount || 0) + (savedInvoiceData?.flatDiscountAmount || 0));
    const grossAmount = useCurrentData ? totals.mrp : (savedInvoiceData?.totals?.mrp || 0);
    const method = useCurrentData ? paymentMethod : savedInvoiceData?.method;
    const srAdjust = useCurrentData
      ? posPrintSaleReturnAdjust(saleReturnAdjust, creditApplied)
      : (savedInvoiceData?.saleReturnAdjust || 0);
    const roundOffAmount = useCurrentData ? roundOff : (savedInvoiceData?.roundOff || 0);
    const custId = useCurrentData ? customerId : savedInvoiceData?.customerId;
    
    // Points data
    const pointsRedeemedAmt = useCurrentData ? pointsToRedeem : (savedInvoiceData?.pointsRedeemed || 0);
    const pointsRedemptionVal = useCurrentData ? pointsRedemptionValue : (savedInvoiceData?.pointsRedemptionValue || 0);
    
    // Get payment breakdown from savedInvoiceData (already saved)
    const cashAmt = savedInvoiceData?.cashAmount || 0;
    const cardAmt = savedInvoiceData?.cardAmount || 0;
    const upiAmt = savedInvoiceData?.upiAmount || 0;
    const creditAmt = savedInvoiceData?.creditAmount || 0;
    
    if (!phone) {
      toast.error("No Phone Number", { description: "Customer phone number is required to send WhatsApp message" });
      return;
    }

    const itemsList = itemsToUse?.map((item: any, index: number) =>
      `${index + 1}. ${item.productName} (${item.size}) - Qty: ${item.quantity} - ₹${(item.netAmount || 0).toFixed(2)}`
    ).join('\n') || '';

    // Get invoice URL if we have a sale ID - include org slug for branding
    const saleId = useCurrentData ? currentSaleId : savedInvoiceData?.saleId;
    const orgSlug = currentOrganization?.slug || localStorage.getItem("selectedOrgSlug") || '';
    const saleSettingsForLink = (settingsData as any)?.sale_settings || {};
    const invoiceUrl = saleId
      ? buildPublicInvoiceViewUrl({
          orgSlug,
          saleId,
          billContext: 'pos',
          saleSettings: saleSettingsForLink,
          baseUrl: window.location.origin,
        })
      : '';
    
    // Build payment breakdown
    const paymentParts: string[] = [];
    if (cashAmt > 0) paymentParts.push(`Cash: ₹${Number(cashAmt).toLocaleString("en-IN")}`);
    if (cardAmt > 0) paymentParts.push(`Card: ₹${Number(cardAmt).toLocaleString("en-IN")}`);
    if (upiAmt > 0) paymentParts.push(`UPI: ₹${Number(upiAmt).toLocaleString("en-IN")}`);
    if (creditAmt > 0) paymentParts.push(`Credit: ₹${Number(creditAmt).toLocaleString("en-IN")}`);
    const paymentBreakdown = paymentParts.length > 0 ? paymentParts.join(" | ") : (method || 'cash').toUpperCase();
    
    // Fetch customer outstanding and points if customer exists
    let outstandingText = '';
    let pointsText = '';
    if (custId) {
      const { data: customer } = await supabase
        .from('customers')
        .select('points_balance, total_points_earned')
        .eq('id', custId)
        .single();

      const pointsBalanceDb = Number(customer?.points_balance || 0);
      const pointsBalanceForMessage =
        pointsRedeemedAmt > 0
          ? (savedInvoiceData?.pointsBalance ??
            crmPointsPrintSnapshot({
              crmEnabled: isPointsEnabled,
              customerId: custId,
              balanceBefore: useCurrentData ? (customerPointsData?.balance ?? pointsBalanceDb) : pointsBalanceDb,
              pointsToRedeem: pointsRedeemedAmt,
              pointsEarned: 0,
            }).pointsBalance ??
            Math.max(0, pointsBalanceDb - pointsRedeemedAmt))
          : pointsBalanceDb;

      let customerBalance = 0;
      let customerAdvance = 0;
      if (currentOrganization?.id) {
        try {
          const snap = await fetchCustomerFinancialSnapshot(
            supabase,
            currentOrganization.id,
            custId,
          );
          customerBalance = Math.round(Number(snap.grossOutstandingDr) || 0);
          customerAdvance = Math.max(0, Math.round(Number(snap.advanceAvailable) || 0));
        } catch {
          customerBalance = 0;
        }
      }

      // Bills still unpaid, with any unused advance on its own line (shop rule, Nov 2026).
      if (customerBalance > 0) {
        outstandingText = `\n💰 *Outstanding Balance: ₹${Number(customerBalance).toLocaleString("en-IN")}*`;
      }
      if (customerAdvance > 0) {
        outstandingText += `\nAdvance available: ₹${Number(customerAdvance).toLocaleString("en-IN")}`;
      }
      
      // Add points info
      if (isPointsEnabled) {
        if (pointsRedeemedAmt > 0) {
          pointsText = `\n\n🎁 *Loyalty Points*\nPoints Redeemed: ${pointsRedeemedAmt} pts (₹${pointsRedemptionVal.toFixed(0)} discount)\nPoints Balance: ${pointsBalanceForMessage} pts`;
        } else if (pointsBalanceForMessage > 0) {
          pointsText = `\n\n🎁 *Loyalty Points*\nPoints Balance: ${pointsBalanceForMessage} pts`;
        }
      }
    }
    
    const message = `*Invoice Details*\n\nInvoice No: ${invoiceNo}\nDate: ${format(new Date(), 'dd/MM/yyyy')}\nCustomer: ${name || 'Walk in Customer'}\n\n*Items:*\n${itemsList}\n\nGross Amount: ₹${(grossAmount || 0).toFixed(2)}\nDiscount: ₹${(discountAmount || 0).toFixed(2)}${pointsRedeemedAmt > 0 ? `\nPoints Redeemed: ${pointsRedeemedAmt} pts (-₹${pointsRedemptionVal.toFixed(0)})` : ''}${srAdjust > 0 ? `\nS/R Adjust: -₹${srAdjust.toFixed(2)}` : ''}\nRound Off: ₹${(roundOffAmount || 0).toFixed(2)}\n*Net Amount: ₹${(totalAmount || 0).toFixed(2)}*\n\nPayment: ${paymentBreakdown}${outstandingText}${pointsText}${invoiceUrl ? `\n\n📄 View Invoice Online:\n${invoiceUrl}` : ''}\n\nThank you for your business!`;

    // Spin & Win link (Sales → Spin & Win), when this bill gets a spin.
    const spinLink =
      saleId && currentOrganization?.id
        ? spinLinkForBill(await fetchSpinCampaignForLink(supabase as never, currentOrganization.id), {
            sale_id: saleId,
            net_amount: totalAmount,
            bill_context: "pos",
          })
        : "";

    sendWhatsApp(phone, appendSpinLinkLine(message, spinLink));
  };

  const handlePrintInvoice = async () => {
    if (!currentSaleId) {
      toast.error("Error", { description: "Please save the sale first" });
      return;
    }

    try {
      // Wait for invoice to be fully rendered then print
      waitForPrintReady(invoicePrintRef, () => {
        handleTriggerBrowserPrint();
        setShowPrintDialog(false);
      });
    } catch (error: any) {
      console.error('Error printing invoice:', error);
      toast.error("Error", { description: error.message || "Failed to print invoice" });
    }
  };

  const loadInvoice = async (sale: any) => {
    if (!sale || !sale.sale_items) return;
    isInitializingEditRef.current = true;
    hasManuallyAddedNewItemRef.current = false;
    setAdvanceApplied(0);
    setBillAdvanceOnSale(0);

    // Load customer info
    setCustomerName(sale.customer_name || "");
    setCustomerPhone(sale.customer_phone || "");
    linkedCustomerPhoneRef.current = sale.customer_phone || "";
    setCustomerId(sale.customer_id || "");
    
    // Load items from sale_items
    const loadedItems: CartItem[] = sale.sale_items.map((item: any) => ({
      id: item.variant_id,
      barcode: item.barcode || '',
      productName: item.product_name,
      baseProductName:
        (item.product_name || "").split("-")[0]?.trim() || item.product_name || "",
      size: item.size,
      quantity: item.quantity,
      mrp: Number(item.mrp),
      gstPer: item.gst_percent,
      discountPercent: Number(item.discount_percent),
      discountAmount: 0,
      unitCost: Number(item.unit_price),
      // rateAuthority unset until price_overridden column (migration pending approval)
      netAmount: Number(item.line_total),
      productId: item.product_id,
      variantId: item.variant_id,
      itemNotes: item.item_notes || null,
      salesman: item.salesman?.trim() || null,
    }));

    setItems(loadedItems);
    void hydrateCartPurchasePrices(loadedItems.map((item) => item.variantId));
    void hydrateCartQtyMeta(loadedItems.map((item) => item.productId));

    const flatRes = resolveBillFlatForPosEdit(sale, sale.sale_items || []);
    if (flatRes.percentLooksClean) {
      handleFlatDiscountValueChange(flatRes.value);
      setFlatDiscountMode("percent");
    } else if (flatRes.value > 0.005) {
      handleFlatDiscountValueChange(flatRes.value);
      setFlatDiscountMode(flatRes.mode);
    } else {
      setFlatDiscountValue(0);
      setFlatDiscountMode("percent");
    }

    const effectiveFlatForSnapshot =
      flatRes.percentLooksClean ? Number(sale.flat_discount_amount) || 0 : flatRes.value;

    setSaleReturnAdjust(Number(sale.sale_return_adjust) || 0);
    
    // Set round-off as manual to prevent auto-recalculation from overwriting saved value
    const savedRoundOff = Number(sale.round_off) || 0;
    setRoundOff(savedRoundOff);
    setIsManualRoundOff(true);

    // Restore payment method so mix-payment bills reopen as Mix (not default Cash)
    if (sale.payment_method) {
      setPaymentMethod(sale.payment_method as any);
    }

    const rawInvoiceTs = sale.sale_date ?? sale.created_at;
    setFooterLoadedInvoiceTime(
      rawInvoiceTs ? format(new Date(rawInvoiceTs), "dd/MM/yyyy HH:mm:ss") : null,
    );

    const navTaxType = normalizeGstTaxType((sale as { tax_type?: string }).tax_type);
    setTaxType(navTaxType);
    const navPrintFirm: PrintFirm = !secondFirm
      ? null
      : "print_firm" in sale
        ? normalizePrintFirm(sale.print_firm)
        : await fetchSalePrintFirm(sale.id);
    setUseSecondFirm(navPrintFirm === "second");
    if (!isHoldLikeBill(sale)) showLoadedBillDate(sale);
    setCurrentSaleId(sale.id);
    setCurrentInvoiceNumber(sale.sale_number);
    isInitializingEditRef.current = false;

    // Set saved invoice data using actual stored values from DB
    const navAdvance = advanceBeyondTender(
      sale,
      currentOrganization?.id
        ? await fetchSaleAdvanceAdjusted(supabase, currentOrganization.id, sale.id).catch(() => 0)
        : 0,
    );
    setBillAdvanceOnSale(navAdvance);
    const navAccount = await resolvePosInvoiceAccountFacets({
      organizationId: currentOrganization?.id,
      customerId: sale.customer_id,
      billTotal: Number(sale.net_amount) || 0,
      receivedToday: Number(sale.paid_amount) || 0,
      accountIncludesThisBill: true,
      fallback: 0,
      fallbackUnusedAdvance: customerUnusedAdvance,
    });
    setSavedInvoiceData({
      invoiceNumber: sale.sale_number,
      saleId: sale.id,
      items: loadedItems,
      totals: {
        quantity: loadedItems.reduce((sum, item) => sum + item.quantity, 0),
        mrp: Number(sale.gross_amount),
        discount: Number(sale.discount_amount),
        // Gross, like the live bill: the print lists Discount on its own line.
            subtotal: Number(sale.gross_amount),
      },
      flatDiscountAmount: effectiveFlatForSnapshot,
      saleReturnAdjust: Number(sale.sale_return_adjust) || 0,
      refundCash: saleRefundForPrint(sale),
      finalAmount: saleBillFigures(sale).payable,
      billNetAmount: saleBillFigures(sale).billAmount,
      method: sale.payment_method,
      customerName: sale.customer_name,
      customerPhone: sale.customer_phone,
      paidAmount: savedSaleTenderPaid(sale, navAdvance),
      advanceAdjusted: navAdvance,
      previousBalance: navAccount.previousBalance,
      unusedAdvance: navAccount.unusedAdvance,
      cashAmount: Number(sale.cash_amount) || 0,
      upiAmount: Number(sale.upi_amount) || 0,
      cardAmount: Number(sale.card_amount) || 0,
          financeAmount: Number((sale as any).finance_amount) || 0,
      creditAmount: Number((sale as any).credit_amount) || 0,
      salesman: sale.salesman || null,
      taxType: navTaxType,
      printFirm: navPrintFirm,
    });

    toast.success(`Invoice #${sale.sale_number} loaded successfully`);
  };

  const handleDeleteInvoice = async () => {
    if (!currentSaleId) {
      toast.error("No Invoice Selected", { description: "Please load an invoice to delete." });
      return;
    }
    if (!hasSpecialPermission("delete_records")) {
      toast.error("No right to delete bills", {
        description: "Your login cannot delete bills. Ask the owner (User Rights > Delete Records).",
      });
      return;
    }

    if (!confirm("Are you sure you want to delete this invoice? It will be moved to the recycle bin.")) {
      return;
    }

    try {
      const success = await softDelete('sales', currentSaleId);
      if (success) {
        toast.success("Success", { description: "Invoice moved to recycle bin" });
        setSavedInvoiceData(null);
        queryClient.invalidateQueries({ queryKey: ["today-sales"] });
        handleNewInvoice();
      }
    } catch (error: any) {
      toast.error("Error", { description: error.message });
    }
  };

  const handleInvoiceSearch = async () => {
    if (!invoiceSearchInput.trim()) {
      toast.error("Enter Invoice Number", { description: "Please enter an invoice number to search." });
      return;
    }

    try {
      const { data: sale, error } = await supabase
        .from("sales")
        .select("*, sale_items(*)")
        .eq("organization_id", currentOrganization?.id)
        .eq("sale_number", invoiceSearchInput.trim())
        .maybeSingle();

      if (error) throw error;

      if (!sale) {
        toast.error("Invoice Not Found", { description: `No invoice found with number: ${invoiceSearchInput}` });
        return;
      }

      // Load the found invoice
      await loadInvoice(sale);
      setInvoiceSearchInput("");
      
      toast.success(`Invoice ${sale.sale_number} loaded successfully`);
    } catch (error: any) {
      toast.error("Search Error", { description: error.message });
    }
  };

  // Previous / Next / Last (buttons, Page Up, Page Down, End) replace the cart on screen.
  // Ask first when it holds items that are not saved, so a customer's scanned items are not lost.
  // Read through a ref: the Page Up / Page Down / End listener keeps an older render's handlers.
  const leaveOpenCartGuardRef = useRef<(target: string) => boolean>(() => true);
  leaveOpenCartGuardRef.current = (target: string) => {
    if (!openCartHasUnsavedItems({ items, currentSaleId, isHeldSale, originalItemsForEdit })) return true;
    const qty = items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
    return window.confirm(
      openCartLeaveMessage({
        billLabel: currentSaleId && currentInvoiceNumber ? `Bill ${currentInvoiceNumber}` : "The open bill",
        qty,
        amount: formatINR2(finalAmount),
        target,
      }),
    );
  };

  const handlePreviousInvoice = async () => {
    if (!todaysSales || todaysSales.length === 0) {
      toast.error("No Invoices", { description: "No invoices found for today" });
      return;
    }

    // Sales are ordered DESC (newest at index 0), so Previous goes to higher index (older invoice)
    const newIndex = currentInvoiceIndex < todaysSales.length - 1 ? currentInvoiceIndex + 1 : currentInvoiceIndex;
    if (newIndex === currentInvoiceIndex && currentInvoiceIndex === todaysSales.length - 1) {
      toast.success("First Invoice", { description: "This is the oldest invoice for today" });
      return;
    }
    if (!leaveOpenCartGuardRef.current(todaysSales[newIndex].sale_number || "the previous bill")) return;
    setCurrentInvoiceIndex(newIndex);
    await loadSaleForEdit(todaysSales[newIndex].id);
  };

  const handleNextInvoice = async () => {
    if (!todaysSales || todaysSales.length === 0) {
      toast.error("No Invoices", { description: "No invoices found for today" });
      return;
    }

    // Sales are ordered DESC (newest at index 0), so Next goes to lower index (newer invoice)
    const newIndex = currentInvoiceIndex > 0 ? currentInvoiceIndex - 1 : currentInvoiceIndex;
    if (newIndex === currentInvoiceIndex && currentInvoiceIndex === 0) {
      toast.success("Last Invoice", { description: "This is the latest invoice for today" });
      return;
    }
    if (!leaveOpenCartGuardRef.current(todaysSales[newIndex].sale_number || "the next bill")) return;
    setCurrentInvoiceIndex(newIndex);
    await loadSaleForEdit(todaysSales[newIndex].id);
  };

  const handleLastInvoice = async () => {
    if (!todaysSales || todaysSales.length === 0) {
      toast.error("No Invoices", { description: "No invoices found for today" });
      return;
    }

    if (!leaveOpenCartGuardRef.current(todaysSales[0].sale_number || "the last bill")) return;
    setCurrentInvoiceIndex(0);
    await loadSaleForEdit(todaysSales[0].id);
  };

  const handleClearAll = () => {
    spinCouponRef.current = null;
    websiteOrderBillRef.current = null;
    websiteOrderAddressRef.current = null;
    if (items.length === 0) {
      toast.success("Cart is already empty");
      return;
    }
    
    setItems([]);
    setCustomerName("");
    setCustomerId("");
    setCustomerPhone("");
    setFlatDiscountValue(0);
    setFlatDiscountMode(defaultFlatDiscountMode());
    setSaleReturnAdjust(0);
    setSameBillReturnGross(0);
    setRoundOff(0);
    // A typed round-off / redeemed points / financer belong to the cleared bill only
    // (left set, the next walk-in bill was short by the points and never auto-rounded).
    setIsManualRoundOff(false);
    setPointsToRedeem(0);
    setFinancerDetails(null);
    setIsHeldSale(false);
    setRefundAmount(0);
    setCreditApplied(0);
    setAvailableCreditBalance(0);
    setAdvanceApplied(0);
    setAvailableAdvanceBalance(0);
    setOpeningBalanceRemaining(0);
    setSearchInput("");
    setCurrentSaleId(null);
    setOriginalItemsForEdit([]);
    setSelectedSalesman("");
    setSaleNotes("");
    setUseSecondFirm(false);
    
    toast.success("Cart Cleared", { description: "All items removed from cart" });
  };

  const handleNewInvoice = () => {
    spinCouponRef.current = null;
    websiteOrderBillRef.current = null;
    websiteOrderAddressRef.current = null;
    setItems([]);
    setCustomerName("");
    setCustomerId("");
    setCustomerPhone("");
    setFlatDiscountValue(0);
    setFlatDiscountMode(defaultFlatDiscountMode());
    setSaleReturnAdjust(0);
    setSameBillReturnGross(0);
    setRoundOff(0);
    // Same as Clear All: nothing of the old bill's round-off / points / financer carries over.
    setIsManualRoundOff(false);
    setPointsToRedeem(0);
    setFinancerDetails(null);
    setRefundAmount(0);
    setCreditApplied(0);
    setAvailableCreditBalance(0);
    setAdvanceApplied(0);
    setAvailableAdvanceBalance(0);
    setOpeningBalanceRemaining(0);
    setSearchInput("");
    setCurrentInvoiceIndex(0);
    setCurrentSaleId(null);
    setOriginalItemsForEdit([]);
    setCurrentInvoiceNumber("");
    setIsHeldSale(false);
    setSelectedSalesman("");
    setSaleNotes("");
    setUseSecondFirm(false);
    
    toast.success("New Invoice", { description: "Cart cleared. Ready for new sale." });
    
    // Focus on barcode input for next scan
    setTimeout(() => {
      barcodeInputRef.current?.focus();
    }, 100);
  };

  // Filtered held bills + item count helper
  const filteredHeldBills = heldBills.filter((bill: any) => {
    if (!holdSearchQuery.trim()) return true;
    const q = holdSearchQuery.toLowerCase();
    return (
      bill.customer_name?.toLowerCase().includes(q) ||
      bill.sale_number?.toLowerCase().includes(q) ||
      bill.customer_phone?.includes(q)
    );
  });

  const getHoldItemCount = (bill: any) => heldCartFromSale(bill)?.items.length ?? 0;

  // Resume a held bill (auto-saves current cart first if needed)
  const handleResumeHeldBill = async (bill: any) => {
    // The open cart is saved first: a new cart as a new held bill, a resumed held bill in place
    // (it used to be skipped, so items added after resuming were lost).
    if (items.length > 0) {
      if (posBillHasExchangeRefundDue(finalAmount, exchangeRefundDue)) {
        toast.error("Refund due — use Mix Payment", {
          description:
            "Finish this S/R exchange with Mix Payment (F6) before opening another held bill.",
        });
        return;
      }
      // Say so first: this parks the open cart as a Hold bill (it used to happen silently).
      const qty = items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
      if (
        !window.confirm(
          `${isHeldSale ? `Keep ${currentInvoiceNumber || "the open bill"} on hold` : "Hold the open bill"} ` +
            `(${customerName || "Walk in Customer"}, ${qty} qty, ₹${formatINR2(finalAmount)}) and open ${bill?.sale_number || "the selected bill"}?`,
        )
      ) {
        return;
      }
      const holdData = {
        ...buildSaleData({
          customerId,
          customerName: customerName || "Walk in Customer",
          customerPhone,
          notes: saleNotes || null,
        }),
        printFirm: posPrintFirm,
      };
      const held = await holdSale(holdData, isHeldSale && currentSaleId ? currentSaleId : null);
      if (!held) return; // not saved: keep the cart on screen instead of replacing it
    }
    setShowHoldPanel(false);
    setHoldSearchQuery('');
    await loadSaleForEdit(bill.id);
    await refreshHeldBills();
  };

  // Delete a held bill (soft delete). A held bill has already taken its items out of stock, so
  // it goes through soft_delete_sale, which puts the stock back and marks the lines deleted.
  // (Setting sales.deleted_at directly left the stock out: VELVET, Hold/26-27/3, Aug 2026.)
  const handleDeleteHeldBill = async (billId: string) => {
    if (!confirm('Delete this held bill permanently?')) return;
    try {
      const { data: holdDelResult, error: holdDelError } = await supabase.rpc('soft_delete_sale', {
        p_sale_id: billId,
        p_user_id: user?.id as string,
      });
      if (holdDelError) throw holdDelError;
      const holdDel = holdDelResult as { success?: boolean; error?: string } | null;
      if (holdDel && holdDel.success === false) throw new Error(holdDel.error || 'Could not delete the held bill');
      await refreshHeldBills();
      toast.success('Held bill deleted');
    } catch (err: any) {
      toast.error('Error', { description: err.message });
    }
  };

  const handleHoldBill = async () => {
    if (items.length === 0) {
      toast.error("No Items", { description: "Please add items to the cart before holding" });
      return;
    }

    // Same-bill S/R exchange with money owed to the customer cannot be parked.
    // Hold would keep a Hold/ invoice number after the return is already saved.
    if (posBillHasExchangeRefundDue(finalAmount, exchangeRefundDue)) {
      toast.error("Refund due — use Mix Payment", {
        description:
          "S/R is more than the new bill. Open Mix Payment (F6) to refund cash or issue a C/Note. Hold is not allowed on a refund.",
      });
      handleMixPayment();
      return;
    }

    const saleData = {
      ...buildSaleData({
        customerId,
        customerName: customerName || "Walk in Customer",
        customerPhone,
        notes: saleNotes || null,
      }),
      printFirm: posPrintFirm,
      sameBillExchangeReturnIds: [...sameBillExchangeReturnIdsRef.current],
      sameBillReturnGross,
    };

    // A resumed held bill is held again in place (its added items were lost before: Hold only
    // opened the panel, which still showed the old cart).
    const result = await holdSale(saleData, isHeldSale && currentSaleId ? currentSaleId : null);
    
    if (result) {
      // Clear cart after holding
      setItems([]);
      setCustomerId("");
      setCustomerName("");
      setCustomerPhone("");
      setFlatDiscountValue(0);
      setFlatDiscountMode(defaultFlatDiscountMode());
      setSaleReturnAdjust(0);
      setSameBillReturnGross(0);
      setRoundOff(0);
      setSearchInput("");
      setCurrentSaleId(null);
      setCurrentInvoiceNumber("");
      setIsHeldSale(false);
      setSaleNotes("");
      setUseSecondFirm(false);
      
      // Refetch today's sales, dashboard data, and held bills
      await queryClient.invalidateQueries({ queryKey: ['todays-sales', currentOrganization?.id] });
      invalidatePosDashboardQueries(queryClient, currentOrganization?.id);
      notifyPosSalesChanged({ organizationId: currentOrganization?.id });
      await queryClient.refetchQueries({ queryKey: ['todays-sales', currentOrganization?.id] });
      await refreshHeldBills();
    }
  };

  /** F7 / Hold button: confirm before parking the cart (an empty cart still says "No Items"). */
  const requestHoldBill = () => {
    if (items.length === 0 || posBillHasExchangeRefundDue(finalAmount, exchangeRefundDue)) {
      reportIfFails(handleHoldBill(), "hold the bill");
      return;
    }
    setShowHoldConfirm(true);
  };

  // ── WhatsApp Invoice Auto-Send ──
  const sendWhatsAppInvoice = async (
    saleId: string,
    saleNumber: string,
    saleDate: string,
    netAmount: number,
    grossAmount: number,
    discountAmount: number,
    phone: string,
    custName: string,
    salesmanName: string
  ) => {
    if (!waSettings?.is_active) return;
    if (!phone || phone.trim().length < 8) return;

    try {
      const orgSlug = currentOrganization?.slug || '';
      const saleData = {
        sale_id: saleId,
        org_slug: orgSlug,
        sale_number: saleNumber,
        customer_name: resolveWhatsAppCustomerName(custName),
        customer_phone: phone,
        sale_date: saleDate,
        net_amount: netAmount,
        gross_amount: grossAmount,
        discount_amount: discountAmount,
        payment_status: 'paid',
        salesman: salesmanName,
        items_count: items.reduce((s, i) => s + i.quantity, 0),
        organization_name: currentOrganization?.name,
        organization_id: currentOrganization?.id,
        bill_context: 'pos',
        sale_source: 'pos',
      };

      if (isWappConnectSendProvider(waSettings.send_provider)) {
        if (!waSettings.auto_send_invoice) return;
        if (waSettings.send_invoice_pdf === false) return;

        const invoiceDom = invoicePrintRef.current;
        let pdfBase64: string | undefined;
        const shouldAttachPdf =
          netAmount >= (waSettings.pdf_min_amount ?? 0);

        if (shouldAttachPdf && invoiceDom) {
          await new Promise(r => setTimeout(r, 500));
          const waPageFormat =
            posBillFormat === "thermal"
              ? "thermal"
              : posBillFormat === "a5" || posBillFormat === "a5-horizontal"
                ? "a5"
                : "a4";
          pdfBase64 =
            (await captureElementToPdfBase64(invoiceDom, {
              extraSettleMs: 200,
              pageFormat: waPageFormat,
              thermalPaper: posThermalPaper,
              wappConnectPdf: true,
            })) || undefined;
        }

        if (shouldAttachPdf && !pdfBase64) {
          console.error('WhatsApp WappConnect invoice PDF was enabled but PDF generation failed; skipping text-only send.');
          return;
        }

        const invoiceCaption = currentOrganization?.id
          ? await buildSalesInvoiceWhatsAppCaption(
              currentOrganization.id,
              saleData,
              currentOrganization.name || "",
            )
          : `Your invoice ${saleNumber} is attached.`;

        await sendMessageAsync({
          phone,
          message: invoiceCaption,
          templateType: 'sales_invoice',
          referenceId: saleId,
          referenceType: 'sale',
          saleData,
          pdfBlob: pdfBase64,
          documentFilename: `Invoice_${saleNumber.replace(/\//g, '-')}.pdf`,
        });
        return;
      }

      // If send_invoice_pdf is OFF — just send text template
      if (!waSettings.send_invoice_pdf) {
        if (!waSettings.auto_send_invoice || !waSettings.invoice_template_name) return;
        await sendMessageAsync({
          phone,
          message: '',
          templateType: 'sales_invoice',
          templateName: waSettings.invoice_template_name,
          referenceId: saleId,
          referenceType: 'sale',
          saleData,
        });
        return;
      }

      // PDF mode
      const invoiceDom = invoicePrintRef.current;

      if (waSettings.use_document_header_template && waSettings.invoice_document_template_name) {
        // DOCUMENT HEADER TEMPLATE (bypasses 24h window)
        let pdfBase64: string | null = null;
        if (invoiceDom) {
          await new Promise(r => setTimeout(r, 500));
          pdfBase64 = await generateInvoiceBase64(invoiceDom);
        }
        await sendMessageAsync({
          phone,
          message: '',
          templateType: 'sales_invoice',
          templateName: waSettings.invoice_document_template_name,
          referenceId: saleId,
          referenceType: 'sale',
          saleData,
          useDocumentHeaderTemplate: true,
          documentHeaderTemplateName: waSettings.invoice_document_template_name,
          pdfBlob: pdfBase64 || undefined,
        });
      } else {
        // STANDARD ATTACHMENT — text template + separate PDF message
        if (waSettings.invoice_template_name) {
          await sendMessageAsync({
            phone,
            message: '',
            templateType: 'sales_invoice',
            templateName: waSettings.invoice_template_name,
            referenceId: saleId,
            referenceType: 'sale',
            saleData,
          });
        }
        if (invoiceDom) {
          await new Promise(r => setTimeout(r, 300));
          const pdfBase64 = await generateInvoiceBase64(invoiceDom);
          if (pdfBase64) {
            await sendMessageAsync({
              phone,
              message: `📄 Invoice ${saleNumber} — ₹${Math.round(netAmount).toLocaleString('en-IN')}`,
              templateType: 'invoice_pdf',
              referenceId: saleId,
              referenceType: 'sale',
              documentFilename: `Invoice_${saleNumber.replace(/\//g, '-')}.pdf`,
              documentCaption: `Invoice ${saleNumber} — ${custName}`,
              pdfBlob: pdfBase64,
            });
          }
        }
      }
    } catch (err: any) {
      // Non-blocking — log but don't fail the sale
      console.error('WhatsApp invoice send failed:', err);
    }
  };

  const createCustomer = useMutation({
    mutationFn: async (data: typeof newCustomerForm) => {
      if (!currentOrganization?.id) throw new Error("No organization selected");
      const phoneError = mobileNumberError(data.phone);
      if (phoneError) throw new Error(phoneError);
      
      const { createOrGetCustomer } = await import("@/utils/customerUtils");
      
      const result = await createOrGetCustomer({
        customer_name: data.customer_name,
        phone: data.phone,
        email: data.email,
        address: data.address,
        gst_number: data.gst_number,
        organization_id: currentOrganization.id,
      });
      
      return { ...result.customer, isExisting: result.isExisting };
    },
    onSuccess: (newCustomer) => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Customer added successfully");
      setCustomerId(newCustomer.id);
      setCustomerName(newCustomer.customer_name);
      setCustomerPhone(newCustomer.phone || "");
      linkedCustomerPhoneRef.current = newCustomer.phone || "";
      setNewCustomerForm({
        customer_name: "",
        phone: "",
        email: "",
        address: "",
        gst_number: "",
      });
      setShowAddCustomerDialog(false);
      
      // Focus on barcode input for scanning
      setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 100);
    },
    onError: (error: any) => {
      toast.error(error?.message || "Error adding customer");
    },
  });

  // Product suggestions come from on-demand server search only
  // The typed code's own barcode rows first (short barcodes like 195 match longer codes too).
  const filteredProducts = useMemo(
    () => posSearchRowsExactBarcodeFirst(searchInput, productSearchResults),
    [productSearchResults, searchInput],
  );

  useEffect(() => {
    if (!openProductSearch || filteredProducts.length === 0) {
      setSelectedProductIndex(0);
      return;
    }
    setSelectedProductIndex((prev) => Math.min(prev, filteredProducts.length - 1));
  }, [openProductSearch, filteredProducts.length]);

  useEffect(() => {
    if (!openProductSearch || filteredProducts.length === 0) return;
    const listEl = productCommandListRef.current;
    if (!listEl) return;
    const selectedEl = listEl.querySelector(`[data-pos-index="${selectedProductIndex}"]`) as HTMLElement | null;
    selectedEl?.scrollIntoView({ block: "nearest" });
  }, [selectedProductIndex, openProductSearch, filteredProducts.length]);


  const confirmManualSr = async () => {
    const prompt = manualSrPrompt;
    if (!prompt || !customerId || !currentOrganization?.id) {
      setManualSrPrompt(null);
      return;
    }
    setCreatingManualSr(true);
    try {
      let recorded: string | null = null;
      if (prompt.shortfall > 0.01) {
        const created = await createManualSaleReturnCredit(supabase, {
          organizationId: currentOrganization.id,
          customerId,
          customerName: customerName || "Customer",
          amount: prompt.shortfall,
        });
        recorded = created.returnNumber;
        const { returns: cnPool } = await getAvailableCN(supabase, customerId, currentOrganization.id, {
          includeUnlinkedAdjusted: true,
        });
        setPendingSaleReturnCredits(
          [...cnPool]
            .sort((x, y) => String(y.return_date || "").localeCompare(String(x.return_date || "")))
            .map((r) => ({ id: r.id, return_number: r.return_number || "", net_amount: r.available, credit_note_id: null })),
        );
      }
      // Above the bill: the bill becomes an exchange, so the rest shows as refund due and
      // Cash / Mix Payment settle it (same path as a return saved from this bill).
      if (prompt.refundDue > 0.01) setSameBillReturnGross(prompt.requested);
      setSaleReturnAdjust(prompt.requested);
      if (prompt.refundDue > 0.01) {
        toast.success(`Refund due ₹${formatINR2(prompt.refundDue)}`, {
          description: `${recorded ? `Old sale return ${recorded} recorded. ` : ""}Press Cash (F1) to refund in cash, or Mix Pay (F6) for UPI, bank or a credit note.`,
        });
      } else {
        toast.success(`Old sale return ${recorded} recorded — ₹${formatINR2(prompt.shortfall)} credit applied to this bill`);
      }
    } catch (err) {
      console.error("Manual S/R credit failed:", err);
      toast.error(err instanceof Error ? err.message : "Could not record the old sale return");
      clampSaleReturnAdjust(prompt.requested, { silent: true });
    } finally {
      setCreatingManualSr(false);
      setManualSrPrompt(null);
    }
  };

  /** What stays on the bill when the cashier declines: the saved credit, up to the bill. */
  const manualSrKeepOnCancel = Math.max(0, Math.round(Math.min(maxSrFromBill, availableSrCredit) * 100) / 100);
  const manualSrRefund = (manualSrPrompt?.refundDue ?? 0) > 0.01;
  const manualSrRecords = (manualSrPrompt?.shortfall ?? 0) > 0.01;
  const manualSrDialog = (
    <AlertDialog
      open={!!manualSrPrompt}
      onOpenChange={(open) => {
        if (!open && !creatingManualSr && manualSrPrompt) {
          // Cancel: keep only what the saved returns cover, and no more than the bill.
          if (availableSrCredit > 0.01) clampSaleReturnAdjust(manualSrPrompt.requested, { silent: manualSrRefund });
          else {
            setSaleReturnAdjust(0);
            setSameBillReturnGross(0);
          }
          setManualSrPrompt(null);
        }
      }}
    >
      <AlertDialogContent data-testid="pos-manual-sr-prompt">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {manualSrRefund
              ? `Refund ₹${formatINR2(manualSrPrompt?.refundDue ?? 0)} to the customer?`
              : "Record old sale return?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {availableSrCredit > 0.01
              ? `${customerName || "This customer"} has ₹${formatINR2(availableSrCredit)} saved return credit. `
              : `${customerName || "This customer"} has no saved sale return. `}
            {manualSrRefund ? (
              <>
                S/R ₹{formatINR2(manualSrPrompt?.requested ?? 0)} is ₹{formatINR2(manualSrPrompt?.refundDue ?? 0)} more
                than this bill.{" "}
                {manualSrRecords
                  ? `₹${formatINR2(manualSrPrompt?.shortfall ?? 0)} is not covered by a saved return and will be recorded as an old sale return (amount only, stock not changed). `
                  : ""}
                The ₹{formatINR2(manualSrPrompt?.refundDue ?? 0)} is then due back to the customer: Cash (F1) refunds
                it in cash, Mix Pay (F6) offers UPI, bank or a credit note.
              </>
            ) : (
              <>
                Record ₹{formatINR2(manualSrPrompt?.shortfall ?? 0)} as an old sale return (amount only, stock not
                changed) and use ₹{formatINR2(manualSrPrompt?.requested ?? 0)} S/R on this bill?
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={creatingManualSr}>
            {manualSrRefund
              ? manualSrKeepOnCancel > 0.01
                ? `No, use ₹${formatINR2(manualSrKeepOnCancel)} only`
                : "No refund"
              : "Cancel"}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={creatingManualSr}
            onClick={(e) => {
              e.preventDefault();
              void confirmManualSr();
            }}
          >
            {creatingManualSr
              ? "Saving…"
              : manualSrRefund
                ? manualSrRecords
                  ? "Record & refund"
                  : `Refund ₹${formatINR2(manualSrPrompt?.refundDue ?? 0)}`
                : "Record & apply"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  const holdConfirmDialog = (
    <AlertDialog open={showHoldConfirm} onOpenChange={setShowHoldConfirm}>
      <AlertDialogContent
        data-testid="pos-hold-confirm"
        onOpenAutoFocus={(e) => {
          // Enter holds, Esc cancels.
          e.preventDefault();
          (document.querySelector('[data-testid="pos-hold-confirm-yes"]') as HTMLButtonElement | null)?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Hold this bill?</AlertDialogTitle>
          <AlertDialogDescription>
            {customerName || "Walk in Customer"} · {totals.quantity} qty · ₹{formatINR2(finalAmount)}. The bill is
            parked with a Hold number and the screen is cleared. Payment is not taken; resume it later from Hold (F7).
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="pos-hold-confirm-no">Cancel (Esc)</AlertDialogCancel>
          <AlertDialogAction
            data-testid="pos-hold-confirm-yes"
            onClick={() => {
              setShowHoldConfirm(false);
              reportIfFails(handleHoldBill(), "hold the bill");
            }}
          >
            Hold bill (Enter)
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  const fmtInr = (n: number) =>
    `₹${(Math.round(n * 100) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const creditNothingDue = !!creditConfirm && creditConfirm.due <= 0.005;
  const creditConfirmDialog = (
    <AlertDialog open={creditConfirm != null} onOpenChange={(open) => { if (!open) setCreditConfirm(null); }}>
      {/* Radix focuses Cancel by default; focus the action so Enter confirms and Esc backs out. */}
      <AlertDialogContent
        onOpenAutoFocus={(e) => { e.preventDefault(); setTimeout(() => creditConfirmBtnRef.current?.focus(), 30); }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Save invoice as Credit (Pay Later)?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>
                <span className="font-semibold text-foreground">{fmtInr(creditConfirm?.due ?? 0)}</span> will be
                left unpaid on <span className="font-semibold text-foreground">{creditConfirm?.customer}</span>.
              </p>
              {!creditNothingDue && posCreditProblems.length > 0 && (
                <div className="rounded border border-red-300 bg-red-50 p-2 text-red-700 text-sm font-medium" data-testid="pos-credit-warning">
                  {posCreditProblems.map((p) => (
                    <p key={p.text}>{p.text}</p>
                  ))}
                </div>
              )}
              {creditNothingDue && (
                <p className="text-orange-600 font-medium">
                  Nothing is due on this bill (sale return / advance covers it). Use Cash — Credit is not needed.
                </p>
              )}
              <p className="text-xs">Meant Sale Return? That is F5. Press Esc to go back.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => setCreditConfirm(null)}>Cancel (Esc)</AlertDialogCancel>
          {creditNothingDue ? (
            <AlertDialogAction
              ref={creditConfirmBtnRef}
              className="bg-green-600 hover:bg-green-700"
              onClick={() => {
                setCreditConfirm(null);
                void handlePaymentAndPrint('cash');
              }}
            >
              Save as Cash
            </AlertDialogAction>
          ) : (
            <AlertDialogAction
              ref={creditConfirmBtnRef}
              className="bg-orange-500 hover:bg-orange-600"
              onClick={() => {
                setCreditConfirm(null);
                void handlePaymentAndPrint('pay_later', { creditConfirmed: true });
              }}
            >
              Save as Credit (Enter)
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  // After the mobile is entered: the phone state is set first, then the same save runs again
  // (this render's handlers read the new number).
  useEffect(() => {
    if (!mobileRetryIntent || !isValidPosMobile(customerPhone)) return;
    const intent = mobileRetryIntent;
    setMobileRetryIntent(null);
    if (intent.kind === "pay") reportIfFails(handlePaymentAndPrint(intent.method, intent.opts), "save the bill");
    else if (intent.kind === "save") reportIfFails(handleSaveSale(intent.forcePaymentMethod), "save the bill");
    else handleMixPayment();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs the save once with the new phone
  }, [mobileRetryIntent, customerPhone]);

  const amountReceivedDialog = (
    <PosAmountReceivedDialog
      method={amountReceivedPrompt?.method ?? null}
      due={amountReceivedPrompt?.due ?? 0}
      onCancel={() => {
        setAmountReceivedPrompt(null);
        setTimeout(() => barcodeInputRef.current?.focus(), 50);
      }}
      onConfirm={() => {
        const prompt = amountReceivedPrompt;
        setAmountReceivedPrompt(null);
        if (!prompt) return;
        reportIfFails(
          handlePaymentAndPrint(prompt.method, { ...prompt.opts, amountReceivedConfirmed: true }),
          "save the bill",
        );
      }}
    />
  );

  const mobileRequiredDialog = (
    <PosMobileRequiredDialog
      open={mobilePromptIntent != null}
      initialPhone={customerPhone}
      onCancel={() => setMobilePromptIntent(null)}
      onSubmit={(mobile) => {
        setCustomerPhone(mobile);
        setMobileRetryIntent(mobilePromptIntent);
        setMobilePromptIntent(null);
      }}
    />
  );

  const creditCustomerRequiredDialog = (
    <AlertDialog open={showCreditCustomerRequiredDialog} onOpenChange={setShowCreditCustomerRequiredDialog}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Customer Details Required</AlertDialogTitle>
          <AlertDialogDescription>
            Customer name is required for Credit / Pay Later invoices and for mix payments that include a credit balance.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => setShowCreditCustomerRequiredDialog(false)}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              setShowCreditCustomerRequiredDialog(false);
              openAddCustomerDialog();
            }}
          >
            Add Customer
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  const unitPriceConfirmDialog = (
    <AlertDialog
      open={!!unitPriceConfirm}
      onOpenChange={(open) => {
        if (!open) setUnitPriceConfirm(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Confirm low unit price</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                Typed unit price is more than {posUnitPriceOverrideConfirmPct}% below MRP.
              </p>
              {unitPriceConfirm && (
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    MRP ₹
                    {unitPriceConfirm.mrp.toLocaleString("en-IN", { maximumFractionDigits: 2 })} → unit ₹
                    {unitPriceConfirm.value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                  </li>
                  <li>
                    Effective discount{" "}
                    {unitPriceConfirm.pctOff.toLocaleString("en-IN", { maximumFractionDigits: 1 })}% (₹
                    {unitPriceConfirm.rupeesOff.toLocaleString("en-IN", {
                      maximumFractionDigits: 2,
                    })}
                    )
                  </li>
                </ul>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => setUnitPriceConfirm(null)}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              if (!unitPriceConfirm) return;
              if (applyUnitPriceToCart(unitPriceConfirm.index, unitPriceConfirm.value)) {
                setUnitPriceDraft(null);
              }
              setUnitPriceConfirm(null);
            }}
          >
            Apply price
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  // Tablet POS Layout (iPad)
  if (isTablet && !isMobile) {
    return (
      <>
        <TabletPOSLayout
          items={items}
          totals={totals}
          finalAmount={finalAmount}
          updateQuantity={updateQuantity}
          removeItem={removeItem}
          invoiceNumber={currentInvoiceNumber || nextInvoicePreview}
          customerId={customerId}
          customerName={customerName}
          customerPhone={customerPhone}
          customers={customers || []}
          customerSearchInput={customerName}
          onCustomerSearchChange={(value) => {
            setCustomerName(value);
            setOpenCustomerSearch(true);
          }}
          openCustomerSearch={openCustomerSearch}
          setOpenCustomerSearch={setOpenCustomerSearch}
          onCustomerSelect={(customer) => {
            if (customer) {
              setCustomerId(customer.id);
              setCustomerName(customer.customer_name);
              setCustomerPhone(customer.phone || "");
              linkedCustomerPhoneRef.current = customer.phone || "";
            } else {
              setCustomerId("");
              setCustomerName("");
              setCustomerPhone("");
              linkedCustomerPhoneRef.current = "";
            }
          }}
          onAddCustomer={() => openAddCustomerDialog()}
          searchInput={searchInput}
          onSearchInputChange={(value) => {
            setSearchInput(value);
            if (value.length > 0) setOpenProductSearch(true);
          }}
          onBarcodeSubmit={handlePosBarcodeSubmit}
          barcodeInputRef={barcodeInputRef}
          isSaving={isSaving}
          onPaymentAndPrint={handlePaymentAndPrint}
          onMixPayment={handleMixPayment}
          onHoldBill={requestHoldBill}
          onClear={handleClearAll}
          onNewBill={handleNewInvoice}
          onSaleReturn={() => setShowFloatingSaleReturn(true)}
          flatDiscountValue={flatDiscountValue}
          flatDiscountMode={flatDiscountMode}
          saleReturnAdjust={saleReturnAdjust}
          onFlatDiscountValueChange={handleFlatDiscountValueChange}
          onFlatDiscountModeChange={setFlatDiscountMode}
          selectedSalesman={selectedSalesman}
          setSelectedSalesman={setSelectedSalesman}
          salesmen={employees || []}
          note={saleNotes}
          setNote={setSaleNotes}
          roundOff={roundOff}
          setRoundOff={setRoundOff}
          filteredProducts={filteredProducts}
          onProductSelect={handlePosProductPick}
          fastBillingEnabled={posRuntimeSettings?.pos_quick_price_code === true}
          openProductSearch={openProductSearch}
          selectedProductType={selectedProductType}
          onProductTypeChange={setSelectedProductType}
          hasMoreCustomers={hasMoreCustomers}
          onCashierReport={() => setShowFloatingCashierReport(true)}
          onEstimatePrint={() => handleEstimatePrintRef.current?.()}
          onStockReport={() => setShowFloatingStockReport(true)}
          onAddNewCustomer={() => openAddCustomerDialog()}
          enableMrp={enableMrp}
          purchaseCodeFor={showPosPurchaseCode ? posPurchaseCodeFor : undefined}
          posPerLineSalesman={posPerLineSalesman}
          onLineSalesmanChange={updateLineSalesman}
        />

        {/* Dialogs needed for tablet too */}
        <MixPaymentDialog
          open={showMixPaymentDialog}
          onOpenChange={setShowMixPaymentDialog}
          billAmount={mixDialogBillAmount}
          creditApplied={creditApplied}
          advanceApplied={totalBillAdvance}
          exchangeBreakdown={
            exchangeRefundDue > 0.01
              ? { returnTotal: saleReturnAdjust, applied: exchangeSrApplied, refundDue: exchangeRefundDue }
              : null
          }
          initialBreakdown={mixPaymentInitialBreakdown}
          codEnabled={posCodEnabled && (!currentSaleId || isHeldSale)}
          onSave={handleMixPaymentSave}
        />
        <FloatingSaleReturn
          open={showFloatingSaleReturn}
          onOpenChange={setShowFloatingSaleReturn}
          organizationId={currentOrganization?.id || ""}
          customerId={customerId}
          customerName={customerName || undefined}
          customerPhone={customerPhone || undefined}
          posCurrentSaleId={currentSaleId}
          adjustedReturnIds={showFloatingSaleReturn ? sameBillExchangeReturnIdsRef.current : undefined}
          billSaleReturnAdjust={saleReturnAdjust}
          onReturnSaved={handleSaleReturnSavedToBill}
        />
        <Dialog open={showAddCustomerDialog} onOpenChange={setShowAddCustomerDialog}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Add New Customer</DialogTitle>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="tablet_customer_name">Name *</Label>
                <Input id="tablet_customer_name" value={newCustomerForm.customer_name} onChange={(e) => setNewCustomerForm(prev => ({ ...prev, customer_name: e.target.value }))} placeholder="Customer name" autoFocus />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="tablet_phone">Mobile</Label>
                <Input id="tablet_phone" value={newCustomerForm.phone} onChange={(e) => setNewCustomerForm(prev => ({ ...prev, phone: e.target.value }))} placeholder="Mobile number (optional)" aria-invalid={!!newCustomerPhoneError} inputMode="tel" />
                {newCustomerPhoneError && <p className="text-xs text-destructive">{newCustomerPhoneError}</p>}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="tablet_address">Address</Label>
                <Input id="tablet_address" value={newCustomerForm.address} onChange={(e) => setNewCustomerForm(prev => ({ ...prev, address: e.target.value }))} placeholder="Address (optional)" />
              </div>
            </div>
            <Button onClick={() => createCustomer.mutate(newCustomerForm)} disabled={!newCustomerForm.customer_name.trim() || !!newCustomerPhoneError}>Save Customer</Button>
          </DialogContent>
        </Dialog>

        {posPrintPortal}

        {creditCustomerRequiredDialog}
        {creditConfirmDialog}
        {mobileRequiredDialog}
        {amountReceivedDialog}
        {manualSrDialog}
        {holdConfirmDialog}
        {unitPriceConfirmDialog}
      </>
    );
  }

  // Mobile POS Layout
  if (isMobile) {
    return (
      <>
        <MobilePOSLayout
          items={items}
          totals={totals}
          finalAmount={finalAmount}
          updateQuantity={updateQuantity}
          removeItem={removeItem}
          invoiceNumber={currentInvoiceNumber || nextInvoicePreview}
          customerId={customerId}
          customerName={customerName}
          customerPhone={customerPhone}
          customers={customers || []}
          customerSearchInput={customerName}
          onCustomerSearchChange={(value) => {
            setCustomerName(value);
            setOpenCustomerSearch(true);
          }}
          openCustomerSearch={openCustomerSearch}
          setOpenCustomerSearch={setOpenCustomerSearch}
          onCustomerSelect={(customer) => {
            if (customer) {
              setCustomerId(customer.id);
              setCustomerName(customer.customer_name);
              setCustomerPhone(customer.phone || "");
              linkedCustomerPhoneRef.current = customer.phone || "";
            } else {
              setCustomerId("");
              setCustomerName("");
              setCustomerPhone("");
              linkedCustomerPhoneRef.current = "";
            }
          }}
          onAddCustomer={() => openAddCustomerDialog()}
          searchInput={searchInput}
          onSearchInputChange={(value) => {
            setSearchInput(value);
            // Open product search if typing
            if (value.length > 0) {
              setOpenProductSearch(true);
            }
          }}
          onBarcodeSubmit={handlePosBarcodeSubmit}
          barcodeInputRef={barcodeInputRef}
          isSaving={isSaving}
          onPaymentAndPrint={handlePaymentAndPrint}
          onMixPayment={handleMixPayment}
          onHoldBill={requestHoldBill}
          showMobilePaymentSheet={showMobilePaymentSheet}
          setShowMobilePaymentSheet={setShowMobilePaymentSheet}
          selectedProductType={selectedProductType}
          onProductTypeChange={setSelectedProductType}
          hasMoreCustomers={hasMoreCustomers}
          flatDiscountValue={flatDiscountValue}
          flatDiscountMode={flatDiscountMode}
          saleReturnAdjust={saleReturnAdjust}
          onFlatDiscountValueChange={handleFlatDiscountValueChange}
          onFlatDiscountModeChange={setFlatDiscountMode}
          onSaleReturn={() => setShowFloatingSaleReturn(true)}
          onAdvanceBooking={() => setShowAdvanceBooking(true)}
          filteredProducts={filteredProducts}
          onProductSelect={handlePosProductPick}
          openProductSearch={openProductSearch}
          enableMrp={enableMrp}
          purchaseCodeFor={showPosPurchaseCode ? posPurchaseCodeFor : undefined}
          fastBillingEnabled={posRuntimeSettings?.pos_quick_price_code === true}
        />

        {/* Dialogs needed for mobile too */}
        <MixPaymentDialog
          open={showMixPaymentDialog}
          onOpenChange={setShowMixPaymentDialog}
          billAmount={mixDialogBillAmount}
          creditApplied={creditApplied}
          advanceApplied={totalBillAdvance}
          exchangeBreakdown={
            exchangeRefundDue > 0.01
              ? { returnTotal: saleReturnAdjust, applied: exchangeSrApplied, refundDue: exchangeRefundDue }
              : null
          }
          initialBreakdown={mixPaymentInitialBreakdown}
          codEnabled={posCodEnabled && (!currentSaleId || isHeldSale)}
          onSave={handleMixPaymentSave}
        />

        {/* Floating Sale Return for mobile */}
        <FloatingSaleReturn
          open={showFloatingSaleReturn}
          onOpenChange={setShowFloatingSaleReturn}
          organizationId={currentOrganization?.id || ""}
          customerId={customerId}
          customerName={customerName || undefined}
          customerPhone={customerPhone || undefined}
          posCurrentSaleId={currentSaleId}
          adjustedReturnIds={showFloatingSaleReturn ? sameBillExchangeReturnIdsRef.current : undefined}
          billSaleReturnAdjust={saleReturnAdjust}
          onReturnSaved={handleSaleReturnSavedToBill}
        />

        {/* Advance Booking Dialog - Mobile */}
        <AddAdvanceBookingDialog
          open={showAdvanceBooking}
          onOpenChange={setShowAdvanceBooking}
          organizationId={currentOrganization?.id || ""}
        />

        {/* Add Customer Dialog */}
        <Dialog open={showAddCustomerDialog} onOpenChange={setShowAddCustomerDialog}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UserPlus className="h-5 w-5" />
                Add New Customer
              </DialogTitle>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <Label htmlFor="customer_name">Name *</Label>
                <Input
                  id="customer_name"
                  value={newCustomerForm.customer_name}
                  onChange={(e) => setNewCustomerForm(prev => ({ ...prev, customer_name: e.target.value }))}
                  placeholder="Customer name"
                  autoFocus
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="phone">Mobile</Label>
                <Input
                  id="phone"
                  value={newCustomerForm.phone}
                  onChange={(e) => setNewCustomerForm(prev => ({ ...prev, phone: e.target.value }))}
                  placeholder="Mobile number (optional)"
                  aria-invalid={!!newCustomerPhoneError}
                  inputMode="tel"
                />
                {newCustomerPhoneError && <p className="text-xs text-destructive">{newCustomerPhoneError}</p>}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="address">Address</Label>
                <Input
                  id="address"
                  value={newCustomerForm.address}
                  onChange={(e) => setNewCustomerForm(prev => ({ ...prev, address: e.target.value }))}
                  placeholder="Address (optional)"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowAddCustomerDialog(false)}>
                Cancel
              </Button>
              <Button 
                onClick={() => createCustomer.mutate(newCustomerForm)}
                disabled={!newCustomerForm.customer_name.trim() || !!newCustomerPhoneError}
              >
                Add Customer
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        {creditCustomerRequiredDialog}
        {creditConfirmDialog}
        {mobileRequiredDialog}
        {amountReceivedDialog}
        {manualSrDialog}
        {holdConfirmDialog}
        {unitPriceConfirmDialog}

        {/* Print Confirmation Dialog */}
        <AlertDialog open={showPrintConfirmDialog} onOpenChange={setShowPrintConfirmDialog}>
          <AlertDialogContent onOpenAutoFocus={(e) => { e.preventDefault(); setTimeout(() => printBtnRef.current?.focus(), 50); }}>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2">
                <Check className="h-5 w-5 text-green-600" />
                Invoice Saved!
              </AlertDialogTitle>
              <AlertDialogDescription>
                Invoice {savedInvoiceData?.invoiceNumber} saved successfully.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="flex-row gap-2">
              <AlertDialogCancel onClick={() => {
                refreshPosAfterBillPrint();
                setShowPrintConfirmDialog(false);
                setSavedInvoiceData(null);
                barcodeInputRef.current?.focus();
              }}>
                New Bill
              </AlertDialogCancel>
              <Button 
                variant="outline" 
                className="flex items-center gap-2"
                onClick={() => {
                  handleWhatsAppShare();
                  refreshPosAfterBillPrint();
                  setShowPrintConfirmDialog(false);
                  setSavedInvoiceData(null);
                }}
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </Button>
              <AlertDialogAction ref={printBtnRef} onClick={handlePrintFromDialog}>
                <Printer className="h-4 w-4 mr-2" />
                Print
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {posPrintPortal}
      </>
    );
  }

  // Desktop POS Layout
  return (
    <div
      className={cn(
        "pos-sales-workspace flex-1 min-h-0 h-full w-full bg-background flex items-stretch overflow-hidden pos-desktop-readable",
        !webDesktopPos && "pos-sales-readable",
      )}
    >
      {/* Left Action Button Bar */}
      <PosActionBar
        hasItems={items.length > 0}
        isSaving={isSaving}
        heldCount={heldBills.length}
        hasTodaysSales={!!todaysSales && todaysSales.length > 0}
        onLatestInvoice={currentInvoiceIndex === 0}
        hasSavedInvoice={!!savedInvoiceData?.saleId}
        onPay={(method) => handlePaymentAndPrint(method)}
        onCod={posCodEnabled ? () => reportIfFails(handlePaymentAndPrint('pay_later', { creditConfirmed: true, cod: true }), "save the bill") : undefined}
        onSaleReturn={() => setShowFloatingSaleReturn(true)}
        onMix={handleMixPayment}
        onHold={() => {
          if (items.length === 0) {
            setShowHoldPanel(true);
          } else {
            requestHoldBill();
          }
        }}
        onEstimate={handleEstimatePrint}
        onNew={handleNewInvoice}
        onLast={handleLastInvoice}
        onReprint={() => {
          if (savedInvoiceData?.saleId && savedInvoiceData?.invoiceNumber) {
            reportIfFails(handlePrintFromDialog(), "print the bill");
          } else {
            toast.error("No saved invoice to print", {
              description:
                "Complete payment (Cash/UPI/Card/Credit/Mix) first, or use Estimate (F9) for an unsaved draft.",
            });
          }
        }}
        onAdvance={() => setShowAdvanceBooking(true)}
        onClear={handleClearAll}
      />

      {/* Main column — toolbar/body/footer absolutely positioned (same pattern as Sales Invoice) */}
      <div className="pos-sales-main flex-1 min-h-0 h-full min-w-0 overflow-hidden">
        <div className="hidden lg:block shrink-0 z-20">
          <WindowTabsBar className="erp-window-tabs--medium" />
        </div>
        {/* Sticky Header Section - Barcode scanning bar stays fixed */}
        <div className="pos-sales-toolbar z-20 bg-background border-b border-border/60 shadow-sm px-2 md:px-3 py-1.5">
          <div className="flex flex-nowrap items-end gap-2 md:gap-3 overflow-x-auto overflow-y-hidden">
          <Popover open={openProductSearch} onOpenChange={setOpenProductSearch}>
            <PopoverTrigger asChild>
              <div className="relative w-60 shrink-0">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1 block">Barcode</Label>
                <div className="flex gap-1">
                  <div className="relative flex-1">
                    <Input
                      ref={barcodeInputRef}
                      placeholder={mobileERP.enabled && mobileERP.imei_scan_enforcement ? "Scan IMEI Number" : "Scan barcode or search: name / brand / category / style / color / size / price (use spaces to combine)"}
                      // Not `value`: the box keeps its own text while typing (see setSearchInput).
                      defaultValue={searchInput}
                      onChange={handleBarcodeInputChange}
                      onBlur={handleBarcodeInputBlur}
                      onKeyDown={(e) => {
                        const rawValue =
                          (e.currentTarget as HTMLInputElement)?.value?.trim() || searchInput.trim();
                        const isEnter =
                          e.key === "Enter" || e.key === "Go" || (e as any).keyCode === 13;
                        if (isEnter && rawValue) {
                          if (takeSpinCodeFromScanBox(rawValue)) {
                            e.preventDefault();
                            return;
                          }
                          if (
                            posRuntimeSettingsRef.current?.pos_quick_price_code === true &&
                            parsePosQuickPriceCode(rawValue)
                          ) {
                            e.preventDefault();
                            clearPosBarcodeSubmitTimers();
                            markSubmitted(rawValue);
                            setOpenProductSearch(false);
                            void searchAndAddProduct(rawValue);
                            resetScannerDetection();
                            return;
                          }
                          // "195 1499" / "195-1499": barcode + sale price — that item, at once
                          // (unless the cashier moved to a row of the list).
                          if (parsePosBarcodePriceTerm(rawValue) && (!openProductSearch || selectedProductIndex === 0)) {
                            e.preventDefault();
                            clearPosBarcodeSubmitTimers();
                            markSubmitted(rawValue);
                            setOpenProductSearch(false);
                            void searchAndAddProduct(rawValue);
                            resetScannerDetection();
                            return;
                          }
                          // Barcode / SKU typed in search — exact add for all orgs (not dropdown first hit).
                          if (shouldPosEnterUseExactBarcodeLookup(rawValue)) {
                            e.preventDefault();
                            clearPosBarcodeSubmitTimers();
                            markSubmitted(rawValue);
                            setOpenProductSearch(false);
                            void searchAndAddProduct(rawValue);
                            resetScannerDetection();
                            return;
                          }
                        }
                        // A short barcode (195, 1) typed exactly: the exact lookup (price window when
                        // several prices), not the highlighted row — unless the cashier moved to a row.
                        if (
                          isEnter &&
                          rawValue &&
                          openProductSearch &&
                          selectedProductIndex === 0 &&
                          posEnterShouldUseExactBarcode(rawValue, filteredProducts)
                        ) {
                          e.preventDefault();
                          clearPosBarcodeSubmitTimers();
                          markSubmitted(rawValue);
                          setOpenProductSearch(false);
                          void searchAndAddProduct(rawValue);
                          resetScannerDetection();
                          return;
                        }
                        if (openProductSearch && filteredProducts.length > 0) {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setSelectedProductIndex((prev) => Math.min(prev + 1, filteredProducts.length - 1));
                            return;
                          }
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setSelectedProductIndex((prev) => Math.max(prev - 1, 0));
                            return;
                          }
                          if (isEnter) {
                            e.preventDefault();
                            const selected = filteredProducts[selectedProductIndex] || filteredProducts[0];
                            if (selected?.product && selected?.variant) {
                              clearPosBarcodeSubmitTimers();
                              markSubmitted(rawValue);
                              const variantForCart =
                                selected.displayBarcode &&
                                selected.displayBarcode !== selected.variant.barcode
                                  ? { ...selected.variant, barcode: selected.displayBarcode }
                                  : selected.variant;
                              const barcodeExact =
                                rawValue &&
                                variantForCart.barcode &&
                                variantForCart.barcode.trim().toLowerCase() ===
                                  rawValue.trim().toLowerCase();
                              const quickOverride =
                                selected.quickPriceOverride ??
                                (posRuntimeSettingsRef.current?.pos_quick_price_code === true &&
                                parsePosQuickPriceCode(rawValue)
                                  ? resolvePosQuickPriceCartOverride(
                                      selected.product,
                                      variantForCart,
                                      parsePosQuickPriceCode(rawValue)!.price,
                                    )
                                  : undefined);
                              void addItemToCart(
                                selected.product,
                                variantForCart,
                                quickOverride,
                                barcodeExact ? "barcode" : "manual",
                              );
                              setOpenProductSearch(false);
                              setSearchInput("");
                              setTimeout(() => barcodeInputRef.current?.focus(), 50);
                              return;
                            }
                          }
                        }
                        handleSearch(e);
                      }}
                      className="h-10 text-base pr-10 border-border/80 focus:border-primary"
                      autoFocus
                    />
                    <Scan className="absolute right-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground/60" />
                  </div>
                  <CameraScanButton
                    onBarcodeScanned={(barcode) => {
                      const trimmed = barcode.trim();
                      if (!trimmed) return;
                      clearPosBarcodeSubmitTimers();
                      markSubmitted(trimmed);
                      setSearchInput("");
                      searchAndAddProduct(trimmed);
                      setTimeout(() => barcodeInputRef.current?.focus(), 50);
                    }}
                    // PC (mouse) has a scanner gun: camera only on touch screens.
                    className="h-10 w-10 shrink-0 hidden [@media(pointer:coarse)]:inline-flex"
                  />
                </div>
              </div>
            </PopoverTrigger>
             <PopoverContent 
              className="w-[480px] p-0 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md shadow-lg" 
              align="start"
              onOpenAutoFocus={(e) => e.preventDefault()}
            >
              <Command shouldFilter={false}>
                {/* Hidden input to satisfy cmdk internals - main input is outside popover */}
                <div className="hidden">
                  <CommandInput value={searchInput} onValueChange={() => {}} />
                </div>
                <CommandList ref={productCommandListRef}>
                  {isProductSearchLoading ? (
                    <div className="flex items-center justify-center p-4 text-sm text-muted-foreground">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Searching products...
                    </div>
                  ) : filteredProducts.length === 0 ? (
                    <div className="p-4 text-sm text-muted-foreground">No products found.</div>
                   ) : (
                    <>
                      <div className="px-3 py-1.5 text-xs text-muted-foreground border-b bg-muted/40 flex items-center justify-between">
                        <span>
                          {filteredProducts.length} product{filteredProducts.length !== 1 ? 's' : ''} found
                          {filteredProducts.length > 20 && ` — showing top 20`}
                        </span>
                        <span className="text-[10px] opacity-70">
                          {posRuntimeSettings?.pos_quick_price_code === true &&
                          posFastBillingUsesDropdownPick(searchInput, true)
                            ? 'Fast billing: pick brand + price, or type J900 for instant add'
                            : 'Tip: Use multiple words to narrow down (e.g. "top black 1350")'}
                        </span>
                      </div>
                      <CommandGroup heading="Products">
                        {filteredProducts.slice(0, 20).map((item: any, index: number) => {
                          const product = item.product;
                          const rowSalePrice =
                            item.displaySalePrice ?? (Number(item.variant.sale_price) || 0);
                          const fastBillingRow =
                            posRuntimeSettings?.pos_quick_price_code === true &&
                            posFastBillingUsesDropdownPick(searchInput, true);
                          const fastBillingMeta = fastBillingRow
                            ? posFastBillingMetaLabel(product)
                            : "";
                          // The row that Enter adds. Our own row, not CommandItem: that one also paints a
                          // second row (its first, or the one under the mouse) that Enter does not add.
                          const picked = index === selectedProductIndex;
                          const priceColor = picked ? "text-yellow-300" : "text-blue-800 dark:text-blue-300";
                          return (
                            <div
                              key={`${product.id}-${item.variant.id}-${index}`}
                              role="option"
                              aria-selected={picked}
                              data-selected={picked}
                              data-pos-index={index}
                              onClick={() => {
                                const variantForCart =
                                  item.displayBarcode &&
                                  item.displayBarcode !== item.variant.barcode
                                    ? { ...item.variant, barcode: item.displayBarcode }
                                    : item.variant;
                                const quickOverride =
                                  item.quickPriceOverride ??
                                  (posRuntimeSettingsRef.current?.pos_quick_price_code === true &&
                                  parsePosQuickPriceCode(searchInput)
                                    ? resolvePosQuickPriceCartOverride(
                                        product,
                                        variantForCart,
                                        parsePosQuickPriceCode(searchInput)!.price,
                                      )
                                    : undefined);
                                void addItemToCart(product, variantForCart, quickOverride);
                              }}
                              className={cn(
                                "group relative flex cursor-pointer select-none items-center px-2 py-2 text-sm transition-colors border-b border-slate-300 dark:border-slate-700",
                                picked ? SEARCH_ROW_PICKED : SEARCH_ROW_IDLE,
                              )}
                            >
                              <Check className="mr-2 h-4 w-4 opacity-0" />
                              <div className="flex flex-col flex-1 gap-1">
                                {/* Price on the first line, large: shared short barcodes (195 at several
                                    prices) are told apart by price at a glance. */}
                                <div className="flex items-start justify-between gap-2">
                                  <span className="text-[16px] font-bold">
                                    {product.product_name}
                                    <WebsiteOnlineTag
                                      held={websiteHeld[item.variant.id]}
                                      className={cn("ml-2", ONLINE_TAG_IN_PICKED_ROW)}
                                    />
                                    {isPosExactBarcodeRow(searchInput, item) ? (
                                      <span
                                        data-testid="pos-search-exact-barcode"
                                        className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 align-middle text-[10px] font-bold uppercase text-emerald-800 group-data-[selected=true]:bg-white/20 group-data-[selected=true]:text-white"
                                      >
                                        Barcode {item.displayBarcode ?? item.variant.barcode}
                                      </span>
                                    ) : null}
                                  </span>
                                  {fastBillingRow ? null : (
                                    <span
                                      data-testid="pos-search-row-price"
                                      className={cn("shrink-0 text-xl font-black tabular-nums", priceColor)}
                                    >
                                      ₹{rowSalePrice}
                                    </span>
                                  )}
                                </div>
                                {fastBillingRow ? (
                                  <div className="flex flex-wrap items-center gap-2 text-sm">
                                    {fastBillingMeta && (
                                      <span className="text-[14px] font-bold">
                                        {fastBillingMeta}
                                      </span>
                                    )}
                                    <span className={cn("text-[16px] font-black tabular-nums", priceColor)}>
                                      ₹{rowSalePrice}
                                    </span>
                                    <span className="text-[13px] font-semibold">
                                      {/* Colour too (wholesale shops sell by colour; size is often "None"). */}
                                      {[
                                        item.variant.color && item.variant.color !== "-" ? item.variant.color : "",
                                        item.variant.size && item.variant.size !== "None" ? `Size ${item.variant.size}` : "",
                                      ]
                                        .filter(Boolean)
                                        .join(" · ") || `Size ${item.variant.size}`}
                                    </span>
                                    {(() => {
                                      const stockDisp = displaySaleStockQty(product.product_type, item.variant.stock_qty);
                                      return (
                                        <span className={searchStockChip(stockDisp)}>
                                          Stock: {stockDisp}
                                        </span>
                                      );
                                    })()}
                                  </div>
                                ) : (
                                  <>
                                {item.matchedOn && item.matchedOn.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mb-0.5">
                                    <span className="text-[11px] font-semibold uppercase tracking-wide mr-1 flex items-center">
                                      Matched:
                                    </span>
                                    {item.matchedOn.map((m: string) => (
                                      <span
                                        key={m}
                                        className={SEARCH_CHIP.matched}
                                      >
                                        {m}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <div className="flex flex-wrap gap-1">
                                  {product.brand && (
                                    <span className={SEARCH_CHIP.brand}>
                                      {product.brand}
                                    </span>
                                  )}
                                  {product.category && (
                                    <span className={SEARCH_CHIP.category}>
                                      {product.category}
                                    </span>
                                  )}
                                  {product.style && (
                                    <span className={SEARCH_CHIP.style}>
                                      {product.style}
                                    </span>
                                  )}
                                  {item.variant.color && item.variant.color !== '-' && (
                                    <span className={SEARCH_CHIP.color}>
                                      {item.variant.color}
                                    </span>
                                  )}
                                  <span className={SEARCH_CHIP.size}>
                                    Size: {item.variant.size}
                                  </span>
                                </div>
                                 <div className="flex items-center gap-3 text-[14px] font-semibold">
                                  {formatPosCartBarcode(item.displayBarcode ?? item.variant.barcode) && (
                                    <span className="font-mono text-[13px]">{formatPosCartBarcode(item.displayBarcode ?? item.variant.barcode)}</span>
                                  )}
                                  <span className={cn("font-bold", priceColor)}>₹{rowSalePrice}</span>
                                  {enableMrp && item.variant.mrp && item.variant.mrp > rowSalePrice && (
                                    <span className="text-[13px] line-through">
                                      MRP ₹{item.variant.mrp}
                                    </span>
                                  )}
                                  {(() => {
                                    const stockDisp = displaySaleStockQty(product.product_type, item.variant.stock_qty);
                                    return (
                                  <span className={searchStockChip(stockDisp)}>
                                    Stock: {stockDisp}
                                  </span>
                                    );
                                  })()}
                                </div>
                                {item.variant.batch_stock && item.variant.batch_stock.length > 0 && (
                                  <span className="text-xs font-medium">
                                    <span className="font-semibold">Bills: </span>
                                    {item.variant.batch_stock
                                      .slice(0, 3)
                                      .map((batch: any, idx: number) => (
                                        <span key={batch.bill_number} className="font-mono">
                                          {batch.bill_number}({batch.quantity})
                                          {idx < Math.min(item.variant.batch_stock.length - 1, 2) ? ', ' : ''}
                                        </span>
                                      ))}
                                    {item.variant.batch_stock.length > 3 && (
                                      <span> +{item.variant.batch_stock.length - 3} more</span>
                                    )}
                                  </span>
                                )}
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </CommandGroup>
                    </>
                  )}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
          
          {/* Customer Name + search (PosCustomerPicker) */}
          <PosCustomerPicker
            open={openCustomerSearch}
            setOpen={setOpenCustomerSearch}
            customerName={customerName}
            setCustomerName={setCustomerName}
            onClear={clearPosCustomer}
            onAddCustomer={openAddCustomerDialogStable}
            onPick={pickPosCustomer}
            isLoading={isCustomersLoading}
            balancesLoading={balancesLoading}
            isError={isCustomersError}
            onRetry={refetchCustomers}
            totalCount={customers?.length || 0}
            hasMore={hasMoreCustomers}
            customers={filteredCustomers}
            getCustomerSnapshot={getCustomerSnapshot}
            getCustomerAdvance={getCustomerAdvance}
            getCustomerCreditNote={getCustomerCreditNote}
          />

          {/* Customer analysis (same window as Sale Bill): business details + shop visits. */}
          <Button
            type="button"
            onClick={() => setShowCustomerAnalysis(true)}
            disabled={!customerId}
            className="h-10 shrink-0 self-end gap-1.5 px-3 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold shadow-sm hover:from-violet-500 hover:to-indigo-500 disabled:from-slate-300 disabled:to-slate-300 disabled:opacity-100"
            title={customerId ? "Customer analysis: what they buy, prices paid, payments, shop visits" : "Pick a customer to see their analysis"}
            aria-label="Customer analysis"
            data-testid="pos-customer-analysis"
          >
            <BarChart3 className="h-4 w-4" />
            Analysis
          </Button>

          {/* Walk-in WhatsApp number. With customer points on, saving puts the bill on this mobile's customer (made if new) so it earns points. */}
          <div className="relative w-40 shrink-0">
            <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1 block">
              Mobile
            </Label>
            <CustomerPhoneLookupInput
              value={customerPhone}
              onChange={handleInlinePhoneChange}
              placeholder="WhatsApp no."
              className="h-10 text-base border-border/80 focus:border-primary font-mono tabular-nums"
              onExistingCustomerSelect={applyCustomerFromPhoneLookup}
              onUniqueExactMatch={applyCustomerFromPhoneLookup}
            />
          </div>

          {giftVouchersOn && (
            <button
              type="button"
              onClick={() => setShowRedeemVoucher(true)}
              className="relative mb-1.5 flex h-8 w-8 shrink-0 self-end items-center justify-center rounded-md border border-pink-200 text-pink-600 hover:bg-pink-50"
              title="Redeem a gift voucher on this bill"
              aria-label="Gift voucher"
              data-testid="pos-gift-voucher"
            >
              <Gift className="h-4 w-4" />
              {customerGiftVouchers.length > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-pink-600 px-1 text-[10px] font-bold leading-none text-white">
                  {customerGiftVouchers.length}
                </span>
              )}
            </button>
          )}
          
          {/* Customer Discount & Points moved to bottom after Note section */}

          {/* GST Type — Tally tax invoice / billing */}
          <div className="w-36 shrink-0">
            <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1 block">GST Type</Label>
            <Select value={taxType} onValueChange={(v) => setTaxType(normalizeGstTaxType(v))}>
              <SelectTrigger className="h-10 text-xs border-border/80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="inclusive">Inclusive</SelectItem>
                <SelectItem value="exclusive">Exclusive</SelectItem>
                <SelectItem value="no_gst">Without GST</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {secondFirm && (
            <label
              className="shrink-0 self-end mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground cursor-pointer select-none"
              title={`Print this bill as ${secondFirm.name}`}
            >
              <Checkbox
                checked={useSecondFirm}
                onCheckedChange={(checked) => setUseSecondFirm(checked === true)}
                className="h-4 w-4"
              />
              2nd firm
            </label>
          )}

          {/* Salesperson Search - After Customer Name (PosSalesmanPicker) */}
          <PosSalesmanPicker
            open={openSalesmanSearch}
            setOpen={setOpenSalesmanSearch}
            search={salesmanSearchInput}
            setSearch={setSalesmanSearchInput}
            selectedSalesman={selectedSalesman}
            setSelectedSalesman={setSelectedSalesman}
            employees={employees || EMPTY_POS_EMPLOYEES}
            onClosed={refocusBarcodeAfterSalesmanPicker}
            onPicked={focusBarcodeScanInput}
          />

          {/* Invoice number. Width is in ch of this field's own font (16px), not rem.
              Compact desktop sets the root to 13px, so a rem width clips the last digit. */}
          <div className="relative shrink-0">
            <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1 block">Invoice No</Label>
            <Input
              value={currentInvoiceNumber || nextInvoicePreview || "NEW"}
              readOnly
              title={currentInvoiceNumber || nextInvoicePreview || "NEW"}
              className="h-10 w-[20ch] min-w-[20ch] px-2 text-sm font-semibold text-center tabular-nums bg-muted/50 border-border/80"
              placeholder="Invoice #"
            />
          </div>
          
          {/* Running Total / live margin (opt-in) */}
          <div className="h-10 bg-gradient-to-r from-green-600 to-emerald-600 rounded-md px-3 flex items-center justify-center min-w-[120px] shadow-sm shrink-0">
            {showPosMarginIndicator && liveMargin.totalSale > 0 ? (
              <div className="flex items-center gap-2 text-sm font-semibold text-white tabular-nums">
                {liveMargin.markupPercent !== null && (
                  <span
                    title="Markup on purchase value (profit ÷ purchase cost)"
                    className={cn(
                      liveMargin.markupPercent < 0 ? "text-red-200" : "text-emerald-100",
                    )}
                  >
                    {liveMargin.markupPercent.toFixed(1)}%
                  </span>
                )}
                <span>₹{formatINR2(liveMargin.profit)}</span>
              </div>
            ) : (
              <div className="text-white font-bold text-base tracking-tight tabular-nums">
                ₹{formatINR2(finalAmount)}
              </div>
            )}
          </div>
              
              <div className="relative h-10 bg-gradient-to-r from-blue-600 to-cyan-600 rounded-md px-2 flex items-center justify-center min-w-[70px] shadow-sm shrink-0">
                <div className="text-white font-semibold text-xs">
                  {items.length} {items.length === 1 ? 'Item' : 'Items'}
                </div>
              </div>
              
              <TooltipProvider>
                <div className="flex gap-2 items-center">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        onClick={handlePreviousInvoice}
                        variant="outline"
                        size="sm"
                        className="h-10"
                        disabled={!todaysSales || todaysSales.length === 0 || currentInvoiceIndex >= todaysSales.length - 1}
                      >
                        <ChevronLeft className="h-4 w-4 mr-1" />
                        <div className="flex flex-col items-start">
                          <span className="text-xs">Previous</span>
                          {todaysSales && todaysSales.length > 0 && currentInvoiceIndex < todaysSales.length - 1 && (
                            <span className="text-[10px] text-muted-foreground">
                              {todaysSales[currentInvoiceIndex + 1]?.sale_number}
                            </span>
                          )}
                        </div>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>Page Up</p>
                    </TooltipContent>
                  </Tooltip>
                </div>
              </TooltipProvider>
              
              {/* EMI — Mobile ERP + Financer Billing, or the POS EMI option in Settings */}
              <div className="flex items-center gap-1.5 shrink-0">
                {showEmiOption && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        onClick={() => setShowFinancerDialog(true)}
                        className={`h-10 px-1.5 flex items-center gap-1 text-[11px] font-semibold rounded-md shadow-sm transition-all whitespace-nowrap ${
                          financerDetails?.financer_name
                            ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white'
                            : 'bg-muted/60 hover:bg-muted text-foreground border border-border/50'
                        }`}
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        <span>EMI</span>
                        {financerDetails?.financer_name && (
                          <Badge className="h-4 px-1 text-[9px] bg-white/20 hover:bg-white/20 text-white">
                            {financerDetails.financer_name.split(' ')[0]}
                          </Badge>
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>Financer / EMI Details</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
                )}

                {/* Invoice date picker — only when admin enabled "Allow invoice date change in POS" */}
                {posAllowDateChange && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        className="h-10 px-2 flex items-center gap-1 text-[11px] font-semibold rounded-md shadow-sm border border-border/50 bg-muted/60 hover:bg-muted text-foreground whitespace-nowrap"
                        title="Invoice date"
                      >
                        <CalendarIcon className="h-3.5 w-3.5" />
                        <span>{format(posInvoiceDate, "dd MMM yyyy")}</span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0 z-50" align="end">
                      <Calendar
                        mode="single"
                        selected={posInvoiceDate}
                        onSelect={(d) => d && setPosInvoiceDate(d)}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                )}
              </div>
            </div>
        </div>

        {closedDayBillDay && (
          <div className="px-2 pb-1 md:px-3">
            <div
              className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-900"
              data-testid="pos-day-closed"
              title="Today is closed in Account Tally. New bills are dated the next day (Settings → POS → Close day)."
            >
              <Lock className="h-4 w-4 shrink-0" />
              Day closed · bills dated {formatBillDay(closedDayBillDay)}
            </div>
          </div>
        )}

        <PosPendingDayCloseBanner className="px-2 pb-1 md:px-3" />

        {/* Items table — only this region scrolls; footer stays viewport-bottom */}
        <div className="pos-sales-body px-2 md:px-3">
          <div className="w-full h-full min-h-0 flex flex-col overflow-hidden">
          <Card className="pos-cart-grid flex-1 min-h-0 overflow-hidden flex flex-col border-border/60 shadow-sm">
            <div className="bg-slate-900 text-white">
              <div className="pos-sales-cart-header grid gap-1.5 px-3 py-2.5 text-xs font-semibold uppercase tracking-wider" style={{ gridTemplateColumns: posCartGridCols }}>
                <div className="text-center">Sr</div>
                <div>Barcode</div>
                <div>Product</div>
                {showPosPurchaseCode && <div className="text-center">P.Code</div>}
                <div className="text-center">Size</div>
                <div className="text-center">Color</div>
                {posPerLineSalesman && <div className="text-center">Salesman</div>}
                <div className="text-center">Qty</div>
                {enableMrp && <div className="text-right">MRP</div>}
                <div className="text-center">Tax%</div>
                <div className="text-center">Disc%</div>
                <div className="text-right">Disc Rs</div>
                <div className="text-right">Unit Price</div>
                <div className="text-right">Net Amount</div>
              </div>
            </div>

            {creditApplyFailure && (
              <div className="mx-2 mb-1 flex items-center justify-between gap-3 px-3 py-1.5 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-700 rounded-lg text-sm">
                <span className="text-red-700 dark:text-red-300">
                  Credit was not applied. The bill stays pending. {creditApplyFailure.message}
                </span>
                <button
                  type="button"
                  onClick={() => void retryFailedCreditApply()}
                  className="ml-3 shrink-0 px-3 py-1 bg-red-600 text-white text-xs font-semibold rounded hover:bg-red-700 transition-colors"
                >
                  Retry credit
                </button>
              </div>
            )}

            {POS_APPLY_CREDIT_BANNER_ENABLED && customerId && availableCreditBalance > 0 && creditApplied === 0 && items.length > 0 && (
              <div className="mx-2 mb-1 flex items-center justify-between px-3 py-1.5 bg-purple-50 dark:bg-purple-950/40 border border-purple-300 dark:border-purple-700 rounded-lg text-sm">
                <div className="flex items-center gap-2 text-purple-700 dark:text-purple-300">
                  <Wallet className="h-4 w-4 shrink-0" />
                  <span>
                    <strong>₹{availableCreditBalance.toLocaleString('en-IN')}</strong> credit note available for {customerName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const maxApplicable = Math.min(availableCreditBalance, amountBeforeCredit);
                    if (maxApplicable > 0) handleApplyCredit(maxApplicable);
                  }}
                  className="ml-3 shrink-0 px-3 py-1 bg-purple-600 text-white text-xs font-semibold rounded hover:bg-purple-700 transition-colors"
                >
                  Apply ₹{Math.min(availableCreditBalance, amountBeforeCredit) > 0
                    ? Math.min(availableCreditBalance, Math.round(amountBeforeCredit)).toLocaleString('en-IN')
                    : availableCreditBalance.toLocaleString('en-IN')} Now
                </button>
              </div>
            )}

            {customerId && availableAdvanceBalance > 0 && advanceApplied === 0 && items.length > 0 && (
              <div className="mx-2 mb-1 flex items-center justify-between px-3 py-1.5 bg-orange-50 dark:bg-orange-950/40 border border-orange-300 dark:border-orange-700 rounded-lg text-sm">
                <div className="flex items-center gap-2 text-orange-700 dark:text-orange-300">
                  <IndianRupee className="h-4 w-4 shrink-0" />
                  <span>
                    <strong>₹{availableAdvanceBalance.toLocaleString('en-IN')}</strong> advance available for {customerName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const maxApplicable = capPosAdvanceApplyAmount({
                      requested: availableAdvanceBalance,
                      availableAdvanceBalance,
                      billRoom: Math.max(0, finalAmount),
                    });
                    if (maxApplicable > 0) handleApplyAdvance(maxApplicable);
                  }}
                  className="ml-3 shrink-0 px-3 py-1 bg-orange-600 text-white text-xs font-semibold rounded hover:bg-orange-700 transition-colors"
                >
                  Apply ₹{capPosAdvanceApplyAmount({
                    requested: availableAdvanceBalance,
                    availableAdvanceBalance,
                    billRoom: Math.max(0, finalAmount),
                  }).toLocaleString('en-IN')} Now
                </button>
              </div>
            )}

            <div
              ref={itemsContainerRef} 
              className="pos-sales-cart-scroll flex-1 min-h-0 overflow-y-auto overscroll-y-contain relative scroll-smooth"
              onScroll={(e) => {
                const target = e.target as HTMLDivElement;
                setShowScrollTop(target.scrollTop > 100);
              }}
            >
              {/* Scroll to Top Button with Item Count Badge */}
              {showScrollTop && items.length > 3 && (
                <Button
                  size="icon"
                  variant="secondary"
                  className="absolute bottom-3 right-3 z-30 rounded-full shadow-lg h-12 w-12"
                  onClick={() => {
                    if (itemsContainerRef.current) {
                      itemsContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                >
                  <ArrowUp className="h-5 w-5" />
                  <span className="absolute -top-1 -right-1 bg-primary text-primary-foreground text-xs font-bold rounded-full h-5 w-5 flex items-center justify-center">
                    {items.length}
                  </span>
                </Button>
              )}
              {(() => {
                  const blankRowsNeeded = cartPadRowCount;
                  const blankRow = (idx: number) => (
                    <div key={`blank-${idx}`} className={`pos-sales-cart-row grid gap-1.5 px-3 py-2.5 border-b border-border/40 text-base ${(items.length + idx) % 2 === 1 ? 'bg-muted/20' : ''}`} style={{ gridTemplateColumns: posCartGridCols }}>
                      <div className="flex items-center justify-center text-muted-foreground/30 font-medium">{items.length + idx + 1}</div>
                      <div className="flex items-center text-muted-foreground/20">—</div>
                      <div className="flex items-center text-muted-foreground/20">—</div>
                      {showPosPurchaseCode && (
                        <div className="flex items-center justify-center text-muted-foreground/20">—</div>
                      )}
                      <div className="flex items-center justify-center text-muted-foreground/20">—</div>
                      <div className="flex items-center justify-center text-muted-foreground/20">—</div>
                      {posPerLineSalesman && (
                        <div className="flex items-center justify-center text-muted-foreground/20">—</div>
                      )}
                      <div className="flex items-center justify-center text-muted-foreground/20">—</div>
                      {enableMrp && <div className="flex items-center justify-end text-muted-foreground/20">—</div>}
                      <div className="flex items-center justify-center text-muted-foreground/20">—</div>
                      <div className="flex items-center justify-center text-muted-foreground/20">—</div>
                      <div className="flex items-center justify-end text-muted-foreground/20">—</div>
                      <div className="flex items-center justify-end text-muted-foreground/20">—</div>
                      <div className="flex items-center justify-end text-muted-foreground/20">—</div>
                    </div>
                  );
                  return (
                    <>
                      {items.map((item, index) => (
                        <PosCartRow
                          key={item.id}
                          item={item}
                          index={index}
                          isHighlighted={highlightCartItemId === item.id}
                          gridCols={posCartGridCols}
                          showPurchaseCode={showPosPurchaseCode}
                          purchaseCode={showPosPurchaseCode ? posPurchaseCodeFor(item) : ""}
                          perLineSalesman={posPerLineSalesman}
                          lineSalesman={posPerLineSalesman ? effectiveCartLineSalesman(item, selectedSalesman) : ""}
                          employees={employees || EMPTY_POS_EMPLOYEES}
                          enableMrp={enableMrp}
                          taxType={taxType}
                          canEditUnitPrice={canEditPosUnitPrice}
                          unitPriceDraft={unitPriceDraft?.index === index ? unitPriceDraft.value : null}
                          onlineHeld={item.variantId ? websiteHeld[item.variantId] : undefined}
                          actions={cartRowActions}
                        />
                      ))}
                      {Array.from({ length: blankRowsNeeded }).map((_, i) => blankRow(i))}
                    </>
                  );
                })()}
            </div>
          </Card>

          {/* Notes / discounts — sibling of table card (does not push footer; scrolls if tall) */}
          <div className="pos-sales-notes shrink-0 border-t border-border/60 bg-card">
            <div className="p-2 bg-muted/30">
              <div className="flex items-center gap-3">
                <Label className="text-sm font-medium whitespace-nowrap">
                  <FileText className="h-4 w-4 inline mr-1" />
                  Note:
                </Label>
                <Input
                  placeholder="Add note (e.g., Pico Fall Details, Alterations, etc.)"
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  className="flex-1 h-8"
                />
              </div>
            </div>
            {customerId && (
              // The one customer balance (same as Ledger / Payments / Settle): Net, with CN and advance beside it.
              <div className="px-2 pt-2 flex justify-end" data-testid="pos-customer-balance">
                <CustomerBalanceBadge
                  grossOutstanding={customerLedgerBalance}
                  unusedAdvance={customerUnusedAdvance}
                  pendingCn={customerPendingCn}
                  netPosition={customerNetBalance}
                  isLoading={isCustomerBalanceLoading}
                  customerName={customerName}
                />
              </div>
            )}
            {customerId && (() => {
              const customer = customers?.find((c: any) => c.id === customerId);
              const customerMasterDiscount = customer?.discount_percent || 0;
              const hasDiscountInfo = (hasBrandDiscounts && brandDiscounts.length > 0) || customerMasterDiscount > 0;
              const showPointsSection = isPointsEnabled;

              if (!hasDiscountInfo && !showPointsSection) return null;

              return (
                <div className="p-2 border-t border-border/60 bg-amber-50/50 dark:bg-amber-950/20 flex items-center gap-4 flex-wrap">
                  {hasBrandDiscounts && brandDiscounts.length > 0 ? (
                    <div className="flex items-center gap-2 bg-primary/5 px-3 py-1.5 rounded-lg flex-wrap">
                      <span className="text-sm text-muted-foreground font-medium">Brand Discounts:</span>
                      {brandDiscounts.slice(0, 5).map((bd, idx) => (
                        <span
                          key={idx}
                          className="text-sm bg-primary/10 text-primary px-2 py-1 rounded font-semibold"
                        >
                          {bd.brand}: {bd.discount_percent}%
                        </span>
                      ))}
                      {brandDiscounts.length > 5 && (
                        <span className="text-sm text-muted-foreground">+{brandDiscounts.length - 5} more</span>
                      )}
                      {customerMasterDiscount > 0 && (
                        <span className="text-xs text-muted-foreground">
                          (master {customerMasterDiscount}% ignored)
                        </span>
                      )}
                    </div>
                  ) : customerMasterDiscount > 0 ? (
                    <div className="flex items-center gap-2 bg-green-500/10 px-3 py-1.5 rounded-lg">
                      <span className="text-sm text-muted-foreground font-medium">Master Discount:</span>
                      <span className="text-sm bg-green-500/20 text-green-600 px-2 py-1 rounded font-semibold">
                        {customerMasterDiscount}%
                      </span>
                    </div>
                  ) : null}
                  {showPointsSection && (
                    <div className="flex items-center gap-3 ml-auto flex-wrap">
                      <div className="flex items-center gap-2 bg-amber-500 text-white px-3 py-1.5 rounded-lg">
                        <Coins className="h-4 w-4" />
                        <span className="font-bold">
                          {Math.max(0, (customerPointsData?.balance || 0) - pointsToRedeem)} pts
                        </span>
                        {items.length > 0 && pointsToRedeem <= 0 && (() => {
                          // No earn preview while redeeming on this bill (pending = 0).
                          const pendingPts = calculatePoints(
                            Math.max(0, totals.subtotal - saleReturnAdjust - flatDiscountAmount),
                            pointsBillDiscount,
                          );
                          return pendingPts > 0 ? (
                            <span className="text-amber-100 text-sm" title="Earned after bill save — not redeemable on this bill">
                              +{pendingPts} pending
                            </span>
                          ) : null;
                        })()}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
          </div>
        </div>

        {/* Totals + shortcuts — locked to viewport bottom (never shifts with line items) */}
        <div className="pos-sales-footer w-full flex flex-col">
        {/* Darker teal: white figures (Sub Total, Discount…) were hard to read on the light teal. */}
        <div className="w-full bg-gradient-to-r from-cyan-800 to-teal-800 text-white border-t shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)]" data-testid="pos-footer-bar">
          {/* Top Info Bar — Qty → Charges → Sub Total → Discount → Time (matches bill print) */}
          <div className="flex min-h-[52px] flex-nowrap items-center px-6 py-3 gap-0 border-b border-white/10 overflow-x-auto">
            <PosFooterInfo
              quantity={totals.quantity}
              subTotal={totals.mrp}
              discount={totalDiscountDisplay}
              loadedInvoiceTime={footerLoadedInvoiceTime && currentSaleId ? footerLoadedInvoiceTime : null}
              paymentModeLabel={paymentModeLabel}
              mrpPriceMode={
                posRuntimeSettingsRef.current?.pos_barcode_price_mode === 'mrp' &&
                Boolean(posRuntimeSettingsRef.current?.enable_mrp)
              }
            />
            
            {/* Middle Fields — Flat Disc, S/R Adj, Round (items-start + hint slots keep inputs aligned) */}
            <div className="flex items-start gap-3 flex-nowrap justify-end shrink-0 min-w-0">
              {/* Flat Disc — combined with line disc capped to gross (before S/R) (PosFlatDiscountField) */}
              <PosFlatDiscountField
                mode={flatDiscountMode}
                value={flatDiscountValue}
                maxFlatDiscountForGross={maxFlatDiscountForGross}
                flatDiscountCapped={flatDiscountCapped}
                mrp={totals.mrp}
                saleReturnAdjust={saleReturnAdjust}
                onModeChange={setFlatDiscountMode}
                onValueChange={setFlatDiscountValue}
                onValueCommit={handleFlatDiscountValueChange}
              />

              {/* S/R Adj — manual sale return / credit note adjust and the ONE place to use a customer's
                  pending credit note (PosSrAdjustField). Same-bill exchange may exceed bill (Mix refund/CN);
                  pre-existing credit stays bill-capped. */}
              <PosSrAdjustField
                hasCustomer={Boolean(customerId)}
                saleReturnAdjust={saleReturnAdjust}
                sameBillReturnGross={sameBillReturnGross}
                availableSrCredit={availableSrCredit}
                maxSrAllowed={maxSrAllowed}
                maxSrFromBill={maxSrFromBill}
                isSameBillExchangeSr={isSameBillExchangeSr}
                exchangeRefundDue={exchangeRefundDue}
                exchangeSrApplied={exchangeSrApplied}
                pendingCredits={pendingSaleReturnCredits}
                recentAdjustedCredits={recentAdjustedSaleReturnCredits}
                setSaleReturnAdjust={setSaleReturnAdjust}
                setSameBillReturnGross={setSameBillReturnGross}
                setManualSrPrompt={setManualSrPrompt}
                onClampSaleReturnAdjust={clampSaleReturnAdjustStable}
                onOpenAdjustedBill={loadSaleForEditStable}
                customerName={customerName}
                onFindCreditNoteNumber={findCreditNoteNumberStable}
                onUseCreditNoteNumber={applyCreditNoteNumberStable}
              />

              {/* Round (PosRoundOffField) */}
              <PosRoundOffField
                roundOff={roundOff}
                isManualRoundOff={isManualRoundOff}
                onRoundOffChange={handleRoundOffChange}
                onReset={handleResetRoundOff}
              />

              {/* Redeem old CRM points only — current-bill earn stays pending until save (PosPointsField) */}
              {customerId && isPointsEnabled && isRedemptionEnabled && (
                <PosPointsField
                  balance={customerPointsBalance}
                  minPoints={minPointsForRedemption}
                  maxRedeemable={maxRedeemablePoints}
                  pointsToRedeem={pointsToRedeem}
                  redemptionValue={pointsToRedeem > 0 ? calculateRedemptionValue(pointsToRedeem) : 0}
                  setPointsToRedeem={setPointsToRedeem}
                />
              )}

              {/* Old separate "Cr" box removed: it drew from the same credit pool as the S/R Adj box
                  above and caused double entry. Shown only if a legacy amount is set, so it can be cleared. */}
              {creditApplied > 0 && (
                <PosLegacyCreditField
                  creditApplied={creditApplied}
                  availableCreditBalance={availableCreditBalance}
                  amountBeforeCredit={amountBeforeCredit}
                  hasCustomer={Boolean(customerId)}
                  isApplyingCredit={isApplyingCredit}
                  onClear={clearCreditApplied}
                  onApplyCredit={handleApplyCreditStable}
                />
              )}

              {(availableAdvanceBalance > 0 || advanceApplied > 0) && (
                <PosAdvanceField
                  availableAdvanceBalance={availableAdvanceBalance}
                  advanceApplied={advanceApplied}
                  finalAmount={finalAmount}
                  hasCustomer={Boolean(customerId)}
                  exchangeRefundDue={exchangeRefundDue}
                  openingBalanceRemaining={openingBalanceRemaining}
                  onApplyAdvance={handleApplyAdvanceStable}
                />
              )}
            </div>
            
            <div className="w-px h-8 bg-white/20 mx-3 shrink-0" />

            {/* Inclusive GST is post-discount extract (breakdown); exclusive is added tax. Never add inclusive GST on top of Net. */}
            {(taxType === "exclusive" || taxType === "inclusive") && posGst.totalGst > 0.005 && (
              <>
                <div className="text-center px-3 shrink-0">
                  <div className="text-lg font-bold leading-tight">₹{formatINR2(posGst.totalGst)}</div>
                  <div className="text-[11px] text-white/70 uppercase font-semibold">
                    {taxType === "inclusive" ? "GST (incl.)" : "GST"}
                  </div>
                </div>
                <div className="w-px h-8 bg-white/20 mx-3 shrink-0" />
              </>
            )}
            
            {/* Right Summary — MRP (strikethrough), Net Amount, discount badge (PosNetAmountBox) */}
            <PosNetAmountBox
              finalAmount={finalAmount}
              exchangeRefundDue={exchangeRefundDue}
              totalBillAdvance={totalBillAdvance}
              posTenderDue={posTenderDue}
              showToCollect={showToCollect}
              enableMrp={enableMrp}
              mrp={totals.mrp}
              effectiveDiscountPercent={effectiveDiscountPercent}
              onFinalAmountChange={handleFinalAmountChange}
            />
          </div>
        </div>

        {/* Keyboard Shortcut Bar - Desktop only (PosShortcutBar) */}
        <PosShortcutBar
          lastBillNumber={lastCompletedPosHint ? String(lastCompletedPosHint.invoiceNumber) : null}
          lastBillQty={lastCompletedPosHint ? Number(lastCompletedPosHint.qty) : 0}
          lastBillAmount={lastCompletedPosHint ? Number(lastCompletedPosHint.amount) : 0}
          pinned={posShiftControlEl}
        />
        </div>

        {/* Print Dialog */}
        <Dialog open={showPrintDialog} onOpenChange={setShowPrintDialog}>
          <DialogContent className="max-w-[600px] max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Invoice Preview</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <InvoiceWrapper
                customerId={customerId || null}
                ref={printRef}
                format={posInvoiceWrapperFormat}
                template={posInvoiceTemplate}
                thermalPaper={posThermalPaper}
                showMRP={enableMrp}
                showYouSaved={enableMrp ? undefined : false}
                billNo={currentInvoiceNumber || "DRAFT"}
                date={new Date()}
                customerName={customerName}
                customerAddress={customers.find(c => c.id === customerId)?.address || ""}
                customerMobile={customerPhone}
                customerGSTIN={customers.find(c => c.id === customerId)?.gst_number || ""}
                items={items.map((item, index) =>
                  mapPosPrintItem(item, index, invoiceTaxType),
                )}
                subTotal={totals.mrp}
                discount={totals.discount + flatDiscountAmount}
                saleReturnAdjust={posPrintSaleReturnAdjust(saleReturnAdjust, creditApplied)}
                grandTotal={finalAmount}
                billNetAmount={totals.billAmount}
                cashPaid={paymentMethod === 'cash' ? posTenderDue : 0}
                upiPaid={paymentMethod === 'upi' ? posTenderDue : 0}
                paymentMethod={paymentMethod}
                cashAmount={savedInvoiceData?.cashAmount || 0}
                upiAmount={savedInvoiceData?.upiAmount || 0}
                cardAmount={savedInvoiceData?.cardAmount || 0}
                creditAmount={savedInvoiceData?.creditAmount || 0}
            financeAmount={savedInvoiceData?.financeAmount || savedInvoiceData?.paymentBreakdown?.financeAmount || 0}
                refundCash={savedInvoiceData?.refundCash || 0}
                advanceAdjusted={totalBillAdvance}
                paidAmount={paymentMethod === 'pay_later' ? 0 : finalAmount}
                previousBalance={customerBalance || 0}
                unusedAdvance={customerUnusedAdvance || 0}
                roundOff={roundOff}
                salesman={selectedSalesman || ''}
                taxType={invoiceTaxType}
                financerDetails={financerDetails}
                notes={saleNotes}
                pointsBalance={posCrmPointsForPrint.pointsBalance}
                pointsRedeemed={posCrmPointsForPrint.pointsRedeemed}
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setShowPrintDialog(false)}>
                  Cancel
                </Button>
                <Button onClick={handlePrintInvoice} className="bg-primary">
                  <Printer className="mr-2 h-4 w-4" />
                  Download Invoice PDF
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Add Customer Dialog */}
        <Dialog open={showAddCustomerDialog} onOpenChange={setShowAddCustomerDialog}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Add New Customer</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="customer_name">Customer Name *</Label>
                <Input
                  id="customer_name"
                  value={newCustomerForm.customer_name}
                  onChange={(e) => setNewCustomerForm({ ...newCustomerForm, customer_name: e.target.value })}
                  placeholder="Enter customer name"
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Mobile Number</Label>
                <Input
                  id="phone"
                  value={newCustomerForm.phone}
                  onChange={(e) => setNewCustomerForm({ ...newCustomerForm, phone: e.target.value })}
                  placeholder="Enter mobile number (optional)"
                  aria-invalid={!!newCustomerPhoneError}
                  inputMode="tel"
                />
                {newCustomerPhoneError && <p className="text-xs text-destructive">{newCustomerPhoneError}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  value={newCustomerForm.email}
                  onChange={(e) => setNewCustomerForm({ ...newCustomerForm, email: e.target.value })}
                  placeholder="Enter email address"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="address">Address</Label>
                <Textarea
                  id="address"
                  value={newCustomerForm.address}
                  onChange={(e) => setNewCustomerForm({ ...newCustomerForm, address: e.target.value })}
                  placeholder="Enter address"
                  rows={2}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gst_number">GST Number</Label>
                <Input
                  id="gst_number"
                  value={newCustomerForm.gst_number}
                  onChange={(e) => setNewCustomerForm({ ...newCustomerForm, gst_number: e.target.value })}
                  placeholder="Enter GST number"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setShowAddCustomerDialog(false)}>
                Cancel
              </Button>
              <Button 
                onClick={() => createCustomer.mutate(newCustomerForm)}
                disabled={!newCustomerForm.customer_name.trim() || !!newCustomerPhoneError || createCustomer.isPending}
              >
                {createCustomer.isPending ? "Adding..." : "Add Customer"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        {creditCustomerRequiredDialog}
        {creditConfirmDialog}
        {mobileRequiredDialog}
        {amountReceivedDialog}
        {manualSrDialog}
        {holdConfirmDialog}
        {unitPriceConfirmDialog}

        {/* Print Confirmation Dialog */}
        <AlertDialog open={showPrintConfirmDialog} onOpenChange={setShowPrintConfirmDialog}>
          <AlertDialogContent className="sm:max-w-md" onOpenAutoFocus={(e) => { e.preventDefault(); setTimeout(() => printBtnRef.current?.focus(), 50); }}>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2">
                <Check className="h-5 w-5 text-green-500" />
                Invoice Saved!
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div>
                  <p>Invoice {savedInvoiceData?.invoiceNumber} has been saved successfully.</p>
                  {savedInvoiceData?.notes && (
                    <div className="mt-2 p-2 bg-amber-50 rounded-md border border-amber-200">
                      <span className="font-medium text-amber-800">Note:</span>{' '}
                      <span className="text-amber-700">{savedInvoiceData.notes}</span>
                    </div>
                  )}
                  <p className="mt-2">What would you like to do next?</p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex flex-col gap-3 py-4">
              <Button 
                ref={printBtnRef}
                onClick={handlePrintFromDialog}
                className="w-full flex items-center justify-center gap-2"
              >
                <Printer className="h-4 w-4" />
                Print Invoice
              </Button>
              {savedInvoiceData?.customerPhone && (
                <Button 
                  variant="outline"
                  onClick={() => handleWhatsAppShare(false)}
                  className="w-full flex items-center justify-center gap-2 text-green-600 border-green-600 hover:bg-green-50 hover:text-green-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  Send via WhatsApp
                </Button>
              )}
              {!savedInvoiceData?.customerPhone && (
                <p className="text-xs text-muted-foreground text-center">
                  Add customer phone number to enable WhatsApp sharing
                </p>
              )}
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={handleClosePrintConfirmDialog}>
                Done
              </AlertDialogCancel>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Print Preview Dialog */}
        {savedInvoiceData && (
          <PrintPreviewDialog
            open={showPrintPreview}
            onOpenChange={(open) => {
              setShowPrintPreview(open);
              if (!open) {
                handleClosePrintConfirmDialog();
              }
            }}
            defaultFormat={posInvoiceWrapperFormat}
            thermalPaper={posThermalPaper}
            renderInvoice={(format) => (
              <InvoiceWrapper
                customerId={savedInvoiceData.customerId || null}
                format={format}
                billNo={savedInvoiceData.invoiceNumber}
                date={new Date()}
                customerName={savedInvoiceData.customerName || "Walk-in Customer"}
                customerAddress={savedInvoiceData.customerAddress || ""}
                customerMobile={savedInvoiceData.customerPhone || ""}
                customerGSTIN={savedInvoiceData.customerGstNumber || ""}
                customerTransportDetails={savedInvoiceData.customerTransportDetails || ""}
                template={posInvoiceTemplate}
                thermalPaper={posThermalPaper}
                showMRP={enableMrp}
                showYouSaved={enableMrp ? undefined : false}
              items={savedInvoiceData.items.map((item: any, index: number) =>
                mapPosPrintItem(item, index, invoiceTaxType),
              )}
                subTotal={savedInvoiceData.totals.subtotal}
                discount={savedInvoiceData.totals.discount + savedInvoiceData.flatDiscountAmount}
                saleReturnAdjust={savedInvoiceData.saleReturnAdjust || 0}
                grandTotal={savedInvoiceData.finalAmount}
                billNetAmount={savedInvoiceData.billNetAmount ?? totals.billAmount}
                cashPaid={
                  savedInvoiceData.method === "cash"
                    ? (savedInvoiceData.paidAmount ?? savedInvoiceData.finalAmount)
                    : savedInvoiceData.cashAmount || 0
                }
                upiPaid={
                  savedInvoiceData.method === "upi"
                    ? (savedInvoiceData.paidAmount ?? savedInvoiceData.finalAmount)
                    : savedInvoiceData.upiAmount || 0
                }
                cardPaid={savedInvoiceData.cardAmount || 0}
                paymentMethod={savedInvoiceData.method}
                cashAmount={savedInvoiceData.cashAmount || 0}
                upiAmount={savedInvoiceData.upiAmount || 0}
                cardAmount={savedInvoiceData.cardAmount || 0}
                creditAmount={savedInvoiceData.creditAmount || 0}
            financeAmount={savedInvoiceData.financeAmount || savedInvoiceData.paymentBreakdown?.financeAmount || 0}
                refundCash={savedInvoiceData.refundCash || 0}
                advanceAdjusted={savedInvoiceData.advanceAdjusted || 0}
                notes={savedInvoiceData.notes}
                pointsBalance={savedInvoiceData.pointsBalance}
                pointsRedeemed={savedInvoiceData.pointsRedeemed}
                paidAmount={savedInvoiceData.paidAmount ?? savedInvoiceData.finalAmount}
                previousBalance={savedInvoiceData.previousBalance ?? 0}
                unusedAdvance={savedInvoiceData.unusedAdvance ?? 0}
                roundOff={savedInvoiceData.roundOff ?? 0}
                salesman={savedInvoiceData?.salesman || selectedSalesman || ''}
                taxType={invoiceTaxType}
                financerDetails={savedInvoiceData?.financerDetails || financerDetails}
              />
            )}
            onPrint={handleClosePrintConfirmDialog}
          />
        )}

        {posPrintPortal}

        {/* Mix Payment Dialog */}
        <MixPaymentDialog
          open={showMixPaymentDialog}
          onOpenChange={setShowMixPaymentDialog}
          billAmount={mixDialogBillAmount}
          creditApplied={creditApplied}
          advanceApplied={totalBillAdvance}
          exchangeBreakdown={
            exchangeRefundDue > 0.01
              ? { returnTotal: saleReturnAdjust, applied: exchangeSrApplied, refundDue: exchangeRefundDue }
              : null
          }
          initialBreakdown={mixPaymentInitialBreakdown}
          codEnabled={posCodEnabled && (!currentSaleId || isHeldSale)}
          onSave={handleMixPaymentSave}
        />

        {/* Credit Note Dialog */}
        <Dialog open={showCreditNoteDialog} onOpenChange={setShowCreditNoteDialog}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-purple-600">Credit Note Issued</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-3 py-4">
              {creditNoteData && (
                <div className="bg-purple-50 p-4 rounded-lg text-center">
                  <p className="text-sm text-gray-600">Credit Note Number</p>
                  <p className="text-lg font-bold text-purple-700">{creditNoteData.credit_note_number}</p>
                  <p className="text-2xl font-bold text-purple-700 mt-2">₹{creditNoteData.credit_amount?.toFixed(2)}</p>
                  <p className="text-sm text-gray-600 mt-2">Customer: {creditNoteData.customer_name}</p>
                </div>
              )}
              <Button 
                onClick={triggerCreditNotePrint}
                className="w-full flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700"
              >
                <Printer className="h-4 w-4" />
                Print Credit Note
              </Button>
              {creditNoteData?.customer_phone && (
                <Button 
                  variant="outline"
                  onClick={() => {
                    const message = `*CREDIT NOTE ISSUED*\n\nC/Note No: ${creditNoteData.credit_note_number}\nDate: ${format(new Date(), 'dd/MM/yyyy')}\n\nCustomer: ${creditNoteData.customer_name}\nCredit Amount: ₹${creditNoteData.credit_amount?.toFixed(2)}\n\nThis credit can be used for your next purchase.\n\nThank you for your business!`;
                    sendWhatsApp(creditNoteData.customer_phone, message);
                  }}
                  className="w-full flex items-center justify-center gap-2 text-green-600 border-green-600 hover:bg-green-50 hover:text-green-700"
                >
                  <MessageCircle className="h-4 w-4" />
                  Send via WhatsApp
                </Button>
              )}
            </div>
            <div className="flex justify-end">
              <Button 
                variant="outline" 
                onClick={() => {
                  setShowCreditNoteDialog(false);
                  setCreditNoteData(null);
                  // Clear cart
                  setItems([]);
                  setCustomerId("");
                  setCustomerName("");
                  setCustomerPhone("");
                  setFlatDiscountValue(0);
                  setFlatDiscountMode(defaultFlatDiscountMode());
                  setSaleReturnAdjust(0);
                  setSameBillReturnGross(0);
                  setRoundOff(0);
                  setSearchInput("");
                }}
              >
                Done
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Pine Labs card machine: "Pay on card machine" window (Card / UPI). */}
        {pineLabs.dialog}

        <MrpTierSelectionDialog
          open={mrpTierPicker != null}
          enableMrp={posRuntimeSettings?.enable_mrp === true}
          onOpenChange={(open) => {
            if (!open) {
              setMrpTierPicker(null);
              focusBarcodeScanInput();
            }
          }}
          barcode={mrpTierPicker?.barcode ?? ""}
          choices={toMrpTierSelectionChoices(mrpTierPicker?.choices ?? [])}
          onSelect={(choiceId) => {
            const pick = mrpTierPicker?.choices.find((c) => c.variant.id === choiceId);
            const scannedBarcode = mrpTierPicker?.barcode ?? "";
            setMrpTierPicker(null);
            if (!pick) {
              focusBarcodeScanInput();
              return;
            }
            void addItemToCart(pick.product, pick.variant, undefined, "barcode").then(() => {
              if (scannedBarcode) recordPosBarcodeScanSuccess(scannedBarcode);
              focusBarcodeScanInput();
            });
          }}
        />

        {/* Price Selection Dialog */}
        {pendingPriceSelection && (
          <PriceSelectionDialog
            open={showPriceSelectionDialog}
            onOpenChange={(open) => {
              setShowPriceSelectionDialog(open);
              if (!open) {
                setPendingPriceSelection(null);
                focusBarcodeScanInput();
              }
            }}
            productName={pendingPriceSelection.product.product_name}
            size={pendingPriceSelection.variant.size}
            masterPrice={pendingPriceSelection.masterPrice}
            lastPurchasePrice={pendingPriceSelection.lastPurchasePrice}
            onSelect={handlePriceSelection}
          />
        )}

        {/* Hidden Credit Note for Printing */}
        {creditNoteData && (
          <div
            className="credit-note-print-source"
            style={{ position: 'fixed', top: 0, left: 0, opacity: 0, pointerEvents: 'none', zIndex: -9999 }}
          >
            <CreditNotePrint 
              ref={creditNotePrintRef}
              creditNote={creditNoteData}
              settings={settingsData as any}
              format={posBillFormat}
              thermalPaper={posThermalPaper}
            />
          </div>
        )}

        <StockIssueAlertDialog
          open={showStockIssueDialog}
          onOpenChange={(open) => {
            setShowStockIssueDialog(open);
            if (!open) focusBarcodeScanInput();
          }}
          issue={stockIssuePresentation}
          onConfirm={() => {
            setOutOfStockProduct(null);
            focusBarcodeScanInput();
          }}
          secondaryAction={outOfStockProduct ? {
            label: "View History",
            onClick: () => setShowOutOfStockHistory(true),
          } : undefined}
        />

        {/* Floating Reports */}
        <FloatingPOSReports
          showCashierReport={showFloatingCashierReport}
          onCloseCashierReport={() => setShowFloatingCashierReport(false)}
          showStockReport={showFloatingStockReport}
          onCloseStockReport={() => setShowFloatingStockReport(false)}
        />

        {/* Floating Sale Return */}
        <FloatingSaleReturn
          open={showFloatingSaleReturn}
          onOpenChange={setShowFloatingSaleReturn}
          organizationId={currentOrganization?.id || ""}
          customerId={customerId}
          customerName={customerName || undefined}
          customerPhone={customerPhone || undefined}
          posCurrentSaleId={currentSaleId}
          adjustedReturnIds={showFloatingSaleReturn ? sameBillExchangeReturnIdsRef.current : undefined}
          billSaleReturnAdjust={saleReturnAdjust}
          onReturnSaved={handleSaleReturnSavedToBill}
        />

        {/* Advance Booking Dialog - Desktop */}
        <AddAdvanceBookingDialog
          open={showAdvanceBooking}
          onOpenChange={setShowAdvanceBooking}
          organizationId={currentOrganization?.id || ""}
        />

        {showCustomerAnalysis && currentOrganization?.id && (
          <Suspense fallback={null}>
            <CustomerAnalysisDialog
              open={showCustomerAnalysis}
              onOpenChange={setShowCustomerAnalysis}
              organizationId={currentOrganization.id}
              customerId={customerId || null}
              customerName={customerName}
              customerPhone={customerPhone || null}
              balance={{
                grossOutstanding: customerLedgerBalance,
                unusedAdvance: customerUnusedAdvance,
                pendingCn: customerPendingCn,
                netPosition: customerNetBalance,
                isLoading: isCustomerBalanceLoading,
              }}
            />
          </Suspense>
        )}
        {giftVouchersOn && currentOrganization?.id && (
          <RedeemGiftVoucherDialog
            open={showRedeemVoucher}
            onOpenChange={setShowRedeemVoucher}
            organizationId={currentOrganization.id}
            customerVouchers={customerGiftVouchers}
            onUse={handleUseGiftVoucher}
          />
        )}

        <QuickServiceProductDialog
          open={showQuickServiceDialog}
          onOpenChange={(open) => {
            setShowQuickServiceDialog(open);
            if (!open) setQuickServiceProductForAdd(null);
          }}
          serviceCode={quickServiceCode}
          productName={quickServiceProductForAdd?.product?.product_name}
          defaultMrp={(() => {
            if (quickServiceProductForAdd?.variant) {
              if (quickServiceProductForAdd.product?.product_type === "service") {
                return resolveServiceVariantDefaultMrp(quickServiceProductForAdd.variant);
              }
              return resolveGoodsQtyDialogDefaultPrice(quickServiceProductForAdd.variant, grossBasis);
            }
            return quickServiceDialogDefaultMrp;
          })()}
          showDiscountField={
            quickServiceProductForAdd != null &&
            quickServiceProductForAdd.product?.product_type !== "service"
          }
          defaultQuantity={
            quickServiceProductForAdd != null &&
            quickServiceProductForAdd.product?.product_type !== "service"
              ? 1
              : serviceDefaultQty
          }
          allowDecimalQty={
            quickServiceProductForAdd == null ||
            quickServiceProductForAdd.product?.product_type === "service" ||
            // Loose goods sold by KG / LTR / MTR: 0.250 kg (supermarket go-live, Nov 2026).
            isDecimalUOM(quickServiceProductForAdd.product?.uom)
          }
          onAdd={handleQuickServiceAdd}
        />

        {/* Out-of-Stock Product History Dialog */}
        {outOfStockProduct && (
          <ProductHistoryDialog
            isOpen={showOutOfStockHistory}
            onClose={() => {
              setShowOutOfStockHistory(false);
              setOutOfStockProduct(null);
              barcodeInputRef.current?.focus();
            }}
            productId={outOfStockProduct.productId}
            productName={outOfStockProduct.productName}
            organizationId={currentOrganization?.id || ""}
          />
        )}

      </div>

      {/* DC Sale Transfer Dialog */}
      <DcSaleTransferDialog
        open={showDcTransferDialog}
        onOpenChange={setShowDcTransferDialog}
        saleId={dcTransferSaleId}
        customerId={customerId || null}
        customerName={customerName || "Walk-in"}
        dcItems={dcTransferItems}
      />

      {/* Financer / EMI Floating Dialog (Mobile ERP) */}
      {showEmiOption && (
      <Dialog open={showFinancerDialog} onOpenChange={setShowFinancerDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="h-5 w-5" />
              Financer / EMI Details
            </DialogTitle>
          </DialogHeader>
          <FinancerDetailsForm
            value={financerDetails}
            onChange={(details) => setFinancerDetails(details)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setShowFinancerDialog(false)}>
              Close
            </Button>
            <Button size="sm" onClick={() => {
              setShowFinancerDialog(false);
              toast.success("Saved", { description: "Financer / EMI details saved" });
            }}>
              Save
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      )}

      {/* Hold Bills Panel */}
      {showHoldPanel && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          onClick={(e) => { if (e.target === e.currentTarget) setShowHoldPanel(false); }}
        >
          <div className="absolute inset-0 bg-black/40" />
          <div className="relative w-full max-w-sm bg-background border-l border-border shadow-2xl flex flex-col h-full z-10">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 bg-amber-600 shrink-0">
              <div className="flex items-center gap-2">
                <Pause className="h-4 w-4 text-white" />
                <span className="text-white font-semibold text-base">On Hold</span>
                <span className="bg-amber-900 text-amber-200 text-xs font-bold px-2 py-0.5 rounded-full">
                  {heldBills.length} bill{heldBills.length !== 1 ? 's' : ''}
                </span>
              </div>
              <button
                onClick={() => setShowHoldPanel(false)}
                className="text-white/70 hover:text-white text-2xl leading-none"
              >×</button>
            </div>

            {/* Search */}
            <div className="px-3 py-2 border-b border-border shrink-0">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search customer / bill no..."
                  value={holdSearchQuery}
                  onChange={(e) => setHoldSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                  autoFocus
                />
              </div>
            </div>

            {/* Bills list */}
            <div className="flex-1 overflow-y-auto py-2 px-3 space-y-2">
              {filteredHeldBills.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
                  <Pause className="h-12 w-12 opacity-20" />
                  <p className="text-sm">
                    {holdSearchQuery ? 'No bills match your search' : 'No bills on hold'}
                  </p>
                </div>
              ) : (
                filteredHeldBills.map((bill: any) => {
                  const itemCount = getHoldItemCount(bill);
                  const timeStr = new Date(bill.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
                  return (
                    <div key={bill.id} className="border border-border rounded-lg overflow-hidden bg-card">
                      <div className="p-3">
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-mono text-muted-foreground">{bill.sale_number}</span>
                            <span className="bg-amber-100 text-amber-800 text-[10px] font-semibold px-1.5 py-0.5 rounded-full">ON HOLD</span>
                          </div>
                          <span className="text-xs text-muted-foreground">{timeStr}</span>
                        </div>
                        <p className="font-semibold text-sm text-foreground mb-1">{bill.customer_name || 'Walk-in Customer'}</p>
                        <div className="flex items-center justify-between mb-2.5">
                          <span className="text-xs text-muted-foreground">
                            {itemCount} item{itemCount !== 1 ? 's' : ''}
                            {bill.customer_phone && ` · ${bill.customer_phone}`}
                          </span>
                          <span className="text-sm font-bold text-foreground">₹{Math.round(bill.net_amount || 0).toLocaleString('en-IN')}</span>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            className="flex-1 h-8 text-xs bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
                            onClick={() => handleResumeHeldBill(bill)}
                          >
                            <Play className="h-3 w-3" />
                            Resume Bill
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs gap-1 text-destructive border-destructive/30 hover:bg-destructive/10"
                            onClick={() => handleDeleteHeldBill(bill.id)}
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-2.5 border-t border-border bg-muted/40 shrink-0">
              <p className="text-[11px] text-muted-foreground text-center">
                Resume saves current cart to hold first if not empty
              </p>
            </div>
          </div>
        </div>
      )}

      {/*
        Hidden off-screen A4 invoice used solely for WhatsApp PDF capture.
        Positioned far off-canvas (not display:none) so html2canvas can read
        actual layout / loaded images. Mounts only while a snapshot is active.
      */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-100000px',
          top: 0,
          width: posPrintSourceStyle.width,
          maxWidth: posPrintSourceStyle.width,
          background: '#ffffff',
          pointerEvents: 'none',
          zIndex: -1,
        }}
      >
        <div ref={whatsappPdfRef}>
          {whatsappPdfSnapshot && <InvoiceWrapper {...whatsappPdfSnapshot} />}
        </div>
      </div>
    </div>
  );
}

