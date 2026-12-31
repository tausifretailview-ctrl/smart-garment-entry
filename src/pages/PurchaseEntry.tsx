import { posSaveBegin, posSaveMark } from "@/lib/posSaveTiming";
import { BillQuickTabs } from "@/components/BillQuickTabs";
import { findVariantIdByExtraBarcode, type VariantBarcodesDb } from "@/lib/data/variantBarcodes";
import { packUnitOf, type PackUnit } from "@/lib/packUnits";
import { isSupermarket, type BusinessTypeSettings } from "@/lib/businessType";
import {
  NO_BARCODE_SOURCE,
  isAutoBarcodeMode,
  isNoBarcodeVariant,
  readBarcodeMode,
  readSameBarcodeSeries,
} from "@/lib/noBarcodeMode";
import { useIndustrialMode } from "@/hooks/useIndustrialMode";
import { fetchInIdBatches, ID_BATCH_SIZE } from "@/lib/data/fetchInIdBatches";
import { fetchPackPcsBySku, savePackPcsForLines, type PurchasePackPcsDb } from "@/lib/data/purchasePackPcs";
import { readPacketBarcodesEnabled } from "@/utils/packetBarcodes";
import { warnTransferredPriceGaps } from "@/utils/transferredPriceWarning";
import { reportIfFails } from "@/lib/reportIfFails";
import { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, type ChangeEvent, type ReactNode } from "react";
import { isDecimalUOM, getUOMLabel } from "@/constants/uom";
import { useLocation, useNavigate } from "react-router-dom";
import { useOrgNavigation } from "@/hooks/useOrgNavigation";
import { useWindowTabs } from "@/contexts/WindowTabsContext";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getSizeGroupsByIds } from "@/lib/data/sizeGroups";
import { supabase } from "@/integrations/supabase/client";
import { recycleUnsavedPurchaseProducts } from "@/utils/recycleUnsavedPurchaseProducts";
import {
  fetchAutoSupplierInvoiceNumbers,
  fetchLastPurchaseBill,
  fetchPurchaseBillForEdit,
  fetchPurchaseBillIds,
  peekNextSupplierInvoiceNumber,
  purchaseBillIdsQueryKey,
} from "@/lib/data/purchaseBillReads";
import {
  allocateSupplierInvoiceNumber,
  skuSetKey,
  startPurchaseSavePrefetch,
} from "@/lib/data/purchaseSavePrefetch";
import {
  fetchPurchaseBillTotals,
  fetchSameDaySupplierBills,
  findActiveBillWithSupplierInvoice,
  findLikelyDuplicateBill,
  nextFreeSupplierInvoiceNumber,
  type BillWithInvoiceNo,
  type SameDayBill,
} from "@/lib/data/purchaseDuplicateChecks";
import {
  fetchPurchaseVariantById as readPurchaseVariantById,
  fetchPurchaseVariantsByBarcode,
  fetchPurchaseVariantsForProducts,
  fetchProductCatalogForImport,
  searchPurchaseProducts,
  searchPurchaseVariants,
  type PurchaseProductMatch,
  type PurchaseVariantRow,
} from "@/lib/data/purchaseVariantLookups";
import { blankProductDetailsFromRow, importProductNameKey } from "@/utils/purchaseImportProductReuse";
import { syncPurchaseLineBrands, updatePurchaseLines, updatePurchaseLinesEach } from "@/lib/data/purchaseLineWrites";
import { generateNextBarcodes } from "@/lib/data/barcodeSeries";
import { createPieceVariantsInBulk, type PieceVariant } from "@/utils/purchasePieceVariants";
import { insertProductsPreferringPurchaseFlag } from "@/utils/productCreatedInPurchaseColumn";
import { useOrganization } from "@/contexts/OrganizationContext";
import { shopDisplayName } from "@/lib/shopShortName";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings, useProductFieldSettings } from "@/hooks/useSettings";
import { useDcVisibility } from "@/hooks/useDcVisibility";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import { Loader2, ShoppingCart, Plus, Copy, Printer, Check, Search, Save, Trash2, RotateCcw } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobilePageHeader } from "@/components/mobile/MobilePageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { cn, sortSearchResults } from "@/lib/utils";
import { entryPageMainClass, entryPageSectionX, entryPageShellClass } from "@/lib/entryPageLayout";
import {
  clearPurchaseEntrySession,
  getOrCreatePurchaseEntryTabInstanceId,
  hasPurchaseEntryDraftInBrowser,
  shouldAllowPurchaseEntryReRestore,
  markPurchaseEntryNavHandled,
  markPurchaseEntryUnmountNavKey,
  omitNewBillNavigationState,
  PURCHASE_DRAFT_DISCARDED_EVENT,
  dispatchPurchaseDraftSaved,
  readPurchaseEntryDraftMeta,
  readPurchaseEntrySnapshot,
  readPurchaseEntrySnapshotAsync,
  buildPurchaseEditBaselineHeader,
  isPurchaseEditSnapshotUnchanged,
  wasPurchaseEntryNavHandled,
  wasPurchaseEntryRemount,
  writePurchaseEntrySnapshot,
  type PurchaseDraftDiscardedDetail,
  type PurchaseEditBaselineHeader,
  type PurchaseEntrySnapshot,
} from "@/lib/purchaseEntryPersistence";
import { resolveTabCachePath } from "@/lib/tabPageRegistry";
import { isTabCachePaneMounted } from "@/lib/tabCacheMountRegistry";
import { useEntryViewportSync } from "@/hooks/useEntryViewportSync";
import { getPurchaseBillEntryAt } from "@/lib/purchaseBillEntryAt";
import { CameraScanButton } from "@/components/CameraBarcodeScannerDialog";
import type { ImportProgress } from "@/components/ExcelImportDialog";
import {
  purchaseBillFields,
  purchaseBillSampleData,
  parseExcelDate,
  parseLocalizedNumber,
  normalizeImportBarcode,
  roundMoney,
  normalizePurchaseUnitPrice,
  computePurchaseLineSubTotal,
  computePurchaseBillGst,
  computePurchaseBillTotals,
  getPurchaseLineMultiplier,
  isPurchaseFreightOrChargeRow,
  extractChargeAmountFromRow,
} from "@/utils/excelImportUtils";
import {
  productPurchaseDiscountPercent as baseProductPurchaseDiscountPercent,
  savedPurchaseLineDiscountPercent,
} from "@/utils/purchaseProductDiscount";
import { useSupplierBrandDiscounts } from "@/hooks/useSupplierBrandDiscounts";
import { SupplierBrandDiscountChips } from "@/components/purchase/SupplierBrandDiscountChips";
import { validatePurchaseBill, validatePurchaseLineItem } from "@/lib/validations";
import {
  type RepurchaseProductInfo,
  type RepurchaseVariantRow,
} from "@/components/RepurchaseDialog";
import { ProductEntryDialogGate } from "@/components/ProductEntryDialogGate";
import { prefetchProductEntryDialog } from "@/lib/productEntryDialogLoad";
import { scheduleIdleWork } from "@/lib/chunkLoadRetry";
import QuickEditPopover from "@/components/QuickEditPopover";
import { fillBlankVariantColorsFromPurchaseLines } from "@/utils/purchaseVariantColorSync";
import { dcMixConfirmMessage, findDcMixedBarcodes, shouldAskAboutDcMix } from "@/utils/dcBarcodeMix";
import { resolveBarcodeScanPicker } from "@/utils/barcodeMrpPicker";
import {
  barcodeTierLookupKey,
  makePurchaseImportProductKey,
} from "@/utils/purchaseImportBarcodeTier";
import {
  describeImportDbError,
  formatImportFailureSummary,
  resolvePurchaseImportGst,
  type ImportRowFailure,
} from "@/utils/purchaseImportErrors";
import { cleanProductName } from "@/utils/productNameMerge";
import { productNameMatchKey } from "@/utils/productNameDedupe";
import { isPhotoImportEnabled, newProductExtrasFromImportRow } from "@/utils/purchasePhotoImport";
import type { PhotoBillHeader } from "@/components/purchase/PhotoPurchaseImportDialog";
import { useDraftSave } from "@/hooks/useDraftSave";
import { useDashboardInvalidation } from "@/hooks/useDashboardInvalidation";
import { invalidateProductDashboardQueries, invalidateStatusBarSummary } from "@/utils/invalidateDashboardQueries";
import { PurchaseExcelSheet } from "@/components/purchase/PurchaseExcelSheet";
import { BillColumnOrderReset } from "@/components/BillColumnOrderReset";
import { isBillColumnDragOn } from "@/lib/billColumnOrder";
import { useBillColumnOrder } from "@/hooks/useBillColumnOrder";
import { PURCHASE_MOVABLE_COLS, type PurchaseMovableCol } from "@/utils/purchaseLinesTable";
import {
  SHEET_VIEW_STORAGE_KEY,
  applySheetProductResults,
  isPurchaseSheetEnabled,
  isSheetNewLine,
  sheetLineProblems,
  sheetLinesToMasterRows,
} from "@/lib/purchaseSheet";
import { saveProductMasterRows, type ProductMasterDb } from "@/lib/data/productMasterRows";
import { adjustQtyByStep, minQtyForUom } from "@/utils/qtyInput";
import {
  incrementSupplierInvoiceNumber,
  isPureNumericSupplierInvoice,
  nextGlobalNumericSupplierInvoice,
  resolveNextSupplierInvoiceNumber,
} from "@/utils/purchaseSupplierInvoiceNumber";
import {
  buildPurchaseSaveFingerprint,
  shouldReuseCommittedPurchaseCreate,
} from "@/utils/purchaseSaveIdempotency";
import { checkBarcodeExists } from "@/utils/barcodeValidation";
import {
  ensureFreshGeneratedBarcode,
  insertGeneratedProductVariant,
  isBarcodeCollisionError,
} from "@/utils/barcodeCollisionGuard";
import { normalizeProductSearchTerm } from "@/utils/productDashboardBarcodeSearch";
import { restrictProductsToExactNameMatches } from "@/utils/productSearch";
import {
  filterVariantsToTier,
  groupPurchaseSearchByProductMaster,
  mergePurchaseSearchByName,
  purchaseGroupTierFilter,
  type PurchaseTierFilter,
} from "@/utils/purchaseProductSearchGroup";
import { mergeRepeatedGridSizes } from "@/utils/purchaseSizeGridMerge";
import { planExistingSkuBarcodeFill } from "@/utils/purchaseVariantBarcode";
import {
  alignPurchaseBillLinesToStockedBarcodes,
  syncPurchaseItemBarcodesForSku,
  writeBarcodeOntoEmptySku,
} from "@/utils/alignPurchaseLineBarcode";
import { getUniversalCodeScanWarning } from "@/utils/imeiValidation";
import { validateIMEI } from "@/hooks/useMobileERP";
import { missingGroupSizePlaceholders, productIdForNewGroupSize, type GroupSizePlaceholder } from "@/utils/sizeGroupGridSizes";
import { getRequiresImeiFormDefault, productRequiresImei, purchaseLineNeedsImeiPerUnit, rememberRequiresImeiFormChoice } from "@/utils/productRequiresImei";
import {
  resolvePurchaseLineItemsForPriceTiers,
  syncLastPurchaseFromBillLines,
  syncVariantPriceFromPurchase,
} from "@/utils/syncVariantPriceFromPurchase";
import {
  resolveVariantForIncomingPriceTier,
  shouldReuseExistingBarcodeOnPurchaseSelect,
} from "@/utils/purchaseVariantPriceTierFork";
import {
  recycleUnusedGeneratedSku,
  reuseOrRecycleGeneratedSkusOnProduct,
} from "@/utils/recycleUnusedGeneratedBarcode";
import { createPurchaseDraftSkuGuard } from "@/utils/purchaseDraftSkuGuard";
import { restoreRecycledPurchaseDraftSkus } from "@/utils/restoreRecycledPurchaseDraftSkus";
import {
  buildBarcodeDuplicateWarnings,
  shouldFlagPurchaseBarcodeDuplicate,
  type BarcodeDuplicateMatch,
} from "@/utils/purchaseBarcodeDuplicateWarnings";
import {
  matchExistingVariantForSizeRow,
  pickBarcodeVariantForTypedProduct,
  purchaseLinePricesFromUseExisting,
  type PurchaseLinePriceSnapshot,
  type UseExistingProductPayload,
  type UseExistingProductSizesPayload,
  typedExternalBarcode,
  embeddedProductRecord,
  existingProductSizesLoadMessage,
} from "@/utils/purchaseUseExistingProduct";
import { findPurchaseScanMergeIndex, findPurchaseScanSameUnitIndex } from "@/utils/purchaseScanMerge";
import { getNetSoldQtyByVariantIds } from "@/utils/variantNetSoldQty";
import {
  persistedPurchaseItemIdsForEdit,
  persistedPurchaseItemIdsForProduct,
  purchaseItemDbPatchFromLineEdit,
  purchaseItemBrandSyncRows,
  purchaseLineMatchesProductEdit,
  resolvePurchaseLineBrand,
  type PurchaseProductEditMatch,
} from "@/utils/purchaseLineProductEdit";
import { IMEIScanDialog } from "@/components/IMEIScanDialog";
import { RollEntryDialog } from "@/components/RollEntryDialog";
import { compareSizes } from "@/utils/sizeSort";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { logError, extractErrorInfo } from "@/lib/errorLogger";
import {
  gatePurchaseBarcodePrint,
  hasUnsavedPurchaseLinesForBarcodePrint,
  purchaseBarcodePrintBlockedMessage,
} from "@/utils/purchaseBarcodePrintGuard";
import {
  findRemovedSavedPurchaseLines,
  removeSavedPurchaseLineMessage,
  removedSavedPurchaseLinesMessage,
} from "@/utils/purchaseEditRemovedLines";
import { formatPurchaseBillSaveFailedCopy } from "@/utils/purchaseSaveFailedCopy";
import { fetchProductsByIds, fetchPurchaseItemsByBillId } from "@/utils/fetchAllRows";
import { isPurchaseBillLoadIncomplete } from "@/utils/purchaseBillLoadIncomplete";
import { barcodePrintingPathWithBill } from "@/utils/barcodePurchaseBillItems";
import { buildPurchaseBarcodeLabels, purchaseLabelCount } from "@/utils/purchaseBarcodeLabels";
import { PurchaseSavedPrintDialog } from "@/components/purchase/PurchaseSavedPrintDialog";
import { PurchaseTotalsFooter } from "@/components/purchase/PurchaseTotalsFooter";
import {
  PurchaseMobileItemsCard,
  PurchaseMobileSaveBar,
  PurchaseMobileSupplierCard,
  PurchaseMobileTotalsCard,
} from "@/components/purchase/PurchaseMobileParts";
import { PurchaseDraftLoadingOverlay } from "@/components/purchase/PurchaseDraftLoadingOverlay";
import {
  PurchaseInlineSearchMenu,
  PurchaseMobileSearchResults,
  PurchaseToolbarSearchDropdown,
} from "@/components/purchase/PurchaseSearchResults";
import { formatProductDescription } from "@/utils/purchaseProductDescription";
import { PurchaseEntryHeader } from "@/components/purchase/PurchaseEntryHeader";
import {
  PurchaseBarcodeConflictStrip,
  PurchaseLargeBillNotice,
  PurchaseLockedOverlay,
  PurchaseToolbarButtons,
  PurchaseTotalQtyBadge,
} from "@/components/purchase/PurchaseToolbarActions";
import { PurchaseBillDetailsFields } from "@/components/purchase/PurchaseBillDetailsFields";
import {
  PurchaseInlineSearchRow,
  PurchaseLineRow,
  PurchaseLinesTableHeader,
  PurchaseLinesTotalRow,
  type PurchaseLineEditableField,
  type PurchaseLineTextField,
} from "@/components/purchase/PurchaseLineRow";
import {
  linesHaveBatchInfo,
  readExpirySettings,
  setPurchaseLineBatches,
  type BatchExpiryDb,
} from "@/lib/data/batchExpiry";
import { PurchaseDcWarning, PurchaseSerialHint } from "@/components/purchase/PurchaseSerialHint";
import { previewNextPurchaseBillNo } from "@/utils/purchaseBillNoPreview";
import {
  PurchaseBarcodeConflictDialog,
  PurchaseDuplicateBillDialog,
  PurchaseLockedBanner,
  PurchaseUnlockDialog,
} from "@/components/purchase/PurchaseBillGuards";
import { stashPurchaseBarcodePrintPayload } from "@/utils/barcodePurchaseBillContext";
import { DuplicatePurchaseBillDialog, type ExistingDuplicateBill } from "@/components/DuplicatePurchaseBillDialog";
import { deleteJournalEntryByReference, recordPurchaseJournalEntry } from "@/utils/accounting/journalService";
import { isAccountingEngineEnabled } from "@/utils/accounting/isAccountingEngineEnabled";
import { formatMobileErpSizeCell } from "@/utils/retailErpWhatsAppProductLabel";
import { pricesForTypedMrp } from "@/utils/sizeGridNewSizePrices";
import {
  expandRowsIntoPieces,
  isPerPieceBarcodeEnabled,
  isPerPieceMeasuredUom,
  PER_PIECE_BARCODE_MAX_PIECES,
} from "@/utils/purchasePerPieceBarcode";
import {
  brandedProductIds,
  isSizeGridBrandBarcodeEnabled,
  isUniversalBrandBarcode,
} from "@/utils/sizeGridBrandBarcode";
import { readWholesalePurchaseOptions } from "@/utils/wholesalePurchaseOptions";
import { buildStockByColorSize } from "@/utils/stockByColorSize";
import {
  NewSizeBarcodeScanDialog,
  type NewSizeBarcodeRow,
} from "@/components/purchase/NewSizeBarcodeScanDialog";
import { usePurchaseGodown } from "@/hooks/usePurchaseGodown";
import { DocGodownField } from "@/components/godowns/DocGodownBar";
import {
  deletedPurchaseLinesMessage,
  findDeletedLineRefs,
  summariseDeletedLines,
  type DeletedLineSummary,
  findDeletedPurchaseLines,
  retargetDeletedPurchaseLines,
  type DeletedRefsClient,
  type LiveNameCatalogClient,
} from "@/utils/purchaseDeletedLineProducts";
import { bestEffortWrite, rollbackStep } from "@/lib/rollbackStep";
import {
  PURCHASE_PARTS_MIN_LINES,
  PurchasePartlySavedError,
  canSavePurchaseInParts,
  decidePartlySaved,
  purchaseBillIdentity,
  readPartlySavedPurchase,
  savePurchaseBillInParts,
  writePartlySavedPurchase,
  type PartlySavedPurchase,
  type PurchaseBillRow,
} from "@/lib/data/purchaseSaveInParts";
import {
  groupProductByBarcode,
  isShortNumericProductCode,
  type GroupBarcodeProduct,
  type OrgGroupBarcodesDb,
} from "@/lib/data/orgGroupBarcodes";
import { PurchaseGroupBarcodeOffer } from "@/components/purchase/PurchaseGroupBarcodeOffer";

const PURCHASE_LINE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Persist UI row order on purchase_items.line_number (1-based). No-op if column/RPC not migrated yet. */
async function syncPurchaseBillLineNumbers(
  billId: string,
  orderedItems: Array<{ temp_id: string }>,
  originalItemsMap?: Map<string, { temp_id: string }>,
) {
  const desired = orderedItems
    .map((item, index) => ({ id: item.temp_id, line_number: index + 1 }))
    .filter(({ id }) => PURCHASE_LINE_UUID_RE.test(id));
  if (desired.length === 0) return;

  const originalLineNumberById = new Map<string, number>();
  if (originalItemsMap) {
    let idx = 0;
    for (const [id] of originalItemsMap) {
      if (PURCHASE_LINE_UUID_RE.test(id)) {
        originalLineNumberById.set(id, ++idx);
      }
    }
  }

  const changed = originalItemsMap
    ? desired.filter(({ id, line_number }) => {
        if (!originalItemsMap.has(id)) return false;
        return originalLineNumberById.get(id) !== line_number;
      })
    : desired;

  if (originalItemsMap && changed.length === 0) return;

  const { error } = await supabase.rpc("update_purchase_line_numbers", {
    p_bill_id: billId,
    p_ids: changed.map((r) => r.id),
    p_line_numbers: changed.map((r) => r.line_number),
  });

  if (error) {
    const msg = String(error.message || "");
    if (
      /line_number/i.test(msg) ||
      error.code === "42883" ||
      error.code === "PGRST202"
    ) {
      return;
    }
    throw error;
  }
}

type InsertedPurchaseItemRow = { id: string; sku_id: string | null; line_number: number | null };

async function insertPurchaseItemsRows(
  rows: Record<string, unknown>[],
): Promise<InsertedPurchaseItemRow[]> {
  if (rows.length === 0) return [];
  const { data, error } = await supabase
    .from("purchase_items")
    .insert(rows as any)
    .select("id, sku_id, line_number");
  if (!error) return (data || []) as InsertedPurchaseItemRow[];
  if (/line_number/i.test(String(error.message || ""))) {
    const stripped = rows.map(({ line_number: _ln, ...rest }) => rest);
    const { data: retryData, error: retryError } = await supabase
      .from("purchase_items")
      .insert(stripped as any)
      .select("id, sku_id, line_number");
    if (retryError) throw retryError;
    return (retryData || []) as InsertedPurchaseItemRow[];
  }
  throw error;
}

interface ProductVariant {
  id: string;
  product_id: string;
  size: string;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  barcode: string;
  /** 'external' = manufacturer/scanned code (never re-generate), 'generated' = our series */
  barcode_source?: string;
  product_name: string;
  brand: string;
  category: string;
  color: string;
  style: string;
  gst_per: number;
  hsn_code: string;
  size_range?: string | null;
  size_group_id?: string | null;
  size_group_name?: string | null;
  size_group_names?: string[];
  colors?: string[];
  uom?: string;
  requires_imei?: boolean;
  /** Product Master "Purchase Discount" (percent or flat ₹), copied to the line's DISC %. */
  purchase_discount_type?: string | null;
  purchase_discount_value?: number | null;
  groupedVariantCount?: number;
  groupedProductIds?: string[];
  groupedMrpTierCount?: number;
  /** Set when the product has the same size at several rates: this row's Buy / Sale. */
  rateTier?: { pur: number; sale: number };
  groupedRateTierCount?: number;
  created_at?: string | null;
  last_purchase_date?: string | null;
  salePricesDiffer?: boolean;
}

interface LineItem {
  temp_id: string;
  product_id: string;
  sku_id: string; // variant id for stock tracking
  product_name: string;
  size: string;
  qty: number;
  pur_price: number;
  sale_price: number;
  mrp?: number;
  gst_per: number;
  hsn_code: string;
  barcode: string;
  discount_percent: number; // discount percentage
  line_total: number; // total after discount
  brand?: string;
  category?: string;
  color?: string;
  style?: string;
  uom?: string;
  /** From products.requires_imei — default true when missing. */
  requires_imei?: boolean;
  /** User chose "Use existing product" — keep sku_id even when line price tier differs. */
  linkExistingSku?: boolean;
  /** Batch & expiry (SQL 74); written after the bill saves (set_purchase_line_batches). */
  batch_no?: string;
  expiry_date?: string;
  /** Excel-style sheet: typed as a new item, made in Product Master when the bill is saved. */
  sheet_new?: boolean;
  /** Packet barcodes (Settings → Purchase, SQL 217): "Pcs/Pkt" box; written to the item after save. */
  pack_pcs?: string;
  /** The item's pieces per packet when the line came on the bill (only a change is written). */
  pack_pcs_loaded?: string;
  /** Lines added together from one size window share it; Size wise view shows each entry on its own Sr no. Not saved. */
  entry_key?: string;
}

function normalizeItemCompareString(val: string | null | undefined): string | null {
  if (val == null || String(val).trim() === "") return null;
  return String(val);
}

function itemNumbersEqual(a: unknown, b: unknown): boolean {
  return Number(a) === Number(b);
}

/** Recompute stored line_total from qty/price/discount/size via UOM-aware subtotal. */
function recalcLineTotal(item: LineItem): LineItem {
  const subTotal = computePurchaseLineSubTotal(item);
  const discountAmount = roundMoney(subTotal * (item.discount_percent / 100));
  return { ...item, line_total: roundMoney(subTotal - discountAmount) };
}

function hasItemChanged(orig: LineItem, item: LineItem): boolean {
  if (orig.product_name !== item.product_name) return true;
  if (orig.sku_id !== item.sku_id) return true;
  if (orig.size !== item.size) return true;
  if (!itemNumbersEqual(orig.qty, item.qty)) return true;
  if (!itemNumbersEqual(orig.pur_price, item.pur_price)) return true;
  if (!itemNumbersEqual(orig.sale_price, item.sale_price)) return true;
  if (!itemNumbersEqual(orig.mrp || 0, item.mrp || 0)) return true;
  if (Math.round(Number(orig.gst_per) || 0) !== Math.round(Number(item.gst_per) || 0)) return true;
  if (!itemNumbersEqual(orig.line_total, item.line_total)) return true;
  if (normalizeItemCompareString(orig.hsn_code) !== normalizeItemCompareString(item.hsn_code)) return true;
  if (normalizeItemCompareString(orig.brand) !== normalizeItemCompareString(item.brand)) return true;
  if (normalizeItemCompareString(orig.category) !== normalizeItemCompareString(item.category)) return true;
  if (normalizeItemCompareString(orig.color) !== normalizeItemCompareString(item.color)) return true;
  if (normalizeItemCompareString(orig.style) !== normalizeItemCompareString(item.style)) return true;
  return false;
}

interface SizeQuantity {
  size: string;
  qty: number;
  variant_id: string;
  barcode: string;
}

interface SizeGridVariant {
  id: string;
  size: string;
  sale_price?: number;
  pur_price?: number;
  mrp?: number;
  barcode?: string;
  barcode_source?: string;
  color?: string;
  stock_qty?: number;
  /** From products.requires_imei — carried through so grid lines aren't treated as serialised. */
  requires_imei?: boolean;
  /** Size not saved for this product yet (from its size group): created on confirm. */
  isCustomSize?: boolean;
  /** When the size row was made / last bought: the newest of a repeated size wins. */
  created_at?: string | null;
  last_purchase_date?: string | null;
  /** Product this size belongs to (a row can hold several products of one article). */
  product_id?: string;
  /** Size group of the size: the grid shows a row per group when it holds several. */
  size_group_id?: string | null;
}


type ExcelImportLoadingState = {
  current: number;
  total: number;
  label: string;
};

const BARCODE_VALIDATION_CHUNK = 500;
/** PostgREST `.in()` via GET — keep small to avoid URL length limits (barcodes + UUIDs). */
const BARCODE_IN_QUERY_SIZE = 80;

/** Batched lookup mirroring check_barcode_duplicate RPC (batch_stock sum, created_at order). */
async function fetchBarcodeDuplicateLookup(
  organizationId: string,
  barcodes: string[],
  onProgress?: (currentChunk: number, totalChunks: number, validatedCount: number, totalBarcodes: number) => void,
): Promise<Map<string, BarcodeDuplicateMatch[]>> {
  const uniqueBarcodes = [...new Set(barcodes.filter(Boolean))];
  const lookup = new Map<string, BarcodeDuplicateMatch[]>();
  if (uniqueBarcodes.length === 0) return lookup;

  const totalChunks = Math.ceil(uniqueBarcodes.length / BARCODE_VALIDATION_CHUNK);

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const chunk = uniqueBarcodes.slice(
      chunkIndex * BARCODE_VALIDATION_CHUNK,
      (chunkIndex + 1) * BARCODE_VALIDATION_CHUNK,
    );
    const validatedSoFar = chunkIndex * BARCODE_VALIDATION_CHUNK;
    onProgress?.(chunkIndex + 1, totalChunks, validatedSoFar, uniqueBarcodes.length);

    const variantRows: Array<{
      id: string;
      barcode: string | null;
      size: string | null;
      color: string | null;
      created_at: string | null;
      products: { product_name?: string } | { product_name?: string }[] | null;
    }> = [];

    for (let si = 0; si < chunk.length; si += BARCODE_IN_QUERY_SIZE) {
      const barcodeSubChunk = chunk.slice(si, si + BARCODE_IN_QUERY_SIZE);
      const { data: variants, error } = await supabase
        .from("product_variants")
        .select("id, barcode, size, color, created_at, products!inner(product_name)")
        .eq("organization_id", organizationId)
        .is("deleted_at", null)
        // Products in the Recycle Bin keep live variants; their barcodes are free to reuse.
        .is("products.deleted_at", null)
        .in("barcode", barcodeSubChunk);

      if (error) throw error;
      if (variants?.length) variantRows.push(...variants);
    }

    const stockByVariant = new Map<string, number>();
    const variantIds = variantRows.map((v) => v.id);

    if (variantIds.length > 0) {
      for (let si = 0; si < variantIds.length; si += BARCODE_IN_QUERY_SIZE) {
        const idChunk = variantIds.slice(si, si + BARCODE_IN_QUERY_SIZE);
        const stockRows = await fetchInIdBatches<{ variant_id: string; quantity: number | null }>(idChunk, (ids) =>
          supabase.from("batch_stock").select("variant_id, quantity").in("variant_id", ids).order("id"),
        );
        for (const row of stockRows) {
          const vid = row.variant_id as string;
          stockByVariant.set(vid, (stockByVariant.get(vid) ?? 0) + Number(row.quantity ?? 0));
        }
      }
    }

    const grouped = new Map<string, Array<BarcodeDuplicateMatch & { created_at: string }>>();

    for (const v of variantRows) {
      const barcode = v.barcode as string | null;
      if (!barcode) continue;
      const product = v.products;
      const productName = Array.isArray(product)
        ? product[0]?.product_name ?? ""
        : product?.product_name ?? "";
      const row = {
        variant_id: v.id,
        product_name: productName,
        size: v.size ?? "",
        color: (v.color as string | null) ?? null,
        stock_qty: stockByVariant.get(v.id) ?? 0,
        barcode,
        created_at: (v.created_at as string) ?? "",
      };
      if (!grouped.has(barcode)) grouped.set(barcode, []);
      grouped.get(barcode)!.push(row);
    }

    for (const [barcode, rows] of grouped) {
      rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
      lookup.set(
        barcode,
        rows.map(({ created_at: _createdAt, ...rest }) => rest),
      );
    }

    const validatedCount = Math.min((chunkIndex + 1) * BARCODE_VALIDATION_CHUNK, uniqueBarcodes.length);
    onProgress?.(chunkIndex + 1, totalChunks, validatedCount, uniqueBarcodes.length);
  }

  return lookup;
}

function ExcelImportLoadingOverlay({
  progress,
  title = "Importing Excel items...",
  progressLabel = "Items loaded",
  hint = "Please wait — do not save the bill until import completes.",
}: {
  progress: ExcelImportLoadingState;
  title?: string;
  progressLabel?: string;
  hint?: string;
}) {
  const pct =
    progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-[70] bg-background/85 backdrop-blur-sm flex items-center justify-center">
      <div className="bg-card border rounded-xl shadow-xl p-6 w-[min(92vw,22rem)] space-y-4">
        <div className="flex items-center gap-3">
          <Loader2 className="h-5 w-5 animate-spin text-primary shrink-0" />
          <div>
            <p className="font-semibold text-sm">{title}</p>
            <p className="text-xs text-muted-foreground">{progress.label}</p>
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{progressLabel}</span>
            <span className="font-mono tabular-nums">
              {progress.current.toLocaleString("en-IN")} / {progress.total.toLocaleString("en-IN")}
            </span>
          </div>
          <div className="w-full bg-muted rounded-full h-2.5 overflow-hidden">
            <div
              className="bg-primary h-2.5 rounded-full transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-[11px] text-muted-foreground pt-1">{hint}</p>
        </div>
      </div>
    </div>
  );
}

const normalizeSizeGridVariants = (variants: SizeGridVariant[]): SizeGridVariant[] =>
  mergeRepeatedGridSizes(variants);

type PurchaseFinalizedMarker = {
  billId: string;
  softwareBillNo: string;
  savedAt: number;
};

const PURCHASE_FINALIZED_STORAGE_KEY = (orgId: string, userId: string) =>
  `ezzy:purchase-finalized:${orgId}:${userId}`;

function writePurchaseFinalizedMarker(
  orgId: string,
  userId: string,
  billId: string,
  softwareBillNo: string,
): void {
  try {
    sessionStorage.setItem(
      PURCHASE_FINALIZED_STORAGE_KEY(orgId, userId),
      JSON.stringify({ billId, softwareBillNo, savedAt: Date.now() } satisfies PurchaseFinalizedMarker),
    );
  } catch {
    /* quota / private mode */
  }
}

function readPurchaseFinalizedMarker(
  orgId: string,
  userId: string,
): PurchaseFinalizedMarker | null {
  try {
    const raw = sessionStorage.getItem(PURCHASE_FINALIZED_STORAGE_KEY(orgId, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PurchaseFinalizedMarker;
    if (!parsed?.billId || !parsed?.softwareBillNo) return null;
    if (Date.now() - parsed.savedAt > 7 * 24 * 60 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearPurchaseFinalizedMarker(orgId: string, userId: string): void {
  try {
    sessionStorage.removeItem(PURCHASE_FINALIZED_STORAGE_KEY(orgId, userId));
  } catch {
    /* ignore */
  }
}

const ExcelImportDialog = lazy(() =>
  import("@/components/ExcelImportDialog").then((m) => ({ default: m.ExcelImportDialog })),
);
const PhotoPurchaseImportDialog = lazy(() =>
  import("@/components/purchase/PhotoPurchaseImportDialog").then((m) => ({ default: m.PhotoPurchaseImportDialog })),
);
const SizeGridDialog = lazy(() =>
  import("@/components/SizeGridDialog").then((m) => ({ default: m.SizeGridDialog })),
);
const PurchaseColourSizeMatrixDialog = lazy(() =>
  import("@/components/purchase/PurchaseColourSizeMatrixDialog").then((m) => ({
    default: m.PurchaseColourSizeMatrixDialog,
  })),
);
const PurchaseSizeWiseView = lazy(() =>
  import("@/components/purchase/PurchaseSizeWiseView").then((m) => ({ default: m.PurchaseSizeWiseView })),
);
const RepurchaseDialog = lazy(() =>
  import("@/components/RepurchaseDialog").then((m) => ({ default: m.RepurchaseDialog })),
);
const MrpTierSelectionDialog = lazy(() =>
  import("@/components/MrpTierSelectionDialog").then((m) => ({ default: m.MrpTierSelectionDialog })),
);
const AddSupplierDialog = lazy(() =>
  import("@/components/AddSupplierDialog").then((m) => ({ default: m.AddSupplierDialog })),
);
const ProductEditPanel = lazy(() => import("@/components/ProductEditPanel"));

function LazyOpen({ open, children }: { open: boolean; children: ReactNode }) {
  if (!open) return null;
  return <Suspense fallback={null}>{children}</Suspense>;
}

const PurchaseEntry = () => {
  const { toast } = useToast();
  const { orgNavigate: navigate } = useOrgNavigation();
  // × in the header: close this window and go to another open bill window (Sale Bill /
  // Sale Return), else the Purchase Bills list. The typed bill stays in its draft.
  const { activeWindow: purchaseActiveWindow, closeWindow: closePurchaseTabWindow } = useWindowTabs();
  const closePurchaseWindow = () => closePurchaseTabWindow(purchaseActiveWindow || "purchase-entry", "purchase-bills");
  const routerNavigate = useNavigate();
  const location = useLocation();
  const { currentOrganization, organizationRole } = useOrganization();
  const { user } = useAuth();
  const initialBrowserSnapshotRef = useRef<PurchaseEntrySnapshot | null | undefined>(undefined);
  if (initialBrowserSnapshotRef.current === undefined) {
    const navState = (location.state ?? {}) as { newBill?: boolean; editBillId?: string };
    if (navState.newBill || navState.editBillId) {
      initialBrowserSnapshotRef.current = null;
    } else if (currentOrganization?.id && user?.id) {
      initialBrowserSnapshotRef.current = readPurchaseEntrySnapshot(currentOrganization.id, user.id);
    }
  }
  const initialBrowserSnapshot = initialBrowserSnapshotRef.current;
  const { invalidatePurchases } = useDashboardInvalidation();
  const queryClient = useQueryClient();
  const { isColumnVisible } = useUserPermissions();
  const { hasSpecialPermission } = useUserPermissions();
  const [duplicateWarning, setDuplicateWarning] = useState<{ bill: ExistingDuplicateBill; reason: string } | null>(null);
  const overrideDuplicateRef = useRef(false);
  const showPurCol = {
    size: isColumnVisible('purchase_bill', 'size'),
    gst: isColumnVisible('purchase_bill', 'gst'),
    disc_percent: isColumnVisible('purchase_bill', 'disc_percent'),
    mrp: isColumnVisible('purchase_bill', 'mrp'),
    hsn: isColumnVisible('purchase_bill', 'hsn'),
    margin: isColumnVisible('purchase_bill', 'margin'),
  };
  const [loading, setLoading] = useState(false);
  const savingRef = useRef(false);
  const saveLockTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const SAVE_LOCK_MAX_MS = 300_000;
  /**
   * Set the moment bill + items are committed (before journal / print / finalize).
   * Prevents a second Save click from creating another bill when the first click
   * succeeded but felt "stuck" (silent success / slow post-steps / partial error).
   */
  const lastCommittedCreateRef = useRef<{
    billId: string;
    softwareBillNo: string;
    supplierInvoiceNo: string;
    fingerprint: string;
    savedAt: number;
  } | null>(null);
  /**
   * A large bill left partly saved (SQL 108: big bills go to the database in parts). The next Save
   * of the same bill adds the rest instead of making a second bill. Also kept in localStorage, so
   * a restored draft can finish it after the page was closed.
   */
  const partlySavedPurchaseRef = useRef<PartlySavedPurchase | null>(null);
  /** Lines saved so far while a large bill is being saved in parts (shown on the Save button). */
  const [saveProgress, setSaveProgress] = useState<{ saved: number; total: number } | null>(null);
  /** Client temp_ids already inserted during an edit save — blocks re-insert on retry. */
  const editSaveInsertedTempIdsRef = useRef<Set<string>>(new Set());
  /** Saved lines whose Remove the user already confirmed — Save does not ask again for these. */
  const confirmedSavedLineRemovalsRef = useRef<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  /** Common barcode series (SQL 186): typed barcode not in this shop but in another group shop. */
  const [groupBarcodeOffer, setGroupBarcodeOffer] = useState<GroupBarcodeProduct | null>(null);
  const [groupBarcodeLoading, setGroupBarcodeLoading] = useState(false);
  const searchQueryLatestRef = useRef("");
  searchQueryLatestRef.current = searchQuery;
  /** Show the "Load & add" offer when another group shop has this barcode and this shop does not. */
  const checkGroupBarcodeOffer = async (barcode: string) => {
    const orgId = currentOrganization?.id;
    if (!orgId || !barcode) return;
    const offer = await groupProductByBarcode(
      supabase as unknown as OrgGroupBarcodesDb,
      orgId,
      barcode,
      false,
    ).catch(() => null);
    if (
      offer?.status === "found" &&
      normalizeProductSearchTerm(searchQueryLatestRef.current) === barcode
    ) {
      setGroupBarcodeOffer(offer);
    }
  };
  const [searchResults, setSearchResults] = useState<ProductVariant[]>([]);
  const [showSearch, setShowSearch] = useState(false);
  const [showSizeGrid, setShowSizeGrid] = useState(false);
  /** Size group of the product open in the size grid, shown in its title. */
  const [sizeGridGroupName, setSizeGridGroupName] = useState("");
  /** Size group names by id for the open size grid (rows per group when there are several). */
  const [sizeGridGroupNames, setSizeGridGroupNames] = useState<Record<string, string>>({});
  /** Products of the open size grid by id: each size's line goes on its own product. */
  const sizeGridProductsRef = useRef<Map<string, any>>(new Map());
  const [sizeGridLoading, setSizeGridLoading] = useState(false);
  const [repurchaseMode, setRepurchaseMode] = useState(false);
  const [showRepurchaseDialog, setShowRepurchaseDialog] = useState(false);
  const [repurchaseProduct, setRepurchaseProduct] = useState<RepurchaseProductInfo | null>(null);
  const [repurchaseRows, setRepurchaseRows] = useState<RepurchaseVariantRow[]>([]);
  const [repurchaseConfirming, setRepurchaseConfirming] = useState(false);
  const [sizeGridVariants, setSizeGridVariants] = useState<SizeGridVariant[]>([]);
  /** Live stock by colour + size of the product in the size window (wholesale qty window). */
  const [sizeGridStock, setSizeGridStock] = useState<Record<string, number> | undefined>(undefined);
  const [sizeQty, setSizeQty] = useState<{ [size: string]: number }>({});
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [lineItems, setLineItems] = useState<LineItem[]>(
    () => (initialBrowserSnapshot?.lineItems as LineItem[] | undefined) ?? [],
  );
  const lineItemsCountRef = useRef(lineItems.length);
  lineItemsCountRef.current = lineItems.length;
  // Wholesale "Size wise" view of the bill lines (Settings → Purchase), remembered on this computer.
  const [lineViewPref, setLineViewPref] = useState<"barcode" | "size">(() => {
    try {
      return localStorage.getItem("ezzy:purchase-line-view") === "size" ? "size" : "barcode";
    } catch {
      return "barcode";
    }
  });
  const chooseLineView = (v: "barcode" | "size") => {
    setLineViewPref(v);
    try {
      localStorage.setItem("ezzy:purchase-line-view", v);
    } catch {
      /* private mode */
    }
  };
  const [entryMode, setEntryMode] = useState<"grid" | "inline">(
    initialBrowserSnapshot?.entryMode === "inline" ? "inline" : "grid",
  );
  const [billDate, setBillDate] = useState<Date>(() =>
    initialBrowserSnapshot?.billDate ? new Date(initialBrowserSnapshot.billDate) : new Date(),
  );
  /** When this bill was first saved in EzzyERP (read-only after save). */
  const [billEntryAt, setBillEntryAt] = useState<string | null>(null);
  const [grossAmount, setGrossAmount] = useState(0);
  const [gstAmount, setGstAmount] = useState(0);
  const [netAmount, setNetAmount] = useState(0);
  const [discountAmount, setDiscountAmount] = useState(
    () => Number(initialBrowserSnapshot?.discountAmount) || 0,
  );
  const [otherCharges, setOtherCharges] = useState(
    () => Number(initialBrowserSnapshot?.otherCharges) || 0,
  );
  const [roundOff, setRoundOff] = useState(() => Number(initialBrowserSnapshot?.roundOff) || 0);
  const [showPrintDialog, setShowPrintDialog] = useState(false);
  const [savedPurchaseItems, setSavedPurchaseItems] = useState<LineItem[]>([]);
  const firstSizeInputRef = useRef<HTMLInputElement>(null);
  const lastQtyInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchDropdownRef = useRef<HTMLDivElement>(null);
  const inlineSearchInputRef = useRef<HTMLInputElement>(null);
  const isNavigatingForProductRef = useRef(false); // Track navigation to product entry
  const [selectedSearchIndex, setSelectedSearchIndex] = useState(0);
  const [editingBillId, setEditingBillId] = useState<string | null>(
    initialBrowserSnapshot?.editingBillId ?? null,
  );
  const [isEditMode, setIsEditMode] = useState(Boolean(initialBrowserSnapshot?.isEditMode));
  const [originalLineItems, setOriginalLineItems] = useState<LineItem[]>(
    () => (initialBrowserSnapshot?.originalLineItems as LineItem[] | undefined) ?? [],
  ); // Store original items for comparison
  /** Saved bill's header as loaded — lets us tell "opened to view" from real unsaved edits. */
  const editBaselineHeaderRef = useRef<PurchaseEditBaselineHeader | null>(
    initialBrowserSnapshot?.originalHeader ?? null,
  );
  const isInitializingEditRef = useRef(false);
  const loadedEditBillIdRef = useRef<string | null>(null);
  /** The opened bill was saved as DC (no GST / DC barcode message when it is edited and stays DC). */
  const loadedBillWasDcRef = useRef(false);
  const workRestoredRef = useRef(Boolean(initialBrowserSnapshot?.lineItems?.length));
  const draftDiscardedExternallyRef = useRef(false);
  /** Blocks debounced draft writes after a successful bill save (pending timeout race). */
  const purchaseSaveFinalizedRef = useRef(false);
  /** Last bill committed this session — used when a stale import draft is resumed. */
  const lastFinalizedPurchaseBillRef = useRef<{ billId: string; softwareBillNo: string } | null>(null);
  /**
   * Supplier bill date of the bill just saved. The form resets to today before
   * Print Barcodes runs; labels must keep this invoice month/year.
   */
  const savedPurchaseInvoiceDateRef = useRef<string>("");
  const autoSaveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabInstanceIdRef = useRef(getOrCreatePurchaseEntryTabInstanceId());
  const latestSnapshotRef = useRef<Record<string, unknown> | null>(
    initialBrowserSnapshot?.lineItems?.length ? (initialBrowserSnapshot as Record<string, unknown>) : null,
  );
  /** Always-current ref so the newBill effect can call confirmDiscard without adding it to deps. */
  const confirmDiscardRef = useRef<() => boolean>(() => true);
  /** Skip duplicate snapshot rebuild right after Excel import / bulk restore. */
  const skipSnapshotEffectRef = useRef(false);
  const importJustAppliedRef = useRef(false);
  /** Non-null while an Excel import is in flight (set at import start, cleared at
   *  completion). Persisted into every draft snapshot/checkpoint so an interrupted
   *  import (refresh/tab close) leaves a marker — doSave hard-blocks saving such a
   *  partial draft, which previously silently truncated bills. */
  const pendingImportRef = useRef<{ expectedRows: number; expectedQty: number } | null>(
    initialBrowserSnapshot?.pendingImport ?? null,
  );
  /** Blocks session flush/clear while async restore, edit load, or Excel import is in flight. */
  const entryPersistenceBlockedRef = useRef(false);
  const [showExcelImport, setShowExcelImport] = useState(false);
  const [showPhotoImport, setShowPhotoImport] = useState(false);
  const [showProductDialog, setShowProductDialog] = useState(false);
  /** Prefill for Add New Product when search-bar scan finds no master match. */
  const [productDialogInitialBarcode, setProductDialogInitialBarcode] = useState("");
  const [mrpTierPicker, setMrpTierPicker] = useState<{
    barcode: string;
    choices: ProductVariant[];
    /** Current stock per variant id, loaded after the picker opens. */
    stockById?: Record<string, number>;
  } | null>(null);
  const barcodeScanResolveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Barcode the typing-pause lookup is resolving right now; Enter on it must not add it again. */
  const barcodeTimerResolvingRef = useRef<string | null>(null);

  /** Shape heuristic — barcode/IMEI-like (digit required). Not sufficient alone for auto-open. */
  const looksLikePurchaseBarcodeScan = useCallback((term: string) => {
    const t = normalizeProductSearchTerm(term);
    if (t.length < 5 || !/\d/.test(t)) return false;
    return /^[A-Za-z0-9\-_.\/]+$/.test(t);
  }, []);

  /**
   * Scanner vs human: hardware scanners emit chars with ~<50ms gaps, then Enter.
   * Paste has no keystroke gaps — treated as typed (no auto-open on miss).
   */
  const searchInputScanRef = useRef<{
    lastInputAt: number;
    gaps: number[];
    charCount: number;
    sawPaste: boolean;
  }>({ lastInputAt: 0, gaps: [], charCount: 0, sawPaste: false });

  const resetSearchInputScanTiming = useCallback(() => {
    searchInputScanRef.current = { lastInputAt: 0, gaps: [], charCount: 0, sawPaste: false };
  }, []);

  const recordSearchInputTiming = useCallback((nextValue: string, prevValue: string, fromPaste: boolean) => {
    const now = performance.now();
    const ref = searchInputScanRef.current;
    if (fromPaste) {
      ref.sawPaste = true;
      ref.lastInputAt = now;
      ref.gaps = [];
      ref.charCount = nextValue.length;
      return;
    }
    if (nextValue.length < prevValue.length) {
      // Backspace / clear — start fresh
      ref.lastInputAt = now;
      ref.gaps = [];
      ref.charCount = nextValue.length;
      ref.sawPaste = false;
      return;
    }
    if (ref.lastInputAt > 0 && nextValue.length > prevValue.length) {
      ref.gaps.push(now - ref.lastInputAt);
    }
    ref.lastInputAt = now;
    ref.charCount = nextValue.length;
  }, []);

  /** Confirmed hardware scan: shape + fast keystroke gaps (paste excluded). Enter is checked by caller. */
  const isConfirmedHardwareScan = useCallback(() => {
    const { gaps, sawPaste, charCount } = searchInputScanRef.current;
    if (sawPaste) return false;
    if (charCount < 5) return false;
    if (gaps.length < 2) return false;
    // One slow gap is allowed: a busy PC or a remote-desktop session can delay a single key.
    return gaps.filter((g) => g >= 50).length <= 1;
  }, []);

  /**
   * Enter on a barcode that is not in the master: open Add New Product with it filled in.
   * A confirmed scanner read, or an all-digit 8-14 code (EAN/UPC, e.g. Jockey 8901326...):
   * nobody types that as a name search, so a miss means a new product.
   */
  const shouldAutoOpenAddOnMiss = useCallback(
    (term: string) =>
      isConfirmedHardwareScan() || /^\d{8,14}$/.test(normalizeProductSearchTerm(term)),
    [isConfirmedHardwareScan],
  );

  const handlePurchaseSearchChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const next = e.target.value;
      const inputType = (e.nativeEvent as InputEvent | undefined)?.inputType;
      const fromPaste =
        inputType === "insertFromPaste" || inputType === "insertFromDrop";
      recordSearchInputTiming(next, searchQuery, fromPaste);
      setSearchQuery(next);
    },
    [searchQuery, recordSearchInputTiming],
  );

  const handlePurchaseSearchPaste = useCallback(() => {
    searchInputScanRef.current.sawPaste = true;
  }, []);

  const openAddProductDialog = useCallback((prefillBarcode?: string) => {
    if (showProductDialog) return;
    prefetchProductEntryDialog();
    setProductDialogInitialBarcode(prefillBarcode?.trim() || "");
    setShowProductDialog(true);
  }, [showProductDialog]);

  const closeProductDialog = useCallback((open: boolean) => {
    setShowProductDialog(open);
    if (!open) setProductDialogInitialBarcode("");
  }, []);

  const [showAddSupplierDialog, setShowAddSupplierDialog] = useState(false);
  // Inline search state for table row
  const [inlineSearchQuery, setInlineSearchQuery] = useState("");
  const [inlineSearchResults, setInlineSearchResults] = useState<ProductVariant[]>([]);
  const [inlineDisplayLimit, setInlineDisplayLimit] = useState(100);
  const [showInlineSearch, setShowInlineSearch] = useState(false);
  const [selectedInlineIndex, setSelectedInlineIndex] = useState(0);
  
  
  // State for selective barcode printing
  const [selectedForPrint, setSelectedForPrint] = useState<Set<string>>(new Set());
  
  // Pagination for large bills
  const [visibleItemCount, setVisibleItemCount] = useState(100);
  const ITEMS_PER_PAGE = 100;
  
  // Draft loading state
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftLoadProgress, setDraftLoadProgress] = useState({ loaded: 0, total: 0 });
  const [isRestoringDraft, setIsRestoringDraft] = useState(false);

  // Excel import progress overlay (large files)
  const [excelImportLoading, setExcelImportLoading] = useState<ExcelImportLoadingState | null>(null);
  
  // State for tracking newly added items for smart barcode printing
  const [newlyAddedItems, setNewlyAddedItems] = useState<LineItem[]>([]);
  const [savedBillId, setSavedBillId] = useState<string | null>(null);
  const [savedSupplierId, setSavedSupplierId] = useState<string | null>(null);
  
  // Bill navigation state (like Sales Invoice)
  const [navBillIndex, setNavBillIndex] = useState<number | null>(null);
  const [isLoadingNavBill, setIsLoadingNavBill] = useState(false);
  
  // Barcode duplicate warning state
  const [barcodeWarnings, setBarcodeWarnings] = useState<Map<string, string>>(new Map());
  const [showBarcodeConflictDialog, setShowBarcodeConflictDialog] = useState(false);
  const pendingBarcodeSaveRef = useRef(false);
  const barcodeCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barcodeCheckGenRef = useRef(0);
  const lineItemsForBarcodeCheckRef = useRef(lineItems);
  lineItemsForBarcodeCheckRef.current = lineItems;
  const originalLineItemsForBarcodeCheckRef = useRef(originalLineItems);
  originalLineItemsForBarcodeCheckRef.current = originalLineItems;
  const isEditModeForBarcodeCheckRef = useRef(isEditMode);
  isEditModeForBarcodeCheckRef.current = isEditMode;
  const lineItemsRef = useRef(lineItems);
  const draftSkuGuardRef = useRef(createPurchaseDraftSkuGuard());
  /**
   * Products made with + Add New Product, or whose line was removed, in this entry. After a Save or
   * a discard, the ones that never ended up on a saved bill go to the Recycle Bin (SQL 221). The
   * database keeps any product with stock, a live purchase line or other history.
   */
  const unsavedProductCandidatesRef = useRef<Set<string>>(new Set());
  const syncDebounceRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  /** Live price syncs still talking to the server; Save waits for them (they can fork a row). */
  const liveSyncInFlightRef = useRef(new Map<string, Promise<void>>());
  // KS Footwear: MRP changed on a bill line (old item re-bought at a new MRP) kept the
  // old sale price, so the new barcode sold at e.g. ₹279.65 on MRP ₹499.5. Until the
  // sale price is typed on that line, an MRP edit keeps the line's MRP-to-sale margin,
  // scaled from the prices the line had before the MRP edit (not per keystroke).
  const lineMrpEditBaseRef = useRef<Map<string, { sale_price: number; mrp: number }>>(new Map());
  const lineSaleTypedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    lineItemsRef.current = lineItems;
    for (const row of lineItems) {
      draftSkuGuardRef.current.add(row.sku_id);
    }
  }, [lineItems]);

  useEffect(() => {
    return () => {
      Object.values(syncDebounceRef.current).forEach(clearTimeout);
    };
  }, []);

  const scheduleVariantPriceSync = useCallback(
    (tempId: string) => {
      const orgId = currentOrganization?.id;
      if (!orgId) return;

      clearTimeout(syncDebounceRef.current[tempId]);
      syncDebounceRef.current[tempId] = setTimeout(() => {
        const item = lineItemsRef.current.find((i) => i.temp_id === tempId);
        if (!item?.barcode && !item?.sku_id) return;
        if (item.linkExistingSku) return;

        const purPrice = Number(item.pur_price) || 0;
        const salePrice = Number(item.sale_price) || 0;
        if (purPrice <= 0 || salePrice <= 0) return;

        // Keep master + last_purchase_* in lockstep so POS does not show
        // Master ₹1000 vs Last Purchase ₹1 after a purchase-bill edit.
        const inFlight = syncVariantPriceFromPurchase({
          barcode: item.barcode,
          purPrice,
          salePrice,
          organizationId: orgId,
          variantId: item.sku_id || undefined,
          // Wholesale (no barcode): a new rate updates the colour's row, no new row.
          keepSameRow: noBarcodeModeRef.current,
          sameBarcodeSeries: sameBarcodeSeriesRef.current,
          mrp: Number(item.mrp) || undefined,
          purchaseDate: format(billDate, "yyyy-MM-dd"),
        }).then((result) => {
          if (!result?.forked || result.variantId === item.sku_id) return;
          const nextBarcode = (result.barcode || "").trim();
          const repoint = (rows: typeof lineItemsRef.current) =>
            rows.map((row) =>
              row.temp_id === tempId
                ? {
                    ...row,
                    sku_id: result.variantId,
                    product_id: result.productId,
                    ...(nextBarcode ? { barcode: nextBarcode } : {}),
                  }
                : row,
            );
          // At once, not after the next render: a Save waiting for this sync reads the ref.
          lineItemsRef.current = repoint(lineItemsRef.current);
          setLineItems(repoint);
        }).catch(() => {
          /* the save resolves the price tier itself */
        }).finally(() => {
          if (liveSyncInFlightRef.current.get(tempId) === inFlight) liveSyncInFlightRef.current.delete(tempId);
        });
        liveSyncInFlightRef.current.set(tempId, inFlight);
      }, 600);
    },
    [currentOrganization?.id, billDate],
  );

  // Helper: For MTR/roll items, use meters (from size field) as multiplier instead of qty
  const getMtrMultiplier = (item: { uom?: string; size?: string; qty: number }): number => {
    if ((item.uom || '').toUpperCase() === 'MTR') {
      const meters = parseFloat(item.size || '');
      if (!isNaN(meters) && meters > 0) return meters;
    }
    return item.qty;
  };

  // Backfill missing uom on line items by fetching products.uom — fixes drafts/sessionStorage rows that lost uom
  const enrichItemsWithUom = async (items: any[]): Promise<any[]> => {
    if (!items || items.length === 0) return items;
    const missing = items.filter(it => !it.uom).map(it => it.product_id).filter(Boolean);
    const uniqIds = Array.from(new Set(missing));
    let uomMap: Record<string, string> = {};
    if (uniqIds.length > 0) {
      const { data } = await supabase.from('products').select('id, uom').in('id', uniqIds);
      (data || []).forEach((p: any) => { uomMap[p.id] = p.uom || 'NOS'; });
    }
    return items.map((it) => {
      const uom = it.uom || uomMap[it.product_id] || 'NOS';
      const merged = { ...it, uom };
      const sub = computePurchaseLineSubTotal(merged);
      const lineTotal = roundMoney(sub * (1 - (Number(merged.discount_percent) || 0) / 100));
      return { ...merged, line_total: lineTotal };
    });
  };

  // Product Edit Panel state
  const [showEditPanel, setShowEditPanel] = useState(false);
  const [editPanelIndex, setEditPanelIndex] = useState(0);
  const [editPanelFocusField, setEditPanelFocusField] = useState<string | undefined>();
  const [updatedRows, setUpdatedRows] = useState<Set<string>>(new Set());

  // DC Purchase (Direct Cash / No GST) state
  const [isDcPurchase, setIsDcPurchase] = useState(Boolean(initialBrowserSnapshot?.isDcPurchase));
  // DC User login: every purchase is a DC purchase (ticked and locked).
  const { isDcUser } = useDcVisibility();
  useEffect(() => {
    if (isDcUser && !isDcPurchase) setIsDcPurchase(true);
  }, [isDcUser, isDcPurchase]);

  // Bill lock state
  const [isBillLocked, setIsBillLocked] = useState(false);
  const [showUnlockConfirm, setShowUnlockConfirm] = useState(false);

  // Godowns (Industrial mode, or Settings → Purchase → Godown module): where the goods go.
  const purchaseGodown = usePurchaseGodown({
    organizationId: currentOrganization?.id,
    editBillId: isEditMode ? editingBillId : null,
    toast,
  });
  // Built once per change, so the memo'd bill fields do not redraw while lines are typed.
  const purchaseGodownField = useMemo(
    () =>
      purchaseGodown.visible ? (
        <DocGodownField
          label="Receive into"
          choices={purchaseGodown.choices}
          value={purchaseGodown.value}
          mainId={purchaseGodown.mainId}
          onChange={purchaseGodown.setValue}
          disabled={isBillLocked}
          loading={purchaseGodown.loading}
          // Built like Supplier Invoice No beside it (gap from space-y), so the boxes line up.
          className="entry-key-field space-y-1.5"
          labelClassName="entry-key-label mb-0 text-slate-500"
          triggerClassName="h-11 text-base font-semibold"
          mainHint="Goods go into the shop stock (Main), as before."
          godownHint={(name) => `When you save, the goods on this bill move from Main into ${name}.`}
        />
      ) : null,
    [
      purchaseGodown.visible,
      purchaseGodown.choices,
      purchaseGodown.value,
      purchaseGodown.mainId,
      purchaseGodown.setValue,
      purchaseGodown.loading,
      isBillLocked,
    ],
  );

  // Duplicate bill detection state
  const [showDuplicateBillWarning, setShowDuplicateBillWarning] = useState(false);
  const [duplicateBillInfo, setDuplicateBillInfo] = useState<{ bill_no: string; bill_date: string } | null>(null);
  const pendingSaveRef = useRef(false);

  // IMEI Scan Dialog state (Mobile ERP mode)
  const [showIMEIScanDialog, setShowIMEIScanDialog] = useState(false);
  const [imeiScanItem, setImeiScanItem] = useState<{ tempId: string; qty: number; item: LineItem } | null>(null);
  // Pending IMEI collections (re-purchase can queue several lines at once)
  const [imeiScanQueue, setImeiScanQueue] = useState<{ tempId: string; qty: number; item: LineItem }[]>([]);
  // Self-serve "not serialized" fix progress.
  const [isMarkingNotSerialized, setIsMarkingNotSerialized] = useState(false);
  const [isUsingNormalBarcode, setIsUsingNormalBarcode] = useState(false);
  /**
   * Per-IMEI variant rows created during this bill's IMEI sessions, by product.
   * Only freshly inserted rows are tracked (reused pre-existing SKUs are not),
   * so the "not serialized" fix can soft-delete exactly what it created.
   */
  const imeiSessionCreatedVariantsRef = useRef<Map<string, Set<string>>>(new Map());
  /** Admins/managers can flip a mis-flagged product to non-serialized inline. */
  const canFixImeiFlag = organizationRole === "admin" || organizationRole === "manager";
  /** Save refused: lines on a product (or size) in the Recycle Bin. */
  const [deletedLinesBlock, setDeletedLinesBlock] = useState<{
    tempIds: string[];
    productIds: string[];
    skuIds: string[];
    summary: DeletedLineSummary[];
    message: string;
  } | null>(null);
  const [restoringDeleted, setRestoringDeleted] = useState(false);
  const canRestoreDeleted = organizationRole === "admin" || organizationRole === "manager";

  // Roll Entry Dialog state (MTR products)
  const [showRollEntryDialog, setShowRollEntryDialog] = useState(false);
  const [rollEntryProduct, setRollEntryProduct] = useState<any>(null);
  const [rollEntryColors, setRollEntryColors] = useState<string[]>([]);
  const [rollEntryRate, setRollEntryRate] = useState(0);

  const [billData, setBillData] = useState(() => {
    const restored = initialBrowserSnapshot?.billData as
      | { supplier_id?: string; supplier_name?: string; supplier_invoice_no?: string }
      | undefined;
    return {
      supplier_id: restored?.supplier_id ?? "",
      supplier_name: restored?.supplier_name ?? "",
      supplier_invoice_no: restored?.supplier_invoice_no ?? "",
    };
  });
  // Supplier Master → Brand-wise Discount (SQL 235): an item added to the bill gets DISC % from
  // the picked supplier's row for its brand, when the product has no own Purchase Discount.
  const {
    brandDiscounts: supplierBrandDiscounts,
    getBrandDiscountForProduct: getSupplierBrandDiscount,
    isFetched: supplierBrandDiscountsFetched,
  } =
    useSupplierBrandDiscounts(billData.supplier_id || null);
  const supplierBrandDiscountRef = useRef(getSupplierBrandDiscount);
  supplierBrandDiscountRef.current = getSupplierBrandDiscount;
  /** Set when the user picks a supplier: lines already on the bill at 0% take its brand discounts. */
  const supplierBrandDiscountPendingRef = useRef<string | null>(null);
  const productPurchaseDiscountPercent = (
    product:
      | {
          purchase_discount_type?: string | null;
          purchase_discount_value?: number | null;
          brand?: string | null;
          product_name?: string | null;
        }
      | null
      | undefined,
    purPrice: number,
  ): number => {
    const own = baseProductPurchaseDiscountPercent(product, purPrice);
    if (own > 0) return own;
    return supplierBrandDiscountRef.current(product?.brand, product?.product_name);
  };
  useEffect(() => {
    const supplierId = billData.supplier_id;
    if (!supplierId || supplierBrandDiscountPendingRef.current !== supplierId) return;
    if (!supplierBrandDiscountsFetched) return;
    supplierBrandDiscountPendingRef.current = null;
    if (!supplierBrandDiscounts.length) return;
    let changed = 0;
    const next = lineItemsRef.current.map((item) => {
      if (Number(item.discount_percent) > 0) return item;
      const pct = getSupplierBrandDiscount(item.brand, item.product_name);
      if (!(pct > 0)) return item;
      changed += 1;
      return recalcLineTotal({ ...item, discount_percent: pct });
    });
    if (changed === 0) return;
    lineItemsRef.current = next;
    setLineItems(next);
    toast({
      title: "Brand discount applied",
      description: `${changed} item${changed === 1 ? "" : "s"} got this supplier's brand discount.`,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billData.supplier_id, supplierBrandDiscounts, supplierBrandDiscountsFetched]);

  const supplierInvAutoValueRef = useRef<string | null>(
    typeof (initialBrowserSnapshot?.billData as { supplier_invoice_no?: unknown } | undefined)
      ?.supplier_invoice_no === "string"
      ? ((initialBrowserSnapshot?.billData as { supplier_invoice_no?: string }).supplier_invoice_no ?? null)
      : null,
  );
  const supplierInvManuallyEditedRef = useRef(
    Boolean((initialBrowserSnapshot?.billData as { supplier_invoice_no?: string } | undefined)?.supplier_invoice_no),
  );
  const [supplierInvAutoFillEpoch, setSupplierInvAutoFillEpoch] = useState(0);
  /** Supplier's paper invoice from import — shown for reference; our serial (1,2,3…) is assigned on save. */
  const [supplierPaperInvoiceNo, setSupplierPaperInvoiceNo] = useState<string | null>(null);
  const bumpSupplierInvAutoFill = useCallback(() => {
    setSupplierInvAutoFillEpoch((n) => n + 1);
  }, []);

  const seedNextSupplierInvoiceField = useCallback((justSavedInvoiceNo?: string | null) => {
    const next = incrementSupplierInvoiceNumber(justSavedInvoiceNo?.trim() || null);
    supplierInvAutoValueRef.current = next;
    supplierInvManuallyEditedRef.current = false;
    return next;
  }, []);
  const [softwareBillNo, setSoftwareBillNo] = useState<string>(initialBrowserSnapshot?.softwareBillNo ?? "");

  // Draft save hook for auto-saving work in progress
  const {
    hasDraft,
    draftData,
    saveDraft,
    deleteDraft,
    updateCurrentData,
    startAutoSave,
    stopAutoSave,
  } = useDraftSave('purchase');

  const flushUnsavedProductCandidates = useCallback(
    (extraProductIds: Array<string | null | undefined>) => {
      const orgId = currentOrganization?.id;
      const ids = [...unsavedProductCandidatesRef.current, ...extraProductIds];
      unsavedProductCandidatesRef.current = new Set();
      if (!orgId || ids.length === 0) return;
      void recycleUnsavedPurchaseProducts(supabase as never, orgId, ids).then((count) => {
        if (count > 0) {
          toast({
            title: "Unused new products removed",
            description: `${count} product(s) made with Add New Product were never saved on a bill, so they were moved to Recycle Bin.`,
          });
        }
      });
    },
    [currentOrganization?.id, toast],
  );

  const clearEntrySession = useCallback(() => {
    if (!currentOrganization?.id || !user?.id) return;
    clearPurchaseEntrySession(currentOrganization.id, user.id);
  }, [currentOrganization?.id, user?.id]);

  const resetToNewBill = useCallback(() => {
    if (autoSaveDebounceRef.current) {
      clearTimeout(autoSaveDebounceRef.current);
      autoSaveDebounceRef.current = null;
    }
    latestSnapshotRef.current = null;
    pendingImportRef.current = null;
    setLineItems([]);
    setBillData({ supplier_id: "", supplier_name: "", supplier_invoice_no: "" });
    supplierInvAutoValueRef.current = null;
    supplierInvManuallyEditedRef.current = false;
    bumpSupplierInvAutoFill();
    setSoftwareBillNo("");
    setBillDate(new Date());
    setBillEntryAt(null);
    setSupplierPaperInvoiceNo(null);
    setOtherCharges(0);
    setRoundOff(0);
    setDiscountAmount(0);
    setEditingBillId(null);
    setIsEditMode(false);
    setOriginalLineItems([]);
    editBaselineHeaderRef.current = null;
    editSaveInsertedTempIdsRef.current = new Set();
    confirmedSavedLineRemovalsRef.current = new Set();
    setNavBillIndex(null);
    setSavedBillId(null);
    setSavedPurchaseItems([]);
    savedPurchaseInvoiceDateRef.current = "";
    setNewlyAddedItems([]);
    setSearchQuery("");
    setSearchResults([]);
    setShowSearch(false);
    setSelectedProduct(null);
    setShowPrintDialog(false);
    setBarcodeWarnings(new Map());
    setSelectedForPrint(new Set());
    setIsDcPurchase(false);
    setIsBillLocked(false);
    void deleteDraft();
    clearEntrySession();
    // Discarded bill: its new products were never saved on a bill (saved ones are kept by the DB).
    if (!partlySavedPurchaseRef.current) {
      flushUnsavedProductCandidates(lineItemsRef.current.map((item) => item.product_id));
    } else {
      unsavedProductCandidatesRef.current = new Set();
    }
    workRestoredRef.current = false;
    loadedEditBillIdRef.current = null;
    isInitializingEditRef.current = false;
    purchaseSaveFinalizedRef.current = false;
    lastFinalizedPurchaseBillRef.current = null;
    if (currentOrganization?.id && user?.id) {
      clearPurchaseFinalizedMarker(currentOrganization.id, user.id);
    }
    updateCurrentData(null);
  }, [
    bumpSupplierInvAutoFill,
    clearEntrySession,
    currentOrganization?.id,
    deleteDraft,
    flushUnsavedProductCandidates,
    updateCurrentData,
    user?.id,
  ]);

  // Dashboard "Discard draft" — entry tab may stay mounted in window tabs and would re-save otherwise.
  useEffect(() => {
    const onDraftDiscarded = (event: Event) => {
      const detail = (event as CustomEvent<PurchaseDraftDiscardedDetail>).detail;
      if (!detail || detail.orgId !== currentOrganization?.id || detail.userId !== user?.id) return;
      draftDiscardedExternallyRef.current = true;
      resetToNewBill();
    };
    window.addEventListener(PURCHASE_DRAFT_DISCARDED_EVENT, onDraftDiscarded);
    return () => window.removeEventListener(PURCHASE_DRAFT_DISCARDED_EVENT, onDraftDiscarded);
  }, [currentOrganization?.id, user?.id, resetToNewBill]);

  useEffect(() => {
    if (lineItems.length > 0) {
      draftDiscardedExternallyRef.current = false;
      purchaseSaveFinalizedRef.current = false;
    }
  }, [lineItems.length]);

  const hasUnsavedPurchaseLines = useCallback(
    () => lineItems.some((item) => item.qty > 0 && item.product_id),
    [lineItems],
  );

  const confirmDiscardUnsavedPurchase = useCallback(() => {
    if (!hasUnsavedPurchaseLines()) return true;
    return window.confirm(
      "You have an unsaved purchase bill. Start a new bill anyway? Your current draft will be removed.",
    );
  }, [hasUnsavedPurchaseLines]);

  // Keep the ref current so stable effects (newBill) always call the latest version.
  confirmDiscardRef.current = confirmDiscardUnsavedPurchase;

  const requestNewBill = useCallback(() => {
    if (!confirmDiscardUnsavedPurchase()) return;
    draftDiscardedExternallyRef.current = true;
    resetToNewBill();
  }, [confirmDiscardUnsavedPurchase, resetToNewBill]);

  const persistEntrySession = useCallback(
    (snapshot: PurchaseEntrySnapshot | null) => {
      if (!currentOrganization?.id || !user?.id) return;
      if (!snapshot?.lineItems?.length) {
        clearPurchaseEntrySession(currentOrganization.id, user.id);
        return;
      }
      writePurchaseEntrySnapshot(currentOrganization.id, user.id, snapshot);
    },
    [currentOrganization?.id, user?.id],
  );

  const notifyWorkRestored = useCallback(
    (data: { lineItems?: unknown[]; isEditMode?: boolean }) => {
      const count = Array.isArray(data?.lineItems) ? data.lineItems.length : 0;
      if (count === 0) return;
      toast({
        title: data.isEditMode ? "Unsaved edits restored" : "Unsaved draft restored",
        description: `${count} line item(s) loaded from your last session.`,
      });
    },
    [toast],
  );

  const buildEntrySnapshot = useCallback(() => {
    if (lineItems.length === 0) return null;
    return {
      billData,
      softwareBillNo,
      billDate: billDate.toISOString(),
      lineItems,
      roundOff,
      otherCharges,
      discountAmount,
      entryMode,
      isDcPurchase,
      isEditMode,
      editingBillId,
      originalLineItems,
      originalHeader: editBaselineHeaderRef.current,
      tabInstanceId: tabInstanceIdRef.current,
      savedAt: Date.now(),
      pendingImport: pendingImportRef.current,
    };
  }, [
    billData,
    softwareBillNo,
    billDate,
    lineItems,
    roundOff,
    otherCharges,
    discountAmount,
    entryMode,
    isDcPurchase,
    isEditMode,
    editingBillId,
    originalLineItems,
  ]);

  /** Persist immediately — used after Excel import before a window-tab switch can unmount. */
  const persistEntrySnapshotNow = useCallback(
    (overrides?: { lineItems?: LineItem[] }) => {
      const items = overrides?.lineItems ?? lineItems;
      if (items.length === 0) {
        latestSnapshotRef.current = null;
        updateCurrentData(null);
        clearEntrySession();
        return;
      }
      const snapshot = {
        billData,
        softwareBillNo,
        billDate: billDate.toISOString(),
        lineItems: items,
        roundOff,
        otherCharges,
        discountAmount,
        entryMode,
        isDcPurchase,
        isEditMode,
        editingBillId,
        originalLineItems,
        originalHeader: editBaselineHeaderRef.current,
        pendingImport: pendingImportRef.current,
      };
      latestSnapshotRef.current = snapshot;
      updateCurrentData(snapshot);
      persistEntrySession(snapshot);
      return saveDraft(snapshot, false);
    },
    [
      lineItems,
      billData,
      softwareBillNo,
      billDate,
      roundOff,
      otherCharges,
      discountAmount,
      entryMode,
      isDcPurchase,
      isEditMode,
      editingBillId,
      originalLineItems,
      updateCurrentData,
      persistEntrySession,
      clearEntrySession,
      saveDraft,
    ],
  );

  /** Batch / expiry go in after the bill (the save itself is unchanged); a failure only warns. */
  const saveLineBatches = async (billId: string, lines: readonly LineItem[], hadBatchInfoBefore: boolean) => {
    const orgId = currentOrganization?.id;
    if (!orgId || !billId) return;
    try {
      await setPurchaseLineBatches(supabase as unknown as BatchExpiryDb, orgId, billId, lines, hadBatchInfoBefore);
    } catch (err) {
      toast({
        title: "Bill saved — batch / expiry not saved",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  const finalizeSuccessfulPurchaseSave = useCallback(
    async (saved?: {
      billId: string;
      softwareBillNo: string;
      supplierInvoiceNo?: string;
      supplierName?: string;
      billDate?: string;
      supplierInvAutoGenerated?: boolean;
    }) => {
      purchaseSaveFinalizedRef.current = true;
      workRestoredRef.current = false;
      stopAutoSave();
      updateCurrentData(null);
      if (autoSaveDebounceRef.current) {
        clearTimeout(autoSaveDebounceRef.current);
        autoSaveDebounceRef.current = null;
      }
      latestSnapshotRef.current = null;
      skipSnapshotEffectRef.current = true;
      importJustAppliedRef.current = false;
      pendingImportRef.current = null;
      await deleteDraft();
      clearEntrySession();
      if (!partlySavedPurchaseRef.current) flushUnsavedProductCandidates([]);
      if (saved?.billId) {
        const swNo = String(saved.softwareBillNo ?? "").trim();
        lastFinalizedPurchaseBillRef.current = {
          billId: saved.billId,
          softwareBillNo: swNo,
        };
        if (currentOrganization?.id && user?.id && swNo) {
          writePurchaseFinalizedMarker(currentOrganization.id, user.id, saved.billId, swNo);
        }
      }
      loadedEditBillIdRef.current = null;
      if (currentOrganization?.id) {
        const orgId = currentOrganization.id;
        const savedInv = String(saved?.supplierInvoiceNo ?? "").trim();
        if (savedInv) {
          const nextPeek = incrementSupplierInvoiceNumber(savedInv);
          queryClient.setQueryData(["peek-next-supplier-invoice", orgId], nextPeek);
          queryClient.setQueryData(["last-purchase-bill", orgId], (old: Record<string, unknown> | undefined) => ({
            ...(old ?? {}),
            software_bill_no: saved?.softwareBillNo ?? old?.software_bill_no,
            supplier_invoice_no: savedInv,
            supplier_name: saved?.supplierName ?? old?.supplier_name,
            bill_date: saved?.billDate ?? old?.bill_date,
          }));
          if (saved?.supplierInvAutoGenerated !== false) {
            queryClient.setQueryData(
              ["org-supplier-invoice-numbers", orgId],
              (
                old:
                  | Array<{ supplier_invoice_no: string | null; supplier_inv_auto_generated: boolean | null }>
                  | undefined,
              ) => {
                const row = {
                  supplier_invoice_no: savedInv,
                  supplier_inv_auto_generated: true as const,
                };
                const prev = old ?? [];
                if (prev.some((r) => r.supplier_invoice_no === savedInv)) return prev;
                return [row, ...prev].slice(0, 1000);
              },
            );
          }
        }
        await Promise.all([
          queryClient.refetchQueries({ queryKey: ["last-purchase-bill", orgId] }),
          queryClient.refetchQueries({ queryKey: ["org-supplier-invoice-numbers", orgId] }),
          queryClient.refetchQueries({ queryKey: ["peek-next-supplier-invoice", orgId] }),
        ]);
        invalidateStatusBarSummary(queryClient, orgId);
      }
      if (currentOrganization?.id && user?.id) {
        dispatchPurchaseDraftSaved(currentOrganization.id, user.id);
      }
      clearEntrySession();
      invalidatePurchases(currentOrganization?.id);
      startAutoSave();
    },
    [
      clearEntrySession,
      currentOrganization?.id,
      deleteDraft,
      flushUnsavedProductCandidates,
      invalidatePurchases,
      queryClient,
      startAutoSave,
      stopAutoSave,
      updateCurrentData,
      user?.id,
    ],
  );

  const createLineItemRow = useCallback(
    (item: Omit<LineItem, "temp_id" | "line_total">): LineItem => {
      const effectiveGst = isDcPurchase ? 0 : item.gst_per;
      const subTotal = computePurchaseLineSubTotal(item);
      const discountAmt = roundMoney(subTotal * (item.discount_percent / 100));
      const lineTotal = roundMoney(subTotal - discountAmt);
      return {
        ...item,
        gst_per: effectiveGst,
        temp_id:
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}_${Math.random().toString(36).slice(2, 11)}_${Math.random().toString(36).slice(2, 11)}`,
        line_total: lineTotal,
      };
    },
    [isDcPurchase],
  );

  // Barcode fields stay on the edited row. Brand is product-wide, so every size
  // of this product on the bill takes the saved brand (LANGO, not the old SHINY).
  // A saved bill also writes the line (colour included) so the bill, its print,
  // and the purchase list match the variant that reports and POS already show.
  const handleProductUpdated = useCallback((tempId: string, updates: Partial<LineItem>, match?: PurchaseProductEditMatch) => {
    const edited = {
      tempId,
      barcode: match?.barcode,
      skuId: match?.skuId,
    };
    const brandChanged = Object.prototype.hasOwnProperty.call(updates, "brand");
    const touched = new Set<string>();
    const priceFieldsTouched = "pur_price" in updates || "sale_price" in updates;
    setLineItems(prev => {
      const productId = prev.find((row) => row.temp_id === tempId)?.product_id;
      return prev.map(item => {
        const matches = purchaseLineMatchesProductEdit(item, edited);
        const sameProductBrand =
          brandChanged &&
          !!productId &&
          item.product_id === productId &&
          (item.brand || "") !== (updates.brand || "");
        if (!matches && !sameProductBrand) return item;
        touched.add(item.temp_id);
        const merged = matches ? { ...item, ...updates } : { ...item, brand: updates.brand };
        const sub = computePurchaseLineSubTotal(merged);
        return { ...merged, line_total: roundMoney(sub * (1 - item.discount_percent / 100)) };
      });
    });
    if (priceFieldsTouched) {
      touched.forEach((id) => scheduleVariantPriceSync(id));
    }
    // Show updated badge briefly on all touched rows
    setUpdatedRows(prev => { const next = new Set(prev); touched.forEach(id => next.add(id)); return next; });
    setTimeout(() => {
      setUpdatedRows(prev => { const next = new Set(prev); touched.forEach(id => next.delete(id)); return next; });
    }, 3000);

    const dbPatch = purchaseItemDbPatchFromLineEdit(updates);
    const billId = editingBillId;
    const orgId = currentOrganization?.id;
    const persistedSet = new Set(originalLineItems.map((item) => item.temp_id));
    const persistedIds = persistedPurchaseItemIdsForEdit(
      lineItems,
      edited,
      persistedSet,
    );
    const productId = lineItems.find((row) => row.temp_id === tempId)?.product_id;
    const siblingBrandIds = brandChanged
      ? persistedPurchaseItemIdsForProduct(lineItems, productId, persistedSet).filter(
          (id) => !persistedIds.includes(id),
        )
      : [];
    if (!billId || !orgId || Object.keys(dbPatch).length === 0) return;
    if (persistedIds.length === 0 && siblingBrandIds.length === 0) return;

    const priceTouched = "pur_price" in dbPatch || "sale_price" in dbPatch || "gst_per" in dbPatch;
    void (async () => {
      const rows = lineItems.filter((item) => persistedIds.includes(item.temp_id));
      let errorMessage = "";
      if (persistedIds.length > 0 && !priceTouched) {
        errorMessage = await updatePurchaseLines(billId, persistedIds, dbPatch);
      } else if (persistedIds.length > 0) {
        // Each line keeps its own total; written a few at a time (was one after another).
        errorMessage = await updatePurchaseLinesEach(
          billId,
          rows.map((item) => {
            const sub = computePurchaseLineSubTotal({ ...item, ...updates });
            return {
              id: item.temp_id,
              patch: { ...dbPatch, line_total: roundMoney(sub * (1 - (item.discount_percent || 0) / 100)) },
            };
          }),
        );
      }
      if (!errorMessage && siblingBrandIds.length > 0 && "brand" in dbPatch) {
        errorMessage = await updatePurchaseLines(billId, siblingBrandIds, {
          brand: typeof dbPatch.brand === "string" ? dbPatch.brand : null,
        });
      }
      if (errorMessage) {
        console.error("Purchase line product edit sync failed:", errorMessage);
        toast({
          title: "Purchase bill not updated",
          description: errorMessage || "The product colour was saved, but this bill line was not.",
          variant: "destructive",
        });
        return;
      }
      setOriginalLineItems((prev) =>
        prev.map((item) => {
          if (persistedIds.includes(item.temp_id)) {
            const merged = { ...item, ...updates };
            const sub = computePurchaseLineSubTotal(merged);
            return {
              ...merged,
              line_total: roundMoney(sub * (1 - (item.discount_percent || 0) / 100)),
            };
          }
          if (siblingBrandIds.includes(item.temp_id) && "brand" in updates) {
            return { ...item, brand: updates.brand };
          }
          return item;
        }),
      );
      void queryClient.invalidateQueries({ queryKey: ["purchase-bills"] });
    })();
  }, [
    scheduleVariantPriceSync,
    editingBillId,
    currentOrganization?.id,
    lineItems,
    originalLineItems,
    toast,
    queryClient,
  ]);

  const openEditPanel = useCallback((index: number, focusField?: string) => {
    setEditPanelIndex(index);
    setEditPanelFocusField(focusField);
    setShowEditPanel(true);
  }, []);

  // Load draft data callback
  const loadDraftData = useCallback(async (data: any) => {
    if (!data) return;
    const items = data.lineItems || [];
    
    // Set bill metadata immediately
    setBillData(data.billData || { supplier_id: "", supplier_name: "", supplier_invoice_no: "" });
    const restoredInv = String(data.billData?.supplier_invoice_no ?? "").trim();
    if (!data.isEditMode && !restoredInv) {
      supplierInvManuallyEditedRef.current = false;
      supplierInvAutoValueRef.current = null;
      bumpSupplierInvAutoFill();
    } else if (restoredInv) {
      supplierInvManuallyEditedRef.current = true;
      supplierInvAutoValueRef.current = restoredInv;
    }
    setSoftwareBillNo(data.softwareBillNo || "");
    setBillDate(data.billDate ? new Date(data.billDate) : new Date());
    setOtherCharges(data.otherCharges || 0);
    setDiscountAmount(data.discountAmount || 0);
    setRoundOff(data.roundOff || 0);
    setEntryMode(data.entryMode || "grid");
    setIsDcPurchase(data.isDcPurchase || false);
    
    // Backfill uom from products table for any rows missing it (drafts saved before MTR fix)
    const enrichedItems = await enrichItemsWithUom(items);

    // Restore interrupted-import marker — keeps the doSave hard-block active across sessions.
    const pendingImport = (data as { pendingImport?: { expectedRows: number; expectedQty: number } | null })
      .pendingImport;
    pendingImportRef.current =
      pendingImport && Number(pendingImport.expectedQty) > 0
        ? { expectedRows: Number(pendingImport.expectedRows) || 0, expectedQty: Number(pendingImport.expectedQty) }
        : null;
    if (pendingImportRef.current) {
      const loadedQty = enrichedItems.reduce(
        (sum: number, item: any) => sum + (Number(item?.qty) || 0),
        0,
      );
      if (loadedQty + 0.5 < pendingImportRef.current.expectedQty) {
        toast({
          title: "Excel import was interrupted",
          description: `This draft has only ${loadedQty.toLocaleString("en-IN")} qty of the ${pendingImportRef.current.expectedQty.toLocaleString("en-IN")} qty in the Excel file. Saving is blocked — discard this draft and re-import the Excel file.`,
          variant: "destructive",
          duration: 15000,
        });
      } else {
        // Draft actually has everything (e.g. interrupted after last checkpoint) — clear marker.
        pendingImportRef.current = null;
      }
    }

    // Single update — no chunked progress overlay (table windowing handles render cost).
    skipSnapshotEffectRef.current = true;
    importJustAppliedRef.current = true;
    workRestoredRef.current = true;
    setVisibleItemCount(Math.min(enrichedItems.length, 200));
    setLineItems(enrichedItems);
    
    // Restore edit mode if draft was from an edit
    if (data.isEditMode && data.editingBillId) {
      setIsEditMode(true);
      setEditingBillId(data.editingBillId);
      loadedEditBillIdRef.current = data.editingBillId;
      setOriginalLineItems((data.originalLineItems || []).map((item: LineItem) => ({ ...item })));
      editBaselineHeaderRef.current = data.originalHeader ?? null;
    } else {
      // A new-bill draft must not inherit a bill opened for edit meanwhile: its saved
      // lines would count as removed and be deleted on Save.
      setIsEditMode(false);
      setEditingBillId(null);
      loadedEditBillIdRef.current = null;
      setOriginalLineItems([]);
      editBaselineHeaderRef.current = null;
    }
  }, [bumpSupplierInvAutoFill]);

  const findCommittedBillForDraftSnapshot = useCallback(
    async (snapshot: { softwareBillNo?: string } | null | undefined): Promise<string | null> => {
      const orgId = currentOrganization?.id;
      if (!orgId || !snapshot) return null;

      const swNo = String(snapshot.softwareBillNo ?? "").trim();

      if (user?.id) {
        const marker = readPurchaseFinalizedMarker(orgId, user.id);
        if (marker && (!swNo || marker.softwareBillNo === swNo)) {
          return marker.billId;
        }
      }

      const finalized = lastFinalizedPurchaseBillRef.current;
      if (finalized && (!swNo || finalized.softwareBillNo === swNo)) {
        return finalized.billId;
      }

      if (purchaseSaveFinalizedRef.current && savedBillId && (!swNo || softwareBillNo.trim() === swNo)) {
        return savedBillId;
      }

      if (!swNo) return null;

      const { data: existingBill, error } = await supabase
        .from("purchase_bills")
        .select("id")
        .eq("organization_id", orgId)
        .eq("software_bill_no", swNo)
        .is("deleted_at", null)
        .or("is_cancelled.is.null,is_cancelled.eq.false")
        .maybeSingle();

      if (error) {
        console.warn("[PurchaseEntry] Saved-bill lookup for draft guard failed:", error);
        return null;
      }
      return existingBill?.id ?? null;
    },
    [currentOrganization?.id, savedBillId, softwareBillNo, user?.id],
  );

  const openCommittedBillInsteadOfStaleDraft = useCallback(
    async (billId: string): Promise<boolean> => {
      purchaseSaveFinalizedRef.current = true;
      skipSnapshotEffectRef.current = true;
      importJustAppliedRef.current = false;
      pendingImportRef.current = null;
      updateCurrentData(null);
      await deleteDraft();
      clearEntrySession();
      if (currentOrganization?.id && user?.id) {
        dispatchPurchaseDraftSaved(currentOrganization.id, user.id);
      }
      workRestoredRef.current = false;
      loadedEditBillIdRef.current = null;
      toast({
        title: "Bill already saved",
        description: "This draft was already committed. Opening the saved bill in edit mode.",
      });
      navigate(location.pathname, { replace: true, state: { editBillId: billId } });
      return true;
    },
    [
      clearEntrySession,
      currentOrganization?.id,
      deleteDraft,
      location.pathname,
      navigate,
      updateCurrentData,
      user?.id,
    ],
  );

  const readPersistedSnapshot = useCallback(async () => {
    if (!currentOrganization?.id || !user?.id) return null;
    return readPurchaseEntrySnapshotAsync(currentOrganization.id, user.id);
  }, [currentOrganization?.id, user?.id]);

  const shouldDeferRestoreForNewBill = useCallback(() => {
    return Boolean(location.state?.newBill);
  }, [location.state?.newBill]);

  const restorePersistedWork = useCallback(
    async (options?: { notify?: boolean; force?: boolean }) => {
      const orgId = currentOrganization?.id;
      const userId = user?.id;
      const lineCount = lineItemsCountRef.current;

      if (
        !shouldAllowPurchaseEntryReRestore(workRestoredRef.current, lineCount, orgId, userId, {
          force: options?.force,
        })
      ) {
        return false;
      }

      if (options?.force && workRestoredRef.current && lineCount === 0) {
        workRestoredRef.current = false;
      }

      // Already restored on this mount and the tab pane is still mounted in the
      // tab cache — extra calls (from focus / auth refresh) must not re-run the
      // IndexedDB read or flip the "Restoring…" banner. Sales Invoice stays static.
      if (
        !options?.force &&
        workRestoredRef.current &&
        isTabCachePaneMounted(resolveTabCachePath("purchase-entry"))
      ) {
        return false;
      }

      if (draftDiscardedExternallyRef.current && !location.state?.loadDraft && !options?.force) {
        return false;
      }

      // Hidden tab still mounted with live line items — not a true remount after eviction.
      if (
        !options?.force &&
        isTabCachePaneMounted(resolveTabCachePath("purchase-entry")) &&
        lineCount > 0
      ) {
        return false;
      }

      if (location.state?.editBillId) return false;
      if (shouldDeferRestoreForNewBill()) return false;
      const mightHaveBrowserDraft = Boolean(
        orgId && userId && hasPurchaseEntryDraftInBrowser(orgId, userId),
      );
      const mightHaveDbDraft =
        Boolean(location.state?.loadDraft && hasDraft && draftData) ||
        Boolean(hasDraft && draftData?.lineItems?.length > 0);

      if (!orgId || !userId) {
        if (mightHaveBrowserDraft || mightHaveDbDraft) {
          if (lineCount === 0) setIsRestoringDraft(true);
        }
        return false;
      }

      if (mightHaveBrowserDraft || mightHaveDbDraft) {
        if (lineCount === 0) setIsRestoringDraft(true);
      }

      entryPersistenceBlockedRef.current = true;
      try {
        const persisted = await readPersistedSnapshot();
        if (persisted?.lineItems?.length) {
          const committedBillId = await findCommittedBillForDraftSnapshot(persisted);
          if (committedBillId) {
            return await openCommittedBillInsteadOfStaleDraft(committedBillId);
          }
          workRestoredRef.current = true;
          await loadDraftData(persisted);
          if (options?.notify !== false) notifyWorkRestored(persisted);
          return true;
        }

        if (location.state?.loadDraft) {
          if (hasDraft && draftData) {
            const committedBillId = await findCommittedBillForDraftSnapshot(draftData);
            if (committedBillId) {
              return await openCommittedBillInsteadOfStaleDraft(committedBillId);
            }
            workRestoredRef.current = true;
            await loadDraftData(draftData);
            notifyWorkRestored(draftData);
            await deleteDraft();
            return true;
          }
          return false;
        }

        if (hasDraft && draftData?.lineItems?.length > 0) {
          const committedBillId = await findCommittedBillForDraftSnapshot(draftData);
          if (committedBillId) {
            return await openCommittedBillInsteadOfStaleDraft(committedBillId);
          }
          workRestoredRef.current = true;
          await loadDraftData(draftData);
          notifyWorkRestored(draftData);
          return true;
        }

        return false;
      } finally {
        entryPersistenceBlockedRef.current = false;
        setIsRestoringDraft(false);
      }
    },
    [
      currentOrganization?.id,
      user?.id,
      hasDraft,
      draftData,
      location.state?.editBillId,
      location.state?.loadDraft,
      readPersistedSnapshot,
      shouldDeferRestoreForNewBill,
      loadDraftData,
      deleteDraft,
      notifyWorkRestored,
      findCommittedBillForDraftSnapshot,
      openCommittedBillInsteadOfStaleDraft,
    ],
  );

  // Show restoring hint on F5 before async IDB read completes.
  useLayoutEffect(() => {
    if (location.state?.newBill || location.state?.editBillId) return;
    if (draftDiscardedExternallyRef.current) return;
    if (lineItems.length > 0 || workRestoredRef.current) return;
    const orgId = currentOrganization?.id;
    const userId = user?.id;
    if (!orgId || !userId) return;
    if (
      isTabCachePaneMounted(resolveTabCachePath("purchase-entry")) &&
      !wasPurchaseEntryRemount(location.key)
    ) {
      return;
    }
    if (hasPurchaseEntryDraftInBrowser(orgId, userId) || readPurchaseEntryDraftMeta(orgId, userId)) {
      setIsRestoringDraft(true);
    }
  }, [currentOrganization?.id, user?.id, lineItems.length, location.state?.newBill, location.key]);

  // Restore exactly once per real mount. Re-running on focus/auth-refresh caused
  // the "Restoring your bill…" banner to flash on minimize-restore (Sales Invoice
  // does not have this hook). The restore callback is always-current via ref.
  const restorePersistedWorkRef = useRef(restorePersistedWork);
  restorePersistedWorkRef.current = restorePersistedWork;
  const mountRestoreHadIdentityRef = useRef(false);
  useLayoutEffect(() => {
    mountRestoreHadIdentityRef.current = Boolean(currentOrganization?.id && user?.id);
    void restorePersistedWorkRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If the pane mounts before auth/org context is ready, retry once as soon as
  // identity arrives. This preserves hard-refresh recovery without focus reloads.
  useLayoutEffect(() => {
    if (mountRestoreHadIdentityRef.current) return;
    if (!currentOrganization?.id || !user?.id) return;
    mountRestoreHadIdentityRef.current = true;
    if (lineItemsCountRef.current === 0) void restorePersistedWorkRef.current();
  }, [currentOrganization?.id, user?.id]);

  // When draft metadata first arrives after mount (DB draft loaded async), try once.
  const draftMetaArrivedRef = useRef(false);
  useEffect(() => {
    if (draftMetaArrivedRef.current) return;
    if (!hasDraft || !draftData) return;
    draftMetaArrivedRef.current = true;
    void restorePersistedWorkRef.current();
  }, [hasDraft, draftData]);

  useEntryViewportSync();

  // Keep flush-on-unmount in sync; defer on large bills to avoid blocking paint.
  useLayoutEffect(() => {
    if (skipSnapshotEffectRef.current) {
      skipSnapshotEffectRef.current = false;
      return;
    }
    latestSnapshotRef.current = buildEntrySnapshot();
  }, [buildEntrySnapshot, lineItems.length]);

  // A saved bill opened just to view/check (nothing changed) is not unsaved work:
  // keep no browser/DB draft for it, and remove one left over from an earlier view.
  const draftForBillRef = useRef<string | null>(null);
  draftForBillRef.current =
    hasDraft && (draftData as PurchaseEntrySnapshot | null)?.isEditMode
      ? ((draftData as PurchaseEntrySnapshot).editingBillId ?? null)
      : null;
  const dropUnchangedEditDraft = useCallback(
    (snapshot: PurchaseEntrySnapshot | null) => {
      updateCurrentData(null);
      clearEntrySession();
      if (snapshot?.editingBillId && draftForBillRef.current === snapshot.editingBillId) {
        draftForBillRef.current = null;
        void deleteDraft();
      }
    },
    [updateCurrentData, clearEntrySession, deleteDraft],
  );

  // Debounced auto-save — prevents JSON serializing 1000+ items on every keystroke
  useEffect(() => {
    if (importJustAppliedRef.current) {
      importJustAppliedRef.current = false;
      return;
    }
    if (draftDiscardedExternallyRef.current || purchaseSaveFinalizedRef.current) return;

    const snapshot = buildEntrySnapshot();
    latestSnapshotRef.current = snapshot;

    if (autoSaveDebounceRef.current) clearTimeout(autoSaveDebounceRef.current);
    autoSaveDebounceRef.current = setTimeout(() => {
      if (purchaseSaveFinalizedRef.current || draftDiscardedExternallyRef.current) return;
      if (isPurchaseEditSnapshotUnchanged(snapshot)) {
        dropUnchangedEditDraft(snapshot);
        return;
      }
      if (snapshot) {
        updateCurrentData(snapshot);
        persistEntrySession(snapshot);
      } else {
        updateCurrentData(null);
        clearEntrySession();
      }
    }, lineItems.length > 200 ? 1500 : 400);
    return () => {
      if (autoSaveDebounceRef.current) clearTimeout(autoSaveDebounceRef.current);
    };
  }, [
    buildEntrySnapshot,
    lineItems.length,
    updateCurrentData,
    persistEntrySession,
    clearEntrySession,
    dropUnchangedEditDraft,
  ]);

  const flushEntryPersistence = useCallback(() => {
    if (draftDiscardedExternallyRef.current || purchaseSaveFinalizedRef.current) {
      updateCurrentData(null);
      clearEntrySession();
      return;
    }
    // Never wipe browser draft while line items are being loaded/restored — tab switch
    // during async restore used to clear the good snapshot and leave orphan variants.
    if (entryPersistenceBlockedRef.current || isInitializingEditRef.current) {
      const snapshot = (latestSnapshotRef.current ?? buildEntrySnapshot()) as PurchaseEntrySnapshot | null;
      if (snapshot?.lineItems?.length && !isPurchaseEditSnapshotUnchanged(snapshot)) {
        latestSnapshotRef.current = snapshot;
        persistEntrySession(snapshot);
      }
      return;
    }
    const snapshot = (latestSnapshotRef.current ?? buildEntrySnapshot()) as PurchaseEntrySnapshot | null;
    if (isPurchaseEditSnapshotUnchanged(snapshot)) {
      dropUnchangedEditDraft(snapshot);
      return;
    }
    if (snapshot?.lineItems && Array.isArray(snapshot.lineItems) && snapshot.lineItems.length > 0) {
      latestSnapshotRef.current = snapshot;
      updateCurrentData(snapshot);
      persistEntrySession(snapshot);
      void saveDraft(snapshot, false);
      return;
    }
    updateCurrentData(null);
    clearEntrySession();
  }, [buildEntrySnapshot, updateCurrentData, persistEntrySession, clearEntrySession, saveDraft, dropUnchangedEditDraft]);

  const clearNewBillNavigation = useCallback(() => {
    if (!location.state?.newBill) return;
    markPurchaseEntryNavHandled(location.key);
    // Use raw router navigate — orgNavigate would double-prefix /:orgSlug on location.pathname.
    routerNavigate(location.pathname, {
      replace: true,
      state: omitNewBillNavigationState(location.state),
    });
  }, [location.key, location.pathname, location.state, routerNavigate]);

  const locationKeyRef = useRef(location.key);
  locationKeyRef.current = location.key;

  const flushEntryPersistenceRef = useRef(flushEntryPersistence);
  flushEntryPersistenceRef.current = flushEntryPersistence;

  // Real unmount only — do not mark unmount on visibility effect cleanup (matches Sales Invoice).
  useEffect(() => {
    return () => {
      markPurchaseEntryUnmountNavKey(locationKeyRef.current);
      flushEntryPersistenceRef.current();
    };
  }, []);

  // Tab cache keeps Purchase Entry mounted when Esc navigates away — flush draft on route leave.
  const onPurchaseEntryRouteRef = useRef(location.pathname.includes("/purchase-entry"));
  useEffect(() => {
    const onPurchaseEntry = location.pathname.includes("/purchase-entry");
    const wasOnPurchaseEntry = onPurchaseEntryRouteRef.current;
    onPurchaseEntryRouteRef.current = onPurchaseEntry;
    if (wasOnPurchaseEntry && !onPurchaseEntry) {
      if (autoSaveDebounceRef.current) {
        clearTimeout(autoSaveDebounceRef.current);
        autoSaveDebounceRef.current = null;
      }
      flushEntryPersistenceRef.current();
    }
  }, [location.pathname]);

  // Save when switching browser tabs or closing — do not restore on visible (avoids reload flash).
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushEntryPersistence();
      }
    };
    const onPageHide = () => {
      flushEntryPersistence();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onPageHide);
    };
  }, [flushEntryPersistence]);
  
  // Memoize selectedForPrint as object for O(1) lookup without triggering re-renders
  const selectedForPrintObj = useMemo(
    () => Object.fromEntries([...selectedForPrint].map(id => [id, true])),
    [selectedForPrint]
  );
  
  // Keep the visible row window in sync when lines are added (draft restore can leave
  // visibleItemCount at 1 while lineItems grows — totals update but rows stay hidden).
  useEffect(() => {
    setVisibleItemCount((prev) => {
      if (lineItems.length === 0) return 100;
      if (lineItems.length <= 200) return Math.max(prev, lineItems.length);
      if (prev < lineItems.length) {
        return Math.min(prev + ITEMS_PER_PAGE, lineItems.length);
      }
      return prev;
    });
  }, [lineItems.length]);

  // Warm Add Product dialog chunk as soon as Purchase Entry mounts so the
  // dialog opens instantly. We also kick an immediate prefetch (not just idle)
  // because on slow machines users hit "Add Product" before the idle callback
  // fires, which used to leave them staring at "Loading product form…".
  useEffect(() => {
    prefetchProductEntryDialog();
    return scheduleIdleWork(() => prefetchProductEntryDialog(), {
      minDelay: 0,
      timeout: 15_000,
    });
  }, []);

  // Start auto-save once on mount. The useDraftSave hook itself persists the
  // latest currentDataRef on unmount and respects draftClearedRef, so we must
  // NOT re-save here on every dep change — doing so used to fire the cleanup
  // with stale closure values right after a successful save (deleteDraft +
  // setLineItems([])), re-creating the draft from the bill that was just saved.
  // That caused old saved bills to reappear in Drafts and recent unsaved
  // entries to be overwritten.
  useEffect(() => {
    startAutoSave();
    return () => {
      stopAutoSave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Barcode duplicate warning check — quiet background scan (no blocking overlay on edit/scroll).
  // Overlay was misleading: scroll only reveals rows; the scan is for row warnings / save safety.
  useEffect(() => {
    if (barcodeCheckTimerRef.current) clearTimeout(barcodeCheckTimerRef.current);
    if (!currentOrganization?.id || lineItems.length === 0) {
      setBarcodeWarnings(new Map());
      return;
    }

    const debounceMs = lineItems.length > 200 ? 1500 : 600;
    barcodeCheckTimerRef.current = setTimeout(async () => {
      const items = lineItemsForBarcodeCheckRef.current;
      const orgSeries = {
        organizationNumber: currentOrganization.organization_number,
      };
      const barcodesToCheck = items.filter(
        (item) =>
          item.barcode &&
          item.barcode.length > 6 &&
          shouldFlagPurchaseBarcodeDuplicate(item.barcode, orgSeries),
      );
      const uniqueBarcodes = [...new Set(barcodesToCheck.map((item) => item.barcode as string))];
      const checkGen = ++barcodeCheckGenRef.current;
      let barcodeLookup = new Map<string, BarcodeDuplicateMatch[]>();

      if (uniqueBarcodes.length > 0) {
        try {
          barcodeLookup = await fetchBarcodeDuplicateLookup(
            currentOrganization.id,
            uniqueBarcodes,
          );
        } catch (err) {
          console.error("[PurchaseEntry] Batched barcode validation failed:", err);
        }
      }

      if (checkGen !== barcodeCheckGenRef.current) return;

      setBarcodeWarnings(
        buildBarcodeDuplicateWarnings(
          items,
          barcodeLookup,
          isEditModeForBarcodeCheckRef.current,
          originalLineItemsForBarcodeCheckRef.current,
          orgSeries,
        ),
      );
    }, debounceMs);

    return () => {
      if (barcodeCheckTimerRef.current) clearTimeout(barcodeCheckTimerRef.current);
    };
  }, [lineItems.length, currentOrganization?.id, currentOrganization?.organization_number]);

  const { data: settings } = useSettings();
  const productFieldSettings = useProductFieldSettings();
  const photoImportOn = isPhotoImportEnabled(settings?.purchase_settings);

  // Buying in cases (supermarket go-live, Nov 2026): the pack unit of each item on the bill
  // (Product Entry → Units: 1 CASE = 24 PCS). Supermarket shops and Industrial mode only, so
  // other shops make no extra read. Lines still save pieces and the rate per piece.
  const industrialModeForPacks = useIndustrialMode();
  const packUnitsWanted =
    industrialModeForPacks.enabled || isSupermarket(settings as BusinessTypeSettings | null | undefined);
  const [packUnitsByProduct, setPackUnitsByProduct] = useState<Record<string, PackUnit | null>>({});
  const packUnitsRequestedRef = useRef<Set<string>>(new Set());
  const packUnitsUnavailableRef = useRef(false);
  useEffect(() => {
    if (!packUnitsWanted || packUnitsUnavailableRef.current || !currentOrganization?.id) return;
    const missing = [...new Set(lineItems.map((l) => l.product_id).filter(Boolean))].filter(
      (id) => !packUnitsRequestedRef.current.has(id),
    );
    if (missing.length === 0) return;
    missing.forEach((id) => packUnitsRequestedRef.current.add(id));
    const orgId = currentOrganization.id;
    void fetchInIdBatches<{ id: string; alt_uom: string | null; alt_uom_factor: number | null }>(missing, (batch) =>
      supabase
        .from("products")
        .select("id, alt_uom, alt_uom_factor")
        .eq("organization_id", orgId)
        .in("id", batch)
        .order("id") as never,
    )
      .then((rows) => {
        setPackUnitsByProduct((prev) => {
          const next = { ...prev };
          for (const id of missing) next[id] = null;
          for (const r of rows) next[r.id] = packUnitOf(r);
          return next;
        });
      })
      .catch(() => {
        // Columns not there (Industrial SQL not run): no pack units, never an error at entry.
        packUnitsUnavailableRef.current = true;
      });
  }, [packUnitsWanted, lineItems, currentOrganization?.id]);

  // Packet barcodes (Settings → Purchase, SQL 217): each line's "Pcs/Pkt" box shows the item's
  // pieces per packet. Other shops make no extra read.
  const packetBarcodesOn = readPacketBarcodesEnabled((settings as { purchase_settings?: unknown } | null)?.purchase_settings);
  const packPcsRequestedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!packetBarcodesOn || !currentOrganization?.id) return;
    const missing = [
      ...new Set(lineItems.filter((l) => l.sku_id && l.pack_pcs === undefined).map((l) => l.sku_id)),
    ].filter((id) => !packPcsRequestedRef.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => packPcsRequestedRef.current.add(id));
    void fetchPackPcsBySku(supabase as unknown as PurchasePackPcsDb, currentOrganization.id, missing)
      .then((bySku) => {
        setLineItems((prev) =>
          prev.map((l) => {
            if (l.pack_pcs !== undefined || !bySku.has(l.sku_id)) return l;
            const v = bySku.get(l.sku_id) ?? "";
            return { ...l, pack_pcs: v, pack_pcs_loaded: v };
          }),
        );
      })
      .catch(() => {
        // Column not there yet (SQL 217 not run): the boxes start empty.
      });
  }, [packetBarcodesOn, lineItems, currentOrganization?.id]);

  /** Pcs/Pkt boxes go on the items after the bill (the save itself is unchanged); a failure only warns. */
  const saveLinePackPcs = async (lines: readonly LineItem[]) => {
    const orgId = currentOrganization?.id;
    if (!packetBarcodesOn || !orgId) return;
    const changed = lines.filter((l) => l.pack_pcs !== undefined && (l.pack_pcs || "") !== (l.pack_pcs_loaded ?? ""));
    if (changed.length === 0) return;
    try {
      await savePackPcsForLines(supabase as unknown as PurchasePackPcsDb, orgId, changed);
    } catch (err) {
      toast({
        title: "Bill saved — pieces per packet not saved",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  /** Org flag only — drives search grouping MRP splits (independent of column visibility). */
  const purchaseShowMrp = (settings?.purchase_settings as any)?.show_mrp === true;
  /** Settings > Purchase "discount before GST" OFF → GST on full amount, discount after GST. */
  /** Settings > Purchase "Margin columns" + user column right: MARGIN ₹ / % after TOTAL. */
  const showMarginCols =
    (settings?.purchase_settings as any)?.show_margin_columns === true && showPurCol.margin;
  const purchaseDiscountAfterGst = (settings?.purchase_settings as any)?.discount_after_gst === true;
  const trackBatchExpiry = readExpirySettings(settings).trackOnPurchase;
  const showMrp = purchaseShowMrp && showPurCol.mrp;
  // HSN column (as Sale Bill): user column right, and off when Settings → product fields hides HSN.
  const showHsnCol = showPurCol.hsn && productFieldSettings.hsn_code?.enabled !== false;
  const hsnColLabel = productFieldSettings.hsn_code?.label?.trim() || "HSN";
  // Settings → Purchase "Drag to reorder bill columns": this user's order of the columns after
  // ITEM NAME (normal lines table) and after Product name (Excel-style sheet).
  const purchaseColDragOn = isBillColumnDragOn((settings as { purchase_settings?: unknown } | null)?.purchase_settings);
  const purchaseCols = useBillColumnOrder<PurchaseMovableCol>(
    "purchase",
    PURCHASE_MOVABLE_COLS,
    currentOrganization?.id,
    user?.id,
    purchaseColDragOn,
  );
  const accountingEngineOn = isAccountingEngineEnabled(settings as { accounting_engine_enabled?: boolean } | null);
  
  // Barcode mode: 'auto' (default) or 'scan' (manual/manufacturer barcode)
  // 'none': wholesale, no barcodes (src/lib/noBarcodeMode.ts).
  const barcodeMode = readBarcodeMode(settings as never);
  const isAutoBarcode = isAutoBarcodeMode(barcodeMode);
  const noBarcodeMode = barcodeMode === 'none';
  const noBarcodeModeRef = useRef(noBarcodeMode);
  noBarcodeModeRef.current = noBarcodeMode;

  // Settings → Purchase → Excel-style purchase entry (Dec 2026, wholesale distributors): a new
  // bill's items are typed in a sheet (src/components/purchase/PurchaseExcelSheet.tsx); typed
  // items are made in Product Master when the bill saves. Off: this screen is unchanged. A saved
  // bill opened again (Edit, Last, Previous / Next) shows in the sheet too (Tausif, Dec 2026).
  const sheetSettingOn = isPurchaseSheetEnabled(settings);
  const [sheetView, setSheetViewState] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SHEET_VIEW_STORAGE_KEY) !== "normal";
    } catch {
      return true;
    }
  });
  const sheetActive = sheetSettingOn && sheetView;
  // The toolbar row cell where the item sheet shows its title and Columns button.
  const [sheetToolbarEl, setSheetToolbarEl] = useState<HTMLDivElement | null>(null);
  const [sheetRowErrors, setSheetRowErrors] = useState<Record<string, string>>({});
  const setSheetView = (on: boolean) => {
    if (!on && lineItemsRef.current.some(isSheetNewLine)) {
      toast({
        title: "New items are in the sheet",
        description: "Save the bill (or remove the rows marked NEW) before switching to the normal screen.",
      });
      return;
    }
    setSheetViewState(on);
    try {
      window.localStorage.setItem(SHEET_VIEW_STORAGE_KEY, on ? "sheet" : "normal");
    } catch {
      /* this visit only */
    }
  };
  const purchaseDefaults = settings?.purchase_settings as { default_tax_rate?: number; default_uom?: string } | undefined;
  const makeSheetLine = useCallback(
    (fields: Partial<LineItem>, tempId: string): LineItem => ({
      temp_id: tempId,
      product_id: "",
      sku_id: "",
      product_name: "",
      size: "",
      qty: 0,
      pur_price: 0,
      sale_price: 0,
      mrp: 0,
      gst_per: Number(purchaseDefaults?.default_tax_rate) || 0,
      hsn_code: "",
      barcode: "",
      discount_percent: 0,
      line_total: 0,
      uom: purchaseDefaults?.default_uom || undefined,
      ...fields,
    }),
    [purchaseDefaults?.default_tax_rate, purchaseDefaults?.default_uom],
  );

  /**
   * Save, Excel-style sheet: rows checked, then the typed items made in Product Master (sizes a
   * product already has are used), their ids put on the lines. Null: nothing saved (told why).
   * Items already made stay made, so saving again uses them.
   */
  const makeSheetItems = async (lines: LineItem[]): Promise<LineItem[] | null> => {
    const requireHsn = productFieldSettings.hsn_code?.enabled !== false;
    const problems = sheetLineProblems(lines, { requireHsn });
    if (problems.length > 0) {
      // Rows with a problem get a red mark, and their empty / wrong cells go red in the sheet.
      const marked: Record<string, string> = {};
      lines.forEach((l, i) => {
        const p = problems.find((m) => m.startsWith(`Row ${i + 1}:`));
        if (p) marked[l.temp_id] = p;
      });
      setSheetRowErrors(marked);
      toast({ title: "Fill the sheet first", description: problems.slice(0, 4).join(" · "), variant: "destructive", duration: 10000 });
      return null;
    }
    if (!lines.some(isSheetNewLine) || !currentOrganization?.id) return lines;
    const { rows, indexes } = sheetLinesToMasterRows(lines);
    const results = await saveProductMasterRows(supabase as unknown as ProductMasterDb, currentOrganization.id, rows, {
      defaultGst: Number(purchaseDefaults?.default_tax_rate) || 0,
      defaultUom: purchaseDefaults?.default_uom || "NOS",
      organizationNumber: (currentOrganization as { organization_number?: number } | null)?.organization_number,
      reuseExistingSizes: true,
      noBarcode: noBarcodeMode,
    });
    const { lines: made, errors } = applySheetProductResults(lines, indexes, results);
    setLineItems(made);
    lineItemsRef.current = made;
    void invalidateProductDashboardQueries(queryClient, currentOrganization.id);
    const failed: Record<string, string> = {};
    made.forEach((l) => {
      if (isSheetNewLine(l)) failed[l.temp_id] = errors.find((e) => e.startsWith(`Row ${made.indexOf(l) + 1}:`)) ?? "Not made";
    });
    setSheetRowErrors(failed);
    if (errors.length > 0) {
      toast({
        title: `${errors.length} item${errors.length === 1 ? "" : "s"} could not be made`,
        description: errors.slice(0, 4).join(" · "),
        variant: "destructive",
        duration: 12000,
      });
      return null;
    }
    return made;
  };
  // Settings → Purchase → Same barcode series (Patel R Choice, Dec 2026): a product keeps the
  // barcode it was first bought / imported with on every repeat purchase. A new sale price or
  // MRP becomes a second price under the SAME barcode (old stock keeps its price), as for
  // manufacturer codes; POS asks which price when a barcode has more than one.
  const sameBarcodeSeriesEnabled = readSameBarcodeSeries(settings);
  const sameBarcodeSeriesRef = useRef(sameBarcodeSeriesEnabled);
  sameBarcodeSeriesRef.current = sameBarcodeSeriesEnabled;
  // Picking an existing product: keep its row (no new row / barcode) for manufacturer codes,
  // always in a no-barcode (wholesale) shop — one stock row per colour — and with Same barcode series.
  const keepSameRowOnSelect = (v: { barcode_source?: string | null; barcode?: string | null }) =>
    noBarcodeMode ||
    sameBarcodeSeriesEnabled ||
    isNoBarcodeVariant(v) ||
    shouldReuseExistingBarcodeOnPurchaseSelect(v);

  // Detect if a barcode was system-generated (belongs to this org's auto series)
  // System barcodes: orgNumber * 10000000 + sequence (e.g., org #9 → 90001001, 90001002...)
  // Branded/universal barcodes (Jockey, Rupa etc.) won't match this pattern
  const isSystemGeneratedBarcode = (barcode: string | null | undefined): boolean => {
    if (!barcode || !currentOrganization?.organization_number) return false;
    const num = parseInt(barcode, 10);
    if (isNaN(num)) return false;
    const orgNum = currentOrganization.organization_number;
    const rangeStart = orgNum * 10000000;
    const rangeEnd = (orgNum + 1) * 10000000;
    return num >= rangeStart && num < rangeEnd;
  };

  // Helper: create a NEW variant (+ barcode). Used when selecting an existing product
  // as a template so purchase prices/barcode never mutate the old master SKU.
  const createNewVariantWithBarcode = async (source: {
    product_id: string; size: string; color?: string;
    pur_price?: number; sale_price?: number; mrp?: number;
    barcode?: string;
  }): Promise<{ id: string; barcode: string; reused?: boolean } | null> => {
    try {
      const excludeSkuIds = draftSkuGuardRef.current.exclude(
        lineItemsRef.current.map((row) => row.sku_id),
      );
      const reusedBarcode = source.barcode?.trim() || "";
      // No-barcode (wholesale) shop: one row per product + colour + size. Use the live one, or
      // make it without a barcode — never a generated barcode or a second row.
      if (noBarcodeMode && !reusedBarcode && currentOrganization?.id) {
        const { data: live } = await supabase
          .from("product_variants")
          .select("id, barcode, size, color")
          .eq("organization_id", currentOrganization.id)
          .eq("product_id", source.product_id)
          .is("deleted_at", null)
          .limit(200);
        const norm = (v: string | null | undefined) => (v || "").trim().toUpperCase();
        const same = (live ?? []).find(
          (r: { size: string | null; color: string | null }) =>
            norm(r.size) === norm(source.size) && norm(r.color) === norm(source.color),
        ) as { id: string; barcode: string | null } | undefined;
        if (same) return { id: same.id, barcode: (same.barcode || "").trim(), reused: true };
        const { data: created, error: createError } = await supabase
          .from("product_variants")
          .insert({
            organization_id: currentOrganization.id,
            product_id: source.product_id,
            size: source.size || "",
            color: source.color || "",
            barcode: "",
            barcode_source: NO_BARCODE_SOURCE,
            pur_price: source.pur_price || 0,
            sale_price: source.sale_price || 0,
            mrp: source.mrp || 0,
            stock_qty: 0,
            active: true,
          })
          .select("id")
          .single();
        if (createError) throw createError;
        draftSkuGuardRef.current.add(created.id);
        return { id: created.id, barcode: "" };
      }
      if (reusedBarcode) {
        const { data: newVariant, error } = await supabase
          .from("product_variants")
          .insert({
            organization_id: currentOrganization!.id,
            product_id: source.product_id,
            size: source.size || "",
            color: source.color || "",
            barcode: reusedBarcode,
            barcode_source: "external",
            pur_price: source.pur_price || 0,
            sale_price: source.sale_price || 0,
            mrp: source.mrp || 0,
            stock_qty: 0,
            active: true,
          })
          .select("id")
          .single();
        if (error) throw error;
        draftSkuGuardRef.current.add(newVariant.id);
        return { id: newVariant.id, barcode: reusedBarcode };
      }

      // Reuse a leftover SKU for this size/colour and recycle the product's other
      // leftovers in one pass (was two loads + two history lookups per size).
      const { reusable } = await reuseOrRecycleGeneratedSkusOnProduct({
        organizationId: currentOrganization!.id,
        productId: source.product_id,
        size: source.size,
        color: source.color,
        excludeSkuIds,
      });
      if (reusable) {
        draftSkuGuardRef.current.add(reusable.id);
        return { ...reusable, reused: true };
      }

      const generated = await generateCentralizedBarcode();
      const { data: newVariant, barcode: newBarcode } = await insertGeneratedProductVariant<{
        id: string;
      }>({
        organization_id: currentOrganization!.id,
        product_id: source.product_id,
        size: source.size || "",
        color: source.color || "",
        barcode: generated,
        barcode_source: "generated",
        pur_price: source.pur_price || 0,
        sale_price: source.sale_price || 0,
        mrp: source.mrp || 0,
        stock_qty: 0,
        active: true,
      });
      draftSkuGuardRef.current.add(newVariant.id);
      return { id: newVariant.id, barcode: newBarcode };
    } catch (error: any) {
      console.error("Failed to create new variant:", error);
      toast({
        title: "Could not create new product line",
        description: error.message || "Old product was left unchanged. Try again.",
        variant: "destructive",
      });
      return null;
    }
  };

  /** When Same Barcode Series is OFF: always fork a new SKU so select≠update master. */
  const forkVariantForPurchaseLine = async (source: {
    product_id: string;
    size: string;
    color?: string;
    pur_price?: number;
    sale_price?: number;
    mrp?: number;
    /** Manufacturer/scanned code — reused verbatim instead of generating a new one. */
    barcode?: string;
  }): Promise<{ id: string; barcode: string } | null> => {
    // No toast here: the new barcode is already visible on the bill line, and a
    // popup on every add was distracting during fast entry.
    return await createNewVariantWithBarcode(source);
  };
  
  const autoFocusSearch = (settings?.purchase_settings as any)?.auto_focus_search || false;
  const sizeGridReviewMode = (settings?.purchase_settings as any)?.size_grid_review_mode || false;
  const rollWiseMtrEntry = (settings?.purchase_settings as any)?.roll_wise_mtr_entry || false;
  const perPieceBarcodeEnabled = isPerPieceBarcodeEnabled(settings?.purchase_settings);
  // Settings → Purchase → "Size grid: keep brand barcode, scan new sizes" (DEEJAY & SONS, Dec 2026):
  // a branded product's sizes keep their universal code; its new sizes are scanned first.
  const sizeGridBrandBarcodeOn = isSizeGridBrandBarcodeEnabled(settings?.purchase_settings);
  // Wholesale distributor options (Settings → Purchase), all off by default.
  const wholesaleOpts = useMemo(
    () => readWholesalePurchaseOptions(settings?.purchase_settings),
    [settings?.purchase_settings],
  );
  /**
   * Search rows: grouped by product master; one row per name and MRP with "search shows product
   * name only" (25 Dec 2026: one line per MRP, not "MRP ₹2845 – ₹2945").
   */
  const groupedSearchRows = <T extends Parameters<typeof groupPurchaseSearchByProductMaster>[0][number]>(rows: T[]) => {
    if (wholesaleOpts.searchNameOnly) {
      return mergePurchaseSearchByName(groupPurchaseSearchByProductMaster(rows, { showMrp: true }));
    }
    return groupPurchaseSearchByProductMaster(rows, { showMrp: purchaseShowMrp });
  };
  const [newSizeScan, setNewSizeScan] = useState<{
    rows: NewSizeBarcodeRow[];
    resolve: (codes: Record<string, string> | null) => void;
  } | null>(null);
  const requestNewSizeBarcodes = (rows: NewSizeBarcodeRow[]) =>
    new Promise<Record<string, string> | null>((resolve) => setNewSizeScan({ rows, resolve }));
  const finishNewSizeScan = (codes: Record<string, string> | null) => {
    setNewSizeScan((current) => {
      current?.resolve(codes);
      return null;
    });
  };
  /** Scanned codes already on a product of this shop → message per row key. */
  const checkNewSizeBarcodesInShop = async (codes: Record<string, string>) => {
    const problems: Record<string, string> = {};
    if (!currentOrganization?.id) return problems;
    const scanned = [...new Set(Object.values(codes).filter(Boolean))];
    if (scanned.length === 0) return problems;
    const { data, error } = await supabase
      .from("product_variants")
      .select("barcode, size, color, products(product_name)")
      .eq("organization_id", currentOrganization.id)
      .is("deleted_at", null)
      .in("barcode", scanned)
      .limit(500);
    if (error) {
      Object.keys(codes).forEach((key) => {
        problems[key] = "Could not check this barcode. Try again.";
      });
      return problems;
    }
    for (const [key, code] of Object.entries(codes)) {
      const hit = (data ?? []).find((row: { barcode: string | null }) => (row.barcode || "").trim() === code);
      if (!hit) continue;
      const name = (hit as { products?: { product_name?: string } | null }).products?.product_name || "another product";
      const where = [hit.color, hit.size].filter(Boolean).join(" / ");
      problems[key] = `Already on ${name}${where ? ` (${where})` : ""}`;
    }
    return problems;
  };
  
  const focusSearchBar = useCallback(() => {
    if (autoFocusSearch) {
      setTimeout(() => searchInputRef.current?.focus(), 100);
    }
  }, [autoFocusSearch]);
  
  // Check if barcode prompt is enabled (defaults to true if not set)
  const enableBarcodePrompt = !noBarcodeMode && (settings?.bill_barcode_settings as any)?.enable_barcode_prompt !== false;
  
  // Mobile ERP / IMEI mode
  const mobileERPSettings = (() => {
    const productSettings = settings?.product_settings as any;
    const merp = productSettings?.mobile_erp;
    if (!merp?.enabled) return null;
    return {
      enabled: true,
      imei_scan_enforcement: merp.imei_scan_enforcement ?? true,
      locked_size_qty: merp.locked_size_qty ?? true,
      imei_min_length: merp.imei_min_length ?? 4,
      imei_max_length: merp.imei_max_length ?? 25,
      allow_imei_edit_after_save: merp.allow_imei_edit_after_save ?? true,
    };
  })();
  const isMobileERPMode = !!mobileERPSettings?.enabled;
  
  // Check if color field is enabled in product settings
  const isColorFieldEnabled = (() => {
    const productSettings = settings?.product_settings as any;
    if (!productSettings?.fields) return true; // Default to enabled if no settings
    return productSettings.fields.color?.enabled !== false;
  })();

  const [supplierListEnabled, setSupplierListEnabled] = useState(false);
  // Names only, and only after the supplier field is opened. GST/address stay off this list.
  const { data: suppliers = [], refetch: refetchSuppliers } = useQuery({
    queryKey: ["purchase-entry-supplier-options", currentOrganization?.id],
    queryFn: async () => {
      const allSuppliers: { id: string; supplier_name: string }[] = [];
      const PAGE_SIZE = 1000;
      let offset = 0;
      let hasMore = true;

      while (hasMore) {
        const { data, error } = await supabase
          .from("suppliers")
          .select("id, supplier_name")
          .eq("organization_id", currentOrganization?.id)
          .is("deleted_at", null)
          .order("supplier_name")
          .range(offset, offset + PAGE_SIZE - 1);
        if (error) throw error;
        if (data && data.length > 0) {
          allSuppliers.push(...data);
          offset += PAGE_SIZE;
          hasMore = data.length === PAGE_SIZE;
        } else {
          hasMore = false;
        }
      }
      return allSuppliers;
    },
    enabled: !!currentOrganization?.id && (supplierListEnabled || !!billData.supplier_id),
    staleTime: 300000, // 5 minutes - reduces multi-tab load
    refetchOnWindowFocus: false,
  });

  // Fetch last purchase bill for reference
  const { data: lastPurchaseBill } = useQuery({
    queryKey: ["last-purchase-bill", currentOrganization?.id],
    queryFn: () => fetchLastPurchaseBill(currentOrganization!.id),
    enabled: !!currentOrganization?.id && !isEditMode,
    refetchOnWindowFocus: false,
    staleTime: 15000,
  });

  const peekInvoiceQuery = useQuery({
    queryKey: ["peek-next-supplier-invoice", currentOrganization?.id],
    // null while the SQL is not deployed — the client fallback in nextSupplierInvNo handles it.
    queryFn: () => peekNextSupplierInvoiceNumber(currentOrganization!.id),
    enabled: !!currentOrganization?.id && !isEditMode,
    refetchOnWindowFocus: false,
    staleTime: 15000,
  });
  const peekNextSupplierInvNo = peekInvoiceQuery.data;

  const { data: orgSupplierInvoices } = useQuery({
    queryKey: ["org-supplier-invoice-numbers", currentOrganization?.id],
    queryFn: () => fetchAutoSupplierInvoiceNumbers(currentOrganization!.id),
    enabled: !!currentOrganization?.id && !isEditMode && peekInvoiceQuery.isFetched && !peekInvoiceQuery.data,
    refetchOnWindowFocus: false,
    staleTime: 15000,
  });

  // Our org serial (1, 2, 3…) — server peek; ignores old supplier-typed numbers (84948, RV…).
  const nextSupplierInvNo = useMemo(() => {
    if (isEditMode) return undefined;
    return resolveNextSupplierInvoiceNumber(
      peekNextSupplierInvNo,
      orgSupplierInvoices?.map((row) => row.supplier_invoice_no) ?? [],
    );
  }, [isEditMode, peekNextSupplierInvNo, orgSupplierInvoices]);

  // Which saved bill carries the highest auto-generated serial (may be back-dated
  // and therefore hidden behind the dashboard's month filter).
  const autoSerialSourceBill = useMemo(() => {
    if (isEditMode) return null;
    let best: { serial: bigint; software_bill_no: string | null; bill_date: string | null } | null = null;
    for (const row of orgSupplierInvoices ?? []) {
      const raw = String(row.supplier_invoice_no ?? "").trim();
      if (!isPureNumericSupplierInvoice(raw)) continue;
      const serial = BigInt(raw);
      if (!best || serial > best.serial) {
        best = {
          serial,
          software_bill_no: (row as { software_bill_no?: string | null }).software_bill_no ?? null,
          bill_date: (row as { bill_date?: string | null }).bill_date ?? null,
        };
      }
    }
    return best;
  }, [isEditMode, orgSupplierInvoices]);

  // Bill list for Last / Previous / Next. Read the first time "Last" is used, not on every
  // open of the screen (up to 500 rows); Previous / Next only work after "Last".
  const [navListRequested, setNavListRequested] = useState(false);
  const { data: allBillIds } = useQuery({
    queryKey: purchaseBillIdsQueryKey(currentOrganization?.id),
    queryFn: () => fetchPurchaseBillIds(currentOrganization!.id),
    enabled: !!currentOrganization?.id && navListRequested,
    staleTime: 60000,
  });
  /** The navigation list, read now if this is the first use (or it is stale). */
  const ensureBillIds = useCallback(async () => {
    if (!currentOrganization?.id) return [];
    setNavListRequested(true);
    return queryClient.fetchQuery({
      queryKey: purchaseBillIdsQueryKey(currentOrganization.id),
      queryFn: () => fetchPurchaseBillIds(currentOrganization.id),
      staleTime: 60000,
    });
  }, [queryClient, currentOrganization?.id]);

  // Load a purchase bill by ID (edit from dashboard or prev/next navigation)
  const loadBillById = useCallback(async (billId: string, options?: { usePageLoader?: boolean; force?: boolean }) => {
    if (!currentOrganization?.id) return;
    if (isInitializingEditRef.current && !options?.force) return;
    if (!options?.force && loadedEditBillIdRef.current === billId) return;

    isInitializingEditRef.current = true;
    entryPersistenceBlockedRef.current = true;
    loadedEditBillIdRef.current = billId;
    if (options?.usePageLoader) {
      setLoading(true);
    } else {
      setIsLoadingNavBill(true);
    }

    try {
      const existingBill = await fetchPurchaseBillForEdit(currentOrganization.id, billId);

      if ((existingBill as any)?.is_cancelled) {
        loadedEditBillIdRef.current = null;
        toast({
          title: "Cannot Edit Cancelled Bill",
          description: "This bill was cancelled and cannot be edited. Create a new bill or contact admin.",
          variant: "destructive",
        });
        navigate("/purchase-bills");
        return;
      }

      setBillData({
        supplier_id: existingBill.supplier_id || '',
        supplier_name: existingBill.supplier_name,
        supplier_invoice_no: existingBill.supplier_invoice_no || '',
      });
      const loadedAutoGenerated =
        (existingBill as { supplier_inv_auto_generated?: boolean }).supplier_inv_auto_generated === true;
      supplierInvManuallyEditedRef.current = !loadedAutoGenerated;
      supplierInvAutoValueRef.current = loadedAutoGenerated
        ? String(existingBill.supplier_invoice_no ?? '').trim() || null
        : null;
      setSoftwareBillNo(existingBill.software_bill_no || '');
      setBillDate(new Date(existingBill.bill_date));
      setBillEntryAt(getPurchaseBillEntryAt(existingBill as { bill_entry_at?: string | null; created_at?: string }));
      setRoundOff(Number(existingBill.round_off) || 0);
      setOtherCharges(Number(existingBill.other_charges) || 0);
      let loadedBillDiscount = Number(existingBill.discount_amount) || 0;
      setDiscountAmount(loadedBillDiscount);
      setIsDcPurchase(existingBill.is_dc_purchase === true);
      loadedBillWasDcRef.current = existingBill.is_dc_purchase === true;
      setIsBillLocked(existingBill.is_locked === true);

      const itemsData = await fetchPurchaseItemsByBillId(billId);

      const productIds = [...new Set(itemsData.map((item: any) => item.product_id).filter(Boolean))];
      const productDetailsMap = new Map<string, { brand: string; category: string; style: string; color: string; uom: string; requires_imei: boolean }>();
      if (productIds.length > 0) {
        const productsData = await fetchProductsByIds(
          productIds,
          'id, brand, category, style, color, uom, requires_imei',
        );
        productsData.forEach((p: any) => {
          productDetailsMap.set(p.id, {
            brand: p.brand || '',
            category: p.category || '',
            style: p.style || '',
            color: p.color || '',
            uom: p.uom || 'NOS',
            requires_imei: p.requires_imei !== false,
          });
        });
      }

      const loadedItems: LineItem[] = itemsData.map((item: any) => {
        const productDetails = productDetailsMap.get(item.product_id);
        const uom = productDetails?.uom || 'NOS';
        const base = {
          temp_id: item.id,
          product_id: item.product_id,
          sku_id: item.sku_id || '',
          product_name: item.product_name || '',
          brand: resolvePurchaseLineBrand(item.brand, productDetails?.brand),
          category: item.category || productDetails?.category || '',
          color: item.color || productDetails?.color || '',
          style: item.style || productDetails?.style || '',
          size: item.size,
          qty: item.qty,
          pur_price: Number(item.pur_price),
          sale_price: Number(item.sale_price),
          mrp: Number(item.mrp) || 0,
          gst_per: item.gst_per,
          hsn_code: item.hsn_code || '',
          barcode: item.barcode || '',
          discount_percent: 0,
          uom,
          line_total: Number(item.line_total),
          requires_imei: productDetails?.requires_imei !== false,
          batch_no: item.batch_no || '',
          expiry_date: item.expiry_date ? String(item.expiry_date).slice(0, 10) : '',
        } as LineItem;
        const mult = getMtrMultiplier(base);
        const sub = mult * base.pur_price;
        base.line_total = sub * (1 - (base.discount_percent || 0) / 100);
        return base;
      });

      // purchase_items has no DISC % column: the line total is saved after the line discount and
      // the bill's discount_amount holds line discounts + bill discount. Read each line's DISC %
      // back from its saved total and keep only the rest as the bill discount, so a reopened bill
      // shows the discount on the lines it was given on (it used to show 0 on every line and move
      // the whole discount to the footer). Only when the saved numbers agree; else as before.
      {
        const savedBillDiscount = Number(existingBill.discount_amount) || 0;
        const lineDiscounts = itemsData.map((item: any) => {
          const lineItem = loadedItems.find((li) => li.temp_id === item.id);
          if (!lineItem) return { pct: 0, amount: 0 };
          const sub = getMtrMultiplier(lineItem) * lineItem.pur_price;
          const pct = savedPurchaseLineDiscountPercent(sub, Number(item.line_total));
          return { pct, amount: pct > 0 ? roundMoney(sub - Number(item.line_total)) : 0 };
        });
        const lineDiscountTotal = roundMoney(lineDiscounts.reduce((s, d) => s + d.amount, 0));
        if (lineDiscountTotal > 0 && lineDiscountTotal <= savedBillDiscount + 0.05) {
          itemsData.forEach((item: any, idx: number) => {
            const d = lineDiscounts[idx];
            const lineItem = loadedItems.find((li) => li.temp_id === item.id);
            if (!lineItem || !(d.pct > 0)) return;
            lineItem.discount_percent = d.pct;
            lineItem.line_total = Number(item.line_total);
          });
          loadedBillDiscount = Math.max(0, roundMoney(savedBillDiscount - lineDiscountTotal));
          setDiscountAmount(loadedBillDiscount);
        }
      }

      editBaselineHeaderRef.current = buildPurchaseEditBaselineHeader({
        billData: {
          supplier_id: existingBill.supplier_id || '',
          supplier_invoice_no: existingBill.supplier_invoice_no || '',
        },
        softwareBillNo: existingBill.software_bill_no || '',
        billDate: new Date(existingBill.bill_date).toISOString(),
        roundOff: Number(existingBill.round_off) || 0,
        otherCharges: Number(existingBill.other_charges) || 0,
        discountAmount: loadedBillDiscount,
        isDcPurchase: existingBill.is_dc_purchase === true,
      });
      setLineItems(loadedItems);
      setOriginalLineItems(loadedItems.map((item) => ({ ...item })));
      const brandSyncRows = purchaseItemBrandSyncRows(
        itemsData.map((item: { id?: string; brand?: string | null; product_id?: string | null }) => ({
          id: item.id,
          brand: item.brand,
          product_id: item.product_id,
        })),
        new Map(
          [...productDetailsMap.entries()].map(([id, details]) => [id, details.brand]),
        ),
      );
      if (brandSyncRows.length > 0) {
        const brandIds = new Map<string, string[]>();
        for (const row of brandSyncRows) {
          const ids = brandIds.get(row.brand) || [];
          ids.push(row.id);
          brandIds.set(row.brand, ids);
        }
        void syncPurchaseLineBrands(billId, brandIds).then((err) => {
          if (err) console.error("Purchase line brand sync failed:", err);
        });
      }
      editSaveInsertedTempIdsRef.current = new Set();
      confirmedSavedLineRemovalsRef.current = new Set();
      setVisibleItemCount(Math.min(loadedItems.length, 200));
      setIsEditMode(true);
      setEditingBillId(billId);
      setSavedBillId(billId);
      window.history.replaceState({}, '', location.pathname);

      const loadedQty = loadedItems.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
      const headerQty = Number((existingBill as { total_qty?: number }).total_qty) || 0;
      const headerLineCount = Number((existingBill as { total_items?: number }).total_items) || 0;
      if (
        isPurchaseBillLoadIncomplete({
          loadedQty,
          loadedLineCount: loadedItems.length,
          headerQty,
          headerLineCount,
        })
      ) {
        toast({
          title: "Bill lines may be incomplete",
          description: `Loaded ${loadedQty.toLocaleString("en-IN")} qty from ${loadedItems.length.toLocaleString("en-IN")} lines but the bill header shows ${headerQty.toLocaleString("en-IN")} qty. Totals may not match until all lines are present.`,
          variant: "destructive",
        });
      } else if (loadedItems.length > 1000) {
        toast({
          title: "Large bill loaded",
          description: `${loadedItems.length.toLocaleString("en-IN")} line items · scroll the table to view all rows.`,
        });
      }
    } catch (err: any) {
      loadedEditBillIdRef.current = null;
      console.error('Failed to load bill:', err);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to load purchase bill' });
    } finally {
      isInitializingEditRef.current = false;
      entryPersistenceBlockedRef.current = false;
      if (options?.usePageLoader) {
        setLoading(false);
      } else {
        setIsLoadingNavBill(false);
      }
    }
  }, [currentOrganization?.id, toast, navigate, location.pathname]);

  /** Dashboard / barcode "edit this bill" — must override cached draft restore flags. */
  const openPurchaseBillForEdit = useCallback(
    async (billId: string) => {
      if (!currentOrganization?.id || !billId) return;
      workRestoredRef.current = false;
      purchaseSaveFinalizedRef.current = false;
      draftDiscardedExternallyRef.current = false;
      loadedEditBillIdRef.current = null;
      skipSnapshotEffectRef.current = true;
      importJustAppliedRef.current = false;
      pendingImportRef.current = null;
      updateCurrentData(null);
      await deleteDraft();
      clearEntrySession();
      await loadBillById(billId, { usePageLoader: true, force: true });
    },
    [
      clearEntrySession,
      currentOrganization?.id,
      deleteDraft,
      loadBillById,
      updateCurrentData,
    ],
  );

  const handleLastBill = useCallback(() => {
    reportIfFails(
      (async () => {
        const ids = await ensureBillIds();
        if (ids.length === 0) return;
        setNavBillIndex(0);
        await loadBillById(ids[0].id);
      })(),
      "open the bill",
    );
  }, [ensureBillIds, loadBillById]);

  const handlePreviousBill = useCallback(() => {
    if (!allBillIds || navBillIndex === null) return;
    const newIndex = Math.min(navBillIndex + 1, allBillIds.length - 1);
    setNavBillIndex(newIndex);
    reportIfFails(loadBillById(allBillIds[newIndex].id), "open the bill");
  }, [allBillIds, navBillIndex, loadBillById]);

  const handleNextBill = useCallback(() => {
    if (!allBillIds || navBillIndex === null) return;
    const newIndex = Math.max(navBillIndex - 1, 0);
    setNavBillIndex(newIndex);
    reportIfFails(loadBillById(allBillIds[newIndex].id), "open the bill");
  }, [allBillIds, navBillIndex, loadBillById]);

  const openSupplierList = useCallback(() => setSupplierListEnabled(true), []);
  const openAddSupplierDialog = useCallback(() => setShowAddSupplierDialog(true), []);
  const handleSupplierPicked = useCallback(
    (value: string) => {
      const supplier = suppliers.find((s) => s.id === value);
      if (value) supplierBrandDiscountPendingRef.current = value;
      setBillData((prev) => ({ ...prev, supplier_id: value, supplier_name: supplier?.supplier_name || "" }));
    },
    [suppliers],
  );

  const handleSupplierInvoiceNoChange = useCallback((value: string) => {
    supplierInvManuallyEditedRef.current = true;
    setSupplierPaperInvoiceNo(null);
    setBillData((prev) => ({ ...prev, supplier_invoice_no: value }));
  }, []);

  // Auto-populate supplier invoice number for new bills; refresh when another user saves.
  useEffect(() => {
    if (isEditMode || supplierInvManuallyEditedRef.current) return;
    const suggested = nextSupplierInvNo;
    if (!suggested) return;

    setBillData((prev) => {
      const current = prev.supplier_invoice_no.trim();
      if (current && current !== supplierInvAutoValueRef.current) {
        return prev;
      }
      // Keep a value already seeded after save; stale peek cache must not downgrade it.
      if (current && current === supplierInvAutoValueRef.current) {
        return prev;
      }
      if (current === suggested) return prev;
      supplierInvAutoValueRef.current = suggested;
      return { ...prev, supplier_invoice_no: suggested };
    });
  }, [nextSupplierInvNo, isEditMode, supplierInvAutoFillEpoch]);

  // Menu / Alt+B / sidebar "Purchase Entry" — always open a blank new bill (never auto-restore draft).
  useEffect(() => {
    if (!location.state?.newBill) return;
    if (wasPurchaseEntryNavHandled(location.key)) {
      clearNewBillNavigation();
      return;
    }

    if (!confirmDiscardRef.current()) {
      clearNewBillNavigation();
      return;
    }

    draftDiscardedExternallyRef.current = true;
    resetToNewBill();
    clearNewBillNavigation();
  }, [
    location.state?.newBill,
    location.key,
    clearNewBillNavigation,
    resetToNewBill,
  ]);

  // Load bill when opened from dashboard / barcode print "Back to Purchase Bill"
  useLayoutEffect(() => {
    const billId = location.state?.editBillId;
    if (!billId || location.state?.loadDraft) return;
    if (!currentOrganization?.id) return;
    void openPurchaseBillForEdit(billId);
  }, [
    location.state?.editBillId,
    location.state?.loadDraft,
    location.key,
    currentOrganization?.id,
    openPurchaseBillForEdit,
  ]);

  useEffect(() => {
    if (barcodeScanResolveTimerRef.current) {
      clearTimeout(barcodeScanResolveTimerRef.current);
      barcodeScanResolveTimerRef.current = null;
    }

    setGroupBarcodeOffer((prev) =>
      prev && prev.barcode === normalizeProductSearchTerm(searchQuery) ? prev : null,
    );

    if (searchQuery.length < 1) {
      setSearchResults([]);
      setShowSearch(false);
      return;
    }

    // Barcode-shaped queries: try exact barcode first. Product codes like PUG193
    // also match this heuristic — on miss, fall through to name search so the
    // dropdown can show exact product-name matches (and abort stale prefix searches).
    if (looksLikePurchaseBarcodeScan(searchQuery)) {
      searchAbortControllerRef.current?.abort();
      barcodeScanResolveTimerRef.current = setTimeout(() => {
        void (async () => {
          const barcode = normalizeProductSearchTerm(searchQuery);
          barcodeTimerResolvingRef.current = barcode;
          try {
            const variant = await fetchExactBarcodeVariant(barcode);
            if (variant) {
              await resolvePurchaseBarcodeScan(searchQuery, { autoOpenIfMissing: false });
              return;
            }
          } finally {
            if (barcodeTimerResolvingRef.current === barcode) barcodeTimerResolvingRef.current = null;
          }
          await searchProducts(searchQuery);
          // Not in this shop: another shop of the group may have it (PRC product codes).
          await checkGroupBarcodeOffer(barcode);
        })();
      }, 280);
      return () => {
        if (barcodeScanResolveTimerRef.current) {
          clearTimeout(barcodeScanResolveTimerRef.current);
          barcodeScanResolveTimerRef.current = null;
        }
      };
    }

    searchProducts(searchQuery);

    // Short product codes (PRC 126, 196: too short to count as a scan) may be a barcode only
    // another shop of the group has. Look once typing pauses.
    const shortCode = normalizeProductSearchTerm(searchQuery);
    if (isShortNumericProductCode(shortCode)) {
      const timer = setTimeout(() => void checkGroupBarcodeOffer(shortCode), 300);
      return () => clearTimeout(timer);
    }
  }, [searchQuery]);

  // Close product search dropdown when clicking outside (desktop + mobile toolbar search)
  useEffect(() => {
    if (!showSearch) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const root = searchDropdownRef.current;
      if (root && !root.contains(e.target as Node)) {
        setShowSearch(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [showSearch]);

  // Inline search effect for table row
  useEffect(() => {
    if (inlineSearchQuery.length >= 1) {
      searchProductsInline(inlineSearchQuery);
    } else {
      setInlineSearchResults([]);
      if (inlineSearchQuery.length > 0 && inlineSearchQuery.length < 1) {
        setShowInlineSearch(true);
      } else {
        setShowInlineSearch(false);
      }
    }
  }, [inlineSearchQuery]);

  const searchProductsInline = async (query: string) => {
    if (!query || query.length < 1) {
      setInlineSearchResults([]);
      setSelectedInlineIndex(0);
      return;
    }

    try {
      // First, search products by name, brand, and style - include size_group_id
      if (!currentOrganization?.id) return;
      const orgId = currentOrganization.id;
      // A failed name search still lets the barcode search run (as before).
      const matchingProducts = await searchPurchaseProducts(orgId, query).catch(() => [] as PurchaseProductMatch[]);

      const exactNameProducts = restrictProductsToExactNameMatches(
        matchingProducts || [],
        query,
      );
      const scopedProducts = exactNameProducts ?? matchingProducts ?? [];
      const productIds = scopedProducts.map((p) => p.id);
      const sizeGroupIds = [
        ...new Set(
          scopedProducts.map((p) => p.size_group_id).filter(Boolean) as string[],
        ),
      ];

      // Fetch size groups for these products
      let sizeGroupsMap: Record<string, { group_name: string; sizes: string[] }> = {};
      if (sizeGroupIds.length > 0) {
        const sizeGroups = currentOrganization?.id
          ? [...(await getSizeGroupsByIds(queryClient, currentOrganization.id, sizeGroupIds)).values()]
          : [];
        
        if (sizeGroups) {
          sizeGroups.forEach((sg: any) => {
            sizeGroupsMap[sg.id] = { group_name: sg.group_name, sizes: sg.sizes || [] };
          });
        }
      }

      // Then search product_variants by barcode OR matching product IDs
      // Exact name hit: only those products' sizes. Otherwise name hits + barcode contains.
      let data: PurchaseVariantRow[] | null = null;
      let error: unknown = null;
      try {
        data = await searchPurchaseVariants(orgId, {
          query,
          productIds,
          exactNameMatch: !!exactNameProducts,
          limit: 100,
        });
      } catch (e) {
        error = e;
      }

      if (error) throw error;

      // Also fetch size groups for barcode-matched products that weren't in the initial search
      const additionalSizeGroupIds = [...new Set(
        (data || [])
          .map((v: any) => v.products?.size_group_id)
          .filter((id: string) => id && !sizeGroupsMap[id])
      )];
      
      if (additionalSizeGroupIds.length > 0) {
        const additionalSizeGroups = currentOrganization?.id
          ? [...(await getSizeGroupsByIds(queryClient, currentOrganization.id, additionalSizeGroupIds)).values()]
          : [];
        
        if (additionalSizeGroups) {
          additionalSizeGroups.forEach((sg: any) => {
            sizeGroupsMap[sg.id] = { group_name: sg.group_name, sizes: sg.sizes || [] };
          });
        }
      }

      const results = (data || []).map((v: any) => {
        const sizeGroupId = v.products?.size_group_id;
        const sizeGroup = sizeGroupId ? sizeGroupsMap[sizeGroupId] : null;
        const sizeRange = sizeGroup && Array.isArray(sizeGroup.sizes) && sizeGroup.sizes.length > 1
          ? `${sizeGroup.sizes[0]}-${sizeGroup.sizes[sizeGroup.sizes.length - 1]}`
          : sizeGroup?.sizes?.[0] || null;
        
        return {
          id: v.id,
          product_id: v.products?.id || "",
          size: v.size,
          pur_price: v.pur_price,
          sale_price: v.sale_price,
          mrp: v.mrp || 0,
          barcode: v.barcode || "",
          barcode_source: v.barcode_source || "generated",
          product_name: v.products?.product_name || "",
          brand: v.products?.brand || "",
          category: v.products?.category || "",
          color: v.color || v.products?.color || "",
          style: v.products?.style || "",
          gst_per: v.products?.purchase_gst_percent ?? v.products?.gst_per ?? 0,
          hsn_code: v.products?.hsn_code || "",
          size_range: sizeRange,
          size_group_id: sizeGroupId || null,
          size_group_name: sizeGroup?.group_name || null,
          uom: v.products?.uom || 'NOS',
          requires_imei: v.products?.requires_imei !== false,
          purchase_discount_type: v.products?.purchase_discount_type ?? null,
          purchase_discount_value: Number(v.products?.purchase_discount_value) || 0,
          created_at: v.created_at ?? null,
          last_purchase_date: v.last_purchase_date ?? null,
        };
      });

      // Apply smart sorting
      const sortedResults = sortSearchResults(results, query, {
        barcode: 'barcode',
        style: 'style',
        productName: 'product_name',
      });

      // Same barcode series mode: exact barcode match → instant add
      if (sameBarcodeSeriesEnabled && query.trim().length >= 1) {
        const exactMatch = sortedResults.find(
          (r: any) => r.barcode?.toLowerCase() === query.trim().toLowerCase()
        );
        if (exactMatch) {
          setInlineSearchResults([]);
          setShowInlineSearch(false);
          setInlineSearchQuery("");
          await handleProductSelectSameBarcode(exactMatch);
          return;
        }
      }

      setInlineSearchResults(
        groupedSearchRows(sortedResults),
      );
      setSelectedInlineIndex(0);
      setShowInlineSearch(true);
    } catch (error: any) {
      console.error(error);
    }
  };

  const handleInlineProductSelect = async (variant: ProductVariant) => {
    setInlineSearchQuery("");
    setShowInlineSearch(false);
    setInlineSearchResults([]);
    
    if (repurchaseMode) {
      await openRepurchaseDialog(variant.product_id, variant.groupedProductIds);
      return;
    }

    if (entryMode === "grid" || (variant.groupedVariantCount ?? 1) > 1) {
      openSizeGridModal(
        variant.product_id,
        variant.groupedProductIds,
        purchaseGroupTierFilter(variant),
      );
    } else {
      await addInlineRow(variant);
      setTimeout(() => {
        lastQtyInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        lastQtyInputRef.current?.focus();
      }, 100);
    }
  };

  const handleAddNewProductFromInline = () => {
    void openAddProductDialog();
  };

  // Handle product created from dialog - auto-add items with qty to bill
  const handleProductCreated = async (product: {
    id: string;
    product_name: string;
    brand: string | null;
    category: string | null;
    gst_per: number;
    purchase_gst_percent?: number;
    sale_gst_percent?: number;
    hsn_code: string | null;
    color: string | null;
    style?: string | null;
    uom?: string | null;
    purchase_discount_type?: string | null;
    purchase_discount_value?: number | null;
    requires_imei?: boolean;
    variants: any[];
  }) => {
    if (product.id) unsavedProductCandidatesRef.current.add(product.id);
    if (product.variants && product.variants.length > 0) {
      // Check if any variant has purchase_qty > 0 (size-wise qty was entered)
      const variantsWithQty = product.variants.filter((v: any) => (v.purchase_qty || 0) > 0);

      if (variantsWithQty.length > 0) {
        const discountPercentFor = (rate: number) => productPurchaseDiscountPercent(product, rate);

        const newRows = variantsWithQty.map((variant: any) =>
          createLineItemRow({
            product_name: product.product_name,
            product_id: product.id,
            sku_id: variant.id,
            size: variant.size,
            qty: variant.purchase_qty,
            pur_price: variant.pur_price || 0,
            sale_price: variant.sale_price || 0,
            // Existing variant — do not fall back to sale_price (see handleSizeGridConfirm
            // for why: a genuinely 0/unset mrp must stay 0, not get silently written back
            // to the master record as a copy of sale_price on next re-purchase).
            mrp: variant.mrp || 0,
            gst_per: product.purchase_gst_percent ?? product.gst_per ?? 0,
            hsn_code: product.hsn_code || "",
            barcode: variant.barcode || "",
            discount_percent: discountPercentFor(variant.pur_price || 0),
            brand: product.brand || "",
            category: product.category || "",
            color: variant.color || product.color || "",
            style: product.style || "",
            uom: product.uom || 'NOS',
            // Do not default a missing flag to true (IMEI accessories must stay false).
            requires_imei: product.requires_imei === true,
          }),
        );

        let mergedItems: LineItem[] = [];
        setLineItems((prev) => {
          mergedItems = [...prev, ...newRows];
          return mergedItems;
        });
        setVisibleItemCount((prev) =>
          Math.max(prev, mergedItems.length <= 200 ? mergedItems.length : prev + newRows.length),
        );
        skipSnapshotEffectRef.current = true;
        importJustAppliedRef.current = true;
        await persistEntrySnapshotNow({ lineItems: mergedItems });
        invalidatePurchases(currentOrganization?.id);

        // Blur so "1" shortcut works immediately
        (document.activeElement as HTMLElement)?.blur();
      } else {
        // No qty on payload — re-fetch variants (includes barcode_source) rather than
        // trusting the in-memory callback objects, which historically omitted it and
        // caused handleSizeGridConfirm to fork a generated SKU for scanned EANs.
        if (rollWiseMtrEntry && (product as any).uom === 'MTR') {
          const mappedVariants = normalizeSizeGridVariants(
            product.variants.map((v: any) => ({
              id: v.id,
              size: v.size,
              sale_price: v.sale_price,
              pur_price: v.pur_price,
              mrp: v.mrp || 0,
              barcode: v.barcode,
              barcode_source: v.barcode_source || "generated",
              color: v.color || product.color || "",
              stock_qty: v.stock_qty || 0,
              requires_imei: product.requires_imei === true,
            })),
          );
          const uniqueColors = [...new Set(mappedVariants.map((v: any) => v.color || '').filter(Boolean))];
          if (uniqueColors.length === 0) uniqueColors.push(product.color || 'DEFAULT');
          setRollEntryProduct(product);
          setRollEntryColors(uniqueColors);
          setRollEntryRate((product as any).default_pur_price || 0);
          setShowRollEntryDialog(true);
          toast({
            title: "Product Created",
            description: `${product.product_name} created. Enter quantities in the size grid.`,
          });
        } else {
          toast({
            title: "Product Created",
            description: `${product.product_name} created. Enter quantities in the size grid.`,
          });
          await openSizeGridModal(product.id);
        }
      }
    } else {
      toast({
        title: "Product Created",
        description: `${product.product_name} created successfully.`,
      });
    }
  };

  // Check if returning from product creation with new product data
  useEffect(() => {
    const state = location.state as { newProduct?: any; createdSupplier?: any };
    
    if (state?.newProduct) {
      // Auto-add the newly created product
      const product = state.newProduct;
      if (product.variants && product.variants.length > 0) {
        const firstVariant = product.variants[0];
        handleProductSelect({
          id: firstVariant.id,
          product_id: product.id,
          size: firstVariant.size,
          pur_price: firstVariant.pur_price,
          sale_price: firstVariant.sale_price,
          barcode: firstVariant.barcode,
          product_name: product.product_name,
          brand: product.brand || '',
          category: product.category || '',
          color: product.color || '',
          style: product.style || '',
          gst_per: product.purchase_gst_percent ?? product.gst_per,
          hsn_code: product.hsn_code || '',
        });
        
        toast({
          title: "Product Added",
          description: `${product.product_name} has been added to purchase`,
        });
      }
    }

    // Handle supplier creation callback
    if (state?.createdSupplier) {
      const supplier = state.createdSupplier;
      refetchSuppliers();
      setBillData((prev) => ({
        ...prev,
        supplier_id: supplier.id,
        supplier_name: supplier.supplier_name,
      }));
      toast({
        title: "Supplier Selected",
        description: `${supplier.supplier_name} has been selected`,
      });
    }
      
    // Clear the state if any state was present - use window.history to avoid re-prefixing orgSlug
    if (state?.newProduct || state?.createdSupplier) {
      window.history.replaceState({}, '', location.pathname);
    }
  }, [location.state]);


  useEffect(() => {
    const totals = computePurchaseBillTotals(
      lineItems,
      discountAmount,
      otherCharges,
      isDcPurchase,
      purchaseDiscountAfterGst,
    );
    setRoundOff(totals.roundOff);
    setGrossAmount(totals.grossBeforeDiscount);
    setGstAmount(totals.gstAmount);
    setNetAmount(totals.netAmount);
  }, [lineItems, discountAmount, otherCharges, isDcPurchase, purchaseDiscountAfterGst]);

  // When DC Purchase is toggled ON, zero out GST on all existing line items
  useEffect(() => {
    if (isDcPurchase && lineItems.length > 0) {
      const hasNonZeroGst = lineItems.some(item => item.gst_per > 0);
      if (hasNonZeroGst) {
        setLineItems(prev => prev.map(item => ({ ...item, gst_per: 0 })));
        toast({ title: "DC Purchase", description: "Purchase GST set to 0% for all items (No GST)" });
      }
    }
  }, [isDcPurchase]);

  const generateCentralizedBarcode = async (): Promise<string> => {
    try {
      const { data, error } = await supabase.rpc('generate_next_barcode', {
        p_organization_id: currentOrganization?.id
      });
      if (error) throw error;
      return data;
    } catch (error) {
      console.error("Error generating barcode:", error);
      toast({
        title: "Error",
        description: "Failed to generate barcode from database",
        variant: "destructive",
      });
      throw error;
    }
  };

  /** Use the stocked barcode when the SKU already has one. Write a line barcode onto the SKU only when the SKU barcode is empty. Generate only when both are empty. */
  const barcodeForExistingSku = async (skuId: string, displayedBarcode: string): Promise<string> => {
    const shown = displayedBarcode?.trim() || "";
    if (!currentOrganization?.id) return shown;
    const { data } = await supabase
      .from("product_variants")
      .select("barcode")
      .eq("id", skuId)
      .eq("organization_id", currentOrganization.id)
      .maybeSingle();
    const saved = (data?.barcode || "").trim();
    const plan = planExistingSkuBarcodeFill(shown, saved);
    if (plan === "displayed") {
      if (!shown) return shown;
      return writeBarcodeOntoEmptySku(currentOrganization.id, skuId, shown);
    }
    if (plan === "database") return saved;
    if (!isAutoBarcode) return shown;
    const generated = await generateCentralizedBarcode();
    let newBarcode = await ensureFreshGeneratedBarcode(currentOrganization.id, generated);
    const runUpdate = (barcode: string) =>
      supabase
        .from("product_variants")
        .update({ barcode, barcode_source: "generated" })
        .eq("id", skuId)
        .eq("organization_id", currentOrganization.id);
    let { error } = await runUpdate(newBarcode);
    if (error && isBarcodeCollisionError(error)) {
      newBarcode = await ensureFreshGeneratedBarcode(currentOrganization.id, newBarcode);
      const retry = await runUpdate(newBarcode);
      error = retry.error;
    }
    if (error) throw error;
    return newBarcode;
  };

  // AbortController ref to cancel in-flight search requests
  const searchAbortControllerRef = useRef<AbortController | null>(null);

  const mapPurchaseVariantRow = useCallback((data: Record<string, unknown>, barcode: string): ProductVariant => {
    const p = data.products as Record<string, unknown> | null | undefined;
    return {
      id: String(data.id ?? ""),
      product_id: String(p?.id ?? data.product_id ?? ""),
      size: String(data.size ?? ""),
      pur_price: Number(data.pur_price) || 0,
      sale_price: Number(data.sale_price) || 0,
      mrp: Number(data.mrp) || 0,
      barcode: String(data.barcode ?? barcode),
      barcode_source: String(data.barcode_source ?? "generated"),
      product_name: String(p?.product_name ?? ""),
      brand: String(p?.brand ?? ""),
      category: String(p?.category ?? ""),
      color: String(data.color ?? p?.color ?? ""),
      style: String(p?.style ?? ""),
      gst_per: Number(p?.purchase_gst_percent ?? p?.gst_per) || 0,
      hsn_code: String(p?.hsn_code ?? ""),
      uom: String(p?.uom ?? "NOS"),
      requires_imei: p?.requires_imei === true,
      purchase_discount_type: (p?.purchase_discount_type as string | null | undefined) ?? null,
      purchase_discount_value: Number(p?.purchase_discount_value) || 0,
    };
  }, []);

  /**
   * Exact barcode lookup for purchase search-bar scans.
   * Key for "already on this bill": prefer sku_id (variant id); fall back to exact barcode
   * so shared-EAN accessory lines still match.
   */
  const fetchExactBarcodeVariants = useCallback(
    async (rawBarcode: string): Promise<ProductVariant[]> => {
      if (!currentOrganization?.id) return [];
      const barcode = normalizeProductSearchTerm(rawBarcode);
      if (!barcode || barcode.length < 1) return [];

      const orgId = currentOrganization.id;
      // A failed read is treated as "not found" (as before).
      const data = await fetchPurchaseVariantsByBarcode(orgId, barcode).catch(() => [] as PurchaseVariantRow[]);
      if (!data.length) {
        // Extra barcode of an item (Product Dashboard → Extra barcodes): the line takes the
        // item itself, with its main barcode.
        const extraVariantId = await findVariantIdByExtraBarcode(
          supabase as unknown as VariantBarcodesDb,
          orgId,
          barcode,
        );
        if (!extraVariantId) return [];
        const row = await readPurchaseVariantById(orgId, extraVariantId).catch(() => null);
        if (!row) return [];
        const mainBarcode = String((row as { barcode?: string }).barcode ?? "");
        return [mapPurchaseVariantRow(row as Record<string, unknown>, mainBarcode)];
      }
      return data.map((row) => mapPurchaseVariantRow(row as Record<string, unknown>, barcode));
    },
    [currentOrganization?.id, mapPurchaseVariantRow],
  );

  const fetchExactBarcodeVariant = useCallback(
    async (rawBarcode: string): Promise<ProductVariant | null> => {
      const variants = await fetchExactBarcodeVariants(rawBarcode);
      return variants[0] ?? null;
    },
    [fetchExactBarcodeVariants],
  );

  const fetchPurchaseVariantById = useCallback(
    async (variantId: string): Promise<ProductVariant | null> => {
      if (!currentOrganization?.id || !variantId) return null;
      const orgId = currentOrganization.id;
      // A failed read is treated as "not found" (as before).
      const data = await readPurchaseVariantById(orgId, variantId).catch(() => null);
      if (!data) return null;
      const bc = String((data as { barcode?: string }).barcode ?? "");
      return mapPurchaseVariantRow(data as Record<string, unknown>, bc);
    },
    [currentOrganization?.id, mapPurchaseVariantRow],
  );

  const addOrIncrementScannedVariant = useCallback(
    async (
      variant: ProductVariant,
      options?: {
        linePriceOverride?: PurchaseLinePriceSnapshot;
        linkExistingSku?: boolean;
      },
    ) => {
      const linePrices: PurchaseLinePriceSnapshot = options?.linePriceOverride ?? {
        pur_price: variant.pur_price || 0,
        sale_price: variant.sale_price || 0,
        mrp: variant.mrp || 0,
      };

      // Resolve UOM before mutating lines so a second scan never races on stale lineItems.
      let resolvedUom = variant.uom || "NOS";
      if (!variant.uom && variant.product_id) {
        const { data } = await supabase
          .from("products")
          .select("uom")
          .eq("id", variant.product_id)
          .maybeSingle();
        resolvedUom = (data as { uom?: string } | null)?.uom || "NOS";
      }

      type ScanOutcome = "added" | "incremented" | "duplicate_imei" | "missing_requires_imei";
      const scan: { outcome: ScanOutcome } = { outcome: "added" };
      let conflictCode = "";

      setLineItems((prev) => {
        // Serialised (IMEI): the same unit already on the bill (any price) is a duplicate.
        const unitIdx = findPurchaseScanSameUnitIndex(prev, { skuId: variant.id, barcode: variant.barcode });
        if (
          unitIdx >= 0 &&
          purchaseLineNeedsImeiPerUnit(prev[unitIdx], mobileERPSettings)
        ) {
          conflictCode = (prev[unitIdx].barcode || variant.barcode || "").trim();
          scan.outcome = "duplicate_imei";
          return prev;
        }
        // Qty +1 only on the same item's line (and same price when one was picked).
        const idx = findPurchaseScanMergeIndex(prev, {
          skuId: variant.id,
          barcode: variant.barcode,
          salePrice: linePrices.sale_price || 0,
          mrp: linePrices.mrp || 0,
          requirePrice: !!options?.linePriceOverride,
        });
        if (idx >= 0) {
          const item = prev[idx];
          conflictCode = (item.barcode || variant.barcode || "").trim();

          // Data-plumbing: do not default a missing flag (same class of bug as !== false).
          if (item.requires_imei === undefined || item.requires_imei === null) {
            scan.outcome = "missing_requires_imei";
            return prev;
          }

          // Serialised (IMEI): re-scan of the same unit is a duplicate, not qty+1.
          if (purchaseLineNeedsImeiPerUnit(item, mobileERPSettings)) {
            scan.outcome = "duplicate_imei";
            return prev;
          }

          // Accessories: bump qty only. Do not call updateLineItem (avoids IMEI prompt).
          scan.outcome = "incremented";
          return prev.map((row, i) => {
            if (i !== idx) return row;
            return recalcLineTotal({ ...row, qty: (Number(row.qty) || 0) + 1 });
          });
        }

        const newRow = createLineItemRow({
          product_id: variant.product_id,
          sku_id: variant.id,
          product_name: variant.product_name,
          size: variant.size || "",
          qty: 1,
          pur_price: linePrices.pur_price || 0,
          sale_price: linePrices.sale_price || 0,
          mrp: linePrices.mrp || 0,
          gst_per: variant.gst_per || 0,
          hsn_code: variant.hsn_code || "",
          barcode: variant.barcode || "",
          discount_percent: productPurchaseDiscountPercent(variant, linePrices.pur_price || 0),
          brand: variant.brand || "",
          category: variant.category || "",
          color: variant.color || "",
          style: variant.style || "",
          uom: resolvedUom,
          requires_imei: variant.requires_imei === true,
          ...(options?.linkExistingSku ? { linkExistingSku: true } : {}),
        });
        const next = [...prev, newRow];
        setVisibleItemCount((vc) =>
          Math.max(vc, next.length <= 200 ? next.length : vc + 1),
        );
        return next;
      });

      if (scan.outcome === "duplicate_imei") {
        toast({
          title: "Already on bill",
          description: `IMEI ${conflictCode} is already on this bill.`,
          variant: "destructive",
        });
        return;
      }

      if (scan.outcome === "missing_requires_imei") {
        console.warn(
          "[PurchaseEntry] barcode re-scan: line item missing requires_imei — refusing to default",
          { sku_id: variant.id, barcode: conflictCode },
        );
        toast({
          title: "Cannot update line",
          description: `Product flag requires_imei is missing on this bill line (${conflictCode || "no barcode"}). Re-add the product instead of scanning again.`,
          variant: "destructive",
        });
        return;
      }

      if (scan.outcome === "incremented") {
        toast({
          title: "Qty updated",
          description: `${variant.product_name} — quantity increased`,
        });
        return;
      }

      // Settings → Purchase "Auto focus on product search": the cursor goes back to the
      // search bar for the next scan (callers call focusSearchBar); don't pull it into QTY.
      if (autoFocusSearch) {
        setTimeout(() => {
          lastQtyInputRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          searchInputRef.current?.focus();
        }, 120);
        return;
      }

      setTimeout(() => {
        lastQtyInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        lastQtyInputRef.current?.focus();
        lastQtyInputRef.current?.select();
      }, 120);
    },
    [toast, createLineItemRow, mobileERPSettings, autoFocusSearch],
  );

  /**
   * Common barcode series (SQL 186): copy the product another shop of the group has on this
   * barcode into this shop (same barcode, stock 0). True when the barcode is now in this shop.
   */
  const loadGroupBarcodeProduct = useCallback(
    async (barcode: string): Promise<boolean> => {
      const orgId = currentOrganization?.id;
      if (!orgId) return false;
      setGroupBarcodeLoading(true);
      try {
        const res = await groupProductByBarcode(
          supabase as unknown as OrgGroupBarcodesDb,
          orgId,
          barcode,
          true,
        );
        if (!res) return false;
        if (res.status === "loaded") {
          toast({
            title: "Product loaded from " + (res.shop || "the other shop"),
            description: `${res.product_name || "Barcode " + res.barcode} (barcode ${res.barcode}) is now in this shop.`,
          });
        }
        return res.status === "loaded" || res.status === "in_shop";
      } catch (e) {
        toast({
          title: "Could not load the product",
          description: e instanceof Error ? e.message : String(e),
          variant: "destructive",
        });
        return false;
      } finally {
        setGroupBarcodeLoading(false);
        setGroupBarcodeOffer(null);
      }
    },
    [currentOrganization?.id, toast],
  );

  const resolvePurchaseBarcodeScan = useCallback(
    async (
      rawQuery: string,
      options?: { autoOpenIfMissing?: boolean },
    ) => {
      const barcode = normalizeProductSearchTerm(rawQuery);
      if (!barcode || !currentOrganization?.id) return;

      setSearchResults([]);
      setShowSearch(false);

      let variants = await fetchExactBarcodeVariants(barcode);
      if (variants.length === 0 && (await loadGroupBarcodeProduct(barcode))) {
        variants = await fetchExactBarcodeVariants(barcode);
      }
      if (variants.length > 0) {
        if (variants.length === 1) {
          setSearchQuery("");
          resetSearchInputScanTiming();
          await addOrIncrementScannedVariant(variants[0]);
          focusSearchBar();
          return;
        }

        const picker = resolveBarcodeScanPicker(
          variants.map((variant) => ({
            product: { product_name: variant.product_name },
            variant,
          })),
          () => true,
        );

        if (picker.showMrpDialog) {
          setSearchQuery("");
          resetSearchInputScanTiming();
          const choices = picker.mrpDialogChoices.map((m) => m.variant);
          setMrpTierPicker({ barcode, choices });
          // Show real stock on each card (the scan lookup does not load it).
          void supabase
            .from("product_variants")
            .select("id, stock_qty")
            .in("id", choices.map((c) => c.id))
            .then(({ data }) => {
              if (!data) return;
              const stockById = Object.fromEntries(data.map((r) => [r.id, Number(r.stock_qty) || 0]));
              setMrpTierPicker((prev) => (prev && prev.barcode === barcode ? { ...prev, stockById } : prev));
            });
          return;
        }

        if (picker.showProductPicker) {
          setSearchQuery(barcode);
          setSearchResults(picker.productPickerChoices.map((m) => m.variant));
          setShowSearch(true);
          resetSearchInputScanTiming();
          return;
        }

        if (picker.autoPick) {
          setSearchQuery("");
          resetSearchInputScanTiming();
          await addOrIncrementScannedVariant(picker.autoPick.variant);
          focusSearchBar();
          return;
        }
      }

      // Not in master — auto-open only for a confirmed hardware scan (or camera).
      if (options?.autoOpenIfMissing) {
        setSearchQuery("");
        resetSearchInputScanTiming();
        openAddProductDialog(barcode);
        return;
      }

      // Hand-typed / paste miss: leave query, show empty results + manual Add affordance.
      setSearchResults([]);
      setShowSearch(false);
    },
    [
      currentOrganization?.id,
      fetchExactBarcodeVariants,
      loadGroupBarcodeProduct,
      addOrIncrementScannedVariant,
      openAddProductDialog,
      focusSearchBar,
      resetSearchInputScanTiming,
    ],
  );

  /**
   * Enter on a short code (PRC 111) before its item is in the list: this shop's item with exactly
   * that barcode, else the product another group shop has (loaded in), else the highlighted row.
   */
  const enterShortProductCode = async (code: string, fallback?: ProductVariant) => {
    if (await loadGroupBarcodeProduct(code)) {
      await resolvePurchaseBarcodeScan(code);
      return;
    }
    if (fallback) await handleProductSelect(fallback);
  };

  const applyUseExistingProductToBill = useCallback(
    async (variant: ProductVariant, linePrices: PurchaseLinePriceSnapshot) => {
      await addOrIncrementScannedVariant(variant, {
        linePriceOverride: linePrices,
      });
      focusSearchBar();
    },
    [addOrIncrementScannedVariant, focusSearchBar],
  );

  const handleUseExistingProductFromDialog = useCallback(
    async (payload: UseExistingProductPayload) => {
      closeProductDialog(false);
      const orgId = currentOrganization?.id;
      const barcode = payload.barcode.trim();
      if (!barcode || !orgId) return;

      const variant = pickBarcodeVariantForTypedProduct(
        await fetchExactBarcodeVariants(barcode),
        payload,
      );
      if (!variant) {
        toast({
          title: "Product not found",
          description: `No active variant with barcode ${barcode}`,
          variant: "destructive",
        });
        return;
      }

      const storedPrices: PurchaseLinePriceSnapshot = {
        pur_price: Number(variant.pur_price) || 0,
        sale_price: Number(variant.sale_price) || 0,
        mrp: Number(variant.mrp) || 0,
      };
      const linePrices = purchaseLinePricesFromUseExisting(payload, storedPrices);

      if (linePrices.pur_price <= 0 || linePrices.sale_price <= 0) {
        toast({
          title: "Invalid prices",
          description: "Purchase and sale price must be greater than zero.",
          variant: "destructive",
        });
        return;
      }

      const resolved = await resolveVariantForIncomingPriceTier({
        organizationId: orgId,
        variantId: variant.id,
        barcode,
        incomingPurPrice: linePrices.pur_price,
        incomingSalePrice: linePrices.sale_price,
        incomingMrp: linePrices.mrp,
        purchaseDate: format(billDate, "yyyy-MM-dd"),
        keepSameRow: noBarcodeMode,
        sameBarcodeSeries: sameBarcodeSeriesEnabled,
      });

      if (!resolved) {
        toast({
          title: "Could not add product",
          description: "Unable to resolve price tier for this barcode.",
          variant: "destructive",
        });
        return;
      }

      let billVariant = variant;
      if (resolved.variantId !== variant.id) {
        const loaded = await fetchPurchaseVariantById(resolved.variantId);
        billVariant = loaded ?? {
          ...variant,
          id: resolved.variantId,
          product_id: resolved.productId,
          pur_price: linePrices.pur_price,
          sale_price: linePrices.sale_price,
          mrp: linePrices.mrp ?? variant.mrp,
        };
      }

      await applyUseExistingProductToBill(billVariant, linePrices);
    },
    [
      closeProductDialog,
      currentOrganization?.id,
      fetchExactBarcodeVariants,
      fetchPurchaseVariantById,
      applyUseExistingProductToBill,
      billDate,
      toast,
    ],
  );

  const searchProducts = async (query: string) => {
    // Cancel any previous search request
    if (searchAbortControllerRef.current) {
      searchAbortControllerRef.current.abort();
    }
    
    // Create new abort controller for this search
    searchAbortControllerRef.current = new AbortController();
    const currentController = searchAbortControllerRef.current;

    if (!query || query.length < 1) {
      setSearchResults([]);
      setSelectedSearchIndex(0);
      return;
    }

    try {
      // First, search products by name, brand, and style - include size_group_id
      if (!currentOrganization?.id) return;
      const orgId = currentOrganization.id;
      // A failed name search still lets the barcode search run (as before).
      const matchingProducts = await searchPurchaseProducts(orgId, query, { includeCategory: true }).catch(
        () => [] as PurchaseProductMatch[],
      );

      // Check if aborted before continuing
      if (currentController.signal.aborted) return;

      // Whole product name/code typed (e.g. PUG193) → only those products, not PUG165/…
      const exactNameProducts = restrictProductsToExactNameMatches(
        matchingProducts || [],
        query,
      );
      const scopedProducts = exactNameProducts ?? matchingProducts ?? [];
      const productIds = scopedProducts.map((p) => p.id);
      const sizeGroupIds = [
        ...new Set(
          scopedProducts.map((p) => p.size_group_id).filter(Boolean) as string[],
        ),
      ];

      // Fetch size groups for these products
      let sizeGroupsMap: Record<string, { group_name: string; sizes: string[] }> = {};
      if (sizeGroupIds.length > 0) {
        const sizeGroups = currentOrganization?.id
          ? [...(await getSizeGroupsByIds(queryClient, currentOrganization.id, sizeGroupIds)).values()]
          : [];
        
        if (currentController.signal.aborted) return;
        
        if (sizeGroups) {
          sizeGroups.forEach((sg: any) => {
            sizeGroupsMap[sg.id] = { group_name: sg.group_name, sizes: sg.sizes || [] };
          });
        }
      }

      // Then search product_variants by barcode OR matching product IDs
      // Bounded (was unlimited: a short barcode search could return thousands of sizes).
      // Exact name hit: only those products' sizes. Otherwise name hits + barcode contains.
      let data: PurchaseVariantRow[] | null = null;
      let error: unknown = null;
      try {
        data = await searchPurchaseVariants(orgId, {
          query,
          productIds,
          exactNameMatch: !!exactNameProducts,
          limit: 300,
        });
      } catch (e) {
        error = e;
      }

      // Check if aborted before setting state
      if (currentController.signal.aborted) return;

      if (error) throw error;

      // Short product code (PRC 111): "barcode contains 111" fills the 300 rows with 1110, 2111,
      // 11100… so the item whose barcode IS 111 can be left out. Read it exactly and put it first.
      let exactCodeIds = new Set<string>();
      const shortCode = normalizeProductSearchTerm(query);
      if (isShortNumericProductCode(shortCode)) {
        const exactRows = await fetchPurchaseVariantsByBarcode(orgId, shortCode).catch(
          () => [] as PurchaseVariantRow[],
        );
        if (currentController.signal.aborted) return;
        if (exactRows.length > 0) {
          exactCodeIds = new Set(exactRows.map((r) => String((r as { id: string }).id)));
          data = [
            ...exactRows,
            ...(data || []).filter((r) => !exactCodeIds.has(String((r as { id: string }).id))),
          ];
        }
      }

      // Also fetch size groups for barcode-matched products that weren't in the initial search
      const additionalSizeGroupIds = [...new Set(
        (data || [])
          .map((v: any) => v.products?.size_group_id)
          .filter((id: string) => id && !sizeGroupsMap[id])
      )];
      
      if (additionalSizeGroupIds.length > 0) {
        const additionalSizeGroups = currentOrganization?.id
          ? [...(await getSizeGroupsByIds(queryClient, currentOrganization.id, additionalSizeGroupIds)).values()]
          : [];
        
        if (currentController.signal.aborted) return;
        
        if (additionalSizeGroups) {
          additionalSizeGroups.forEach((sg: any) => {
            sizeGroupsMap[sg.id] = { group_name: sg.group_name, sizes: sg.sizes || [] };
          });
        }
      }

      const results = (data || []).map((v: any) => {
        const sizeGroupId = v.products?.size_group_id;
        const sizeGroup = sizeGroupId ? sizeGroupsMap[sizeGroupId] : null;
        const sizeRange = sizeGroup && Array.isArray(sizeGroup.sizes) && sizeGroup.sizes.length > 1
          ? `${sizeGroup.sizes[0]}-${sizeGroup.sizes[sizeGroup.sizes.length - 1]}`
          : sizeGroup?.sizes?.[0] || null;
        
        return {
          id: v.id,
          product_id: v.products?.id || "",
          size: v.size,
          pur_price: v.pur_price,
          sale_price: v.sale_price,
          mrp: v.mrp || 0,
          barcode: v.barcode || "",
          barcode_source: v.barcode_source || "generated",
          product_name: v.products?.product_name || "",
          brand: v.products?.brand || "",
          category: v.products?.category || "",
          color: v.color || v.products?.color || "",
          style: v.products?.style || "",
          gst_per: v.products?.purchase_gst_percent ?? v.products?.gst_per ?? 0,
          hsn_code: v.products?.hsn_code || "",
          size_range: sizeRange,
          size_group_id: sizeGroupId || null,
          size_group_name: sizeGroup?.group_name || null,
          uom: v.products?.uom || 'NOS',
          requires_imei: v.products?.requires_imei !== false,
          purchase_discount_type: v.products?.purchase_discount_type ?? null,
          purchase_discount_value: Number(v.products?.purchase_discount_value) || 0,
          created_at: v.created_at ?? null,
          last_purchase_date: v.last_purchase_date ?? null,
        };
      });

      // Apply smart sorting
      const smartSorted = sortSearchResults(results, query, {
        barcode: 'barcode',
        style: 'style',
        productName: 'product_name',
      });
      const sortedResults =
        exactCodeIds.size > 0
          ? [
              ...smartSorted.filter((r: any) => exactCodeIds.has(r.id)),
              ...smartSorted.filter((r: any) => !exactCodeIds.has(r.id)),
            ]
          : smartSorted;

      // Final abort check before setting state
      if (currentController.signal.aborted) return;

      // Same barcode series mode: exact barcode match → instant add, no dropdown
      if (sameBarcodeSeriesEnabled && query.trim().length >= 1) {
        const exactMatch = sortedResults.find(
          (r: any) => r.barcode?.toLowerCase() === query.trim().toLowerCase()
        );
        // A short code read exactly above is listed first, not added while still typing (11 → 111).
        if (exactMatch && !exactCodeIds.has(exactMatch.id)) {
          setSearchResults([]);
          setShowSearch(false);
          setSearchQuery("");
          await handleProductSelectSameBarcode(exactMatch);
          return;
        }
      }

      setSearchResults(
        groupedSearchRows(sortedResults),
      );
      setSelectedSearchIndex(0);
      setShowSearch(true);
    } catch (error: any) {
      // Ignore abort errors
      if (error.name === 'AbortError') return;
      console.error(error);
      toast({
        title: "Error",
        description: "Failed to search products",
        variant: "destructive",
      });
    }
  };

  /**
   * Same barcode series mode: add the matched variant directly.
   * Never creates a new variant or new barcode.
   */
  // Defensive: if a variant somehow lands here without uom (stale cache, legacy callers),
  // fetch it once from products so MTR math remains correct.
  const ensureVariantUom = async (variant: ProductVariant): Promise<string> => {
    if (variant.uom) return variant.uom;
    if (!variant.product_id) return 'NOS';
    const { data } = await supabase
      .from('products')
      .select('uom')
      .eq('id', variant.product_id)
      .maybeSingle();
    return (data as any)?.uom || 'NOS';
  };

  const handleProductSelectSameBarcode = async (variant: ProductVariant) => {
    const resolvedUom = await ensureVariantUom(variant);
    const mtrMult = getMtrMultiplier({ uom: resolvedUom, size: variant.size || '', qty: 1 });
    const subTotal = mtrMult * (variant.pur_price || 0);
    const sameBarcodeDisc = productPurchaseDiscountPercent(variant, variant.pur_price || 0);
    const newItem: LineItem = {
      temp_id: Date.now().toString() + Math.random(),
      product_id: variant.product_id,
      sku_id: variant.id,
      product_name: variant.product_name,
      size: variant.size || "",
      qty: 1,
      pur_price: variant.pur_price || 0,
      sale_price: variant.sale_price || 0,
      mrp: variant.mrp || 0,
      gst_per: variant.gst_per || 0,
      hsn_code: variant.hsn_code || "",
      barcode: variant.barcode,
      discount_percent: sameBarcodeDisc,
      line_total: roundMoney(subTotal * (1 - sameBarcodeDisc / 100)),
      brand: variant.brand || "",
      category: variant.category || "",
      color: variant.color || "",
      style: variant.style || "",
      uom: resolvedUom,
      requires_imei: variant.requires_imei === true,
    };
    setLineItems(prev => [...prev, newItem]);
    if (autoFocusSearch) {
      // Same barcode series scan with "Auto focus on product search": stay in the search bar.
      setTimeout(() => {
        lastQtyInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        searchInputRef.current?.focus();
      }, 120);
      return;
    }
    setTimeout(() => {
      lastQtyInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      lastQtyInputRef.current?.focus();
      lastQtyInputRef.current?.select();
    }, 120);
  };

  const handleProductSelect = async (variant: ProductVariant) => {
    // CRITICAL: Abort any pending search requests first to prevent race condition
    if (searchAbortControllerRef.current) {
      searchAbortControllerRef.current.abort();
      searchAbortControllerRef.current = null;
    }
    
    // Clear search state immediately before opening dialogs
    setSearchQuery("");
    setSearchResults([]);
    setShowSearch(false);

    if (repurchaseMode) {
      await openRepurchaseDialog(variant.product_id, variant.groupedProductIds);
      return;
    }

    if (entryMode === "grid" || (variant.groupedVariantCount ?? 1) > 1) {
      openSizeGridModal(
        variant.product_id,
        variant.groupedProductIds,
        purchaseGroupTierFilter(variant),
      );
    } else {
      await addInlineRow(variant);
      // Scroll to and focus on quantity input after adding inline row
      setTimeout(() => {
        lastQtyInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        lastQtyInputRef.current?.focus();
      }, 100);
    }
  };

  const openSizeGridModal = async (productId: string, productIds?: string[], tierFilter?: PurchaseTierFilter) => {
    if (!currentOrganization) return;

    const ids = [...new Set((productIds?.length ? productIds : [productId]).filter(Boolean))];
    if (ids.length === 0) return;

    setSelectedProduct({ id: ids[0], product_name: "Loading…" });
    setSizeGridGroupName("");
    setSizeGridVariants([]);
    setSizeGridStock(undefined);
    setSizeGridLoading(true);
    setShowSizeGrid(true);
    
    let data: PurchaseVariantRow[] | null = null;
    let error: { message: string } | null = null;
    try {
      data = await fetchPurchaseVariantsForProducts(currentOrganization.id, ids);
    } catch (e) {
      error = { message: e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e) };
    }

    if (error || !data || data.length === 0) {
      setShowSizeGrid(false);
      setSizeGridLoading(false);
      toast({
        title: "Error",
        description: "Failed to load product variants",
        variant: "destructive",
      });
      return;
    }

    // The picked row's MRP tier / rate tier only (all sizes when it matches none).
    const tierData = filterVariantsToTier(data, tierFilter);

    // Sizes added to the product's size group after it was created (Edit Size Group)
    // have no variant yet: offer them in the grid as new sizes. Read fresh from the DB.
    const gridProductData = tierData[0].products as any;
    // The row can hold products of several size groups (kids 2-5 and 1-13 of one article): each
    // size knows its group, the grid shows the groups apart, and each group offers the sizes of
    // its own list that are not saved yet (Tausif, 17 Dec 2026).
    const productsById = new Map<string, any>();
    for (const v of data as any[]) {
      if (v.products?.id && !productsById.has(v.products.id)) productsById.set(v.products.id, v.products);
    }
    sizeGridProductsRef.current = productsById;
    const groupIds = [
      ...new Set([...productsById.values()].map((p) => p?.size_group_id).filter(Boolean) as string[]),
    ];
    const groupsById =
      groupIds.length > 0 && currentOrganization?.id
        ? await getSizeGroupsByIds(queryClient, currentOrganization.id, groupIds)
        : new Map<string, { group_name: string; sizes?: string[] }>();
    const groupIdOfProduct = (pid: string | undefined): string | null =>
      (pid ? productsById.get(pid)?.size_group_id : null) || null;
    setSizeGridGroupNames(
      Object.fromEntries(groupIds.map((gid) => [gid, String((groupsById.get(gid) as any)?.group_name || "—")])),
    );
    const groupNames = [...new Set(groupIds.map((gid) => (groupsById.get(gid) as any)?.group_name).filter(Boolean))];
    setSizeGridGroupName(groupNames.length === 1 ? String(groupNames[0]) : "");

    let groupSizePlaceholders: Array<GroupSizePlaceholder & { product_id?: string; size_group_id?: string | null }> = [];
    for (const gid of groupIds) {
      const sizeGroup = groupsById.get(gid) as any;
      const groupProducts = [...productsById.values()].filter((p) => p?.size_group_id === gid);
      const first = groupProducts[0];
      if (
        !sizeGroup ||
        !first ||
        (first.uom || "NOS") === "MTR" ||
        productRequiresImei({ requires_imei: first.requires_imei }, mobileERPSettings)
      ) {
        continue;
      }
      const pids = new Set(groupProducts.map((p) => p.id));
      const groupTier = tierData.filter((v: any) => pids.has(v.product_id));
      const missing = missingGroupSizePlaceholders({
        variants: groupTier.map((v: any) => ({
          id: v.id,
          size: v.size || "",
          color: v.color || v.products?.color || "",
          pur_price: Number(v.pur_price) || 0,
          sale_price: Number(v.sale_price) || 0,
          mrp: Number(v.mrp) || 0,
        })),
        savedVariants: (data as any[])
          .filter((v) => pids.has(v.product_id))
          .map((v: any) => ({
            size: v.size || "",
            color: v.color || v.products?.color || "",
          })),
        groupSizes: sizeGroup.sizes,
        productPurPrice: first.default_pur_price,
        productSalePrice: first.default_sale_price,
      });
      groupSizePlaceholders.push(
        ...missing.map((m) => ({
          ...m,
          id: `${m.id}::${gid}`,
          // A new size is made on the product of its own size group that holds this colour.
          product_id: productIdForNewGroupSize(
            groupTier.map((v: any) => ({ product_id: v.product_id, color: v.color || v.products?.color || "" })),
            m.color,
            (groupTier[0] as any)?.product_id ?? first.id,
          ),
          size_group_id: gid,
        })),
      );
    }

    // If only one variant, add directly (close the loading dialog first)
    if (tierData.length === 1 && groupSizePlaceholders.length === 0) {
      setShowSizeGrid(false);
      setSizeGridLoading(false);
      const v = tierData[0];
      const product = v.products as any;
      let barcode = v.barcode || "";
      let skuId = v.id;
      // This size's own prices go with its MRP; product defaults may be an older tier.
      const tierPurPrice = Number(v.pur_price) || product.default_pur_price || 0;
      const tierSalePrice = Number(v.sale_price) || product.default_sale_price || 0;
      
      // Universal / manufacturer barcode: keep the same code. Generated series: new SKU.
      if (keepSameRowOnSelect({
        barcode_source: v.barcode_source,
        barcode: v.barcode,
      })) {
        // Same barcode series: reuse existing variant+barcode
        if (!barcode && isAutoBarcode) {
          barcode = await barcodeForExistingSku(skuId, barcode);
        }
      } else {
        // Template select → always new SKU (do not overwrite old barcode/prices)
        const result = await forkVariantForPurchaseLine({
          product_id: productId,
          size: v.size,
          color: v.color,
          pur_price: tierPurPrice,
          sale_price: tierSalePrice,
          mrp: v.mrp,
        });
        if (!result) return;
        skuId = result.id;
        barcode = result.barcode;
      }

      addItemRow({
        product_id: productId,
        sku_id: skuId,
        product_name: product.product_name,
        size: v.size,
        qty: 1,
        pur_price: tierPurPrice,
        sale_price: tierSalePrice,
        mrp: v.mrp || 0,
        gst_per: product.purchase_gst_percent ?? product.gst_per ?? 0,
        hsn_code: product.hsn_code || "",
        barcode: barcode,
        discount_percent: productPurchaseDiscountPercent(product, tierPurPrice),
        brand: product.brand || "",
        category: product.category || "",
        color: v.color || product.color || "",
        style: product.style || "",
        uom: product.uom || 'NOS',
        requires_imei: product.requires_imei !== false,
      });
      return;
    }

    // Map variants with color info for SizeGridDialog
    const mappedVariants = normalizeSizeGridVariants(tierData.map((v: any) => ({
      id: v.id,
      product_id: v.product_id,
      size_group_id: groupIdOfProduct(v.product_id),
      size: v.size,
      sale_price: v.sale_price || v.products?.default_sale_price,
      pur_price: v.pur_price || v.products?.default_pur_price,
      mrp: v.mrp || 0,
      barcode: v.barcode,
      barcode_source: v.barcode_source || "generated",
      color: v.color || v.products?.color || "",
      requires_imei: v.products?.requires_imei !== false,
      created_at: v.created_at ?? null,
      last_purchase_date: v.last_purchase_date ?? null,
    })));
    if (groupSizePlaceholders.length > 0) {
      mappedVariants.push(
        ...groupSizePlaceholders.map((p) => ({ ...p, requires_imei: false })),
      );
      mappedVariants.sort((a, b) => {
        const colorCompare = (a.color || "").localeCompare(b.color || "");
        if (colorCompare !== 0) return colorCompare;
        return compareSizes(a.size, b.size);
      });
    }

    // Check if this is a MTR product and roll-wise entry is enabled
    const productData = tierData[0].products as any;
    const productUom = productData?.uom || 'NOS';
    if (rollWiseMtrEntry && productUom === 'MTR') {
      setShowSizeGrid(false);
      setSizeGridLoading(false);
      // Collect unique colors from variants
      const uniqueColors = [...new Set(mappedVariants.map((v: any) => v.color || '').filter(Boolean))];
      if (uniqueColors.length === 0) uniqueColors.push(productData?.color || 'DEFAULT');
      setRollEntryProduct(productData);
      setRollEntryColors(uniqueColors);
      setRollEntryRate(productData?.default_pur_price || 0);
      setShowRollEntryDialog(true);
      return;
    }

    // Show size grid modal (already open with loading skeleton)
    setSelectedProduct(productData);
    // Stock of every rate / barcode of a colour + size together (all sizes read, not one tier).
    setSizeGridStock(buildStockByColorSize(data as any[]));
    setSizeGridVariants(mappedVariants);
    setSizeQty({});
    setSizeGridLoading(false);
  };

  const openRepurchaseDialog = async (productId: string, productIds?: string[]) => {
    if (!currentOrganization) return;

    const ids = [...new Set((productIds?.length ? productIds : [productId]).filter(Boolean))];
    if (ids.length === 0) return;

    let data: PurchaseVariantRow[] | null = null;
    let error: { message: string } | null = null;
    try {
      data = await fetchPurchaseVariantsForProducts(currentOrganization.id, ids);
    } catch (e) {
      error = { message: e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e) };
    }

    if (error || !data || data.length === 0) {
      toast({
        title: "Error",
        description: "Failed to load product variants",
        variant: "destructive",
      });
      return;
    }

    const product = data[0].products as any;
    let sizeGroupName = "";
    if (product?.size_group_id) {
      const sizeGroup = currentOrganization?.id
        ? (await getSizeGroupsByIds(queryClient, currentOrganization.id, [product.size_group_id])).get(product.size_group_id)
        : undefined;
      sizeGroupName = sizeGroup?.group_name || "";
    }

    const rows: RepurchaseVariantRow[] = [...data]
      .sort((a, b) => compareSizes(a.size || "", b.size || ""))
      .map((v: any) => ({
        id: v.id,
        size: v.size || "",
        color: v.color || product?.color || "",
        barcode: v.barcode || "",
        barcodeSource: v.barcode_source || "generated",
        oldPurPrice: v.pur_price || 0,
        oldSalePrice: v.sale_price || 0,
        oldMrp: v.mrp || 0,
        newPurPrice: v.pur_price || 0,
        newSalePrice: v.sale_price || 0,
        newMrp: v.mrp || 0,
        qty: 0,
      }));

    setRepurchaseProduct({
      id: product.id,
      product_name: product.product_name,
      brand: product.brand,
      category: product.category,
      style: product.style,
      color: product.color,
      hsn_code: product.hsn_code,
      gst_per: product.gst_per,
      requires_imei: product.requires_imei,
      purchase_gst_percent: product.purchase_gst_percent,
      purchase_discount_type: product.purchase_discount_type,
      purchase_discount_value: product.purchase_discount_value,
      size_group_name: sizeGroupName,
      uom: product.uom,
    });
    setRepurchaseRows(rows);
    setShowRepurchaseDialog(true);
  };

  const repurchasePricesUnchanged = (row: RepurchaseVariantRow) =>
    roundMoney(row.newPurPrice) === roundMoney(row.oldPurPrice) &&
    roundMoney(row.newSalePrice) === roundMoney(row.oldSalePrice) &&
    roundMoney(row.newMrp) === roundMoney(row.oldMrp);

  const handleRepurchaseConfirm = async (rows: RepurchaseVariantRow[]) => {
    if (!repurchaseProduct || !currentOrganization) return;

    const withQty = rows.filter((r) => (Number(r.qty) || 0) > 0);
    if (withQty.length === 0) {
      toast({
        title: "Enter quantity",
        description: "Set qty for at least one size.",
        variant: "destructive",
      });
      return;
    }

    setRepurchaseConfirming(true);
    try {
      const requiresImei = productRequiresImei(
        { requires_imei: repurchaseProduct.requires_imei },
        mobileERPSettings,
      );
      const imeiQueue: { tempId: string; qty: number; item: LineItem }[] = [];
      let added = 0;
      for (const row of withQty) {
        let skuId = row.id;
        let barcode = row.barcode;
        const newPur = row.newPurPrice;
        const newSale = row.newSalePrice;
        const newMrp = row.newMrp;
        // Provenance decides the fork: our own generated barcode means a new sticker
        // per price change, but a manufacturer EAN/UPC stays on the same SKU.
        const isExternalBarcode = keepSameRowOnSelect({
          barcode_source: row.barcodeSource,
          barcode: row.barcode,
        });

        if (!requiresImei && !isExternalBarcode && !repurchasePricesUnchanged(row)) {
          const result = await createNewVariantWithBarcode({
            product_id: repurchaseProduct.id,
            size: row.size,
            color: row.color,
            pur_price: newPur,
            sale_price: newSale,
            mrp: newMrp,
          });
          if (!result) continue;
          skuId = result.id;
          barcode = result.barcode;
        }

        // Serialized (IMEI) products: never reuse or auto-generate — each unit gets its
        // own scanned IMEI, collected right after the lines land on the bill.
        const lineDraft = {
          product_id: repurchaseProduct.id,
          sku_id: requiresImei ? "" : skuId,
          product_name: repurchaseProduct.product_name,
          size: row.size,
          qty: row.qty,
          pur_price: newPur,
          sale_price: newSale,
          mrp: newMrp,
          gst_per: repurchaseProduct.purchase_gst_percent ?? repurchaseProduct.gst_per ?? 0,
          hsn_code: repurchaseProduct.hsn_code || "",
          barcode: requiresImei ? "" : barcode,
          discount_percent: productPurchaseDiscountPercent(repurchaseProduct, newPur),
          brand: repurchaseProduct.brand || "",
          category: repurchaseProduct.category || "",
          color: row.color || repurchaseProduct.color || "",
          style: repurchaseProduct.style || "",
          uom: repurchaseProduct.uom || "NOS",
          requires_imei: repurchaseProduct.requires_imei ?? undefined,
        } as Omit<LineItem, "temp_id" | "line_total">;

        const createdRow = createLineItemRow(lineDraft);
        setLineItems((prev) => [...prev, createdRow]);
        if (requiresImei) {
          imeiQueue.push({ tempId: createdRow.temp_id, qty: Number(row.qty) || 1, item: createdRow });
        }
        added++;
      }

      if (added > 0) {
        toast({
          title: "Added to bill",
          description: requiresImei
            ? `${added} line(s) added — scan the IMEI for each unit.`
            : `${added} line(s) added from re-purchase.`,
        });
      }

      setShowRepurchaseDialog(false);
      setRepurchaseProduct(null);
      setRepurchaseRows([]);
      (document.activeElement as HTMLElement)?.blur();
      if (imeiQueue.length > 0) {
        const [first, ...rest] = imeiQueue;
        setImeiScanQueue(rest);
        setImeiScanItem(first);
        setShowIMEIScanDialog(true);
      } else {
        focusSearchBar();
      }
    } finally {
      setRepurchaseConfirming(false);
    }
  };

  // Handle confirmation from SizeGridDialog
  const handleSizeGridConfirm = async (
    items: Array<{ variant: any; qty: number }>,
    newColor?: string,
    /** Product the rows belong to when not coming from the open size grid (Use existing). */
    productOverride?: any,
  ) => {
    const openGridProduct = productOverride ?? selectedProduct;
    // The grid can hold sizes of several products (one per size group): each size goes on its own.
    const productFor = (variant: any) =>
      (!productOverride && variant?.product_id && sizeGridProductsRef.current.get(variant.product_id)) ||
      openGridProduct;
    const gridProduct = openGridProduct;
    const imeiScans: { tempId: string; qty: number; item: LineItem }[] = [];
    type GridItem = { variant: any; qty: number; pieceOf?: object; pieceIndex?: number };
    // Branded product (Settings → Purchase "Size grid: keep brand barcode, scan new sizes"):
    // sizes it has keep their universal code; a new size / colour is scanned before it is
    // added. Local products (shop barcodes) are left as they were.
    if (sizeGridBrandBarcodeOn && !productOverride && !noBarcodeMode) {
      const branded = brandedProductIds(sizeGridVariants as any[], openGridProduct?.id);
      const isBranded = (variant: any) => {
        const pid = productFor(variant)?.id;
        return !!pid && branded.has(pid);
      };
      const needScan = items
        .map((item, index) => ({ item, index }))
        .filter(
          ({ item }) =>
            isBranded(item.variant) &&
            (item.variant.isCustomSize || !!newColor) &&
            !String(item.variant.externalBarcode || "").trim() &&
            !productRequiresImei(
              { requires_imei: item.variant.requires_imei ?? (productFor(item.variant) as any)?.requires_imei },
              mobileERPSettings,
            ),
        );
      if (needScan.length > 0) {
        const codes = await requestNewSizeBarcodes(
          needScan.map(({ item, index }) => ({
            key: String(index),
            productName: productFor(item.variant)?.product_name || "",
            size: item.variant.size,
            color: newColor || item.variant.color || productFor(item.variant)?.color || "",
            qty: item.qty,
          })),
        );
        if (codes) {
          items = items.map((item, index) =>
            codes[String(index)]
              ? { ...item, variant: { ...item.variant, externalBarcode: codes[String(index)] } }
              : item,
          );
        } else {
          const skipped = new Set(needScan.map(({ index }) => index));
          items = items.filter((_, index) => !skipped.has(index));
          toast({
            title: "New sizes not added",
            description: "Only the sizes this product already has were added. Scan the new sizes to add them.",
          });
        }
      }
      if (!newColor) {
        items = items.map((item) =>
          !item.variant.isCustomSize &&
          isBranded(item.variant) &&
          isUniversalBrandBarcode(item.variant.barcode, item.variant.barcode_source)
            ? { ...item, variant: { ...item.variant, barcode_source: "external" } }
            : item,
        );
      }
    }
    let gridItems: GridItem[] = items;
    // Settings > Purchase "Individual barcode for every piece": S = 2 → two qty-1
    // lines, each on its own new SKU + barcode (new size → created per piece; existing
    // generated SKU → forked per piece below). IMEI units, measured UOMs and a
    // supplier/universal barcode are left as one line.
    if (
      perPieceBarcodeEnabled &&
      isAutoBarcode &&
      !isPerPieceMeasuredUom((gridProduct as any)?.uom)
    ) {
      const expanded = expandRowsIntoPieces(
        items,
        (item) => item.qty,
        ({ variant }) =>
          !productRequiresImei(
            { requires_imei: variant.requires_imei ?? (gridProduct as any)?.requires_imei },
            mobileERPSettings,
          ) &&
          !String(variant.externalBarcode || "").trim() &&
          (variant.isCustomSize ||
            !!newColor ||
            !keepSameRowOnSelect({
              barcode_source: variant.barcode_source,
              barcode: variant.barcode,
            })),
        (item, index) => ({ ...item, qty: 1, pieceOf: item, pieceIndex: index }),
      );
      gridItems = expanded.rows;
      if (expanded.skippedTooMany > 0) {
        toast({
          title: "Some sizes kept on one barcode",
          description: `Over ${PER_PIECE_BARCODE_MAX_PIECES} pieces in one size: that size was added as one line with one barcode.`,
        });
      }
    }
    // Pieces of one size are made together (one barcode request, one insert) instead of
    // 4–6 requests per piece; a size that fails falls back to the one-by-one path below.
    const piecePlans = new Map<object, PieceVariant[]>();
    if (currentOrganization?.id) {
      const pieceGroups = new Map<object, number>();
      for (const it of gridItems) {
        if (it.pieceOf) pieceGroups.set(it.pieceOf, (pieceGroups.get(it.pieceOf) ?? 0) + 1);
      }
      for (const [group, count] of pieceGroups) {
        const { variant } = group as GridItem;
        const gridProduct = productFor(variant);
        const route = variant.isCustomSize
          ? "create"
          : !keepSameRowOnSelect({ barcode_source: variant.barcode_source, barcode: variant.barcode })
            ? "fork"
            : null;
        if (!route) continue;
        try {
          const created = await createPieceVariantsInBulk({
            organizationId: currentOrganization.id,
            productId: gridProduct.id,
            size: variant.size,
            color:
              route === "create"
                ? newColor || variant.color || gridProduct.color || null
                : newColor || variant.color || gridProduct.color || "",
            pur_price: variant.pur_price || gridProduct.default_pur_price || 0,
            sale_price: variant.sale_price || gridProduct.default_sale_price || 0,
            mrp:
              route === "create"
                ? variant.mrp || variant.sale_price || gridProduct.default_sale_price || 0
                : variant.mrp || 0,
            count,
            reuseLeftover: route === "fork",
            excludeSkuIds: draftSkuGuardRef.current.exclude(lineItemsRef.current.map((row) => row.sku_id)),
          });
          created.forEach((piece) => draftSkuGuardRef.current.add(piece.id));
          if (created.length === count) piecePlans.set(group, created);
        } catch (error) {
          console.error("Bulk piece barcodes failed, adding pieces one by one:", error);
        }
      }
    }
    const piecesInBulk = [...piecePlans.values()].reduce((n, list) => n + list.length, 0);

    // All new lines land on the bill together (one render), not one by one.
    const pendingRows: LineItem[] = [];
    try {
    for (const gridItem of gridItems) {
      const { variant, qty } = gridItem;
      const gridProduct = productFor(variant);
      // Serialised (IMEI) product: each unit gets its own scanned IMEI variant —
      // do not reuse the existing unit's variant (and IMEI) for the new units.
      if (
        productRequiresImei(
          { requires_imei: variant.requires_imei ?? (gridProduct as any).requires_imei },
          mobileERPSettings,
        )
      ) {
        const line = createLineItemRow({
          product_name: gridProduct.product_name,
          product_id: gridProduct.id,
          sku_id: "",
          size: variant.size,
          qty,
          pur_price: variant.pur_price || gridProduct.default_pur_price || 0,
          sale_price: variant.sale_price || gridProduct.default_sale_price || 0,
          mrp: variant.mrp || 0,
          gst_per: gridProduct.purchase_gst_percent ?? gridProduct.gst_per ?? 0,
          hsn_code: gridProduct.hsn_code || "",
          barcode: "",
          discount_percent: productPurchaseDiscountPercent(gridProduct, variant.pur_price || gridProduct.default_pur_price || 0),
          brand: gridProduct.brand || "",
          category: gridProduct.category || "",
          color: newColor || variant.color || gridProduct.color || "",
          style: gridProduct.style || "",
          uom: (gridProduct as any).uom || "NOS",
          requires_imei: true,
        });
        pendingRows.push(line);
        imeiScans.push({ tempId: line.temp_id, qty: Math.max(1, Number(qty) || 1), item: line });
        continue;
      }

      let barcode = variant.barcode || "";
      let skuId = variant.id;
      
      // Check if this is for a new color - need to create variants for all sizes
      const isNewColorVariant = newColor && variant.isCustomSize;
      
      // Universal barcode scanned in Add Product (use-existing path): keep it — the
      // SKU is created with that EAN instead of a generated series barcode.
      const externalBarcode = String(variant.externalBarcode || "").trim();
      const plannedPiece = gridItem.pieceOf ? piecePlans.get(gridItem.pieceOf)?.[gridItem.pieceIndex ?? 0] : undefined;
      if (plannedPiece) {
        skuId = plannedPiece.id;
        barcode = plannedPiece.barcode;
      } else if (externalBarcode) {
        const created = await createNewVariantWithBarcode({
          product_id: gridProduct.id,
          size: variant.size,
          color: newColor || variant.color || gridProduct.color || "",
          pur_price: variant.pur_price || gridProduct.default_pur_price || 0,
          sale_price: variant.sale_price || gridProduct.default_sale_price || 0,
          mrp: variant.mrp || 0,
          barcode: externalBarcode,
        });
        if (!created) continue;
        skuId = created.id;
        barcode = created.barcode;
      } else if (variant.isCustomSize || isNewColorVariant) {
        try {
          // Generate barcode for new variant
          barcode = isAutoBarcode ? await generateCentralizedBarcode() : '';
          
          if (isAutoBarcode && currentOrganization?.id) {
            const { data: created, barcode: freshBarcode } = await insertGeneratedProductVariant<{
              id: string;
            }>({
              product_id: gridProduct.id,
              organization_id: currentOrganization.id,
              size: variant.size,
              color: newColor || variant.color || gridProduct.color || null,
              pur_price: variant.pur_price || gridProduct.default_pur_price || 0,
              sale_price: variant.sale_price || gridProduct.default_sale_price || 0,
              mrp: variant.mrp || variant.sale_price || gridProduct.default_sale_price || 0,
              barcode,
              barcode_source: "generated",
              stock_qty: 0,
              active: true,
            });
            barcode = freshBarcode;
            skuId = created.id;
            draftSkuGuardRef.current.add(skuId);
          } else {
            const { data: newVariant, error: createError } = await supabase
              .from("product_variants")
              .insert({
                product_id: gridProduct.id,
                organization_id: currentOrganization?.id,
                size: variant.size,
                color: newColor || variant.color || gridProduct.color || null,
                pur_price: variant.pur_price || gridProduct.default_pur_price || 0,
                sale_price: variant.sale_price || gridProduct.default_sale_price || 0,
                mrp: variant.mrp || variant.sale_price || gridProduct.default_sale_price || 0,
                barcode: barcode,
                ...(noBarcodeMode ? { barcode_source: NO_BARCODE_SOURCE } : {}),
                stock_qty: 0,
                active: true,
              })
              .select("id")
              .single();
          
            if (createError) throw createError;
            skuId = newVariant.id;
            draftSkuGuardRef.current.add(skuId);
          }
          
          toast({
            title: newColor ? "Color Variant Created" : "Size Created",
            description: newColor 
              ? `New variant "${variant.size}" in color "${newColor}" created for ${gridProduct.product_name}`
              : `New size "${variant.size}" created for ${gridProduct.product_name}`,
          });
        } catch (error: any) {
          console.error("Error creating new variant:", error);
          toast({
            title: "Error",
            description: `Failed to create new variant ${variant.size}: ${error.message}`,
            variant: "destructive",
          });
          continue;
        }
      } else {
        // Existing variant — reuse barcode only for universal / manufacturer codes
        if (keepSameRowOnSelect({
          barcode_source: variant.barcode_source,
          barcode: variant.barcode,
        })) {
          if (!barcode && isAutoBarcode) {
            barcode = await barcodeForExistingSku(skuId, barcode);
          }
        } else {
          const result = await forkVariantForPurchaseLine({
            product_id: gridProduct.id,
            size: variant.size,
            color: newColor || variant.color || gridProduct.color,
            pur_price: variant.pur_price || gridProduct.default_pur_price,
            sale_price: variant.sale_price || gridProduct.default_sale_price,
            mrp: variant.mrp,
          });
          if (!result) continue;
          skuId = result.id;
          barcode = result.barcode;
        }
      }

      pendingRows.push(createLineItemRow({
        product_name: gridProduct.product_name,
        product_id: gridProduct.id,
        sku_id: skuId,
        size: variant.size,
        qty: qty,
        pur_price: variant.pur_price || gridProduct.default_pur_price || 0,
        sale_price: variant.sale_price || gridProduct.default_sale_price || 0,
        // Do NOT fall back to sale_price here — this is an existing variant's
        // actual current mrp (possibly genuinely 0/unset, which is valid).
        // syncVariantPriceFromPurchase only writes mrp back to the master
        // record when the incoming value is > 0, so substituting sale_price
        // as a placeholder would get silently saved as if it were a real,
        // deliberately-set MRP the next time this item is re-purchased.
        mrp: variant.mrp || 0,
        gst_per: gridProduct.purchase_gst_percent ?? gridProduct.gst_per ?? 0,
        hsn_code: gridProduct.hsn_code || "",
        barcode: barcode,
        discount_percent: productPurchaseDiscountPercent(gridProduct, variant.pur_price || gridProduct.default_pur_price || 0),
        brand: gridProduct.brand || "",
        category: gridProduct.category || "",
        color: newColor || variant.color || gridProduct.color || "",
        style: gridProduct.style || "",
        // Without uom an MTR line is costed as qty × rate, not meters × rate (bill
        // PUR/26-27/95 saved ₹10,140 for ₹6,77,430 of rolls). Same as the IMEI branch above.
        uom: gridProduct.uom || "NOS",
        requires_imei:
          (variant.requires_imei ?? (gridProduct as any).requires_imei) !== false,
      }));
    }
    } finally {
      if (pendingRows.length > 0) {
        // One entry: Size wise view keeps these on one Sr no, apart from earlier entries of the same product.
        const entryKey = `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        for (const row of pendingRows) row.entry_key = entryKey;
        setLineItems((prev) => [...prev, ...pendingRows]);
      }
    }
    if (piecesInBulk > 1) {
      toast({
        title: "Added to bill",
        description: `${piecesInBulk} pieces added, each with its own barcode.`,
      });
    }

    setShowSizeGrid(false);
    setSizeQty({});
    // Blur so "1" shortcut works immediately
    (document.activeElement as HTMLElement)?.blur();
    if (!queueImeiScans(imeiScans)) focusSearchBar();
  };

  /** Pending IMEI collection for bill lines that still need a unit scanned. */
  const queueImeiScans = (pending: { tempId: string; qty: number; item: LineItem }[]) => {
    if (pending.length === 0) return false;
    const [first, ...rest] = pending;
    setImeiScanQueue((queue) => [...queue, ...rest]);
    setImeiScanItem(first);
    setShowIMEIScanDialog(true);
    return true;
  };

  const addSerializedUnitsFromUseExisting = async (
    product: any,
    variants: any[],
    rows: UseExistingProductSizesPayload["rows"],
  ) => {
    const discountPercentFor = (rate: number) => productPurchaseDiscountPercent(product, rate);
    const added: LineItem[] = [];
    const needScan: { tempId: string; qty: number; item: LineItem }[] = [];
    const problems: string[] = [];

    for (const row of rows) {
      const match = matchExistingVariantForSizeRow(variants, row, product.color);
      const line = createLineItemRow({
        product_name: product.product_name,
        product_id: product.id,
        sku_id: "",
        size: row.size || match?.size || "None",
        qty: row.qty,
        pur_price: row.pur_price > 0 ? row.pur_price : Number(match?.pur_price) || 0,
        sale_price: row.sale_price > 0 ? row.sale_price : Number(match?.sale_price) || 0,
        mrp: row.mrp != null && row.mrp > 0 ? row.mrp : Number(match?.mrp) || 0,
        gst_per: product.purchase_gst_percent ?? product.gst_per ?? 0,
        hsn_code: product.hsn_code || "",
        barcode: "",
        discount_percent: discountPercentFor(row.pur_price > 0 ? row.pur_price : Number(match?.pur_price) || 0),
        brand: product.brand || "",
        category: product.category || "",
        color: row.color || match?.color || product.color || "",
        style: product.style || "",
        uom: product.uom || "NOS",
        requires_imei: true,
      });
      const typedImei = row.barcode_source === "generated" ? "" : String(row.barcode || "").trim();
      if (typedImei && row.qty === 1) {
        try {
          const { variantId, imei } = await resolveImeiUnitVariant(line, typedImei, [
            ...lineItems,
            ...added,
          ]);
          added.push({ ...line, sku_id: variantId, barcode: imei });
          continue;
        } catch (err) {
          problems.push(extractErrorInfo(err).message || `IMEI ${typedImei} could not be added`);
        }
      }
      added.push(line);
      needScan.push({ tempId: line.temp_id, qty: Math.max(1, Number(row.qty) || 1), item: line });
    }

    let merged: LineItem[] = [];
    setLineItems((prev) => {
      merged = [...prev, ...added];
      return merged;
    });
    setVisibleItemCount((vc) =>
      Math.max(vc, merged.length <= 200 ? merged.length : vc + added.length),
    );

    if (problems.length > 0) {
      toast({
        title: "Scan IMEI again",
        description: problems.join(" "),
        variant: "destructive",
        duration: 10000,
      });
    } else {
      toast({
        title: "Added existing product",
        description: `${product.product_name} — ${added.length} unit(s) added to the bill`,
      });
    }
    if (!queueImeiScans(needScan)) focusSearchBar();
  };

  // Add Product → "Product already exists?" → Use existing instead: put the size
  // rows typed in the Add Product grid on the bill against the existing product,
  // exactly as if it had been picked from search and entered in the size grid.
  const handleUseExistingProductSizesFromDialog = async (payload: UseExistingProductSizesPayload) => {
    closeProductDialog(false);
    if (!currentOrganization?.id || !payload.productId) return;

    // No qty typed yet → open the existing product's size grid to enter it there.
    if (payload.rows.length === 0) {
      await openSizeGridModal(payload.productId);
      return;
    }

    // Null active is still a live size. active = false is a deactivated SKU.
    let data: PurchaseVariantRow[] | null = null;
    let error: { message: string } | null = null;
    try {
      data = await fetchPurchaseVariantsForProducts(currentOrganization.id, [payload.productId], { includeNullActive: true });
    } catch (e) {
      error = { message: e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e) };
    }

    if (error) {
      toast({
        title: "Could not add product",
        description: existingProductSizesLoadMessage(error.message),
        variant: "destructive",
      });
      return;
    }

    // A product header with no active sizes is still the existing product.
    // The typed rows are added as new sizes below instead of blocking the bill.
    const existingVariants = (data || []) as any[];
    let product = embeddedProductRecord<any>(existingVariants[0]?.products);
    if (!product) {
      const { data: productRow, error: productError } = await supabase
        .from("products")
        .select(
          "id, product_name, brand, category, color, style, hsn_code, gst_per, requires_imei, purchase_gst_percent, sale_gst_percent, default_pur_price, default_sale_price, purchase_discount_type, purchase_discount_value, uom",
        )
        .eq("id", payload.productId)
        .eq("organization_id", currentOrganization.id)
        .is("deleted_at", null)
        .maybeSingle();
      if (productError || !productRow) {
        toast({
          title: "Could not add product",
          description: existingProductSizesLoadMessage(productError?.message),
          variant: "destructive",
        });
        return;
      }
      product = productRow;
    }

    // Serialised (IMEI) product: every typed row is its own unit. Matching by
    // size/colour would put every unit on the first unit's variant — and its IMEI.
    if (productRequiresImei({ requires_imei: product.requires_imei }, mobileERPSettings)) {
      await addSerializedUnitsFromUseExisting(product, existingVariants, payload.rows);
      return;
    }
    const items = payload.rows.map((row, index) => {
      // A scanned universal barcode (e.g. Jockey EAN) must stay on the line: use the
      // variant that already has it, otherwise create one with it (not a series code).
      const scannedBarcode = typedExternalBarcode(row);
      const scannedVariant = scannedBarcode
        ? existingVariants.find((v) => String(v.barcode || "").trim() === scannedBarcode)
        : undefined;
      const match = scannedVariant ?? matchExistingVariantForSizeRow(existingVariants, row, product.color);
      const typedPrices = {
        pur_price: row.pur_price > 0 ? row.pur_price : Number(match?.pur_price) || 0,
        sale_price: row.sale_price > 0 ? row.sale_price : Number(match?.sale_price) || 0,
        mrp: row.mrp != null && row.mrp > 0 ? row.mrp : Number(match?.mrp) || 0,
      };
      if (!match) {
        // Size/colour the existing product doesn't have yet — created on it,
        // same as a new size added in the size grid.
        return {
          qty: row.qty,
          variant: {
            id: `use-existing-new-${index}`,
            size: row.size,
            color: row.color,
            barcode: "",
            isCustomSize: true,
            requires_imei: product.requires_imei !== false,
            externalBarcode: scannedBarcode,
            ...typedPrices,
          },
        };
      }
      return {
        qty: row.qty,
        variant: {
          ...match,
          color: match.color || product.color || "",
          barcode_source: match.barcode_source || "generated",
          requires_imei: product.requires_imei !== false,
          // Matched by size/colour only: the scanned code still has to go on this line.
          externalBarcode: scannedVariant ? "" : scannedBarcode,
          ...typedPrices,
        },
      };
    });

    await handleSizeGridConfirm(items, undefined, product);
    const totalQty = payload.rows.reduce((sum, r) => sum + r.qty, 0);
    toast({
      title: "Added existing product",
      description: `${product.product_name} — ${payload.rows.length} size(s), qty ${totalQty} added to the bill`,
    });
  };

  // Add ALL active variants of a product as inline rows (qty=1 each).
  // Useful when the supplier ships every size/color of a style and the user
  // wants every variant pre-loaded into the purchase bill for editing.
  const addAllVariantsRows = async (productId: string, productIds?: string[], tierFilter?: PurchaseTierFilter) => {
    if (!currentOrganization) return;

    const ids = [...new Set((productIds?.length ? productIds : [productId]).filter(Boolean))];
    if (ids.length === 0) return;

    if (searchAbortControllerRef.current) {
      searchAbortControllerRef.current.abort();
      searchAbortControllerRef.current = null;
    }
    setSearchQuery("");
    setSearchResults([]);
    setShowSearch(false);

    // Now also skips sizes in the recycle bin (this copy did not).
    let data: PurchaseVariantRow[] | null = null;
    let error: { message: string } | null = null;
    try {
      data = await fetchPurchaseVariantsForProducts(currentOrganization.id, ids);
    } catch (e) {
      error = { message: e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e) };
    }

    if (error || !data || data.length === 0) {
      toast({
        title: "Error",
        description: "Could not load variants for this product",
        variant: "destructive",
      });
      return;
    }

    // The picked row's MRP tier / rate tier only (all sizes when it matches none).
    const tierData = filterVariantsToTier(data, tierFilter);

    const sorted = [...tierData].sort((a: any, b: any) => {
      const ca = (a.color || "").toString();
      const cb = (b.color || "").toString();
      if (ca !== cb) return ca.localeCompare(cb);
      return (a.size || "").toString().localeCompare((b.size || "").toString(), undefined, { numeric: true });
    });

    const newRows: LineItem[] = [];
    sorted.forEach((v: any, idx: number) => {
      const product = v.products as any;
      const purPrice = v.pur_price || product?.default_pur_price || 0;
      const salePrice = v.sale_price || product?.default_sale_price || 0;
      const gstPer = product?.purchase_gst_percent ?? product?.gst_per ?? 0;
      const discountPercent = productPurchaseDiscountPercent(product, purPrice);
      const uom = product?.uom || 'NOS';
      const mtrMult = getMtrMultiplier({ uom, size: v.size || '', qty: 1 });
      const subTotal = mtrMult * purPrice;
      const lineTotal = subTotal - subTotal * (discountPercent / 100);

      newRows.push({
        temp_id: Date.now().toString() + Math.random() + idx,
        product_id: product?.id || productId,
        sku_id: v.id,
        product_name: product?.product_name || "",
        size: v.size || "",
        qty: 1,
        pur_price: purPrice,
        sale_price: salePrice,
        mrp: v.mrp || 0,
        gst_per: isDcPurchase ? 0 : gstPer,
        hsn_code: product?.hsn_code || "",
        barcode: v.barcode || "",
        discount_percent: discountPercent,
        line_total: lineTotal,
        brand: product?.brand || "",
        category: product?.category || "",
        color: v.color || product?.color || "",
        style: product?.style || "",
        uom,
        requires_imei: product?.requires_imei !== false,
      });
    });

    setLineItems((prev) => [...prev, ...newRows]);
    toast({
      title: "All variants added",
      description: `Added ${newRows.length} variant${newRows.length === 1 ? "" : "s"} to bill (qty 1 each — adjust as needed).`,
    });
    setTimeout(() => {
      lastQtyInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      lastQtyInputRef.current?.focus();
    }, 100);
  };

  const addInlineRow = async (variant: ProductVariant) => {
    // Serialised (IMEI) product: the picked variant is one physical unit with its
    // own IMEI. A new purchase line is a new unit — never reuse that IMEI; ask for
    // this unit's IMEI instead (same as re-purchase).
    if (productRequiresImei({ requires_imei: variant.requires_imei }, mobileERPSettings)) {
      const resolvedUom = await ensureVariantUom(variant);
      const line = createLineItemRow({
        product_id: variant.product_id,
        sku_id: "",
        product_name: variant.product_name,
        size: variant.size,
        qty: 1,
        pur_price: variant.pur_price,
        sale_price: variant.sale_price,
        mrp: variant.mrp || 0,
        gst_per: variant.gst_per,
        hsn_code: variant.hsn_code,
        barcode: "",
        discount_percent: productPurchaseDiscountPercent(variant, variant.pur_price || 0),
        brand: variant.brand || "",
        category: variant.category || "",
        color: variant.color || "",
        style: variant.style || "",
        uom: resolvedUom,
        requires_imei: true,
      });
      setLineItems((prev) => [...prev, line]);
      openImeiScanForLine(line, 1);
      return;
    }

    let skuId = variant.id;
    let barcode = variant.barcode;
    const reuseSharedBarcode = keepSameRowOnSelect({
      barcode_source: variant.barcode_source,
      barcode: variant.barcode,
    });

    // Smart barcode logic
    if (reuseSharedBarcode) {
      // Same barcode / non-serialized accessory: reuse existing variant+barcode
      if (!barcode && isAutoBarcode) {
        barcode = await barcodeForExistingSku(skuId, barcode);
      }
    } else {
      // Selecting an existing product = template only → new barcode + new SKU.
      // Pur/sale edits on this line update the NEW SKU only; old master stays intact.
      const result = await forkVariantForPurchaseLine({
        product_id: variant.product_id,
        size: variant.size,
        color: variant.color,
        pur_price: variant.pur_price,
        sale_price: variant.sale_price,
        mrp: variant.mrp,
      });
      if (!result) return;
      skuId = result.id;
      barcode = result.barcode;
    }

    const resolvedUom = await ensureVariantUom(variant);
    const mtrMult = getMtrMultiplier({ uom: resolvedUom, size: variant.size || '', qty: 1 });
    const subTotal = mtrMult * variant.pur_price;
    const inlineDisc = productPurchaseDiscountPercent(variant, variant.pur_price || 0);
    const discountAmount = roundMoney(subTotal * (inlineDisc / 100));
    const lineTotal = roundMoney(subTotal - discountAmount);
    const newItem: LineItem = {
      temp_id: Date.now().toString() + Math.random(),
      product_id: variant.product_id,
      sku_id: skuId,
      product_name: variant.product_name,
      size: variant.size,
      qty: 1,
      pur_price: variant.pur_price,
      sale_price: variant.sale_price,
      mrp: variant.mrp || 0,
      gst_per: variant.gst_per,
      hsn_code: variant.hsn_code,
      barcode: barcode,
      discount_percent: inlineDisc,
      line_total: lineTotal,
      brand: variant.brand || "",
      category: variant.category || "",
      color: variant.color || "",
      style: variant.style || "",
      uom: resolvedUom,
      requires_imei: variant.requires_imei !== false,
    };
    setLineItems([...lineItems, newItem]);
  };

  const addItemRow = (item: Omit<LineItem, "temp_id" | "line_total">) => {
    setLineItems((prev) => {
      const next = [...prev, createLineItemRow(item)];
      setVisibleItemCount((vc) =>
        Math.max(vc, next.length <= 200 ? next.length : vc + 1),
      );
      return next;
    });
  };

  const openImeiScanForLine = (item: LineItem, qty: number) => {
    if (!item.product_id || qty < 1) return;
    setImeiScanItem({ tempId: item.temp_id, qty, item });
    setShowIMEIScanDialog(true);
  };

  /** Move to the next queued IMEI collection, or close the dialog when done. */
  const advanceImeiScanQueue = () => {
    setImeiScanQueue((queue) => {
      const [next, ...rest] = queue;
      if (next) {
        setImeiScanItem(next);
        setShowIMEIScanDialog(true);
      } else {
        setImeiScanItem(null);
        setShowIMEIScanDialog(false);
        focusSearchBar();
      }
      return rest;
    });
  };

  const updateLineItem = (temp_id: string, field: keyof LineItem, value: any) => {
    // Mobile ERP: qty > 1 must become one row per IMEI — serialized products only.
    if (
      field === "qty" &&
      isMobileERPMode &&
      mobileERPSettings?.imei_scan_enforcement
    ) {
      const qty = Number(value) || 0;
      if (qty > 1) {
        const item = lineItems.find((i) => i.temp_id === temp_id);
        if (
          item?.product_id &&
          purchaseLineNeedsImeiPerUnit(item, mobileERPSettings)
        ) {
          openImeiScanForLine(item, qty);
          return;
        }
      }
    }

    if (field === "sale_price") {
      lineSaleTypedRef.current.add(temp_id);
      lineMrpEditBaseRef.current.delete(temp_id);
    }
    const scaleSaleWithMrp = field === "mrp" && !lineSaleTypedRef.current.has(temp_id);
    // MRP off (Settings → Purchase): the hidden MRP box still carries the item's old MRP, so a
    // sale price cut (₹1,350 → ₹650) left MRP ₹1,350 on the item and POS billed ₹700/pc as
    // Discount. With MRP off, MRP follows the typed sale price.
    const mrpFollowsSale = field === "sale_price" && settings != null && !purchaseShowMrp;

    setLineItems((items) =>
      items.map((item) => {
        if (item.temp_id === temp_id) {
          const updated = { ...item, [field]: value };
          if (mrpFollowsSale && Number(value) > 0) {
            updated.mrp = Number(value);
          }
          if (scaleSaleWithMrp) {
            let base = lineMrpEditBaseRef.current.get(temp_id);
            if (!base) {
              base = { sale_price: Number(item.sale_price) || 0, mrp: Number(item.mrp) || 0 };
              lineMrpEditBaseRef.current.set(temp_id, base);
            }
            updated.sale_price = pricesForTypedMrp(
              { pur_price: 0, sale_price: base.sale_price, mrp: base.mrp },
              Number(value) || 0,
            ).sale_price;
          }
          if (field === "qty" || field === "pur_price" || field === "discount_percent" || field === "size") {
            return recalcLineTotal(updated);
          }
          // No garment GST auto-rule here: gst_per is the Purchase GST the supplier
          // billed, so the purchase amount tallies. Sale GST follows the sale price
          // at billing time (Sale bill / POS) and in the product's Sale GST field.
          return updated;
        }
        return item;
      })
    );

    if (field === "pur_price" || field === "sale_price") {
      scheduleVariantPriceSync(temp_id);
    }
  };

  /**
   * One serialised unit = one product_variant whose barcode is its IMEI.
   * Returns the variant id for this IMEI on `item`'s product, creating it when
   * needed. Throws when the IMEI is empty, already on another line of this
   * bill, or belongs to a different product.
   */
  const resolveImeiUnitVariant = async (
    item: Pick<LineItem, "product_id" | "size" | "color" | "pur_price" | "sale_price" | "mrp">,
    rawImei: string,
    billLinesToCheck: LineItem[],
  ): Promise<{ variantId: string; imei: string }> => {
    if (!currentOrganization) throw new Error("No organization selected");
    const imei = String(rawImei || "").replace(/\s/g, "").toUpperCase();
    if (!imei) throw new Error("IMEI is empty");

    if (billLinesToCheck.some((l) => (l.barcode || "").trim().toUpperCase() === imei)) {
      throw new Error(`IMEI ${imei} is already on this bill.`);
    }

    const sizeBase = (item.size || "").trim() || "None";
    const colorVal = (item.color || "").trim() || null;

    // Same IMEI already on this product (e.g. created in Product Master) → that unit.
    const { data: existingRows, error: existingError } = await supabase
      .from('product_variants')
      .select('id, product_id, products!inner(id)')
      .eq('barcode', imei)
      .eq('organization_id', currentOrganization.id)
      .is('deleted_at', null)
      .is('products.deleted_at', null);
    if (existingError) throw existingError;
    const sameProduct = (existingRows || []).find((r) => r.product_id === item.product_id);
    if (sameProduct) return { variantId: sameProduct.id, imei };
    if ((existingRows || []).length > 0) {
      throw new Error(`IMEI ${imei} is already used on another product. Scan a different IMEI.`);
    }

    // Create a NEW product_variant with this IMEI as barcode (unit-as-variant)
    const { data: newVariant, error: varError } = await supabase
      .from('product_variants')
      .insert({
        organization_id: currentOrganization.id,
        product_id: item.product_id,
        size: sizeBase,
        color: colorVal,
        barcode: imei,
        barcode_source: 'external',
        pur_price: item.pur_price,
        sale_price: item.sale_price,
        mrp: item.mrp || 0,
        stock_qty: 0,
        active: true,
      })
      .select('id')
      .single();
    if (varError) throw varError;

    // Track freshly inserted rows only (reused units above are pre-existing).
    const tracked = imeiSessionCreatedVariantsRef.current.get(item.product_id) ?? new Set<string>();
    tracked.add(newVariant.id);
    imeiSessionCreatedVariantsRef.current.set(item.product_id, tracked);
    return { variantId: newVariant.id, imei };
  };

  // Handle IMEI scan confirmation - each IMEI becomes its own product_variant
  const handleIMEIScanConfirm = async (imeiNumbers: string[]) => {
    if (!imeiScanItem || !currentOrganization) return;
    const { tempId, item } = imeiScanItem;

    try {
      const newRows: LineItem[] = [];
      const sizeBase = (item.size || "").trim() || "None";
      const colorVal = (item.color || "").trim() || null;
      const otherLines = lineItems.filter((l) => l.temp_id !== tempId);

      for (let idx = 0; idx < imeiNumbers.length; idx++) {
        if (!String(imeiNumbers[idx] || "").trim()) {
          throw new Error(`IMEI #${idx + 1} is empty`);
        }
        const { variantId, imei } = await resolveImeiUnitVariant(
          item,
          imeiNumbers[idx],
          [...otherLines, ...newRows],
        );

        const subTotal = 1 * item.pur_price;
        const discountAmount = subTotal * (item.discount_percent / 100);
        newRows.push({
          ...item,
          temp_id:
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `${Date.now()}_${idx}_${Math.random().toString(36).slice(2)}`,
          qty: 1,
          size: sizeBase,
          color: colorVal || "",
          sku_id: variantId,
          barcode: imei,
          line_total: subTotal - discountAmount,
        });
      }

      setLineItems(prev => {
        const filtered = prev.filter(i => i.temp_id !== tempId);
        const originalIndex = prev.findIndex(i => i.temp_id === tempId);
        filtered.splice(originalIndex >= 0 ? originalIndex : filtered.length, 0, ...newRows);
        return filtered;
      });

      toast({
        title: "IMEI Numbers Added",
        description: `${imeiNumbers.length} items with individual IMEI barcodes created`,
      });
    } catch (error: any) {
      const info = extractErrorInfo(error);
      toast({
        title: "IMEI scan failed",
        description: info.message || "Failed to create IMEI variants",
        variant: "destructive",
        duration: 10000,
      });
    }

    advanceImeiScanQueue();
  };

  // Self-serve "not serialized" unblock (admin/manager only): flip the product
  // flag, remember the choice per category, soft-delete per-IMEI variants created
  // during this bill's session, fold their quantities back into the current line,
  // and resume it as a normal shared-barcode quantity line — no re-scan.
  const handleMarkNotSerialized = async () => {
    const productId = imeiScanItem?.item.product_id;
    if (!imeiScanItem || !productId || !currentOrganization || isMarkingNotSerialized) return;
    if (!canFixImeiFlag) return;
    setIsMarkingNotSerialized(true);
    try {
      const { tempId, item } = imeiScanItem;
      const { error: flagError } = await supabase
        .from("products")
        .update({ requires_imei: false })
        .eq("id", productId)
        .eq("organization_id", currentOrganization.id);
      if (flagError) throw flagError;

      rememberRequiresImeiFormChoice(false, item.category);

      // Auto-cleanup: soft-delete session-created per-IMEI variants for this
      // product (pre-existing reused SKUs are never tracked, never touched).
      const createdIds = imeiSessionCreatedVariantsRef.current.get(productId) ?? new Set<string>();
      if (createdIds.size > 0) {
        const { error: delError } = await supabase
          .from("product_variants")
          .update({ deleted_at: new Date().toISOString(), active: false } as never)
          .in("id", [...createdIds])
          .eq("organization_id", currentOrganization.id);
        if (delError) throw delError;
      }
      imeiSessionCreatedVariantsRef.current.delete(productId);

      // Fold split-line quantities from the deleted variants back into the
      // current line and unflag every line of this product.
      setLineItems((prev) => {
        const foldedQty = prev
          .filter((l) => l.product_id === productId && createdIds.has(l.sku_id) && l.temp_id !== tempId)
          .reduce((sum, l) => sum + (Number(l.qty) || 0), 0);
        return prev
          .filter((l) => !(l.product_id === productId && createdIds.has(l.sku_id) && l.temp_id !== tempId))
          .map((l) => {
            if (l.product_id !== productId) return l;
            const unflagged = { ...l, requires_imei: false };
            return l.temp_id === tempId
              ? recalcLineTotal({ ...unflagged, qty: (Number(l.qty) || 0) + foldedQty })
              : unflagged;
          });
      });

      // Drop queued IMEI collections for the same product — their lines are now
      // normal quantity lines — and resume with the next remaining collection.
      const rest = imeiScanQueue.filter((q) => q.item.product_id !== productId);
      if (rest.length > 0) {
        const [next, ...later] = rest;
        setImeiScanItem(next);
        setImeiScanQueue(later);
        setShowIMEIScanDialog(true);
      } else {
        setImeiScanQueue([]);
        setImeiScanItem(null);
        setShowIMEIScanDialog(false);
        focusSearchBar();
      }

      toast({
        title: "Marked as non-serialized",
        description: `"${item.product_name}" no longer requires IMEI — bill it with a shared barcode quantity.`,
      });
    } catch (error: unknown) {
      const info = extractErrorInfo(error);
      toast({
        title: "Could not update product",
        description: info.message || "Failed to mark as non-serialized",
        variant: "destructive",
      });
    } finally {
      setIsMarkingNotSerialized(false);
    }
  };

  // Accessory unblock (any role): the box's universal barcode (EAN/UPC) was
  // scanned into the IMEI box. Bill the whole quantity on one normal variant with
  // that barcode instead of one IMEI unit per piece. Admin/manager also untick
  // "requires IMEI" on the product so later bills and POS treat it as normal stock.
  const handleUseUniversalBarcode = async (rawBarcode: string) => {
    if (!imeiScanItem || !currentOrganization || isUsingNormalBarcode) return;
    const { tempId, item, qty } = imeiScanItem;
    if (!item.product_id) return;
    const barcode = String(rawBarcode || "").replace(/\s/g, "").toUpperCase();
    if (!barcode) return;
    setIsUsingNormalBarcode(true);
    try {
      const otherProductLine = lineItems.find(
        (l) =>
          l.temp_id !== tempId &&
          l.product_id !== item.product_id &&
          (l.barcode || "").trim().toUpperCase() === barcode,
      );
      if (otherProductLine) {
        throw new Error(`Barcode ${barcode} is already on "${otherProductLine.product_name}" in this bill.`);
      }

      const { data: existingRows, error: existingError } = await supabase
        .from("product_variants")
        .select("id, product_id, products!inner(id, product_name)")
        .eq("barcode", barcode)
        .eq("organization_id", currentOrganization.id)
        .is("deleted_at", null)
        .is("products.deleted_at", null);
      if (existingError) throw existingError;

      let variantId = (existingRows || []).find((r) => r.product_id === item.product_id)?.id;
      if (!variantId && (existingRows || []).length > 0) {
        const owner = (existingRows as any[])[0]?.products?.product_name;
        throw new Error(
          `Barcode ${barcode} belongs to another product${owner ? ` ("${owner}")` : ""}. Search that product instead.`,
        );
      }
      if (!variantId) {
        const { data: newVariant, error: varError } = await supabase
          .from("product_variants")
          .insert({
            organization_id: currentOrganization.id,
            product_id: item.product_id,
            size: (item.size || "").trim() || "None",
            color: (item.color || "").trim() || null,
            barcode,
            barcode_source: "external",
            pur_price: item.pur_price,
            sale_price: item.sale_price,
            mrp: item.mrp || 0,
            stock_qty: 0,
            active: true,
          })
          .select("id")
          .single();
        if (varError) throw varError;
        variantId = newVariant.id;
      }

      let productUnflagged = false;
      if (canFixImeiFlag) {
        const { error: flagError } = await supabase
          .from("products")
          .update({ requires_imei: false })
          .eq("id", item.product_id)
          .eq("organization_id", currentOrganization.id);
        if (!flagError) {
          productUnflagged = true;
          rememberRequiresImeiFormChoice(false, item.category);
        }
      }

      const lineQty = Math.max(1, Number(qty) || 1);
      setLineItems((prev) =>
        prev.map((l) =>
          l.temp_id === tempId
            ? recalcLineTotal({ ...l, qty: lineQty, sku_id: variantId!, barcode, requires_imei: false })
            : l,
        ),
      );

      toast({
        title: "Added as normal stock",
        description: productUnflagged
          ? `${lineQty} × "${item.product_name}" on barcode ${barcode}. IMEI scan is now off for this product.`
          : `${lineQty} × "${item.product_name}" on barcode ${barcode}. Ask an admin to untick "Requires IMEI" on this product to skip this step next time.`,
      });
      advanceImeiScanQueue();
    } catch (error: unknown) {
      const info = extractErrorInfo(error);
      toast({
        title: "Could not use this barcode",
        description: info.message || "Failed to add as normal stock",
        variant: "destructive",
        duration: 10000,
      });
    } finally {
      setIsUsingNormalBarcode(false);
    }
  };

  const handleImeiCorrection = useCallback(
    async (item: LineItem, rawBarcode: string) => {
      if (!currentOrganization?.id || !mobileERPSettings?.allow_imei_edit_after_save || !item.sku_id) return;
      const cleaned = rawBarcode.replace(/\s/g, "").toUpperCase();
      if (!cleaned || cleaned === item.barcode) return;

      if (
        productRequiresImei({ requires_imei: item.requires_imei }, mobileERPSettings) &&
        !validateIMEI(cleaned, mobileERPSettings.imei_min_length, mobileERPSettings.imei_max_length)
      ) {
        toast({
          title: "Invalid IMEI",
          description: `IMEI must be ${mobileERPSettings.imei_min_length}-${mobileERPSettings.imei_max_length} characters.`,
          variant: "destructive",
        });
        return;
      }

      const universalWarning = getUniversalCodeScanWarning(cleaned);
      if (universalWarning) {
        toast({ title: "Check scan", description: universalWarning });
      }

      try {
        // Another line points at the same variant (e.g. a second unit added with the
        // same product details): renaming the shared variant would change the other
        // line's IMEI too. Give this unit its own variant instead.
        const sharesVariant = lineItems.some(
          (l) => l.temp_id !== item.temp_id && l.sku_id && l.sku_id === item.sku_id,
        );
        if (sharesVariant) {
          const { variantId, imei } = await resolveImeiUnitVariant(
            item,
            cleaned,
            lineItems.filter((l) => l.temp_id !== item.temp_id),
          );
          setLineItems((prev) =>
            prev.map((l) => (l.temp_id === item.temp_id ? { ...l, sku_id: variantId, barcode: imei } : l)),
          );
          toast({ title: "IMEI updated", description: imei });
          return;
        }

        const conflict = await checkBarcodeExists(cleaned, currentOrganization.id, item.sku_id);
        if (conflict.exists) {
          toast({
            title: "IMEI already exists",
            description: `Used on ${conflict.productName}`,
            variant: "destructive",
          });
          return;
        }

        const { error } = await supabase
          .from("product_variants")
          .update({ barcode: cleaned })
          .eq("id", item.sku_id)
          .eq("organization_id", currentOrganization.id);

        if (error) throw error;

        await syncPurchaseItemBarcodesForSku(currentOrganization.id, item.sku_id, cleaned);
        updateLineItem(item.temp_id, "barcode", cleaned);
        toast({ title: "IMEI updated", description: cleaned });
      } catch (err: any) {
        toast({
          title: "Could not update IMEI",
          description: err.message || "Update failed",
          variant: "destructive",
        });
      }
    },
    // resolveImeiUnitVariant is recreated each render; lineItems keeps it current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentOrganization?.id, mobileERPSettings, updateLineItem, lineItems],
  );

  // Wholesale "let users type their own barcode" (Settings → Purchase): the line's size gets the
  // typed code (its saved size row too, so stock / labels / old bills follow it). A code another
  // size of the shop or another line of this bill already has is refused.
  const handleOwnBarcodeEdit = async (item: LineItem, rawBarcode: string) => {
    if (!currentOrganization?.id || !wholesaleOpts.manualBarcodeEdit || isBillLocked) return;
    const code = rawBarcode.replace(/\s/g, "").toUpperCase();
    if (!code || code === (item.barcode || "").toUpperCase()) return;
    const inBill = lineItems.find(
      (l) => l.temp_id !== item.temp_id && (l.barcode || "").toUpperCase() === code && l.sku_id !== item.sku_id,
    );
    if (inBill) {
      toast({
        title: "Barcode already on this bill",
        description: `${code} is on ${inBill.product_name} ${inBill.size || ""}`.trim(),
        variant: "destructive",
      });
      return;
    }
    try {
      if (item.sku_id) {
        const conflict = await checkBarcodeExists(code, currentOrganization.id, item.sku_id);
        if (conflict.exists) {
          toast({
            title: "Barcode already exists",
            description: `Used on ${conflict.productName || "another item"}`,
            variant: "destructive",
          });
          return;
        }
        const { error } = await supabase
          .from("product_variants")
          .update({ barcode: code, barcode_source: "external" })
          .eq("id", item.sku_id)
          .eq("organization_id", currentOrganization.id);
        if (error) throw error;
        await syncPurchaseItemBarcodesForSku(currentOrganization.id, item.sku_id, code);
      }
      // Every line of the same size row carries the same code.
      setLineItems((prev) =>
        prev.map((l) =>
          l.temp_id === item.temp_id || (item.sku_id && l.sku_id === item.sku_id) ? { ...l, barcode: code } : l,
        ),
      );
      toast({ title: "Barcode changed", description: `${item.product_name} ${item.size || ""} → ${code}` });
    } catch (err: any) {
      toast({
        title: "Could not change barcode",
        description: err?.message || "Update failed",
        variant: "destructive",
      });
    }
  };

  // Handle Roll Entry confirmation — each roll becomes a variant with unique barcode
  const handleRollEntryConfirm = async (rolls: Array<{ color: string; meters: number }>) => {
    if (!rollEntryProduct || !currentOrganization) return;

    try {
      const newRows: LineItem[] = [];
      const product = rollEntryProduct;
      const discountPercent = productPurchaseDiscountPercent(product, product.default_pur_price || 0);

      for (let idx = 0; idx < rolls.length; idx++) {
        const roll = rolls[idx];
        const rollBarcode = isAutoBarcode ? await generateCentralizedBarcode() : '';

        if (isAutoBarcode) {
          const { data: newVariant, barcode: freshBarcode } = await insertGeneratedProductVariant<{
            id: string;
          }>({
            organization_id: currentOrganization.id,
            product_id: product.id,
            size: roll.meters.toString(),
            color: roll.color || null,
            barcode: rollBarcode,
            barcode_source: "generated",
            pur_price: product.default_pur_price || 0,
            sale_price: product.default_sale_price || 0,
            mrp: 0,
            stock_qty: 0,
            active: true,
          });
          const purPrice = product.default_pur_price || 0;
          const subTotal = roll.meters * purPrice;
          const discAmount = subTotal * (discountPercent / 100);
          newRows.push({
            temp_id: Date.now().toString() + Math.random() + idx,
            product_id: product.id,
            sku_id: newVariant.id,
            product_name: product.product_name,
            size: roll.meters.toString(),
            qty: 1,
            pur_price: purPrice,
            sale_price: product.default_sale_price || 0,
            mrp: 0,
            gst_per: product.purchase_gst_percent ?? product.gst_per ?? 0,
            hsn_code: product.hsn_code || "",
            barcode: freshBarcode,
            discount_percent: discountPercent,
            line_total: subTotal - discAmount,
            brand: product.brand || "",
            category: product.category || "",
            color: roll.color || "",
            style: product.style || "",
            uom: 'MTR',
          });
          continue;
        }

        // Create a new product_variant for this roll
        const { data: newVariant, error: varError } = await supabase
          .from('product_variants')
          .insert({
            organization_id: currentOrganization.id,
            product_id: product.id,
            size: roll.meters.toString(),
            color: roll.color || null,
            barcode: rollBarcode,
            pur_price: product.default_pur_price || 0,
            sale_price: product.default_sale_price || 0,
            mrp: 0,
            stock_qty: 0,
            active: true,
          })
          .select('id')
          .single();

        if (varError) throw varError;

        const purPrice = product.default_pur_price || 0;
        const subTotal = roll.meters * purPrice;
        const discAmount = subTotal * (discountPercent / 100);

        newRows.push({
          temp_id: Date.now().toString() + Math.random() + idx,
          product_id: product.id,
          sku_id: newVariant.id,
          product_name: product.product_name,
          size: roll.meters.toString(),
          qty: 1,
          pur_price: purPrice,
          sale_price: product.default_sale_price || 0,
          mrp: 0,
          gst_per: product.purchase_gst_percent ?? product.gst_per ?? 0,
          hsn_code: product.hsn_code || "",
          barcode: rollBarcode,
          discount_percent: discountPercent,
          line_total: subTotal - discAmount,
          brand: product.brand || "",
          category: product.category || "",
          color: roll.color || "",
          style: product.style || "",
          uom: 'MTR',
        });
      }

      setLineItems(prev => [...prev, ...newRows]);

      toast({
        title: "Rolls Added",
        description: `${rolls.length} rolls (${rolls.reduce((s, r) => s + r.meters, 0).toFixed(1)} MTR) added with individual barcodes`,
      });
    } catch (error: any) {
      toast({
        title: "Error",
        description: `Failed to create roll variants: ${error.message}`,
        variant: "destructive",
      });
    }

    setShowRollEntryDialog(false);
    setRollEntryProduct(null);
  };

  const removeLineItem = async (temp_id: string) => {
    // Capture removed item BEFORE state update so we can tag the product
    const removed = lineItems.find((item) => item.temp_id === temp_id);
    if (
      removed &&
      isEditMode &&
      originalLineItems.some((item) => item.temp_id === temp_id)
    ) {
      if (!window.confirm(removeSavedPurchaseLineMessage(softwareBillNo, removed))) return;
      confirmedSavedLineRemovalsRef.current.add(temp_id);
    }
    setLineItems((items) => items.filter((item) => item.temp_id !== temp_id));
    if (removed?.product_id) unsavedProductCandidatesRef.current.add(removed.product_id);

    if (removed?.sku_id && currentOrganization?.id) {
      draftSkuGuardRef.current.remove(removed.sku_id);
      const remainingSkuIds = lineItems
        .filter((item) => item.temp_id !== temp_id && item.sku_id)
        .map((item) => item.sku_id as string);
      void recycleUnusedGeneratedSku({
        organizationId: currentOrganization.id,
        skuId: removed.sku_id,
        excludeSkuIds: remainingSkuIds,
      });
    }

    // Tag the underlying product as "user cancelled" so it's easy to spot
    // on the Product Dashboard (added but never billed). Only when the
    // product currently has 0 stock and no purchase history.
    if (removed?.product_id && currentOrganization?.id) {
      try {
        // If product has any prior purchase, don't tag.
        // Existence check only — an exact COUNT here scanned every tenant's rows.
        const { data: priorPurchase } = await supabase
          .from("purchase_items")
          .select("id")
          .eq("product_id", removed.product_id)
          .is("deleted_at", null)
          .limit(1)
          .maybeSingle();
        if (!priorPurchase) {
          // Check total stock across variants
          const { data: vrows } = await supabase
            .from("product_variants")
            .select("stock_qty")
            .eq("product_id", removed.product_id)
            .is("deleted_at", null);
          const totalStock = (vrows || []).reduce(
            (s: number, v: any) => s + (Number(v.stock_qty) || 0),
            0
          );
          if (totalStock === 0) {
            await bestEffortWrite(
              "purchase:tag-user-cancelled",
              () =>
                supabase
                  .from("products")
                  .update({ user_cancelled_at: new Date().toISOString() })
                  .eq("id", removed.product_id)
                  .eq("organization_id", currentOrganization.id),
              { organizationId: currentOrganization.id, recordId: removed.product_id },
            );
          }
        }
      } catch (err) {
        console.warn("[PurchaseEntry] tag user_cancelled failed:", err);
      }
    }
  };

  const handleCopyLastRow = () => {
    if (lineItems.length === 0) return;
    const lastItem = lineItems[lineItems.length - 1];
    const newItem: LineItem = {
      ...lastItem,
      temp_id: Date.now().toString() + Math.random(),
    };
    setLineItems([...lineItems, newItem]);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowDown") {
        e.preventDefault();
        handleCopyLastRow();
      }
      // Press "1" key to open Add New Product dialog — skip when typing in any input field
      if (e.key === "1" && !showProductDialog) {
        const active = document.activeElement as HTMLElement;
        const tag = active?.tagName?.toLowerCase();
        const isEditable = active?.isContentEditable;
        if (tag === "input" || tag === "textarea" || tag === "select" || isEditable) {
          return; // Allow normal typing
        }
        e.preventDefault();
        openAddProductDialog();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lineItems, showProductDialog, openAddProductDialog]);

  // Auto-focus search bar when ProductEntryDialog closes
  useEffect(() => {
    if (!showProductDialog) {
      focusSearchBar();
    }
  }, [showProductDialog, focusSearchBar]);

  // Auto-focus search bar on page load
  useEffect(() => {
    if (settings && autoFocusSearch) {
      setTimeout(() => searchInputRef.current?.focus(), 300);
    }
  }, [settings, autoFocusSearch]);

  const handleUnlockBill = async () => {
    if (!editingBillId || !currentOrganization?.id) return;
    const { error } = await supabase
      .from('purchase_bills')
      .update({ is_locked: false })
      .eq('id', editingBillId);
    if (error) {
      toast({ title: "Error", description: "Failed to unlock bill", variant: "destructive" });
      return;
    }
    setIsBillLocked(false);
    setShowUnlockConfirm(false);
    toast({ title: "Bill Unlocked", description: "You can now edit this bill." });
  };

  const releaseSaveLock = () => {
    if (saveLockTimeoutRef.current) {
      clearTimeout(saveLockTimeoutRef.current);
      saveLockTimeoutRef.current = null;
    }
    savingRef.current = false;
    setLoading(false);
  };

  /** "Restore and save": put the blocked products / sizes back from the Recycle Bin, then save. */
  const restoreDeletedAndSave = async () => {
    const block = deletedLinesBlock;
    const orgId = currentOrganization?.id;
    if (!block || !orgId) return;
    setRestoringDeleted(true);
    try {
      // In batches of ID_BATCH_SIZE: the gateway rejects URLs past ~200 ids.
      for (let i = 0; i < block.productIds.length; i += ID_BATCH_SIZE) {
        const batch = block.productIds.slice(i, i + ID_BATCH_SIZE);
        const { error } = await supabase
          .from("products")
          .update({ deleted_at: null, deleted_by: null } as never)
          .eq("organization_id", orgId)
          .in("id", batch);
        if (error) throw error;
      }
      for (let i = 0; i < block.skuIds.length; i += ID_BATCH_SIZE) {
        const batch = block.skuIds.slice(i, i + ID_BATCH_SIZE);
        const { error } = await supabase
          .from("product_variants")
          .update({ deleted_at: null, active: true } as never)
          .eq("organization_id", orgId)
          .in("id", batch);
        if (error) throw error;
      }
      setDeletedLinesBlock(null);
      toast({ title: "Restored from Recycle Bin", description: "Saving the bill…" });
      await handleSave();
    } catch (err) {
      toast({
        title: "Could not restore",
        description: `${err instanceof Error ? err.message : String(err)}. Restore it from Recycle Bin, or remove the lines.`,
        variant: "destructive",
      });
    } finally {
      setRestoringDeleted(false);
    }
  };

  /** "Remove these lines": take the blocked lines off the bill. */
  const removeDeletedLines = () => {
    const block = deletedLinesBlock;
    if (!block) return;
    const drop = new Set(block.tempIds);
    setLineItems((prev) => {
      const next = prev.filter((l) => !drop.has(l.temp_id));
      lineItemsRef.current = next;
      return next;
    });
    setDeletedLinesBlock(null);
    toast({ title: `${drop.size} line${drop.size === 1 ? "" : "s"} removed`, description: "Check the bill and save again." });
  };

  const handleSave = async () => {
    // Synchronous double-click guard. `loading` alone is async — set both immediately
    // so the button disables before validation/duplicate checks finish.
    if (savingRef.current || loading || excelImportLoading) {
      if (excelImportLoading) {
        toast({
          title: "Import in progress",
          description: `Loading ${excelImportLoading.current.toLocaleString("en-IN")} of ${excelImportLoading.total.toLocaleString("en-IN")} items. Please wait before saving.`,
        });
      } else {
        toast({
          title: "Save in progress",
          description: "Please wait — clicking Save again can add quantity twice.",
        });
      }
      return;
    }

    savingRef.current = true;
    setLoading(true);
    saveLockTimeoutRef.current = setTimeout(() => {
      if (savingRef.current) {
        // The save request is still running. Opening the lock here let a second Save start
        // before the first one finished: two purchase bills, stock added twice (review item
        // B9). The lock now stays until the request ends (the `finally` below releases it).
        console.warn("[PurchaseEntry] Save is taking longer than expected — lock kept");
        toast({
          title: "Still saving…",
          description:
            "This is taking longer than usual. Do not save again: the bill may already be saved. Wait, or reload this page and check Purchase Bills first. Your draft is kept.",
          variant: "destructive",
          duration: 20000,
        });
      }
    }, SAVE_LOCK_MAX_MS);

    try {
      await doSave();
    } catch (err: any) {
      console.error("[PurchaseEntry] Unexpected save error (outer guard):", err);
      const copy = formatPurchaseBillSaveFailedCopy({ error: err, lineItems });
      toast({
        title: copy.title,
        description: copy.message,
        variant: "destructive",
        duration: 12000,
      });
    } finally {
      releaseSaveLock();
    }
  };

  /** Drop live price syncs not yet started and wait (at most 15 s) for those running. */
  const settleLivePriceSyncs = async (): Promise<typeof lineItems> => {
    Object.values(syncDebounceRef.current).forEach(clearTimeout);
    syncDebounceRef.current = {};
    const running = [...liveSyncInFlightRef.current.values()];
    if (running.length === 0) return lineItems;
    await Promise.race([Promise.allSettled(running), new Promise((r) => setTimeout(r, 15_000))]);
    return lineItemsRef.current;
  };

  const doSave = async () => {
    posSaveBegin("purchase-save");

    // A changed price syncs to its item ~0.6 s later and can make the new-price row (a fork).
    // Saved meanwhile, the save made the same row again (two rows, same barcode). Syncs not yet
    // started are dropped (the save resolves the price tier itself); running ones are awaited and
    // their lines read again.
    let startLines = await settleLivePriceSyncs();
    
    // Use Zod schema validation
    const validation = validatePurchaseBill({
      supplier_name: billData.supplier_name,
      supplier_id: billData.supplier_id || undefined,
      supplier_invoice_no: billData.supplier_invoice_no || undefined,
    });

    if (!validation.success) {
      toast({
        title: "Validation Error",
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    if (!billData.supplier_invoice_no.trim()) {
      toast({
        title: "Validation Error",
        description: "Supplier invoice number is required",
        variant: "destructive",
      });
      return;
    }

    // Excel-style sheet: make the typed items first; the bill then saves as usual.
    if (sheetActive || startLines.some(isSheetNewLine)) {
      const made = await makeSheetItems(startLines);
      if (!made) return;
      startLines = made;
    }

    // Reads that need only what is on screen start together now, instead of one after another
    // below (each is ~0.3-1 s on a shop's connection). They write nothing; their results are
    // used at the same points and in the same order as before, after the same dialogs.
    const prefetchOrgId = currentOrganization?.id ?? null;
    const prefetchSupplierId = billData.supplier_id || null;
    const prefetchBillDate = format(billDate, "yyyy-MM-dd");
    const barcodeDialogPending = barcodeWarnings.size > 0 && !pendingBarcodeSaveRef.current;
    const purchaseClashExcludeBillId = (invoiceNo: string): string | null => {
      if (isEditMode) return editingBillId ?? null;
      if (!prefetchOrgId) return null;
      const prior =
        partlySavedPurchaseRef.current ?? (user?.id ? readPartlySavedPurchase(prefetchOrgId, user.id) : null);
      if (!prior) return null;
      return prior.identity ===
        purchaseBillIdentity({
          supplierId: billData.supplier_id,
          supplierName: billData.supplier_name,
          supplierInvoiceNo: invoiceNo,
          billDate: prefetchBillDate,
        })
        ? prior.billId
        : null;
    };
    let prefetch = barcodeDialogPending
      ? null
      : startPurchaseSavePrefetch({
          organizationId: prefetchOrgId,
          supplierId: prefetchSupplierId,
          billDate: prefetchBillDate,
          isEditMode,
          allocateInvoiceNo: !supplierInvManuallyEditedRef.current,
          typedInvoiceNo: billData.supplier_invoice_no.trim(),
          lines: startLines,
          askDcMix:
            !!prefetchOrgId &&
            shouldAskAboutDcMix({ isEditMode, billIsDc: isDcPurchase, loadedBillWasDc: loadedBillWasDcRef.current }),
          isDcPurchase,
          clashExcludeBillId: (invoiceNo) => purchaseClashExcludeBillId(invoiceNo),
        });

    // A product deleted from the Product screen while this bill was open would get stock
    // booked into a deleted product (dashboard/stock reports then come up short). New bills
    // only; runs before anything is written. A lookup error never blocks the save.
    // If the dashboard already has a live product of the same name, the line is moved
    // onto that product — the Recycle Bin row is the old copy, not the one being billed.
    let saveLines = startLines;
    /** The SKU set the first restore already handled; the restore after the tier step skips it. */
    let restoredSkuSetKey: string | null = null;
    if (!isEditMode && currentOrganization?.id) {
      // Size-grid SKUs recycled while the bill was open are restored first, so the
      // deleted check below does not refuse them or move them onto another variant.
      // The restore after the line checks still runs; failing here never blocks the save.
      try {
        await restoreRecycledPurchaseDraftSkus({
          organizationId: currentOrganization.id,
          skuIds: saveLines.map((item) => item.sku_id),
        });
        restoredSkuSetKey = skuSetKey(saveLines);
      } catch {
        /* retried by the restore step later in the save */
      }
      const deletedLines = await findDeletedPurchaseLines(
        supabase as unknown as DeletedRefsClient,
        currentOrganization.id,
        saveLines,
      );
      posSaveMark("deleted_products_check");
      if (deletedLines.length > 0) {
        const retargeted = await retargetDeletedPurchaseLines(
          supabase as unknown as LiveNameCatalogClient,
          currentOrganization.id,
          saveLines,
          deletedLines,
        );
        if (retargeted.stillDeleted.length > 0) {
          // Name the exact lines and offer the two ways out on the spot: put the product back
          // from the Recycle Bin and save, or take the lines off the bill (Dec 2026: the shop
          // only got a message and had to find the lines and the Recycle Bin by hand).
          const refs = await findDeletedLineRefs(
            supabase as unknown as DeletedRefsClient,
            currentOrganization.id,
            retargeted.stillDeleted,
          ).catch(() => ({ productIds: [] as string[], skuIds: [] as string[] }));
          setDeletedLinesBlock({
            tempIds: retargeted.stillDeleted.map((l) => l.temp_id),
            productIds: refs.productIds,
            skuIds: refs.skuIds,
            summary: summariseDeletedLines(retargeted.stillDeleted, new Set(refs.productIds)),
            message: deletedPurchaseLinesMessage(retargeted.stillDeleted),
          });
          return;
        }
        saveLines = retargeted.lines;
        if (retargeted.changed) {
          setLineItems(saveLines);
          lineItemsRef.current = saveLines;
        }
      }
    }

    if (barcodeWarnings.size > 0 && !pendingBarcodeSaveRef.current) {
      setShowBarcodeConflictDialog(true);
      return;
    }
    pendingBarcodeSaveRef.current = false;

    // Same barcode on a GST and a DC bill: the barcode's DC tag follows this bill, so its
    // old stock changes side too. Ask first; a lookup error never blocks the save.
    if (
      currentOrganization?.id &&
      shouldAskAboutDcMix({ isEditMode, billIsDc: isDcPurchase, loadedBillWasDc: loadedBillWasDcRef.current })
    ) {
      const dcMixed =
        prefetch?.dcMixed && saveLines === startLines
          ? await prefetch.dcMixed
          : await findDcMixedBarcodes(supabase, currentOrganization.id, saveLines, isDcPurchase);
      if (dcMixed.length > 0) {
        if (!window.confirm(dcMixConfirmMessage(dcMixed, isDcPurchase))) return;
        // The shop may have waited on the question: ask the number and clash checks afresh.
        prefetch = null;
      }
    }

    // Allocate the next serial supplier invoice number atomically when auto-filled.
    // Prevents two users in the same org from saving the same number simultaneously.
    if (
      !isEditMode &&
      billData.supplier_id &&
      currentOrganization?.id &&
      !supplierInvManuallyEditedRef.current
    ) {
      const { data: allocated, error: allocErr } =
        (prefetch?.allocation ? await prefetch.allocation : null) ??
        (await allocateSupplierInvoiceNumber(currentOrganization.id, billData.supplier_id));

      if (!allocErr && allocated) {
        const allocatedStr = String(allocated);
        if (allocatedStr !== billData.supplier_invoice_no.trim()) {
          setBillData((prev) => ({ ...prev, supplier_invoice_no: allocatedStr }));
          toast({
            title: "Invoice number updated",
            description: `Serial invoice number set to "${allocatedStr}".`,
          });
        }
        billData.supplier_invoice_no = allocatedStr;
        supplierInvAutoValueRef.current = allocatedStr;
      } else if (allocErr) {
        console.warn("[PurchaseEntry] allocate_supplier_invoice_number failed:", allocErr);
        const fallback =
          (peekNextSupplierInvNo && String(peekNextSupplierInvNo).trim()) ||
          nextGlobalNumericSupplierInvoice(
            orgSupplierInvoices?.map((row) => row.supplier_invoice_no) ?? [],
          );
        billData.supplier_invoice_no = fallback;
        setBillData((prev) => ({ ...prev, supplier_invoice_no: fallback }));
        supplierInvAutoValueRef.current = fallback;
      }
    }

    // HARD GUARD: never save a bill from an interrupted Excel import. The marker is
    // set when an import starts and cleared only when it completes — if it is still
    // present, the line items are a truncated subset of the Excel file.
    if (pendingImportRef.current) {
      const currentQty = saveLines.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
      const { expectedQty } = pendingImportRef.current;
      if (currentQty + 0.5 < expectedQty) {
        toast({
          title: "Cannot save — Excel import incomplete",
          description: `The bill has ${currentQty.toLocaleString("en-IN")} qty but the imported Excel file had ${expectedQty.toLocaleString("en-IN")} qty. The import was interrupted before finishing. Discard this draft and re-import the Excel file, then save.`,
          variant: "destructive",
          duration: 15000,
        });
        return;
      }
      pendingImportRef.current = null;
    }

    // A large bill left partly saved by an earlier Save (SQL 108) holds this supplier invoice
    // number already. The checks below must not take it for another bill: they would change
    // the invoice number or stop the Save, and the rest of the lines could never be added.
    const partlySavedPrior: PartlySavedPurchase | null =
      !isEditMode && currentOrganization?.id
        ? partlySavedPurchaseRef.current ?? (user?.id ? readPartlySavedPurchase(currentOrganization.id, user.id) : null)
        : null;
    const partlySavedSameBill =
      !!partlySavedPrior &&
      partlySavedPrior.identity ===
        purchaseBillIdentity({
          supplierId: billData.supplier_id,
          supplierName: billData.supplier_name,
          supplierInvoiceNo: billData.supplier_invoice_no,
          billDate: format(billDate, "yyyy-MM-dd"),
        });

    // UNIQUENESS CHECK: Supplier Invoice No must be unique per supplier among active bills.
    // Cancelled bills are voided — same number may be reused (same as permanent delete).
    // When the user accepted the auto-generated serial (it collides because the global
    // count overlaps with another supplier's existing number), silently bump to the next
    // free number for THIS supplier instead of blocking the save.
    if (billData.supplier_id && currentOrganization?.id) {
      let dupBills: BillWithInvoiceNo[] | null = null;
      try {
        const clashInvoiceNo = billData.supplier_invoice_no.trim();
        const clashExcludeId = isEditMode ? editingBillId : partlySavedSameBill ? partlySavedPrior!.billId : null;
        const prefetchedClash = prefetch?.clash ? await prefetch.clash : null;
        const clash =
          prefetchedClash &&
          prefetchedClash.supplierId === billData.supplier_id &&
          prefetchedClash.invoiceNo === clashInvoiceNo &&
          prefetchedClash.excludeBillId === (clashExcludeId ?? null)
            ? prefetchedClash.bill
            : await findActiveBillWithSupplierInvoice(
                currentOrganization.id,
                billData.supplier_id,
                clashInvoiceNo,
                clashExcludeId,
              );
        dupBills = clash ? [clash] : [];
      } catch (dupErr) {
        // A failed check never blocks the save (as before); the unique rules still apply.
        console.error("[PurchaseEntry] Duplicate invoice check failed:", dupErr);
      }
      posSaveMark("duplicate_invoice_check");
      if (dupBills && dupBills.length > 0) {
        const typedInv = billData.supplier_invoice_no.trim();
        const wasAutoGenerated = !isEditMode && !supplierInvManuallyEditedRef.current;
        const dupBillId = String(dupBills[0].id);

        // If this invoice# already belongs to a bill with the same qty/amount, the first
        // Save likely already committed — open it instead of bumping and double-saving.
        if (!isEditMode) {
          const filledQtyForDup = saveLines.reduce((s, r) => s + (Number(r.qty) || 0), 0);
          const dupTotals = computePurchaseBillTotals(
            saveLines,
            discountAmount,
            otherCharges,
            isDcPurchase,
            purchaseDiscountAfterGst,
          );
          const dupFull = await fetchPurchaseBillTotals(currentOrganization.id, dupBillId).catch(() => null);
          const qtyMatch =
            dupFull?.total_qty != null &&
            Math.abs(Number(dupFull.total_qty) - filledQtyForDup) < 0.001;
          const amtMatch =
            dupFull != null && Math.abs(Number(dupFull.net_amount || 0) - dupTotals.netAmount) < 1;
          if (qtyMatch && amtMatch) {
            toast({
              title: "Bill already saved",
              description: `Invoice "${typedInv}" is already saved as ${dupFull?.software_bill_no || dupBills[0].software_bill_no}. Opening it to prevent duplicate quantity.`,
            });
            await openCommittedBillInsteadOfStaleDraft(dupBillId);
            return;
          }
        }

        if (wasAutoGenerated) {
          const orgNumericBase = nextGlobalNumericSupplierInvoice(
            orgSupplierInvoices?.map((row) => row.supplier_invoice_no) ?? [],
          );
          const firstTry = incrementSupplierInvoiceNumber(orgNumericBase);
          // One read of this supplier's numbers (was up to 50 round trips, one per try).
          const bumped = await nextFreeSupplierInvoiceNumber(currentOrganization.id, billData.supplier_id, firstTry).catch(
            () => firstTry,
          );
          setBillData(prev => ({ ...prev, supplier_invoice_no: bumped }));
          billData.supplier_invoice_no = bumped; // sync local for downstream insert this run
          toast({
            title: "Invoice number auto-adjusted",
            description: `Invoice no "${typedInv}" was already used for this supplier. Saving as "${bumped}" instead.`,
          });
        } else {
          toast({
            title: "Duplicate Invoice Number",
            description: `Invoice "${typedInv}" already exists for this supplier (Bill: ${dupBills[0].software_bill_no}). Please enter a different number.`,
            variant: "destructive",
            duration: 8000,
          });
          const inv = document.querySelector<HTMLInputElement>('[data-field="supplier-invoice-no"]');
          inv?.focus();
          inv?.select();
          return;
        }
      }
    }

    // CONTENT/DATE DUPLICATE GUARD: catch identical re-saves that have a different
    // supplier_invoice_no (e.g. the VELVET case: 3 bills /26 /27 /28 for the same
    // supplier on the same date with the same items, all saved within ~30 minutes).
    // We only check non-edit mode; user can override via "Save Anyway".
    if (!isEditMode && !overrideDuplicateRef.current && !partlySavedSameBill && billData.supplier_id && currentOrganization?.id) {
      const filledQty = saveLines.reduce((s, r) => s + (Number(r.qty) || 0), 0);
      if (filledQty > 0) {
        const billDateStr = format(billDate, "yyyy-MM-dd");
        // A failed read never blocks the save (as before).
        const sameDayBills =
          prefetch?.sameDayBills && billDateStr === prefetchBillDate && billData.supplier_id === prefetchSupplierId
            ? await prefetch.sameDayBills
            : await fetchSameDaySupplierBills(currentOrganization.id, billData.supplier_id, billDateStr).catch(
                () => [] as SameDayBill[],
              );

        if (sameDayBills.length > 0) {
          const dupTotals = computePurchaseBillTotals(saveLines, discountAmount, otherCharges, isDcPurchase, purchaseDiscountAfterGst);
          const likely = findLikelyDuplicateBill(sameDayBills, {
            filledQty,
            netAmount: dupTotals.netAmount,
            supplierInvoiceNo: billData.supplier_invoice_no,
          });
          if (likely) {
            setDuplicateWarning({ bill: likely.bill as unknown as ExistingDuplicateBill, reason: likely.reason });
            toast({
              variant: "destructive",
              title: "Possible duplicate bill",
              description: "See warning dialog to open the existing bill or save anyway.",
            });
            return;
          }
        }
      }
    }
    overrideDuplicateRef.current = false;

    const supplierInvAutoGenerated = !supplierInvManuallyEditedRef.current;

    if (saveLines.length === 0 || !saveLines.some(item => item.qty > 0)) {
      toast({
        title: "Validation Error",
        description: "Please add at least one product with quantity > 0",
        variant: "destructive",
      });
      return;
    }

    const activeLines = saveLines.filter((item) => item.product_id || item.product_name?.trim());

    // Mobile ERP: each physical unit needs its own IMEI row (qty must be 1 per barcode).
    // Non-serialized accessories (requires_imei = false) allow qty > 1 on a shared barcode.
    if (isMobileERPMode && mobileERPSettings?.imei_scan_enforcement) {
      const multiQtyLine = activeLines.find(
        (item) =>
          Number(item.qty) > 1 &&
          purchaseLineNeedsImeiPerUnit(item, mobileERPSettings),
      );
      if (multiQtyLine) {
        toast({
          title: "Scan IMEI for each unit",
          description: `"${multiQtyLine.product_name}" has qty ${multiQtyLine.qty}. Enter qty and scan one IMEI per unit before saving.`,
          variant: "destructive",
          duration: 10000,
        });
        openImeiScanForLine(multiQtyLine, Number(multiQtyLine.qty) || 1);
        return;
      }
      const missingImei = activeLines.find(
        (item) =>
          Number(item.qty) > 0 &&
          !String(item.barcode || "").trim() &&
          productRequiresImei({ requires_imei: item.requires_imei }, mobileERPSettings),
      );
      if (missingImei) {
        toast({
          title: "IMEI required",
          description: `"${missingImei.product_name}" has no IMEI. Scan IMEI before saving the bill.`,
          variant: "destructive",
          duration: 10000,
        });
        openImeiScanForLine(missingImei, Math.max(1, Number(missingImei.qty) || 1));
        return;
      }
      // Two serialised lines on one IMEI / unit record = one phone billed twice.
      const seenUnits = new Map<string, LineItem>();
      for (const item of activeLines) {
        if (
          !(Number(item.qty) > 0) ||
          !purchaseLineNeedsImeiPerUnit(item, mobileERPSettings)
        ) {
          continue;
        }
        const keys = [
          item.barcode?.trim() ? `imei:${item.barcode.trim().toUpperCase()}` : "",
          item.sku_id ? `sku:${item.sku_id}` : "",
        ].filter(Boolean);
        const clash = keys.map((k) => seenUnits.get(k)).find(Boolean);
        if (clash) {
          toast({
            title: "Same IMEI on two lines",
            description: `"${item.product_name}" IMEI ${item.barcode || clash.barcode} is on more than one line. Each unit needs its own IMEI — correct the IMEI or remove the extra line before saving.`,
            variant: "destructive",
            duration: 10000,
          });
          return;
        }
        keys.forEach((k) => seenUnits.set(k, item));
      }
    }

    for (let index = 0; index < activeLines.length; index++) {
      const item = activeLines[index];
      const lineValidation = validatePurchaseLineItem({
        product_id: item.product_id,
        sku_id: item.sku_id,
        product_name: item.product_name,
        size: item.size || "None",
        uom: item.uom,
        qty: Number(item.qty),
        pur_price: Number(item.pur_price),
        sale_price: Number(item.sale_price),
        gst_per: Number(item.gst_per) || 0,
        hsn_code: item.hsn_code || undefined,
        barcode: item.barcode || undefined,
        discount_percent: Number(item.discount_percent) || 0,
      });
      if (!lineValidation.success) {
        toast({
          title: "Line Item Invalid",
          description: `Row ${index + 1} (${item.product_name || "Product"}): ${lineValidation.error}. Stock cannot update without a valid size/SKU and quantity.`,
          variant: "destructive",
          duration: 10000,
        });
        return;
      }
    }

    const expectedSaveQty = activeLines.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    if (expectedSaveQty <= 0) {
      toast({
        title: "Validation Error",
        description: "Total purchase quantity must be greater than 0",
        variant: "destructive",
      });
      return;
    }

    let purchaseSavePhase = "validation";
    const purchaseSaveStartedAt = Date.now();

    // Safety-net draft: only writes the drafts table from the lines as typed, so it does not
    // depend on the SKU steps below. Start it now and await it after them (it never rejects).
    const draftSafetySave: Promise<void> = (async () => {
      try {
        await saveDraft({
          billData,
          softwareBillNo,
          billDate: billDate.toISOString(),
          lineItems: saveLines,
          roundOff,
          otherCharges,
          discountAmount,
          entryMode,
          isDcPurchase,
          isEditMode,
          editingBillId,
          originalLineItems,
        }, false);
      } catch (draftErr) {
        console.error('[PurchaseEntry] Draft safety-save failed:', draftErr);
      }
    })();

    // Universal EAN: fork sibling SKU when bill line sale price tier differs from matched variant.
    let billLinesForSave = saveLines;
    const tierResolveOrgId = currentOrganization?.id;
    /** id → barcode of the live variants the tier step read; the barcode align reuses them. */
    const tierLiveBarcodes = new Map<string, string>();
    /** Variants the tier step resolved the lines to; the price write after a new bill reuses them. */
    let tierResolvedSkuIds: Set<string> | undefined;
    if (tierResolveOrgId) {
      purchaseSavePhase = "price-tier-resolve";
      const resolvedSkuIds = new Set<string>();
      billLinesForSave = await resolvePurchaseLineItemsForPriceTiers(
        tierResolveOrgId,
        saveLines,
        format(billDate, "yyyy-MM-dd"),
        {
          keepSameRow: noBarcodeMode,
          sameBarcodeSeries: sameBarcodeSeriesEnabled,
          liveBarcodes: tierLiveBarcodes,
          resolvedSkuIds,
        },
      );
      tierResolvedSkuIds = resolvedSkuIds;
      posSaveMark("price_tier_resolve");
      const tierRepoined = billLinesForSave.some(
        (row, index) =>
          row.sku_id !== saveLines[index]?.sku_id ||
          row.product_id !== saveLines[index]?.product_id ||
          (row.barcode || "") !== (saveLines[index]?.barcode || ""),
      );
      if (tierRepoined) {
        setLineItems(billLinesForSave);
      }
    }

    if (currentOrganization?.id) {
      // Already done for this exact SKU set at the start of the save (rows the tier step
      // moved lines onto were read live, so they are not recycled).
      if (restoredSkuSetKey === null || restoredSkuSetKey !== skuSetKey(billLinesForSave)) {
        await restoreRecycledPurchaseDraftSkus({
          organizationId: currentOrganization.id,
          skuIds: billLinesForSave.map((item) => item.sku_id),
        });
      }
      posSaveMark("restore_recycled_skus");
      purchaseSavePhase = "align-line-barcode";
      const aligned = await alignPurchaseBillLinesToStockedBarcodes(
        currentOrganization.id,
        billLinesForSave,
        tierLiveBarcodes,
      );
      if (aligned.conflict) {
        toast({
          title: "Cannot save — barcode mismatch",
          description: aligned.conflict,
          variant: "destructive",
          duration: 12000,
        });
        return;
      }
      billLinesForSave = aligned.lines;
      if (aligned.corrections.length > 0) {
        setLineItems(billLinesForSave);
        const first = aligned.corrections[0];
        toast({
          title: "Barcode matched to stock",
          description:
            aligned.corrections.length === 1
              ? `${first.productName} is stocked under barcode ${first.to}. This bill will use ${first.to}.`
              : `${aligned.corrections.length} lines will use the barcode already on stock, so a scan finds the same item.`,
        });
      }
      posSaveMark("align_line_barcode");
    }

    // Force-save draft before attempting bill save (safety net against data loss)
    await draftSafetySave;
    posSaveMark("draft_safety_save");

    let createdBillIdForRollback: string | null = null;
    /** Set as soon as create RPC/legacy insert commits — catch must not invite a re-save. */
    let committedCreateSnapshot: {
      billId: string;
      softwareBillNo: string;
      supplierInvoiceNo: string;
      fingerprint: string;
    } | null = null;
    stopAutoSave();
    if (autoSaveDebounceRef.current) {
      clearTimeout(autoSaveDebounceRef.current);
      autoSaveDebounceRef.current = null;
    }
    purchaseSaveFinalizedRef.current = true;
    try {
      const billTotals = computePurchaseBillTotals(
        saveLines,
        discountAmount,
        otherCharges,
        isDcPurchase,
        purchaseDiscountAfterGst,
      );
      const calculatedGrossBeforeDiscount = billTotals.grossBeforeDiscount;
      const calculatedItemDiscount = billTotals.itemDiscount;
      const calculatedTotalDiscount = calculatedItemDiscount + discountAmount;
      const calculatedGrossAfterDiscount = billTotals.taxableAmount;
      const calculatedGst = billTotals.gstAmount;
      const calculatedNet = billTotals.netAmount;
      const calculatedRoundOff = billTotals.roundOff;
      const saveFingerprint = buildPurchaseSaveFingerprint({
        supplierId: billData.supplier_id,
        supplierName: billData.supplier_name,
        billDate: format(billDate, "yyyy-MM-dd"),
        supplierInvoiceNo: billData.supplier_invoice_no,
        netAmount: isDcPurchase
          ? calculatedGrossAfterDiscount + otherCharges + calculatedRoundOff
          : calculatedNet,
        totalQty: expectedSaveQty,
        lineCount: activeLines.length,
      });

      if (isEditMode && editingBillId) {
        const orgId = currentOrganization?.id;
        if (!orgId) throw new Error("No organization selected");

        // =====================================================
        // LINE ITEMS FIRST — header totals must match persisted gst_per
        // =====================================================

        // Build maps for comparison
        const originalItemsMap = new Map(
          originalLineItems.map(item => [item.temp_id, item])
        );
        const currentItemsMap = new Map(
          billLinesForSave.map(item => [item.temp_id, item])
        );

        // 1. Find items to DELETE (in original but not in current)
        const itemsToDelete = originalLineItems
          .filter(item => !currentItemsMap.has(item.temp_id))
          .map(item => item.temp_id);

        // Saved lines missing from the grid are deleted below — never silently.
        const removedSavedLines = findRemovedSavedPurchaseLines(originalLineItems, billLinesForSave).filter(
          (line) => !confirmedSavedLineRemovalsRef.current.has(line.temp_id),
        );
        if (
          removedSavedLines.length > 0 &&
          !window.confirm(
            removedSavedPurchaseLinesMessage(softwareBillNo, removedSavedLines, originalLineItems.length),
          )
        ) {
          setLoading(false);
          return;
        }

        // Client floor + identity freeze (DB trigger is the backstop for stock)
        {
          const itemsToUpdatePreview = billLinesForSave.filter((item) => originalItemsMap.has(item.temp_id));
          const deletedOriginals = originalLineItems.filter((item) => !currentItemsMap.has(item.temp_id));
          const skuIds = [
            ...new Set(
              [
                ...deletedOriginals.map((i) => i.sku_id),
                ...itemsToUpdatePreview.map((i) => i.sku_id),
                ...itemsToUpdatePreview.map((i) => originalItemsMap.get(i.temp_id)?.sku_id),
              ].filter(Boolean) as string[],
            ),
          ];

          if (skuIds.length > 0) {
            const soldMap = await getNetSoldQtyByVariantIds(skuIds);
            const { data: stockRows, error: stockErr } = await supabase
              .from("product_variants")
              .select("id, stock_qty, barcode, size, color")
              .in("id", skuIds)
              .eq("organization_id", orgId)
              .is("deleted_at", null);
            if (stockErr) throw stockErr;
            const stockMap = new Map(
              (stockRows ?? []).map((r) => [r.id, Number(r.stock_qty) || 0]),
            );

            // Aggregate planned stock decreases per sku (multiple lines can share a SKU)
            const decreaseBySku = new Map<string, number>();
            for (const orig of deletedOriginals) {
              if (!orig.sku_id) continue;
              decreaseBySku.set(
                orig.sku_id,
                (decreaseBySku.get(orig.sku_id) || 0) + (Number(orig.qty) || 0),
              );
            }
            for (const item of itemsToUpdatePreview) {
              const orig = originalItemsMap.get(item.temp_id);
              if (!orig?.sku_id) continue;
              // sku change-out reverses full OLD qty on the old sku
              if (orig.sku_id !== item.sku_id) {
                decreaseBySku.set(
                  orig.sku_id,
                  (decreaseBySku.get(orig.sku_id) || 0) + (Number(orig.qty) || 0),
                );
              } else {
                const delta = (Number(item.qty) || 0) - (Number(orig.qty) || 0);
                if (delta < 0) {
                  decreaseBySku.set(
                    orig.sku_id,
                    (decreaseBySku.get(orig.sku_id) || 0) + Math.abs(delta),
                  );
                }
              }
            }

            for (const [skuId, decrease] of decreaseBySku) {
              if (decrease <= 0) continue;
              const stock = stockMap.get(skuId) ?? 0;
              if (stock - decrease < 0) {
                const sold = soldMap.get(skuId) || 0;
                toast({
                  title: "Cannot reduce quantity",
                  description:
                    sold > 0
                      ? `${sold} units already sold — only ${stock} remain in stock; cannot reduce purchase quantity by ${decrease}.`
                      : `Only ${stock} remain in stock; cannot reduce purchase quantity by ${decrease}.`,
                  variant: "destructive",
                });
                setLoading(false);
                return;
              }
            }

            // Identity freeze: barcode / size / color once any units are sold
            for (const item of itemsToUpdatePreview) {
              const orig = originalItemsMap.get(item.temp_id);
              if (!orig?.sku_id) continue;
              const sold = soldMap.get(orig.sku_id) || 0;
              if (sold <= 0) continue;
              const barcodeChanged =
                normalizeItemCompareString(orig.barcode) !==
                normalizeItemCompareString(item.barcode);
              const sizeChanged =
                normalizeItemCompareString(orig.size) !==
                normalizeItemCompareString(item.size);
              const colorChanged =
                normalizeItemCompareString(orig.color) !==
                normalizeItemCompareString(item.color);
              if (barcodeChanged || sizeChanged || colorChanged) {
                const field = barcodeChanged ? "barcode" : sizeChanged ? "size" : "color";
                toast({
                  title: "Cannot change identity",
                  description: `${sold} units already sold — ${field} is locked because past sales reference this variant's identity.`,
                  variant: "destructive",
                });
                setLoading(false);
                return;
              }
            }
          }
        }

        if (itemsToDelete.length > 0) {
          const { error: deleteError } = await supabase
            .from("purchase_items")
            .delete()
            .in("id", itemsToDelete);
          
          if (deleteError) throw deleteError;
          
        }

        // 2. UPDATE existing lines that changed — skip unchanged rows to avoid stock/total trigger churn
        const itemsToUpdate = billLinesForSave.filter(item => originalItemsMap.has(item.temp_id));
        const changedItems = itemsToUpdate.filter(item => {
          const orig = originalItemsMap.get(item.temp_id);
          return !orig || hasItemChanged(orig, item);
        });
        if (changedItems.length > 0) {
          const updatePayload = changedItems.map((item) => ({
            id: item.temp_id,
            product_name: item.product_name,
            sku_id: item.sku_id,
            size: item.size,
            qty: item.qty,
            pur_price: item.pur_price,
            sale_price: item.sale_price,
            mrp: item.mrp || 0,
            gst_per: Math.round(Number(item.gst_per) || 0),
            line_total: item.line_total,
            hsn_code: item.hsn_code || null,
            brand: item.brand || null,
            category: item.category || null,
            color: item.color || null,
            style: item.style || null,
          }));

          // One round trip for the whole bill. Per-row stock triggers still fire;
          // the bill-total recompute runs once instead of once per line, which is
          // what pushed large edited bills past the 8s statement timeout.
          // Chunked so a very large bill still stays inside the timeout.
          const EDIT_UPDATE_CHUNK = 200;
          for (let ci = 0; ci < updatePayload.length; ci += EDIT_UPDATE_CHUNK) {
            const chunk = updatePayload.slice(ci, ci + EDIT_UPDATE_CHUNK);
            const { error: bulkUpdateError } = await (supabase as any).rpc(
              "bulk_update_purchase_items",
              { p_bill_id: editingBillId, p_items: chunk },
            );
            if (bulkUpdateError) throw bulkUpdateError;
          }
        }

        // 3. Find items to INSERT (new items not in original / not already inserted this save)
        const alreadyInsertedTempIds = editSaveInsertedTempIdsRef.current;
        const newItemEntries = billLinesForSave
          .map((item, index) => ({ item, lineNumber: index + 1 }))
          .filter(
            ({ item }) =>
              !originalItemsMap.has(item.temp_id) && !alreadyInsertedTempIds.has(item.temp_id),
          );
        const itemsToInsert = newItemEntries.map(({ item, lineNumber }) => ({
          bill_id: editingBillId,
          product_id: item.product_id,
          sku_id: item.sku_id,
          product_name: item.product_name,
          size: item.size,
          qty: item.qty,
          pur_price: item.pur_price,
          sale_price: item.sale_price,
          mrp: item.mrp || 0,
          gst_per: Math.round(item.gst_per),
          hsn_code: item.hsn_code || null,
          barcode: item.barcode || null,
          line_total: item.line_total,
          bill_number: softwareBillNo,
          brand: item.brand || null,
          category: item.category || null,
          color: item.color || null,
          style: item.style || null,
          line_number: lineNumber,
        }));

        let workingLineItems = billLinesForSave;
        let insertedNewItems: LineItem[] = [];
        if (itemsToInsert.length > 0) {
          // Insert in chunks of 100 to avoid statement timeout on large bills
          const EDIT_CHUNK_SIZE = 100;
          const allInserted: InsertedPurchaseItemRow[] = [];
          try {
            for (let ci = 0; ci < itemsToInsert.length; ci += EDIT_CHUNK_SIZE) {
              const chunk = itemsToInsert.slice(ci, ci + EDIT_CHUNK_SIZE);
              const inserted = await insertPurchaseItemsRows(chunk);
              allInserted.push(...inserted);
              // Mark this group at once. The marker used to be set only after every group had
              // saved, so when a later group failed and the user saved again, the groups that
              // had saved were inserted a second time and their stock was added twice (B3).
              newItemEntries.slice(ci, ci + EDIT_CHUNK_SIZE).forEach((entry) => {
                editSaveInsertedTempIdsRef.current.add(entry.item.temp_id);
              });
            }
          } catch (chunkErr) {
            // Some groups saved before this one failed: show those rows as saved lines now, so
            // the next Save updates them instead of leaving them out or adding them again.
            const savedIds = new Map<string, string>();
            const savedCount = Math.min(allInserted.length, newItemEntries.length);
            for (let i = 0; i < savedCount; i++) {
              const dbId = allInserted[i]?.id;
              if (dbId) savedIds.set(newItemEntries[i].item.temp_id, dbId);
            }
            if (savedIds.size > 0) {
              const asSaved = (item: LineItem): LineItem => {
                const dbId = savedIds.get(item.temp_id);
                return dbId ? { ...item, temp_id: dbId } : item;
              };
              setLineItems((prev) => prev.map(asSaved));
              setOriginalLineItems((prev) => [
                ...prev,
                ...newItemEntries.filter((entry) => savedIds.has(entry.item.temp_id)).map((entry) => asSaved({ ...entry.item })),
              ]);
            }
            throw chunkErr;
          }

          // Block re-insert of these client rows if a later step fails and user retries.
          newItemEntries.forEach((entry) => {
            editSaveInsertedTempIdsRef.current.add(entry.item.temp_id);
          });

          // Remap client temp_ids → DB ids so subsequent edit diffs treat them as saved.
          const tempIdToDbId = new Map<string, string>();
          const remapCount = Math.min(allInserted.length, newItemEntries.length);
          for (let i = 0; i < remapCount; i++) {
            const dbId = allInserted[i]?.id;
            if (dbId) tempIdToDbId.set(newItemEntries[i].item.temp_id, dbId);
          }
          if (tempIdToDbId.size > 0) {
            workingLineItems = billLinesForSave.map((item) => {
              const dbId = tempIdToDbId.get(item.temp_id);
              return dbId ? { ...item, temp_id: dbId } : item;
            });
            setLineItems(workingLineItems);
            setOriginalLineItems(workingLineItems.map((item) => ({ ...item })));
            originalItemsMap.clear();
            workingLineItems.forEach((item) => originalItemsMap.set(item.temp_id, item));
          } else {
            // Insert succeeded but ids were not returned — still mark originals so retry
            // skips re-insert via editSaveInsertedTempIdsRef above.
            setOriginalLineItems((prev) => {
              const merged = [...prev];
              for (const entry of newItemEntries) {
                if (!merged.some((p) => p.temp_id === entry.item.temp_id)) {
                  merged.push({ ...entry.item });
                }
              }
              return merged;
            });
          }
        }

        try {
          await syncPurchaseBillLineNumbers(editingBillId, workingLineItems, originalItemsMap);
        } catch (syncErr) {
          console.warn("[PurchaseEntry] line_number sync skipped:", syncErr);
        }

        // 4. Update bill header after line items — keeps dashboard totals in sync with gst_per
        const { error: billError } = await supabase
          .from("purchase_bills")
          .update({
            supplier_id: billData.supplier_id || null,
            supplier_name: billData.supplier_name,
            supplier_invoice_no: billData.supplier_invoice_no,
            supplier_inv_auto_generated: supplierInvAutoGenerated,
            bill_date: format(billDate, "yyyy-MM-dd"),
            gross_amount: calculatedGrossBeforeDiscount,
            discount_amount: calculatedTotalDiscount,
            gst_amount: isDcPurchase ? 0 : calculatedGst,
            other_charges: otherCharges,
            net_amount: isDcPurchase ? (calculatedGrossAfterDiscount + otherCharges + calculatedRoundOff) : calculatedNet,
            round_off: calculatedRoundOff,
            is_dc_purchase: isDcPurchase,
          })
          .eq("id", editingBillId)
          .eq("organization_id", orgId);

        if (billError) throw billError;

        // Barcode printing: only lines that were newly inserted on this save.
        const priorSavedTempIds = new Set(originalLineItems.map((i) => i.temp_id));
        insertedNewItems = workingLineItems.filter((item) => !priorSavedTempIds.has(item.temp_id));

        // Bill line colour → variants saved without one, so Product Dashboard shows it too.
        try {
          await fillBlankVariantColorsFromPurchaseLines(supabase, currentOrganization!.id, workingLineItems);
        } catch (colorErr) {
          console.warn("[PurchaseEntry] variant colour sync after edit failed:", colorErr);
        }

        // Store items for barcode printing (edit mode)
        // Batch-fetch product details instead of N individual queries
        const editUniqueProductIds = [...new Set(workingLineItems.map(i => i.product_id))];
        const editProductMap = new Map<string, { brand: string; color: string; style: string }>();
        for (let pi = 0; pi < editUniqueProductIds.length; pi += 200) {
          const chunk = editUniqueProductIds.slice(pi, pi + 200);
          const { data: prods } = await supabase.from("products").select("id, brand, color, style").in("id", chunk);
          (prods || []).forEach(p => editProductMap.set(p.id, { brand: p.brand || "", color: p.color || "", style: p.style || "" }));
        }
        const editItemsWithDetails = workingLineItems.map(item => {
          const pd = editProductMap.get(item.product_id) || { brand: "", color: "", style: "" };
          return { ...item, brand: resolvePurchaseLineBrand(item.brand, pd.brand), color: item.color || pd.color, style: item.style || pd.style };
        });
        setSavedPurchaseItems(editItemsWithDetails);
        savedPurchaseInvoiceDateRef.current = format(billDate, "yyyy-MM-dd");
        setSavedBillId(editingBillId);
        setSavedSupplierId(billData.supplier_id || null);
        setNewlyAddedItems(insertedNewItems);

        // Clear "user cancelled" tag for products that are now in this saved bill
        if (editUniqueProductIds.length > 0) {
          for (let pi = 0; pi < editUniqueProductIds.length; pi += 200) {
            const chunk = editUniqueProductIds.slice(pi, pi + 200);
            await bestEffortWrite("purchase:clear-user-cancelled", () => supabase.from("products").update({ user_cancelled_at: null }).in("id", chunk), {
              organizationId: currentOrganization?.id,
            });
          }
        }

        if (accountingEngineOn && editingBillId) {
          const editNet = isDcPurchase
            ? calculatedGrossAfterDiscount + otherCharges + roundOff
            : calculatedNet;
          const editBillId = editingBillId;
          const { data: billAfter } = await supabase
            .from("purchase_bills")
            .select("paid_amount")
            .eq("id", editBillId)
            .single();
          try {
            await deleteJournalEntryByReference(
              currentOrganization!.id,
              "Purchase",
              editBillId,
              supabase
            );
            await recordPurchaseJournalEntry(
              editBillId,
              currentOrganization!.id,
              editNet,
              Number(billAfter?.paid_amount ?? 0),
              "pay_later",
              supabase,
              format(billDate, "yyyy-MM-dd")
            );
            await bestEffortWrite(
              "purchase:journal-posted",
              () => (supabase as any).from("purchase_bills").update({ journal_status: "posted", journal_error: null }).eq("id", editBillId),
              { organizationId: currentOrganization?.id, recordId: editBillId },
            );
          } catch (journalErr) {
            console.error("Auto-journal (purchase edit) failed:", journalErr);
            await bestEffortWrite(
              "purchase:journal-failed",
              () => (supabase as any).from("purchase_bills").update({ journal_status: "failed", journal_error: journalErr instanceof Error ? journalErr.message : "Failed to post journal", }).eq("id", editBillId),
              { organizationId: currentOrganization?.id, recordId: editBillId },
            );
          }
        }

        // Bill lines are persisted — tier-aware price sync (no confirmation dialog).
        try {
          const priceTouchedItems = workingLineItems.filter((item) => {
            if (!item.sku_id) return false;
            const orig = originalLineItems.find((o) => o.temp_id === item.temp_id);
            if (!orig) return true;
            return (
              !itemNumbersEqual(orig.sale_price, item.sale_price) ||
              !itemNumbersEqual(orig.pur_price, item.pur_price) ||
              !itemNumbersEqual(orig.mrp || 0, item.mrp || 0)
            );
          });
          if (priceTouchedItems.length > 0) {
            await syncLastPurchaseFromBillLines({
              organizationId: orgId,
              purchaseDate: format(billDate, "yyyy-MM-dd"),
              keepSameRow: noBarcodeMode,
              sameBarcodeSeries: sameBarcodeSeriesEnabled,
              items: priceTouchedItems.map((item) => ({
                sku_id: item.sku_id,
                product_id: item.product_id,
                barcode: item.barcode,
                pur_price: item.pur_price,
                sale_price: item.sale_price,
                mrp: item.mrp,
                purchaseItemId: item.temp_id,
                linkExistingSku: item.linkExistingSku,
              })),
            });
            // A shop that already received these items keeps its old price: say so.
            void warnTransferredPriceGaps(orgId, priceTouchedItems.map((item) => item.sku_id));
          }
        } catch (syncErr) {
          console.warn("[PurchaseEntry] last_purchase sync after edit failed:", syncErr);
        }

        if (enableBarcodePrompt) {
          setShowPrintDialog(true);
        }

        await purchaseGodown.syncAfterSave(editingBillId, true);

        const savedSupplierInv = billData.supplier_invoice_no.trim();
        await saveLineBatches(editingBillId, billLinesForSave, linesHaveBatchInfo(originalLineItems));
        await saveLinePackPcs(billLinesForSave);
        await finalizeSuccessfulPurchaseSave({
          billId: editingBillId,
          softwareBillNo: softwareBillNo.trim(),
          supplierInvoiceNo: savedSupplierInv,
          supplierName: billData.supplier_name,
          billDate: format(billDate, "yyyy-MM-dd"),
          supplierInvAutoGenerated: supplierInvAutoGenerated,
        });

        // Reset edit mode state - Critical fix for duplicate bill prevention
        setIsEditMode(false);
        setOriginalLineItems([]);
        setEditingBillId(null);
        editSaveInsertedTempIdsRef.current = new Set();
        confirmedSavedLineRemovalsRef.current = new Set();
        
        // Clear location state to prevent re-triggering edit mode on refresh
        window.history.replaceState({}, document.title);
        
        // Stay on purchase bill page - reset form for new entry
        const nextSupplierInv = seedNextSupplierInvoiceField(savedSupplierInv);
        setBillData({
          supplier_id: "",
          supplier_name: "",
          supplier_invoice_no: nextSupplierInv,
        });
        bumpSupplierInvAutoFill();
        setBillDate(new Date());
        setBillEntryAt(null);
        setLineItems([]);
        setOtherCharges(0);
        setDiscountAmount(0);
        setRoundOff(0);
        setSoftwareBillNo("");
        setIsDcPurchase(false);
      } else {
        // Insert new purchase bill
        if (!currentOrganization?.id) throw new Error("No organization selected");

        // Idempotency: if this exact bill was already committed in-session (first click
        // succeeded; user clicked Save again because UI felt stuck), open it — never insert again.
        const priorCommit = lastCommittedCreateRef.current;
        if (
          shouldReuseCommittedPurchaseCreate(priorCommit, {
            fingerprint: saveFingerprint,
            supplierInvoiceNo: billData.supplier_invoice_no.trim(),
          })
        ) {
          toast({
            title: "Bill already saved",
            description: `${priorCommit!.softwareBillNo} was already saved. Opening it to prevent duplicate quantity.`,
          });
          await openCommittedBillInsteadOfStaleDraft(priorCommit!.billId);
          return;
        }

        // A large bill left partly saved by an earlier Save (it is saved in parts): finish that
        // bill. It must be found before the duplicate check below, which would see it as a copy.
        const partlyKeyUser = user?.id ?? "";
        const loadLivePurchaseBill = async (billId: string): Promise<PurchaseBillRow | null> => {
          const { data } = await supabase
            .from("purchase_bills")
            .select("*")
            .eq("id", billId)
            .eq("organization_id", currentOrganization.id)
            .is("deleted_at", null)
            .maybeSingle();
          const row = data as (PurchaseBillRow & { is_cancelled?: boolean | null }) | null;
          return row && !row.is_cancelled ? row : null;
        };
        let resumeBillId: string | null = null;
        {
          const prior = partlySavedPrior;
          const decision = decidePartlySaved(prior, {
            fingerprint: saveFingerprint,
            identity: purchaseBillIdentity({
              supplierId: billData.supplier_id,
              supplierName: billData.supplier_name,
              supplierInvoiceNo: billData.supplier_invoice_no,
              billDate: format(billDate, "yyyy-MM-dd"),
            }),
          });
          if (decision.kind !== "new" && prior) {
            const stillThere = await loadLivePurchaseBill(prior.billId);
            if (!stillThere) {
              // Deleted or cancelled meanwhile: nothing to finish.
              partlySavedPurchaseRef.current = null;
              if (partlyKeyUser) writePartlySavedPurchase(currentOrganization.id, partlyKeyUser, null);
            } else if (decision.kind === "resume") {
              resumeBillId = prior.billId;
            } else {
              toast({
                title: `${decision.softwareBillNo || "This bill"} is partly saved`,
                description:
                  `${decision.savedLines.toLocaleString("en-IN")} of ${decision.totalLines.toLocaleString("en-IN")} lines are already saved, ` +
                  `and the lines on screen were changed after that, so the rest cannot be added safely. ` +
                  `Put the lines back as they were and click Save, or delete ${decision.softwareBillNo || "that bill"} in the Purchase dashboard and save this bill again.`,
                variant: "destructive",
                duration: 20000,
              });
              return;
            }
          }
        }

        // Duplicate bill detection: same supplier name + date + amount — only warn when
        // supplier invoice serial also matches (same-name suppliers / products are allowed;
        // serial is the unique bill key).
        if (!pendingSaveRef.current && !resumeBillId) {
          const formattedDate = format(billDate, "yyyy-MM-dd");
          const currentInv = billData.supplier_invoice_no.trim();
          const { data: existingBills } = await supabase
            .from("purchase_bills")
            .select("software_bill_no, bill_date, supplier_invoice_no")
            .eq("organization_id", currentOrganization.id)
            .eq("supplier_name", billData.supplier_name)
            .eq("bill_date", formattedDate)
            .gte("net_amount", calculatedNet - 1)
            .lte("net_amount", calculatedNet + 1)
            .is("deleted_at", null)
            .limit(5);

          const trueDup = (existingBills || []).find(
            (b: any) =>
              !currentInv ||
              !String(b.supplier_invoice_no || "").trim() ||
              String(b.supplier_invoice_no || "").trim() === currentInv,
          );

          if (trueDup) {
            setDuplicateBillInfo({
              bill_no: trueDup.software_bill_no,
              bill_date: trueDup.bill_date,
            });
            setShowDuplicateBillWarning(true);
            return;
          }
        }
        pendingSaveRef.current = false;

        // Client guard: software bill no already committed — open edit instead of inserting again.
        const commitGuardBillNo = softwareBillNo.trim();
        if (commitGuardBillNo) {
          let committedBillId: string | null = null;
          if (user?.id) {
            const marker = readPurchaseFinalizedMarker(currentOrganization.id, user.id);
            if (marker?.softwareBillNo === commitGuardBillNo) {
              committedBillId = marker.billId;
            }
          }
          if (!committedBillId) {
            const finalized = lastFinalizedPurchaseBillRef.current;
            if (finalized?.softwareBillNo === commitGuardBillNo) {
              committedBillId = finalized.billId;
            }
          }
          if (!committedBillId) {
            const { data: existingCommitted, error: committedErr } = await supabase
              .from("purchase_bills")
              .select("id")
              .eq("organization_id", currentOrganization.id)
              .eq("software_bill_no", commitGuardBillNo)
              .is("deleted_at", null)
              .or("is_cancelled.is.null,is_cancelled.eq.false")
              .maybeSingle();
            if (committedErr) {
              console.warn("[PurchaseEntry] Commit guard lookup failed:", committedErr);
            } else if (existingCommitted?.id) {
              committedBillId = existingCommitted.id;
            }
          }
          if (committedBillId) {
            toast({
              title: "Bill already saved",
              description: `${commitGuardBillNo} is already saved. Opening in edit mode to prevent a duplicate bill.`,
            });
            await openCommittedBillInsteadOfStaleDraft(committedBillId);
            return;
          }
        }

        const saveLines = billLinesForSave.filter((item) => Number(item.qty) > 0);
        const rpcItems = saveLines.map((item) => ({
          product_id: item.product_id,
          sku_id: item.sku_id,
          product_name: item.product_name,
          size: item.size || "None",
          qty: item.qty,
          pur_price: item.pur_price,
          sale_price: item.sale_price,
          mrp: item.mrp || 0,
          gst_per: isDcPurchase ? 0 : Math.round(item.gst_per),
          hsn_code: item.hsn_code || "",
          barcode: item.barcode || "",
          line_total: item.line_total,
          brand: item.brand || "",
          category: item.category || "",
          color: item.color || "",
          style: item.style || "",
          is_dc_item: isDcPurchase,
        }));

        const rpcBill = {
          supplier_id: billData.supplier_id || null,
          supplier_name: billData.supplier_name,
          supplier_invoice_no: billData.supplier_invoice_no,
          supplier_inv_auto_generated: supplierInvAutoGenerated,
          bill_date: format(billDate, "yyyy-MM-dd"),
          bill_entry_at: new Date().toISOString(),
          gross_amount: calculatedGrossBeforeDiscount,
          discount_amount: calculatedTotalDiscount,
          gst_amount: isDcPurchase ? 0 : calculatedGst,
          other_charges: otherCharges,
          net_amount: isDcPurchase
            ? calculatedGrossAfterDiscount + otherCharges + calculatedRoundOff
            : calculatedNet,
          round_off: calculatedRoundOff,
          is_dc_purchase: isDcPurchase,
        };

        const isMissingAtomicSaveRpc = (err: { code?: string; message?: string; hint?: string } | null) =>
          err?.code === "PGRST202" ||
          err?.code === "42883" ||
          /save_purchase_bill_with_items_atomic/i.test(String(err?.message || err?.hint || ""));

        // A large bill (an Excel import of thousands of lines) goes to the database in parts: one
        // statement for all of it ran out of time (57014 on a 5,036-line bill, Dec 2026). Needs
        // SQL 108; before that SQL is run a large bill is saved in one step as before.
        purchaseSavePhase = "save-in-parts-check";
        const saveInParts =
          resumeBillId !== null ||
          (rpcItems.length > PURCHASE_PARTS_MIN_LINES &&
            (await canSavePurchaseInParts(supabase as never, currentOrganization.id)));

        if (rpcItems.length > 50 && !saveInParts) {
          toast({
            title: "Saving large bill...",
            description: `Saving ${rpcItems.length} items atomically. Please wait...`,
          });
        }

        let billDataResult: any = null;
        let atomicBill: PurchaseBillRow | null = null;
        let atomicError: { code?: string; message?: string; hint?: string } | null = null;
        if (saveInParts) {
          purchaseSavePhase = resumeBillId ? "save-in-parts-resume" : "save-in-parts";
          const partsOrgId = currentOrganization.id;
          setSaveProgress({ saved: 0, total: rpcItems.length });
          toast({
            title: resumeBillId ? "Adding the rest of the bill..." : "Saving large bill in parts...",
            description: `${rpcItems.length.toLocaleString("en-IN")} lines. The Save button shows the progress. Keep this page open.`,
          });
          try {
            atomicBill = await savePurchaseBillInParts(supabase as never, {
              organizationId: partsOrgId,
              bill: rpcBill,
              items: rpcItems,
              resume: resumeBillId ? { billId: resumeBillId } : null,
              loadBill: loadLivePurchaseBill,
              // bill_entry_at is this Save's own timestamp: only a bill made by this try has it.
              findCreatedBill: async () => {
                const { data } = await supabase
                  .from("purchase_bills")
                  .select("*")
                  .eq("organization_id", partsOrgId)
                  .eq("supplier_name", billData.supplier_name)
                  .eq("bill_entry_at", rpcBill.bill_entry_at)
                  .is("deleted_at", null)
                  .limit(1)
                  .maybeSingle();
                return (data as PurchaseBillRow | null) ?? null;
              },
              onProgress: ({ saved, total }) => setSaveProgress({ saved, total }),
            });
            partlySavedPurchaseRef.current = null;
            if (partlyKeyUser) writePartlySavedPurchase(partsOrgId, partlyKeyUser, null);
          } catch (partsError) {
            if (partsError instanceof PurchasePartlySavedError) {
              const left: PartlySavedPurchase = {
                billId: partsError.billId,
                softwareBillNo: partsError.softwareBillNo,
                fingerprint: saveFingerprint,
                identity: purchaseBillIdentity({
                  supplierId: billData.supplier_id,
                  supplierName: billData.supplier_name,
                  supplierInvoiceNo: billData.supplier_invoice_no,
                  billDate: format(billDate, "yyyy-MM-dd"),
                }),
                savedLines: partsError.savedLines,
                totalLines: partsError.totalLines,
                at: Date.now(),
              };
              partlySavedPurchaseRef.current = left;
              if (partlyKeyUser) writePartlySavedPurchase(partsOrgId, partlyKeyUser, left);
            }
            throw partsError;
          } finally {
            setSaveProgress(null);
          }
        } else {
          purchaseSavePhase = "save_purchase_bill_with_items_atomic";
          const res = await (supabase as any).rpc("save_purchase_bill_with_items_atomic", {
            p_organization_id: currentOrganization.id,
            p_bill: rpcBill,
            p_items: rpcItems,
          });
          atomicBill = (res.data as PurchaseBillRow | null) ?? null;
          atomicError = res.error;
        }

        posSaveMark("save_bill_rpc");
        if (!atomicError && atomicBill) {
          billDataResult = atomicBill as any;
        } else if (atomicError && !isMissingAtomicSaveRpc(atomicError)) {
          throw atomicError;
        } else {
          purchaseSavePhase = "create-legacy-chunked-insert";
          // Legacy fallback until migration is applied on the target Supabase project.
          const { data: newBillNo, error: billNoError } = await supabase.rpc(
            "generate_purchase_bill_number_atomic",
            { p_organization_id: currentOrganization.id },
          );
          if (billNoError) throw billNoError;
          const finalBillNo = newBillNo;

          const { data: legacyBill, error: billError } = await supabase
            .from("purchase_bills")
            .insert([
              {
                software_bill_no: finalBillNo,
                supplier_id: billData.supplier_id || null,
                supplier_name: billData.supplier_name,
                supplier_invoice_no: billData.supplier_invoice_no,
                supplier_inv_auto_generated: supplierInvAutoGenerated,
                bill_date: format(billDate, "yyyy-MM-dd"),
                bill_entry_at: new Date().toISOString(),
                gross_amount: calculatedGrossBeforeDiscount,
                discount_amount: calculatedTotalDiscount,
                gst_amount: isDcPurchase ? 0 : calculatedGst,
                other_charges: otherCharges,
                net_amount: isDcPurchase
                  ? calculatedGrossAfterDiscount + otherCharges + calculatedRoundOff
                  : calculatedNet,
                round_off: calculatedRoundOff,
                organization_id: currentOrganization.id,
                is_dc_purchase: isDcPurchase,
              },
            ])
            .select()
            .single();

          if (billError) throw billError;
          createdBillIdForRollback = legacyBill.id;

          const itemsToInsert = saveLines.map((item, index) => ({
            bill_id: legacyBill.id,
            product_id: item.product_id,
            sku_id: item.sku_id,
            product_name: item.product_name,
            size: item.size || "None",
            qty: item.qty,
            pur_price: item.pur_price,
            sale_price: item.sale_price,
            mrp: item.mrp || 0,
            gst_per: isDcPurchase ? 0 : Math.round(item.gst_per),
            hsn_code: item.hsn_code,
            barcode: item.barcode,
            line_total: item.line_total,
            bill_number: finalBillNo,
            brand: item.brand || null,
            category: item.category || null,
            color: item.color || null,
            style: item.style || null,
            is_dc_item: isDcPurchase,
            line_number: index + 1,
          }));

          const INSERT_CHUNK_SIZE = 100;
          for (let ci = 0; ci < itemsToInsert.length; ci += INSERT_CHUNK_SIZE) {
            const chunk = itemsToInsert.slice(ci, ci + INSERT_CHUNK_SIZE);
            await insertPurchaseItemsRows(chunk);
          }

          createdBillIdForRollback = null;
          billDataResult = legacyBill as Record<string, unknown>;
        }

        if (!billDataResult?.id) {
          throw new Error("Purchase bill save did not return a bill id");
        }

        const savedSwNo = String(
          (billDataResult as { software_bill_no?: string }).software_bill_no ?? softwareBillNo,
        ).trim();
        const savedSupplierInv = billData.supplier_invoice_no.trim();
        const savedBillIdImmediate = String(billDataResult.id);

        // CRITICAL: mark committed BEFORE journal/price/print work. New bills have empty
        // softwareBillNo in form state, so the old commit guard never fired on retry —
        // a second Save created another bill and doubled stock.
        committedCreateSnapshot = {
          billId: savedBillIdImmediate,
          softwareBillNo: savedSwNo,
          supplierInvoiceNo: savedSupplierInv,
          fingerprint: saveFingerprint,
        };
        lastCommittedCreateRef.current = {
          ...committedCreateSnapshot,
          savedAt: Date.now(),
        };
        lastFinalizedPurchaseBillRef.current = {
          billId: savedBillIdImmediate,
          softwareBillNo: savedSwNo,
        };
        if (currentOrganization.id && user?.id && savedSwNo) {
          writePurchaseFinalizedMarker(
            currentOrganization.id,
            user.id,
            savedBillIdImmediate,
            savedSwNo,
          );
        }
        setSoftwareBillNo(savedSwNo);
        setSavedBillId(savedBillIdImmediate);

        setBillEntryAt(
          getPurchaseBillEntryAt(billDataResult as { bill_entry_at?: string | null; created_at?: string }),
        );

        // The bill is saved. The follow-up writes below used to run one after another (median
        // 2.3 s of a 7 s purchase save, app timing Nov 2026). They now run side by side where
        // they do not depend on each other:
        //  - product_variants batch writes (challan flag, blank colours) stay in order, so two
        //    many-row updates never lock the same rows in opposite order;
        //  - the last-purchase price sync may re-point bill lines to a price-tier SKU, so the
        //    godown move (which reads the bill lines) waits for it;
        //  - the journal, the "user cancelled" flag (products) and the product details read
        //    touch none of those rows.
        const postSaveBillId = billDataResult.id;
        const postSaveOrgId = currentOrganization.id;

        // Accounting Phase 1 rollout-safe gate: auto-journal only for enabled orgs
        const journalStep = (async () => {
          if (!accountingEngineOn) return;
          try {
            await recordPurchaseJournalEntry(
              postSaveBillId,
              postSaveOrgId,
              Number((billDataResult as any)?.net_amount ?? (isDcPurchase ? (calculatedGrossAfterDiscount + otherCharges + roundOff) : calculatedNet)),
              Number((billDataResult as any)?.paid_amount ?? 0),
              String((billDataResult as any)?.payment_method || "pay_later"),
              supabase,
              format(billDate, "yyyy-MM-dd")
            );
            await bestEffortWrite(
              "purchase:journal-posted",
              () => (supabase as any).from("purchase_bills").update({ journal_status: "posted", journal_error: null }).eq("id", postSaveBillId),
              { organizationId: postSaveOrgId, recordId: postSaveBillId },
            );
          } catch (journalErr) {
            console.error("Auto-journal (purchase) failed:", journalErr);
            await bestEffortWrite(
              "purchase:journal-failed",
              () => (supabase as any).from("purchase_bills").update({ journal_status: "failed", journal_error: journalErr instanceof Error ? journalErr.message : "Failed to post journal", }).eq("id", postSaveBillId),
              { organizationId: postSaveOrgId, recordId: postSaveBillId },
            );
          }
        })();

        const VARIANT_CHUNK = 200;
        const variantBatchWrites = (async () => {
          // Flag product variants as DC products (or reset if non-DC purchase)
          // Chunk variant updates to avoid IN clause timeout on large bills
          const variantIds = [...new Set(saveLines.map(i => i.sku_id))];
          for (let vi = 0; vi < variantIds.length; vi += VARIANT_CHUNK) {
            const chunk = variantIds.slice(vi, vi + VARIANT_CHUNK);
            // Which items count as challan (DC) stock in reports: a failure is logged, the bill stays saved.
            await bestEffortWrite("purchase:set-dc-flag", () => supabase.from("product_variants").update({ is_dc_product: isDcPurchase }).in("id", chunk), {
              organizationId: postSaveOrgId,
              recordId: postSaveBillId,
            });
          }
          // Bill line colour → variants saved without one, so Product Dashboard shows it too.
          try {
            await fillBlankVariantColorsFromPurchaseLines(supabase, postSaveOrgId, saveLines);
          } catch (colorErr) {
            console.warn("[PurchaseEntry] variant colour sync after create failed:", colorErr);
          }
        })();

        // Clear "user cancelled" tag for products that are now actually billed
        const clearUserCancelledStep = (async () => {
          const billedProductIds = [...new Set(saveLines.map(i => i.product_id).filter(Boolean))];
          for (let pi = 0; pi < billedProductIds.length; pi += VARIANT_CHUNK) {
            const chunk = billedProductIds.slice(pi, pi + VARIANT_CHUNK);
            await bestEffortWrite("purchase:clear-user-cancelled", () => supabase.from("products").update({ user_cancelled_at: null }).in("id", chunk), {
              organizationId: postSaveOrgId,
            });
          }
        })();

        const priceSyncThenGodown = (async () => {
          // Ensure last_purchase_* matches this new bill (same master/last-purchase lockstep as edit).
          try {
            await syncLastPurchaseFromBillLines({
              organizationId: postSaveOrgId,
              purchaseDate: format(billDate, "yyyy-MM-dd"),
              keepSameRow: noBarcodeMode,
              sameBarcodeSeries: sameBarcodeSeriesEnabled,
              resolvedSkuIds: tierResolvedSkuIds,
              items: billLinesForSave.map((item) => ({
                sku_id: item.sku_id,
                product_id: item.product_id,
                barcode: item.barcode,
                pur_price: item.pur_price,
                sale_price: item.sale_price,
                mrp: item.mrp,
                purchaseItemId: item.temp_id.startsWith("import_") ? null : item.temp_id,
                linkExistingSku: item.linkExistingSku,
              })),
            });
          } catch (syncErr) {
            console.warn("[PurchaseEntry] last_purchase sync after create failed:", syncErr);
          }
          // A shop that already received these items keeps its old price: say so.
          void warnTransferredPriceGaps(postSaveOrgId, billLinesForSave.map((item) => item.sku_id));
          // Never throws (the hook tells the user itself).
          await purchaseGodown.syncAfterSave(String(postSaveBillId), false);
        })();

        // Batch-fetch product details instead of N individual queries
        const productDetailsStep = (async () => {
          const uniqueProductIds = [...new Set(saveLines.map(i => i.product_id))];
          const map = new Map<string, { brand: string; color: string; style: string }>();
          for (let pi = 0; pi < uniqueProductIds.length; pi += 200) {
            const chunk = uniqueProductIds.slice(pi, pi + 200);
            const { data: prods } = await supabase.from("products").select("id, brand, color, style").in("id", chunk);
            (prods || []).forEach(p => map.set(p.id, { brand: p.brand || "", color: p.color || "", style: p.style || "" }));
          }
          return map;
        })().catch((detailsErr) => {
          // Only the barcode labels use these; the bill line values still print.
          console.warn("[PurchaseEntry] product details for labels failed:", detailsErr);
          return new Map<string, { brand: string; color: string; style: string }>();
        });

        const [productDetailsMap] = await Promise.all([
          productDetailsStep,
          journalStep,
          variantBatchWrites,
          clearUserCancelledStep,
          priceSyncThenGodown,
        ]);
        const itemsWithDetails = saveLines.map(item => {
          const pd = productDetailsMap.get(item.product_id) || { brand: "", color: "", style: "" };
          return { ...item, brand: resolvePurchaseLineBrand(item.brand, pd.brand), color: item.color || pd.color, style: item.style || pd.style };
        });

        // Store items for barcode printing
        setSavedPurchaseItems(itemsWithDetails);
        savedPurchaseInvoiceDateRef.current = format(billDate, "yyyy-MM-dd");
        setSavedBillId(postSaveBillId);
        setSavedSupplierId(billData.supplier_id || null);
        setNewlyAddedItems([]); // All items are new for a new bill
        if (enableBarcodePrompt) {
          setShowPrintDialog(true);
        }

        posSaveMark("post_save_updates");
        await saveLineBatches(billDataResult.id, billLinesForSave, false);
        await saveLinePackPcs(billLinesForSave);
        await finalizeSuccessfulPurchaseSave({
          billId: billDataResult.id,
          softwareBillNo: savedSwNo,
          supplierInvoiceNo: savedSupplierInv,
          supplierName: billData.supplier_name,
          billDate: format(billDate, "yyyy-MM-dd"),
          supplierInvAutoGenerated: supplierInvAutoGenerated,
        });
        posSaveMark("finalize_save");

        if (isEditMode) {
          setIsEditMode(false);
          setEditingBillId(null);
          setOriginalLineItems([]);
        }

        // Reset form and generate new bill number
        const nextSupplierInv = seedNextSupplierInvoiceField(savedSupplierInv);
        setBillData({
          supplier_id: "",
          supplier_name: "",
          supplier_invoice_no: nextSupplierInv,
        });
        bumpSupplierInvAutoFill();
        setBillDate(new Date());
        setBillEntryAt(null);
        setLineItems([]);
        setOtherCharges(0);
        setDiscountAmount(0);
        setRoundOff(0);
        setSoftwareBillNo(""); // Reset for next entry
        setIsDcPurchase(false);
      }
    } catch (error: any) {
      // Bill + items already committed — NEVER invite "try again" (that doubles qty).
      if (committedCreateSnapshot && currentOrganization?.id) {
        console.error("[PurchaseEntry] Post-commit step failed after bill was saved:", error);
        await purchaseGodown.syncAfterSave(committedCreateSnapshot.billId, false);
        await saveLineBatches(committedCreateSnapshot.billId, billLinesForSave, false);
        await saveLinePackPcs(billLinesForSave);
        try {
          await finalizeSuccessfulPurchaseSave({
            billId: committedCreateSnapshot.billId,
            softwareBillNo: committedCreateSnapshot.softwareBillNo,
            supplierInvoiceNo: committedCreateSnapshot.supplierInvoiceNo,
            supplierName: billData.supplier_name,
            billDate: format(billDate, "yyyy-MM-dd"),
            supplierInvAutoGenerated: !supplierInvManuallyEditedRef.current,
          });
        } catch (finalizeErr) {
          console.error("[PurchaseEntry] Post-commit finalize failed:", finalizeErr);
        }
        const nextSupplierInv = seedNextSupplierInvoiceField(
          committedCreateSnapshot.supplierInvoiceNo,
        );
        setBillData({
          supplier_id: "",
          supplier_name: "",
          supplier_invoice_no: nextSupplierInv,
        });
        bumpSupplierInvAutoFill();
        savedPurchaseInvoiceDateRef.current = format(billDate, "yyyy-MM-dd");
        setBillDate(new Date());
        setBillEntryAt(null);
        setLineItems([]);
        setOtherCharges(0);
        setDiscountAmount(0);
        setRoundOff(0);
        setSoftwareBillNo("");
        setIsDcPurchase(false);
        const info = extractErrorInfo(error);
        toast({
          title: "Bill saved",
          description: `${committedCreateSnapshot.softwareBillNo} was saved. A follow-up step failed (${info.message}) — do not click Save again.`,
          duration: 12000,
        });
        return;
      }

      if (createdBillIdForRollback && currentOrganization?.id) {
        try {
          const rollbackAt = new Date().toISOString();
          const billId = createdBillIdForRollback;
          const ctx = { organizationId: currentOrganization.id, recordId: billId };
          await rollbackStep("purchase:lines", () => supabase.from("purchase_items").delete().eq("bill_id", billId), ctx);
          await rollbackStep(
            "purchase:cancel-bill",
            () =>
              supabase.from("purchase_bills").update({
                deleted_at: rollbackAt,
                deleted_by: user?.id ?? null,
                is_cancelled: true,
                cancelled_at: rollbackAt,
                cancelled_by: user?.id ?? null,
                cancelled_reason: "auto-rollback: items insert failed during save",
              }).eq("id", billId),
            ctx,
          );
          console.warn("[PurchaseEntry] Soft-cancelled orphan bill after item save failure:", createdBillIdForRollback);
        } catch (rollbackErr) {
          console.error("[PurchaseEntry] Orphan bill rollback failed:", rollbackErr);
        }
      }
      logError(
        {
          operation: 'purchase_bill_save',
          organizationId: currentOrganization?.id,
          additionalContext: {
            lineItemsCount: saveLines.length,
            totalQty: saveLines.reduce((sum, row) => sum + (Number(row.qty) || 0), 0),
            importLineCount: saveLines.filter((row) =>
              String((row as { temp_id?: string }).temp_id || "").startsWith("import_"),
            ).length,
            savePhase: purchaseSavePhase,
            saveElapsedMs: Date.now() - purchaseSaveStartedAt,
            isEditMode,
            editingBillId,
            supplierInvoice: billData.supplier_invoice_no,
          },
        },
        error
      );
      console.error('[PurchaseEntry] Bill save FAILED:', {
        error,
        message: error?.message,
        details: error?.details,
        hint: error?.hint,
        code: error?.code,
        supplierName: billData.supplier_name,
        itemCount: saveLines.length,
        isEdit: isEditMode,
      });
      if (error instanceof PurchasePartlySavedError) {
        // The bill exists with part of its lines; the draft on screen is kept. Save again adds the rest.
        const why = extractErrorInfo(error.cause).message;
        toast({
          title: "Bill partly saved — click Save again",
          description: `${error.message}${why ? ` (Stopped by: ${why})` : ""}`,
          variant: "destructive",
          duration: 30000,
        });
        purchaseSaveFinalizedRef.current = false;
        return;
      }
      const copy = formatPurchaseBillSaveFailedCopy({ error, lineItems: saveLines });
      toast({
        title: copy.title,
        description: copy.message,
        variant: "destructive",
        duration: 12000,
      });
      purchaseSaveFinalizedRef.current = false;
    }
  };

  const itemDiscountTotal = lineItems.reduce((sum, r) => {
    const sub = computePurchaseLineSubTotal(r);
    return sum + roundMoney(sub * r.discount_percent / 100);
  }, 0);

  const billFooterTotals = computePurchaseBillTotals(
    lineItems,
    discountAmount,
    otherCharges,
    isDcPurchase,
    purchaseDiscountAfterGst,
  );
  // Footer "Taxable" = value GST is charged on (full amount when discount is after GST).
  const taxableAmount = billFooterTotals.gstTaxableAmount;

  const totals = { 
    totalQty: lineItems.reduce((sum, item) => sum + item.qty, 0),
    totalDiscount: discountAmount,
    itemDiscount: itemDiscountTotal,
    grossAmount, 
    taxableAmount,
    gstAmount, 
    netAmount 
  };

  const purchaseBarcodePrintGate = useMemo(
    () =>
      gatePurchaseBarcodePrint({
        isEditMode,
        editingBillId,
        savedBillId,
        currentLineCount: lineItems.length,
        savedPurchaseItemCount: savedPurchaseItems.length,
        hasUnsavedLines: hasUnsavedPurchaseLinesForBarcodePrint(
          isEditMode,
          originalLineItems,
          lineItems,
        ),
      }),
    [
      isEditMode,
      editingBillId,
      savedBillId,
      lineItems,
      originalLineItems,
      savedPurchaseItems.length,
    ],
  );

  const resolvePurchaseItemsToPrint = useCallback(
    (sourceItems: LineItem[]) =>
      selectedForPrint.size > 0
        ? sourceItems.filter((item) => selectedForPrint.has(item.temp_id))
        : sourceItems,
    [selectedForPrint],
  );

  const markPurchaseItemsBarcodePrinted = async (billId: string, items: LineItem[]) => {
    const skuIds = items.map((item) => item.sku_id).filter(Boolean);
    if (skuIds.length === 0) return;
    await bestEffortWrite(
      "purchase:mark-barcode-printed",
      () => supabase.from("purchase_items").update({ barcode_printed: true }).eq("bill_id", billId).in("sku_id", skuIds),
      { organizationId: currentOrganization?.id, recordId: billId },
    );
  };

  /** The bill's supplier code for the labels ("" when none). */
  const fetchPurchaseSupplierCode = async (): Promise<string> => {
    const suppId = savedSupplierId || billData.supplier_id;
    if (!suppId) return "";
    const { data: supplierData } = await supabase
      .from("suppliers")
      .select("supplier_code")
      .eq("id", suppId)
      .single();
    return supplierData?.supplier_code || "";
  };

  /** Hand the labels to the Barcode Printing screen (stashed too, so a reload keeps them). */
  const openBarcodePrintingWithLabels = (
    billId: string,
    barcodeItems: ReturnType<typeof buildPurchaseBarcodeLabels>,
  ) => {
    stashPurchaseBarcodePrintPayload(billId, barcodeItems);
    navigate(barcodePrintingPathWithBill(billId), {
      state: { purchaseItems: barcodeItems, billId },
    });
  };

  /**
   * "Bill Saved" dialog: Print All / Selected (`all`) or Print New Only (`new`). Only for the bill
   * just saved; marks the printed lines as barcode_printed. (Was two near-identical handlers.)
   */
  const printSavedBillLabels = async (which: "all" | "new") => {
    const gate = purchaseBarcodePrintGate;
    if (!gate.allowed || gate.itemSource !== "just-saved-items") {
      const reason = gate.allowed ? "unsaved-draft" : ("reason" in gate ? gate.reason : "unsaved-draft");
      const blocked = purchaseBarcodePrintBlockedMessage(reason);
      toast({
        title: blocked.title,
        description: blocked.description,
        variant: "destructive",
      });
      return;
    }
    try {
      const supplierCode = await fetchPurchaseSupplierCode();

      const itemsToPrint = which === "all" ? resolvePurchaseItemsToPrint(savedPurchaseItems) : newlyAddedItems;
      if (which === "all" && itemsToPrint.length === 0) {
        toast({
          title: "No Items Selected",
          description: "Please select items to print barcodes",
          variant: "destructive",
        });
        return;
      }

      const barcodeItems = buildPurchaseBarcodeLabels(itemsToPrint, {
        billNumber: softwareBillNo,
        screenBillDate: format(billDate, "yyyy-MM-dd"),
        savedInvoiceDate: savedPurchaseInvoiceDateRef.current,
        supplierCode,
      });

      if (savedBillId && itemsToPrint.length > 0) {
        await markPurchaseItemsBarcodePrinted(savedBillId, itemsToPrint);
      }

      if (which === "all") setSelectedForPrint(new Set());
      setShowPrintDialog(false);
      openBarcodePrintingWithLabels(gate.billId, barcodeItems);
    } catch (error) {
      console.error("Error preparing barcode data:", error);
      toast({
        title: "Error",
        description: "Failed to prepare barcode data",
        variant: "destructive",
      });
    }
  };

  const handlePrintBarcodes = async () => {
    const gate = purchaseBarcodePrintGate;
    if (!gate.allowed) {
      const blocked = purchaseBarcodePrintBlockedMessage(("reason" in gate ? gate.reason : "unsaved-draft"));
      toast({
        title: blocked.title,
        description: blocked.description,
        variant: "destructive",
      });
      return;
    }

    const sourceItems =
      gate.itemSource === "just-saved-items" ? savedPurchaseItems : lineItems;

    const itemsToPrint = resolvePurchaseItemsToPrint(sourceItems);

    if (itemsToPrint.length === 0) {
      toast({
        title: "No Items Selected",
        description: "Please select items to print barcodes",
        variant: "destructive",
      });
      return;
    }

    try {
      const supplierCode = await fetchPurchaseSupplierCode();

      // Format items for barcode printing page
      const barcodeItems = buildPurchaseBarcodeLabels(itemsToPrint, {
        billNumber: softwareBillNo,
        screenBillDate: format(billDate, "yyyy-MM-dd"),
        savedInvoiceDate: gate.itemSource === "just-saved-items" ? savedPurchaseInvoiceDateRef.current : null,
        supplierCode,
      });

      // Clear selection after navigation
      setSelectedForPrint(new Set());
      setShowPrintDialog(false);

      openBarcodePrintingWithLabels(gate.billId, barcodeItems);
    } catch (error) {
      console.error("Error preparing barcode data:", error);
      toast({
        title: "Error",
        description: "Failed to prepare barcode data",
        variant: "destructive",
      });
    }
  };

  // Stable handles for the memo footer: always run the latest save / print.
  const handleSaveRef = useRef(handleSave);
  const handlePrintBarcodesRef = useRef(handlePrintBarcodes);
  useLayoutEffect(() => {
    handleSaveRef.current = handleSave;
    handlePrintBarcodesRef.current = handlePrintBarcodes;
  });
  const handleSaveStable = useCallback(() => void handleSaveRef.current(), []);
  const handlePrintBarcodesStable = useCallback(() => void handlePrintBarcodesRef.current(), []);

  // Toggle selection for a single item
  const toggleItemSelection = useCallback((tempId: string) => {
    setSelectedForPrint(prev => {
      const newSet = new Set(prev);
      if (newSet.has(tempId)) {
        newSet.delete(tempId);
      } else {
        newSet.add(tempId);
      }
      return newSet;
    });
  }, []);

  // Toggle select all
  const toggleSelectAll = () => {
    if (selectedForPrint.size === lineItems.length) {
      setSelectedForPrint(new Set());
    } else {
      setSelectedForPrint(new Set(lineItems.map(item => item.temp_id)));
    }
  };

  // Stable handles for the memo line rows (PurchaseLineRow): always run the latest handlers, so
  // typing in one line does not redraw every other line.
  const lineHandlersRef = useRef({ updateLineItem, removeLineItem, toggleSelectAll, handleImeiCorrection, handleOwnBarcodeEdit });
  useLayoutEffect(() => {
    lineHandlersRef.current = { updateLineItem, removeLineItem, toggleSelectAll, handleImeiCorrection, handleOwnBarcodeEdit };
  });
  const handleOwnBarcodeEditStable = useCallback(
    (item: LineItem, rawBarcode: string) => void lineHandlersRef.current.handleOwnBarcodeEdit(item, rawBarcode),
    [],
  );
  const updateLineItemStable = useCallback(
    (tempId: string, field: PurchaseLineEditableField, value: number) =>
      lineHandlersRef.current.updateLineItem(tempId, field, value),
    [],
  );
  const removeLineItemStable = useCallback((tempId: string) => void lineHandlersRef.current.removeLineItem(tempId), []);
  const updateLineTextStable = useCallback((tempId: string, field: PurchaseLineTextField, value: string) => {
    setLineItems((prev) => prev.map((li) => (li.temp_id === tempId ? { ...li, [field]: value } : li)));
  }, []);
  const toggleSelectAllStable = useCallback(() => lineHandlersRef.current.toggleSelectAll(), []);
  const handleImeiCorrectionStable = useCallback(
    (item: LineItem, rawBarcode: string) => void lineHandlersRef.current.handleImeiCorrection(item, rawBarcode),
    [],
  );

  // Bill photo: lines go through the Excel import; supplier, bill no and date come from the photo header.
  const handlePhotoImport = async (rows: Record<string, unknown>[], header: PhotoBillHeader) => {
    if (!currentOrganization) return;
    let supplierId = header.supplierId;
    const supplierName = header.supplierName.trim();
    if (!supplierId && supplierName) {
      const { data: created, error } = await supabase
        .from("suppliers")
        .insert([
          {
            supplier_name: supplierName,
            gst_number: header.supplierGstin || null,
            opening_balance: 0,
            organization_id: currentOrganization.id,
          },
        ])
        .select("id, supplier_name")
        .single();
      if (error) {
        toast({ title: "Supplier not added", description: `${error.message}. Pick the supplier by hand.`, variant: "destructive" });
      } else {
        supplierId = created.id;
        toast({ title: "New supplier added", description: created.supplier_name });
      }
    }
    await handleExcelImport(rows);
    if (supplierId) {
      setSupplierListEnabled(true);
      void refetchSuppliers();
      supplierBrandDiscountPendingRef.current = supplierId;
      setBillData((prev) => ({ ...prev, supplier_id: supplierId!, supplier_name: supplierName }));
    }
    if (header.invoiceNo) {
      // The photo's bill number is the supplier invoice no (not just a reference like Excel).
      supplierInvManuallyEditedRef.current = true;
      setSupplierPaperInvoiceNo(null);
      setBillData((prev) => ({ ...prev, supplier_invoice_no: header.invoiceNo }));
    }
  };

  // Handle Excel import for purchase bill with batch processing
  const handleExcelImport = async (
    mappedData: Record<string, any>[],
    onProgress?: (progress: ImportProgress) => void,
    meta?: { headerRowIndex: number },
  ) => {
    if (!currentOrganization) return;

    let skippedCount = 0;
    const reportImportProgress = (
      current: number,
      total: number,
      label: string,
      counts?: { successCount?: number; errorCount?: number; skippedCount?: number },
    ) => {
      setExcelImportLoading({ current, total, label });
      onProgress?.({
        current,
        total,
        successCount: counts?.successCount ?? current,
        errorCount: counts?.errorCount ?? 0,
        skippedCount: counts?.skippedCount ?? skippedCount,
        isImporting: true,
      });
    };

    try {
    entryPersistenceBlockedRef.current = true;
    const baseLineItems = lineItems;

    // Extract bill-level data from first row if present
    const firstRow = mappedData[0];
    if (firstRow) {
      const importedPaperInv = firstRow.bill_supplier_invoice_no?.toString().trim() || "";
      if (importedPaperInv) {
        setSupplierPaperInvoiceNo(importedPaperInv);
        // Never override a number the user typed themselves — the Excel paper
        // invoice is reference only. Re-arm the auto serial only when the field
        // is empty or still holds the auto-filled value.
        const typedInv = billData.supplier_invoice_no?.trim() || "";
        const isUserTyped =
          supplierInvManuallyEditedRef.current &&
          typedInv.length > 0 &&
          typedInv !== (supplierInvAutoValueRef.current ?? "");
        if (!isUserTyped) {
          supplierInvManuallyEditedRef.current = false;
          bumpSupplierInvAutoFill();
        }
      }
      // Set supplier if provided
      if (firstRow.bill_supplier_name) {
        const supplierName = firstRow.bill_supplier_name?.toString().trim();
        const matchingSupplier = suppliers.find(s => 
          s.supplier_name?.toLowerCase().trim() === supplierName?.toLowerCase()
        );
        if (matchingSupplier) {
          setBillData(prev => ({
            ...prev,
            supplier_id: matchingSupplier.id,
            supplier_name: matchingSupplier.supplier_name,
          }));
        } else {
          // Just set the name if supplier not found
          setBillData(prev => ({
            ...prev,
            supplier_name: supplierName,
          }));
        }
      }
      
      // Set bill date if provided
      if (firstRow.bill_date) {
        const parsedDate = parseExcelDate(firstRow.bill_date);
        if (parsedDate) {
          setBillDate(parsedDate);
        } else {
          toast({
            title: "Bill date not imported",
            description: `"${String(firstRow.bill_date)}" in the Bill Date column is not a valid date, so the bill date was left unchanged. Check the column mapping or pick the date manually.`,
          });
        }
      }
      
      // Set other charges if provided
      if (firstRow.bill_other_charges) {
        const charges = Number(firstRow.bill_other_charges);
        if (!isNaN(charges) && charges > 0) {
          setOtherCharges(charges);
        }
      }
    }
    
    // Extract courier / freight rows into bill charges (not product lines)
    let freightChargesFromExcel = 0;
    const rowsWithoutFreight = mappedData.filter((row) => {
      if (isPurchaseFreightOrChargeRow(row)) {
        freightChargesFromExcel += extractChargeAmountFromRow(row);
        return false;
      }
      return true;
    });
    if (freightChargesFromExcel > 0) {
      setOtherCharges((prev) => Math.max(prev, freightChargesFromExcel));
    }

    // Helper function to detect summary/total rows or empty rows
    const isSummaryOrEmptyRow = (row: Record<string, any>): boolean => {
      if (isPurchaseFreightOrChargeRow(row)) return true;
      // Real product lines must never be dropped as "empty" (size may be blank → "None")
      const rowQty = parseLocalizedNumber(row.qty);
      if (row.product_name?.toString().trim() && rowQty > 0) {
        return false;
      }
      const summaryKeywords = ['total', 'subtotal', 'sub-total', 'grand total', 'sum', 'net', 'gross', 'amount', 'shipping', 'freight', 'transport', 'charges', 'discount', 'tax', 'gst'];
      let meaningfulValueCount = 0;
      
      for (const value of Object.values(row)) {
        if (value !== undefined && value !== null && value !== '') {
          meaningfulValueCount++;
          if (typeof value === 'string') {
            const lowerValue = value.toLowerCase().trim();
            if (summaryKeywords.some(keyword => lowerValue === keyword || lowerValue.startsWith(keyword + ' ') || lowerValue.endsWith(' ' + keyword))) {
              return true;
            }
          }
        }
      }
      // Skip rows with very few values (likely empty/separator rows)
      return meaningfulValueCount <= 2;
    };

    // Filter valid rows - skip empty rows and summary/total rows.
    // Blank size → "None" (same as Product Entry no-size products).
    const validSourceRows = rowsWithoutFreight.filter(
      (row) =>
        row.product_name?.toString().trim() &&
        parseLocalizedNumber(row.qty) > 0 &&
        !isSummaryOrEmptyRow(row),
    );
    // Excel row number of each valid row (header row + 1-based + data offset),
    // so failures can name the exact row in the user's sheet.
    const headerRowIndex = meta?.headerRowIndex ?? 0;
    const excelRowByRef = new Map<Record<string, any>, number>();
    mappedData.forEach((row, idx) => excelRowByRef.set(row, headerRowIndex + 2 + idx));
    const validRowExcelNumbers = validSourceRows.map((row) => excelRowByRef.get(row) ?? 0);
    const validRows = validSourceRows.map((row): Record<string, any> => ({
      ...row,
      size: row.size?.toString().trim() || "None",
    }));

    const importFailures: ImportRowFailure[] = [];
    const recordImportFailure = (rowIndex: number, reason: string) => {
      importFailures.push({
        excelRow: validRowExcelNumbers[rowIndex] || rowIndex + 2,
        productName: validRows[rowIndex]?.product_name?.toString().trim() || "",
        reason,
      });
    };

    // Show clear error if no valid rows found after filtering
    if (validRows.length === 0) {
      toast({
        title: "No valid rows found",
        description: "Please check that required columns (Product Name, Quantity, Purchase Price) are mapped correctly.",
        variant: "destructive",
      });
      return;
    }

    let successCount = 0;
    let errorCount = 0;
    skippedCount = mappedData.length - validRows.length;

    // Mark import as in-flight BEFORE any async work. This marker rides on every
    // draft checkpoint — if the import is interrupted (refresh / tab close / crash),
    // the restored draft is flagged incomplete and saving is hard-blocked.
    const baseQtyBeforeImport = baseLineItems.reduce(
      (sum, item) => sum + (Number(item.qty) || 0),
      0,
    );
    const excelExpectedQty = validRows.reduce(
      (sum, row) => sum + (parseLocalizedNumber(row.qty) || 0),
      0,
    );
    pendingImportRef.current = {
      expectedRows: baseLineItems.length + validRows.length,
      expectedQty: baseQtyBeforeImport + excelExpectedQty,
    };

    reportImportProgress(0, validRows.length, "Starting Excel import...");

    // Helper: stable product key for deduplication (includes MRP/sale tier for shared EANs).
    const makeProductKey = (row: Record<string, any>) =>
      makePurchaseImportProductKey(row, parseLocalizedNumber);

    const buildImportLineItem = (
      row: Record<string, any>,
      rowIndex: number,
      productId: string,
      skuId: string,
      barcode: string,
    ): LineItem => {
      const size = row.size?.toString().trim() || 'None';
      const qty = parseLocalizedNumber(row.qty) || 0;
      const purPrice = normalizePurchaseUnitPrice(parseLocalizedNumber(row.pur_price) || 0);
      const uom = row.uom?.toString().trim() || 'NOS';
      const excelLineTotal = parseLocalizedNumber(row.line_total);
      const hasExcelLineTotal = excelLineTotal > 0;
      const lineTotal = hasExcelLineTotal ? roundMoney(excelLineTotal) : roundMoney(qty * purPrice);
      const multiplier = getPurchaseLineMultiplier({ uom, size, qty });
      const effectivePurPrice =
        hasExcelLineTotal && multiplier > 0 ? roundMoney(excelLineTotal / multiplier) : purPrice;

      return {
        temp_id: `import_${rowIndex}_${barcode || skuId}`,
        product_id: productId,
        sku_id: skuId,
        product_name: row.product_name?.toString().trim() || '',
        size,
        qty,
        pur_price: effectivePurPrice,
        sale_price: parseLocalizedNumber(row.sale_price) || 0,
        mrp: parseLocalizedNumber(row.mrp) || 0,
        gst_per: resolvePurchaseImportGst(row.gst_per, purchaseDefaults?.default_tax_rate),
        hsn_code: row.hsn_code?.toString().trim() || '',
        barcode,
        discount_percent: 0,
        line_total: lineTotal,
        brand: row.brand?.toString().trim(),
        category: row.category?.toString().trim(),
        color: row.color?.toString().trim(),
        style: row.style?.toString().trim(),
        uom,
      };
    };

    // ── Phase 1: Load ALL org products (Supabase default cap is 1000 rows/page) ──
    reportImportProgress(0, validRows.length, "Loading product catalog...");
    const productMap = new Map<string, string>();
    /** Product name spelling already in the catalog, by productNameMatchKey. */
    const catalogNameByKey = new Map<string, string>();
    /** Existing product id by LOWER(TRIM(name)) — the live DB allows one active product per name. */
    const catalogIdByNameKey = new Map<string, string>();
    // Ordered pages (unordered ones could skip or repeat products); a failed page stops the
    // import here, before anything is created, instead of matching against half a catalog.
    let catalog: Awaited<ReturnType<typeof fetchProductCatalogForImport>>;
    try {
      catalog = await fetchProductCatalogForImport(currentOrganization.id);
    } catch (catalogErr) {
      console.error("Product catalog fetch error:", catalogErr);
      toast({
        title: "Import stopped",
        description: "Could not load your product list, so rows could not be matched. Nothing was added — please try the import again.",
        variant: "destructive",
      });
      return;
    }
    catalog.forEach((p) => {
      const nameKey = productNameMatchKey(p.product_name);
      if (nameKey && !catalogNameByKey.has(nameKey)) catalogNameByKey.set(nameKey, p.product_name);
      const exactNameKey = p.product_name?.toString().trim().toLowerCase();
      if (exactNameKey && !catalogIdByNameKey.has(exactNameKey)) catalogIdByNameKey.set(exactNameKey, p.id);
      productMap.set(
        makePurchaseImportProductKey({ ...p, sale_price: p.default_sale_price, mrp: null }, parseLocalizedNumber),
        p.id,
      );
    });

    // Same product name typed with other case / spaces / - _ . / → the catalog's spelling,
    // so stock is not split across look-alike names. Only the name is snapped; brand,
    // category, style, colour and price tier still decide the product as before.
    for (const row of validRows) {
      const typed = cleanProductName(row.product_name?.toString());
      const nameKey = productNameMatchKey(typed);
      if (!nameKey) continue;
      if (!catalogNameByKey.has(nameKey)) catalogNameByKey.set(nameKey, typed);
      row.product_name = catalogNameByKey.get(nameKey);
    }

    reportImportProgress(0, validRows.length, "Preparing barcodes...", { skippedCount });

    // ── Phase 2: Barcodes — prefer Excel column; generate only when blank ──
    const barcodePool: string[] = new Array(validRows.length);
    const rowsNeedingGeneratedBarcode: number[] = [];
    for (let i = 0; i < validRows.length; i++) {
      const excelBarcode = normalizeImportBarcode(validRows[i].barcode);
      if (excelBarcode) {
        barcodePool[i] = excelBarcode;
      } else {
        rowsNeedingGeneratedBarcode.push(i);
      }
    }
    // All needed barcodes in one request (one per row, one after another, until the
    // generate_next_barcodes SQL is applied). A missing one falls back to a temporary IMP code.
    const needed = rowsNeedingGeneratedBarcode.length;
    const generatedCodes =
      needed > 0
        ? await generateNextBarcodes(currentOrganization.id, needed, (done) => {
            if (done % 100 === 0 || done === needed) {
              reportImportProgress(Math.min(done, validRows.length), validRows.length, `Generating barcodes (${done} / ${needed})...`, {
                skippedCount,
              });
            }
          }).catch((err) => {
            console.error("[PurchaseEntry] barcode series failed:", err);
            return [] as string[];
          })
        : [];
    rowsNeedingGeneratedBarcode.forEach((rowIndex, g) => {
      barcodePool[rowIndex] =
        generatedCodes[g] || `IMP${Date.now()}${rowIndex}${Math.random().toString(36).slice(2, 7)}`;
    });

    // Pre-fetch existing variants for Excel barcodes (reuse only at the same MRP/sale tier).
    const existingVariantByBarcodeTier = new Map<string, string>();
    const excelBarcodes = barcodePool.filter(Boolean);
    for (let b = 0; b < excelBarcodes.length; b += 500) {
      const chunk = [...new Set(excelBarcodes.slice(b, b + 500))];
      const { data: existingVariants } = await supabase
        .from('product_variants')
        .select('id, barcode, mrp, sale_price, products!inner(id)')
        .eq('organization_id', currentOrganization.id)
        .in('barcode', chunk)
        .is('deleted_at', null)
        .is('products.deleted_at', null);
      (existingVariants || []).forEach((v) => {
        if (!v.barcode) return;
        existingVariantByBarcodeTier.set(
          barcodeTierLookupKey(v.barcode, v.mrp, v.sale_price),
          v.id,
        );
      });
    }

    const generatedBarcodeRowIndexes = new Set(rowsNeedingGeneratedBarcode);

    // ── Phase 3: Batch-create missing products (200 per insert) ───────────
    // One product name is one product master (the shop-wide rule): a row whose name is already
    // in the catalog, or earlier in this file, uses that product even when its brand / category /
    // style / price differ, and fills the details the master is missing (see below). A bill
    // imported, deleted and imported again from a corrected file made a second master before.
    const newProductsToInsert: { key: string; insertData: Record<string, unknown> }[] = [];
    const seenNewProductKeys = new Set<string>();
    const firstNewKeyByName = new Map<string, string>();
    const sameNameNewKeys: Array<[key: string, firstKey: string]> = [];
    for (const row of validRows) {
      const key = makeProductKey(row);
      if (!productMap.has(key) && !seenNewProductKeys.has(key)) {
        seenNewProductKeys.add(key);
        const nameKey = importProductNameKey(row.product_name);
        const catalogId = nameKey ? catalogIdByNameKey.get(nameKey) : undefined;
        if (catalogId) {
          productMap.set(key, catalogId);
          continue;
        }
        const firstKey = nameKey ? firstNewKeyByName.get(nameKey) : undefined;
        if (firstKey) {
          sameNameNewKeys.push([key, firstKey]);
          continue;
        }
        if (nameKey) firstNewKeyByName.set(nameKey, key);
        newProductsToInsert.push({
          key,
          insertData: {
            organization_id: currentOrganization.id,
            product_name: row.product_name?.toString().trim(),
            category: row.category?.toString().trim() || null,
            brand: row.brand?.toString().trim() || null,
            style: row.style?.toString().trim() || null,
            color: row.color?.toString().trim() || null,
            hsn_code: row.hsn_code?.toString().trim() || null,
            gst_per: Math.round(resolvePurchaseImportGst(row.gst_per, purchaseDefaults?.default_tax_rate)),
            default_pur_price: parseLocalizedNumber(row.pur_price),
            default_sale_price: parseLocalizedNumber(row.sale_price),
            ...newProductExtrasFromImportRow(row),
            status: 'active',
            created_in_purchase: true,
            // Imports have no per-row IMEI control: reuse the last-remembered
            // default for the category instead of inheriting the DB default (true).
            requires_imei: getRequiresImeiFormDefault(row.category?.toString().trim() || ''),
          },
        });
      }
    }

    // Product create failed → reuse the active product with the same name. The
    // catalog key also carries brand/colour/style/price tier, so an item bought
    // before (e.g. now with an MRP column) misses the key and its insert hits the
    // one-name-per-shop rule; that must not fail every row of the bill.
    const findExistingProductIdByName = async (name: string): Promise<string | null> => {
      const nameKey = name.trim().toLowerCase();
      if (!nameKey) return null;
      const cached = catalogIdByNameKey.get(nameKey);
      if (cached) return cached;
      const { data } = await supabase
        .from('products')
        .select('id, product_name')
        .eq('organization_id', currentOrganization.id)
        .is('deleted_at', null)
        .ilike('product_name', name.trim().replace(/[\\%_]/g, (c) => `\\${c}`))
        .limit(5);
      const hit = (data || []).find((p) => p.product_name?.trim().toLowerCase() === nameKey);
      if (hit) catalogIdByNameKey.set(nameKey, hit.id);
      return hit?.id ?? null;
    };
    const productInsertErrorByKey = new Map<string, string>();

    const PRODUCT_BATCH_SIZE = 200;
    for (let i = 0; i < newProductsToInsert.length; i += PRODUCT_BATCH_SIZE) {
      reportImportProgress(
        Math.min(i + PRODUCT_BATCH_SIZE, newProductsToInsert.length),
        validRows.length,
        newProductsToInsert.length > 0
          ? `Creating products (${Math.min(i + PRODUCT_BATCH_SIZE, newProductsToInsert.length)} / ${newProductsToInsert.length})...`
          : "Preparing line items...",
        { skippedCount },
      );
      const batch = newProductsToInsert.slice(i, i + PRODUCT_BATCH_SIZE);
      const { data: createdProducts, error: productBatchErr } = await insertProductsPreferringPurchaseFlag(
        batch.map((p) => p.insertData as Record<string, unknown>),
        { select: "id" },
      );

      if (!productBatchErr && createdProducts) {
        createdProducts.forEach((product: { id: string }, idx: number) => {
          if (batch[idx]) productMap.set(batch[idx].key, product.id);
          const createdName = String(batch[idx]?.insertData.product_name ?? '').trim().toLowerCase();
          if (createdName && !catalogIdByNameKey.has(createdName)) catalogIdByNameKey.set(createdName, product.id);
        });
      } else {
        for (const entry of batch) {
          const { data: single, error: singleErr } = await insertProductsPreferringPurchaseFlag(
            [entry.insertData as Record<string, unknown>],
            { select: "id", single: true },
          );
          const entryName = String(entry.insertData.product_name ?? '');
          if (!singleErr && single) {
            productMap.set(entry.key, single.id);
            const createdName = entryName.trim().toLowerCase();
            if (createdName && !catalogIdByNameKey.has(createdName)) catalogIdByNameKey.set(createdName, single.id);
          } else if (productMap.has(entry.key)) {
            // already mapped from catalog page fetch
          } else {
            const existingId = await findExistingProductIdByName(entryName);
            if (existingId) {
              productMap.set(entry.key, existingId);
            } else {
              console.error('Product insert error:', singleErr);
              productInsertErrorByKey.set(
                entry.key,
                describeImportDbError(singleErr, {
                  what: 'product',
                  gstPer: Number(entry.insertData.gst_per) || 0,
                }),
              );
            }
          }
        }
      }
    }

    // Rows of a product created above under another key (same name) use that product.
    for (const [key, firstKey] of sameNameNewKeys) {
      const id = productMap.get(firstKey);
      if (id) productMap.set(key, id);
      else {
        const why = productInsertErrorByKey.get(firstKey);
        if (why) productInsertErrorByKey.set(key, why);
      }
    }

    // Fill the details a product master is missing (brand, category, style, HSN) from the file;
    // a detail the master already has is never changed. Best effort: a failed update leaves the
    // master as it was and the bill imports all the same.
    {
      const knownDetails = new Map<string, Record<string, unknown>>();
      catalog.forEach((p) => knownDetails.set(p.id, p as unknown as Record<string, unknown>));
      newProductsToInsert.forEach((p) => {
        const id = productMap.get(p.key);
        if (id && !knownDetails.has(id)) knownDetails.set(id, p.insertData);
      });
      const patchById = new Map<string, Record<string, string>>();
      for (const row of validRows) {
        const id = productMap.get(makeProductKey(row));
        const master = id ? knownDetails.get(id) : undefined;
        if (!id || !master) continue;
        const patch = blankProductDetailsFromRow({ ...master, ...patchById.get(id) }, row);
        if (Object.keys(patch).length > 0) patchById.set(id, { ...patchById.get(id), ...patch });
      }
      const patches = [...patchById.entries()];
      for (let i = 0; i < patches.length; i += 10) {
        await Promise.all(
          patches.slice(i, i + 10).map(async ([id, patch]) => {
            const { error } = await supabase
              .from('products')
              .update(patch)
              .eq('id', id)
              .eq('organization_id', currentOrganization.id);
            if (error) console.warn('[ExcelImport] product details not filled:', id, error);
          }),
        );
      }
    }

    // ── Phase 4: Variants — reuse by barcode or batch-insert new SKUs ─────
    type VariantRow = { rowIndex: number; variantData: Record<string, unknown>; row: Record<string, any> };
    const variantRowsToInsert: VariantRow[] = [];
    const insertedVariantMap = new Map<number, string>();

    const claimedGeneratedImport = new Set<string>();
    for (let i = 0; i < validRows.length; i++) {
      const row = validRows[i];
      const productKey = makeProductKey(row);
      const productId = productMap.get(productKey);
      if (!productId) {
        errorCount++;
        recordImportFailure(
          i,
          productInsertErrorByKey.get(productKey) ?? 'Product could not be created',
        );
        continue;
      }
      let barcode = barcodePool[i] || `IMP${Date.now()}${i}`;
      if (generatedBarcodeRowIndexes.has(i)) {
        barcode = await ensureFreshGeneratedBarcode(
          currentOrganization.id,
          barcode,
          claimedGeneratedImport,
        );
        barcodePool[i] = barcode;
      }
      const rowMrp = parseLocalizedNumber(row.mrp);
      const rowSale = parseLocalizedNumber(row.sale_price);
      const existingSku = existingVariantByBarcodeTier.get(
        barcodeTierLookupKey(barcode, rowMrp, rowSale),
      );
      if (existingSku) {
        insertedVariantMap.set(i, existingSku);
        successCount++;
        continue;
      }
      const variantData: Record<string, unknown> = {
        organization_id: currentOrganization.id,
        product_id: productId,
        size: row.size?.toString().trim() || '',
        color: row.color?.toString().trim() || null,
        barcode,
        pur_price: parseLocalizedNumber(row.pur_price),
        sale_price: rowSale,
        stock_qty: 0,
        active: true,
      };
      if (rowMrp > 0) variantData.mrp = rowMrp;
      // A brand code from the file (CAMPUS EAN 8905701…) is stored as universal; left blank, the
      // database marked it 'generated' and the size grid gave those sizes a new shop barcode.
      if (!generatedBarcodeRowIndexes.has(i) && isUniversalBrandBarcode(barcode)) {
        variantData.barcode_source = 'external';
      }
      variantRowsToInsert.push({
        rowIndex: i,
        variantData,
        row,
      });
    }

    const VARIANT_BATCH_SIZE = 200;

    const buildLineItemsFromMap = (): LineItem[] => {
      const items: LineItem[] = [];
      for (let ri = 0; ri < validRows.length; ri++) {
        const skuId = insertedVariantMap.get(ri);
        if (!skuId) continue;
        const row = validRows[ri];
        const productId = productMap.get(makeProductKey(row));
        if (!productId) continue;
        items.push(
          buildImportLineItem(row, ri, productId, skuId, barcodePool[ri] || ''),
        );
      }
      return items;
    };

    /** Why a variant row could not be created, by validRows index. */
    const variantErrorByRow = new Map<number, string>();
    const resolveVariantId = async (
      variantData: Record<string, unknown>,
      rowIndex: number,
    ): Promise<string | null> => {
      const { data: single, error: singleErr } = await supabase
        .from('product_variants')
        .insert(variantData as any)
        .select('id')
        .single();
      if (!singleErr && single) return (single as { id: string }).id;

      const barcode = variantData.barcode?.toString();
      if (barcode) {
        const tierKey = barcodeTierLookupKey(
          barcode,
          Number(variantData.mrp) || 0,
          Number(variantData.sale_price) || 0,
        );
        const { data: existingRows } = await supabase
          .from('product_variants')
          .select('id, mrp, sale_price, product_id, size, color')
          .eq('organization_id', currentOrganization.id)
          .eq('barcode', barcode)
          .is('deleted_at', null);
        const matched = (existingRows || []).find(
          (row) =>
            barcodeTierLookupKey(barcode, row.mrp, row.sale_price) === tierKey,
        );
        if (matched) return matched.id;
        // Same barcode + size + colour already on this product at another price:
        // it is the same SKU, so the purchase line uses it (the bill keeps the Excel prices).
        const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();
        const sameSku = (existingRows || []).find(
          (row) =>
            row.product_id === variantData.product_id &&
            norm(row.size) === norm(variantData.size) &&
            norm(row.color) === norm(variantData.color),
        );
        if (sameSku) return sameSku.id;
      }
      console.error('Variant insert error:', singleErr);
      variantErrorByRow.set(rowIndex, describeImportDbError(singleErr, { what: 'item' }));
      return null;
    };
    const recordVariantFailure = (rowIndex: number) => {
      recordImportFailure(rowIndex, variantErrorByRow.get(rowIndex) ?? 'Item could not be created');
    };

    const totalBatches = Math.ceil(variantRowsToInsert.length / VARIANT_BATCH_SIZE);
    for (let i = 0; i < variantRowsToInsert.length; i += VARIANT_BATCH_SIZE) {
      const batchIndex = Math.floor(i / VARIANT_BATCH_SIZE) + 1;
      const batchSlice = variantRowsToInsert.slice(i, i + VARIANT_BATCH_SIZE);

      // Per-batch try/catch so a single batch error (timeout, network blip, RLS hiccup)
      // can never short-circuit the remaining batches and silently truncate the import.
      try {
        const { data: inserted, error: batchErr } = await supabase
          .from('product_variants')
          .insert(batchSlice.map((v) => v.variantData) as any)
          .select('id, barcode, mrp, sale_price');

        if (!batchErr && inserted && inserted.length === batchSlice.length) {
          // CRITICAL: map by barcode, NOT by array index. Postgres RETURNING does not
          // guarantee row order matches insert order, and an index-based map silently
          // assigns Excel rows to the wrong variant ids (causing barcode↔product drift).
          const insertedByBarcodeTier = new Map<string, string>();
          (inserted as Array<{ id: string; barcode: string | null; mrp?: number | null; sale_price?: number | null }>).forEach((v) => {
            if (!v.barcode) return;
            insertedByBarcodeTier.set(
              barcodeTierLookupKey(v.barcode, v.mrp, v.sale_price),
              v.id,
            );
          });
          let mappedInBatch = 0;
          for (const item of batchSlice) {
            const bc = item.variantData.barcode?.toString() || '';
            const id = insertedByBarcodeTier.get(
              barcodeTierLookupKey(
                bc,
                Number(item.variantData.mrp) || 0,
                Number(item.variantData.sale_price) || 0,
              ),
            );
            if (id) {
              insertedVariantMap.set(item.rowIndex, id);
              mappedInBatch++;
            }
          }
          successCount += mappedInBatch;
          // Any row not matched by barcode falls through to per-row resolve below.
          if (mappedInBatch < batchSlice.length) {
            for (const item of batchSlice) {
              if (insertedVariantMap.has(item.rowIndex)) continue;
              const skuId = await resolveVariantId(item.variantData, item.rowIndex);
              if (skuId) {
                insertedVariantMap.set(item.rowIndex, skuId);
                successCount++;
              } else {
                errorCount++;
                recordVariantFailure(item.rowIndex);
              }
            }
          }
        } else {
          // Either an error, or a partial response — fall back to per-row resolution for the entire batch
          // to make sure every row is accounted for (mapped to an existing variant or recorded as failed).
          if (batchErr) {
            console.warn(`[ExcelImport] Batch ${batchIndex}/${totalBatches} insert failed, falling back to per-row:`, batchErr);
          }
          for (const item of batchSlice) {
            if (insertedVariantMap.has(item.rowIndex)) continue;
            try {
              const skuId = await resolveVariantId(item.variantData, item.rowIndex);
              if (skuId) {
                insertedVariantMap.set(item.rowIndex, skuId);
                successCount++;
              } else {
                errorCount++;
                recordVariantFailure(item.rowIndex);
              }
            } catch (rowErr) {
              console.error(`[ExcelImport] Row ${item.rowIndex + 2} resolve failed:`, rowErr);
              errorCount++;
              recordImportFailure(item.rowIndex, describeImportDbError(rowErr, { what: 'item' }));
            }
          }
        }
      } catch (batchThrown) {
        // Network error / unhandled rejection from the supabase call itself.
        console.error(`[ExcelImport] Batch ${batchIndex}/${totalBatches} threw — attempting per-row recovery:`, batchThrown);
        for (const item of batchSlice) {
          if (insertedVariantMap.has(item.rowIndex)) continue;
          try {
            const skuId = await resolveVariantId(item.variantData, item.rowIndex);
            if (skuId) {
              insertedVariantMap.set(item.rowIndex, skuId);
              successCount++;
            } else {
              errorCount++;
              recordVariantFailure(item.rowIndex);
            }
          } catch (rowErr) {
            console.error(`[ExcelImport] Row ${item.rowIndex + 2} resolve failed:`, rowErr);
            errorCount++;
            recordImportFailure(item.rowIndex, describeImportDbError(rowErr, { what: 'item' }));
          }
        }
      }

      console.info(
        `[ExcelImport] Batch ${batchIndex}/${totalBatches} done — inserted ${insertedVariantMap.size}/${variantRowsToInsert.length}, errors ${errorCount}`,
      );

      // Checkpoint draft every batch so tab switch does not lose progress.
      // Wrapped in try/catch — a checkpoint failure (sessionStorage quota, draft upsert error)
      // must never abort the remaining import batches.
      try {
        const checkpointItems = buildLineItemsFromMap();
        skipSnapshotEffectRef.current = true;
        importJustAppliedRef.current = true;
        workRestoredRef.current = true;
        await persistEntrySnapshotNow({ lineItems: [...baseLineItems, ...checkpointItems] });
      } catch (snapshotErr) {
        console.warn(`[ExcelImport] Checkpoint after batch ${batchIndex} failed (continuing import):`, snapshotErr);
      }

      reportImportProgress(
        insertedVariantMap.size,
        validRows.length,
        `Loading items into bill (${insertedVariantMap.size.toLocaleString("en-IN")} / ${validRows.length.toLocaleString("en-IN")})...`,
        { successCount: insertedVariantMap.size, errorCount, skippedCount },
      );
    }

    if (importFailures.length > 0) {
      console.warn(`[ExcelImport] ${importFailures.length} rows failed to import:`, importFailures);
    }

    const newLineItems = buildLineItemsFromMap();
    successCount = insertedVariantMap.size;

    const mergedLineItems = [...baseLineItems, ...newLineItems];
    const isPartial = successCount < validRows.length;
    // Keep save-block active when import did not finish all rows.
    if (!isPartial) {
      pendingImportRef.current = null;
    }
    importJustAppliedRef.current = true;
    skipSnapshotEffectRef.current = true;
    workRestoredRef.current = true;
    reportImportProgress(
      validRows.length,
      validRows.length,
      "Finishing import...",
      { successCount, errorCount, skippedCount },
    );
    setVisibleItemCount(Math.min(mergedLineItems.length, 200));
    setLineItems(mergedLineItems);
    await persistEntrySnapshotNow({ lineItems: mergedLineItems });

    const importedLinesTotal = newLineItems.reduce(
      (sum, item) => sum + roundMoney(item.line_total),
      0
    );
    const importPreviewTotals = computePurchaseBillTotals(
      newLineItems,
      discountAmount,
      Math.max(otherCharges, freightChargesFromExcel),
      isDcPurchase,
      purchaseDiscountAfterGst,
    );

    let description = `Added ${successCount} items · Lines ₹${importedLinesTotal.toLocaleString("en-IN")}`;
    if (!isDcPurchase && importPreviewTotals.gstAmount > 0) {
      description += ` · GST ₹${importPreviewTotals.gstAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    description += ` · Net ₹${importPreviewTotals.netAmount.toLocaleString("en-IN")}`;
    if (freightChargesFromExcel > 0) {
      description += ` · Charges ₹${freightChargesFromExcel.toLocaleString("en-IN")}`;
    }
    if (skippedCount > 0) description += ` · ${skippedCount} rows skipped`;
    if (errorCount > 0) description += ` · ${errorCount} errors`;

    toast({
      title: isPartial ? "Import Partially Completed" : "Import Completed",
      description: isPartial
        ? `${description} · Imported ${successCount} of ${validRows.length} rows.${
            importFailures.length > 0
              ? `\n\nNot added:\n${formatImportFailureSummary(importFailures)}`
              : ''
          }`
        : description,
      variant: isPartial ? "destructive" : undefined,
    });
    } finally {
      entryPersistenceBlockedRef.current = false;
      setExcelImportLoading(null);
    }
  };

  const isMobile = useIsMobile();

  const handlePurchaseMrpTierSelection = useCallback(
    async (choiceId: string) => {
      const pick = mrpTierPicker?.choices.find((c) => c.id === choiceId);
      setMrpTierPicker(null);
      if (!pick) {
        focusSearchBar();
        return;
      }
      await addOrIncrementScannedVariant(pick);
      focusSearchBar();
    },
    [mrpTierPicker, addOrIncrementScannedVariant, focusSearchBar],
  );

  /** Picker → "New price": same barcode, same item, new sale price / MRP (price-tier fork). */
  const handlePurchaseMrpTierNewPrice = useCallback(
    async (baseChoiceId: string, salePrice: number, mrp: number | null) => {
      const base = mrpTierPicker?.choices.find((c) => c.id === baseChoiceId);
      const barcode = mrpTierPicker?.barcode ?? "";
      setMrpTierPicker(null);
      if (!base || !barcode) {
        focusSearchBar();
        return;
      }
      await handleUseExistingProductFromDialog({
        barcode,
        pur_price: Number(base.pur_price) || 0,
        sale_price: salePrice,
        ...(mrp != null && mrp > 0 ? { mrp } : {}),
        brand: base.brand,
        style: base.style,
      });
    },
    [mrpTierPicker, handleUseExistingProductFromDialog, focusSearchBar],
  );

  const purchaseMrpTierDialog = mrpTierPicker ? (
    <LazyOpen open>
      <MrpTierSelectionDialog
      open={mrpTierPicker != null}
      enableMrp={showMrp}
      onOpenChange={(open) => {
        if (!open) {
          setMrpTierPicker(null);
          focusSearchBar();
        }
      }}
      barcode={mrpTierPicker?.barcode ?? ""}
      choices={(mrpTierPicker?.choices ?? []).map((v) => ({
        id: v.id,
        productName: v.product_name,
        brand: v.brand,
        style: v.style,
        size: v.size,
        color: v.color,
        mrp: v.mrp ?? 0,
        salePrice: v.sale_price,
        stockQty: mrpTierPicker?.stockById?.[v.id] ?? 0,
      }))}
      onSelect={(choiceId) => {
        void handlePurchaseMrpTierSelection(choiceId);
      }}
      onAddNewPrice={(baseChoiceId, salePrice, mrp) => {
        void handlePurchaseMrpTierNewPrice(baseChoiceId, salePrice, mrp);
      }}
    />
    </LazyOpen>
  ) : null;

  // Same supplier / date / qty-or-amount as a bill saved earlier: open it, or save anyway.
  // handleSave raises this on BOTH layouts; it used to be mounted on the phone layout only, so a
  // desktop save was blocked with "See warning dialog…" and no dialog to act on (Nov 2026).
  const duplicatePurchaseBillDialog = (
    <DuplicatePurchaseBillDialog
      open={!!duplicateWarning}
      existingBill={duplicateWarning?.bill ?? null}
      matchReason={duplicateWarning?.reason ?? ""}
      canOverride={hasSpecialPermission('cancel_invoice')}
      onClose={() => setDuplicateWarning(null)}
      onOpenExisting={(billId) => { setDuplicateWarning(null); navigate("/purchase-entry", { state: { editBillId: billId } }); }}
      onSaveAnyway={async () => {
        overrideDuplicateRef.current = true;
        setDuplicateWarning(null);
        await handleSave();
      }}
    />
  );

  // Dialogs both layouts mount (built once; Plan Phase 4, S4).
  const photoImportDialog = photoImportOn && currentOrganization && (
    <LazyOpen open={showPhotoImport}>
      <PhotoPurchaseImportDialog
        open={showPhotoImport}
        onClose={() => setShowPhotoImport(false)}
        organizationId={currentOrganization.id}
        onImport={handlePhotoImport}
      />
    </LazyOpen>
  );
  const excelImportDialog = (title: string) => (
    <LazyOpen open={showExcelImport}>
      <ExcelImportDialog
        open={showExcelImport}
        onClose={() => setShowExcelImport(false)}
        targetFields={purchaseBillFields}
        onImport={handleExcelImport}
        title={title}
        sampleData={purchaseBillSampleData}
        sampleFileName="Purchase_Bill_Sample.xlsx"
      />
    </LazyOpen>
  );
  const productEntryDialog = (
    <ProductEntryDialogGate
      open={showProductDialog}
      onOpenChange={closeProductDialog}
      onProductCreated={handleProductCreated}
      hideOpeningQty
      isDcPurchase={isDcPurchase}
      isAutoBarcode={isAutoBarcode}
      noBarcode={noBarcodeMode}
      mobileERPMode={mobileERPSettings || undefined}
      initialBarcode={productDialogInitialBarcode}
      onUseExistingProduct={handleUseExistingProductFromDialog}
      onUseExistingProductSizes={handleUseExistingProductSizesFromDialog}
      createdInPurchase
    />
  );
  /** Desktop also says "Supplier Selected"; the phone layout never did. */
  const addSupplierDialog = (announceSelection: boolean) => (
    <LazyOpen open={showAddSupplierDialog}>
      <AddSupplierDialog
        open={showAddSupplierDialog}
        onClose={() => setShowAddSupplierDialog(false)}
        onSupplierCreated={(supplier) => {
          refetchSuppliers();
          setBillData((prev) => ({
            ...prev,
            supplier_id: supplier.id,
            supplier_name: supplier.supplier_name,
          }));
          if (announceSelection) {
            toast({
              title: "Supplier Selected",
              description: `${supplier.supplier_name} has been selected`,
            });
          }
          setTimeout(() => {
            const invInput = document.querySelector<HTMLInputElement>('[data-field="supplier-invoice-no"]');
            invInput?.focus();
            invInput?.select();
          }, 200);
        }}
      />
    </LazyOpen>
  );
  // Size Grid Dialog with Color Selection. No defaultPur/Sale/Mrp: the first size's MRP used to
  // go to every new size and colour (KS Footwear); the grid now takes each colour's own prices.
  // MRP box follows the org's MRP setting, not the bill's MRP column, so a hidden column never
  // hides a new colour's MRP.
  const sizeGridDialog = wholesaleOpts.matrixQtyWindow ? (
    <LazyOpen open={showSizeGrid}>
      <PurchaseColourSizeMatrixDialog
        open={showSizeGrid}
        onClose={() => { setShowSizeGrid(false); setSizeGridLoading(false); }}
        product={selectedProduct}
        variants={sizeGridVariants as any}
        onConfirm={(items) => handleSizeGridConfirm(items as any)}
        stockByKey={sizeGridStock}
        sizeGroupNames={sizeGridGroupNames}
        groupName={sizeGridGroupName}
        allowAddColor={isColorFieldEnabled}
        showMrp={purchaseShowMrp}
        isLoading={sizeGridLoading}
      />
    </LazyOpen>
  ) : (
    <LazyOpen open={showSizeGrid}>
      <SizeGridDialog
        open={showSizeGrid}
        onClose={() => { setShowSizeGrid(false); setSizeGridLoading(false); }}
        product={selectedProduct}
        variants={sizeGridVariants}
        onConfirm={handleSizeGridConfirm}
        showStock={false}
        validateStock={false}
        title={sizeGridGroupName ? `Enter Size-wise Qty · Size group: ${sizeGridGroupName}` : "Enter Size-wise Qty"}
        allowCustomSizes={true}
        newSizePriceFields
        allowAddColor={isColorFieldEnabled}
        allowMultiColor={true}
        showMrp={sizeGridReviewMode || purchaseShowMrp}
        showSizePrices={sizeGridReviewMode}
        reviewMode={sizeGridReviewMode}
        isLoading={sizeGridLoading}
        showPurPrice={sizeGridReviewMode}
        sizeGroupNames={sizeGridGroupNames}
      />
    </LazyOpen>
  );
  const newSizeBarcodeScanDialog = newSizeScan ? (
    <NewSizeBarcodeScanDialog
      open
      rows={newSizeScan.rows}
      checkCodes={checkNewSizeBarcodesInShop}
      onDone={(codes) => finishNewSizeScan(codes)}
      onSkip={() => finishNewSizeScan(null)}
    />
  ) : null;
  const repurchaseDialog = (
    <LazyOpen open={showRepurchaseDialog}>
      <RepurchaseDialog
        open={showRepurchaseDialog}
        onClose={() => {
          setShowRepurchaseDialog(false);
          setRepurchaseProduct(null);
          setRepurchaseRows([]);
        }}
        product={repurchaseProduct}
        initialRows={repurchaseRows}
        onConfirm={handleRepurchaseConfirm}
        confirming={repurchaseConfirming}
      />
    </LazyOpen>
  );
  // Mobile-ERP IMEI multi-scan (desktop mounts it too).
  const imeiScanDialog = isMobileERPMode && (
    <IMEIScanDialog
      open={showIMEIScanDialog}
      onClose={() => {
        setImeiScanQueue([]);
        setShowIMEIScanDialog(false);
        setImeiScanItem(null);
      }}
      quantity={imeiScanItem?.qty || 2}
      productName={imeiScanItem?.item ? formatProductDescription(imeiScanItem.item) : ""}
      onConfirm={handleIMEIScanConfirm}
      minLength={mobileERPSettings?.imei_min_length}
      maxLength={mobileERPSettings?.imei_max_length}
      productId={imeiScanItem?.item.product_id ?? null}
      canFix={canFixImeiFlag}
      onMarkNotSerialized={handleMarkNotSerialized}
      isMarkingNotSerialized={isMarkingNotSerialized}
      onUseAsNormalBarcode={handleUseUniversalBarcode}
      isUsingNormalBarcode={isUsingNormalBarcode}
    />
  );

  if (isMobile) {
    const filledItems = lineItems.filter(i => i.product_id);
    const totalQty = filledItems.reduce((s, i) => s + (i.qty || 0), 0);
    return (
      <div className="flex flex-col min-h-screen bg-muted/30">
        {excelImportLoading && <ExcelImportLoadingOverlay progress={excelImportLoading} />}
        <MobilePageHeader
          title={isEditMode ? "Edit Purchase" : "Purchase Entry"}
          subtitle={[softwareBillNo || "NEW", shopDisplayName(currentOrganization)].filter(Boolean).join(" · ")}
          backTo="/purchase-bills"
        />

        <div className="flex-1 overflow-y-auto pb-40 space-y-3 px-4 pt-3">
          {/* Supplier section (PurchaseMobileSupplierCard) */}
          <PurchaseMobileSupplierCard
            supplierId={billData.supplier_id}
            suppliers={suppliers}
            onSupplierListOpen={openSupplierList}
            onSupplierChange={handleSupplierPicked}
            billDate={format(billDate, "yyyy-MM-dd")}
            onBillDateChange={(value) => setBillDate(new Date(value))}
            serial={billData.supplier_invoice_no}
            onSerialChange={handleSupplierInvoiceNoChange}
            nextSerial={nextSupplierInvNo}
            supplierPaperInvoiceNo={supplierPaperInvoiceNo}
          />
          <SupplierBrandDiscountChips discounts={supplierBrandDiscounts} className="px-1 pt-0" />

          {/* Product search */}
          <div className="bg-background rounded-2xl p-3.5 border border-border/40 shadow-sm space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Add Products</p>
              <Button
                type="button"
                size="sm"
                variant={repurchaseMode ? "default" : "outline"}
                className="h-8 text-xs shrink-0"
                disabled={isBillLocked}
                onClick={() => setRepurchaseMode((prev) => !prev)}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1" />
                Re-purchase
              </Button>
            </div>
            {repurchaseMode && (
              <p className="text-[11px] text-primary font-medium">
                Re-purchase mode — search and select an existing product to enter qty and new prices only.
              </p>
            )}
            <div ref={searchDropdownRef} className="space-y-2">
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={searchInputRef}
                  placeholder="Scan barcode or search…"
                  value={searchQuery}
                  onChange={handlePurchaseSearchChange}
                  onPaste={handlePurchaseSearchPaste}
                  onFocus={() => {
                    if (searchQuery.length >= 1 && searchResults.length > 0) {
                      setShowSearch(true);
                    }
                  }}
                  onBlur={() => {
                    window.setTimeout(() => setShowSearch(false), 250);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setShowSearch(false);
                      searchInputRef.current?.blur();
                      return;
                    }
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (
                        groupBarcodeOffer &&
                        groupBarcodeOffer.barcode === normalizeProductSearchTerm(searchQuery)
                      ) {
                        void resolvePurchaseBarcodeScan(groupBarcodeOffer.barcode);
                        return;
                      }
                      const typedCode = normalizeProductSearchTerm(searchQuery);
                      // 5+ digit codes (12345) go to the exact barcode lookup below: the list on screen may
                      // still be the old search (12340), and picking from it added a wrong extra line.
                      if (
                        isShortNumericProductCode(typedCode) &&
                        !looksLikePurchaseBarcodeScan(typedCode) &&
                        !searchResults.some((r) => String(r.barcode || "") === typedCode)
                      ) {
                        void enterShortProductCode(
                          typedCode,
                          searchResults[selectedSearchIndex] ?? searchResults[0],
                        );
                        return;
                      }
                      if (looksLikePurchaseBarcodeScan(searchQuery)) {
                        // Typing paused and the lookup is already adding this barcode: a second add
                        // here made qty 2 / an extra line.
                        if (barcodeTimerResolvingRef.current === typedCode) return;
                        if (barcodeScanResolveTimerRef.current) {
                          clearTimeout(barcodeScanResolveTimerRef.current);
                          barcodeScanResolveTimerRef.current = null;
                        }
                        void resolvePurchaseBarcodeScan(searchQuery, {
                          autoOpenIfMissing: shouldAutoOpenAddOnMiss(searchQuery),
                        });
                        return;
                      }
                      if (searchResults.length === 0) return;
                      handleProductSelect(searchResults[selectedSearchIndex] ?? searchResults[0]);
                    }
                  }}
                  className="pl-10 h-11 text-base rounded-xl"
                  autoComplete="off"
                  autoCapitalize="off"
                />
              </div>
              <CameraScanButton
                onBarcodeScanned={(barcode) => {
                  resetSearchInputScanTiming();
                  setSearchQuery(barcode);
                  void resolvePurchaseBarcodeScan(barcode, { autoOpenIfMissing: true });
                }}
                className="h-11 w-11 rounded-xl shrink-0"
              />
            </div>
            {/* Mobile Search Results Dropdown (PurchaseMobileSearchResults) */}
            {showSearch && searchResults.length > 0 && (
              <PurchaseMobileSearchResults results={searchResults} onSelect={handleProductSelect} />
            )}
            {!showSearch &&
              searchResults.length === 0 &&
              searchQuery.length >= 2 &&
              !groupBarcodeOffer && (
              <p className="text-xs text-muted-foreground text-center py-2">No products found</p>
            )}
            {groupBarcodeOffer &&
                groupBarcodeOffer.barcode === normalizeProductSearchTerm(searchQuery) && (
                <PurchaseGroupBarcodeOffer
                  offer={groupBarcodeOffer}
                  loading={groupBarcodeLoading}
                  onLoad={() => void resolvePurchaseBarcodeScan(groupBarcodeOffer.barcode)}
                />
              )}
            </div>
          </div>

          {/* Items list (PurchaseMobileItemsCard) */}
          <PurchaseMobileItemsCard
            lines={filledItems.map((item) => ({
              tempId: item.temp_id,
              title: item.product_name || item.barcode,
              subtitle: `${isMobileERPMode ? formatMobileErpSizeCell(item.size) : item.size} ${item.color ?? ""}`,
              qty: item.qty,
              uomLabel: item.uom && item.uom !== "NOS" && item.uom !== "PCS" ? getUOMLabel(item.uom) : null,
              purPrice: item.pur_price,
              amount: (item.pur_price || 0) * getMtrMultiplier(item),
            }))}
            totalQty={totalQty}
            onQtyStep={(tempId, direction) => {
              const realIdx = lineItems.findIndex((l) => l.temp_id === tempId);
              if (realIdx < 0) return;
              const u = [...lineItems];
              if (direction < 0) {
                const min = minQtyForUom(u[realIdx].uom);
                if (u[realIdx].qty > min) {
                  u[realIdx] = { ...u[realIdx], qty: adjustQtyByStep(u[realIdx].qty, -1, u[realIdx].uom) };
                  setLineItems(u);
                }
              } else {
                u[realIdx] = { ...u[realIdx], qty: adjustQtyByStep(u[realIdx].qty, 1, u[realIdx].uom) };
                setLineItems(u);
              }
            }}
            onPriceChange={(tempId, val) => updateLineItem(tempId, "pur_price", val)}
            onRemove={(tempId) => void removeLineItem(tempId)}
          />

          {/* Totals */}
          {filledItems.length > 0 && (
            <PurchaseMobileTotalsCard totalQty={totalQty} netAmount={totals.netAmount} />
          )}
        </div>

        {/* Fixed save bar — hidden while Edit Product panel is open */}
        {!showEditPanel && (
          <PurchaseMobileSaveBar
            onSave={handleSave}
            loading={loading}
            excelImport={excelImportLoading}
            saveProgress={saveProgress}
            lineCount={lineItems.length}
            filledCount={filledItems.length}
            netAmount={totals.netAmount}
          />
        )}

        {/* All existing dialogs */}
        <Dialog open={showPrintDialog} onOpenChange={setShowPrintDialog}>
          <DialogContent className="max-h-[85vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Bill Saved</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <Button variant="outline" onClick={() => { void handlePrintBarcodes(); }} className="w-full gap-2"><Printer className="h-4 w-4" /> Print Barcodes</Button>
              <Button variant="secondary" onClick={() => { setShowPrintDialog(false); if (savedBillId) navigate("/purchase-entry", { state: { editBillId: savedBillId } }); }} className="w-full gap-2"><Plus className="h-4 w-4" /> Continue Adding</Button>
              <Button variant="outline" onClick={() => setShowPrintDialog(false)} className="w-full">Skip</Button>
            </div>
          </DialogContent>
        </Dialog>
        {photoImportDialog}
        {excelImportDialog("Import Purchase Bill")}
        {productEntryDialog}
        {purchaseMrpTierDialog}
        {addSupplierDialog(false)}
        {duplicatePurchaseBillDialog}
        {sizeGridDialog}
        {newSizeBarcodeScanDialog}
        {repurchaseDialog}
        {imeiScanDialog}
      </div>
    );
  }

  return (
    <div className={cn(entryPageShellClass, "bg-slate-50 purchase-entry-page purchase-bill-readable bill-text-premium")} data-entry-form>
      {excelImportLoading && <ExcelImportLoadingOverlay progress={excelImportLoading} />}
      {/* Draft loading overlay for large bills */}
      {draftLoading && <PurchaseDraftLoadingOverlay loaded={draftLoadProgress.loaded} total={draftLoadProgress.total} />}
      <BillQuickTabs />
      <PurchaseEntryHeader
        sectionX={entryPageSectionX}
        isEditMode={isEditMode}
        softwareBillNo={softwareBillNo}
        navIndex={navBillIndex}
        billCount={allBillIds ? allBillIds.length : null}
        isLoadingNavBill={isLoadingNavBill}
        onBack={() => navigate('/purchase-bills')}
        onClose={closePurchaseWindow}
        onNew={requestNewBill}
        onLast={handleLastBill}
        onPrevious={handlePreviousBill}
        onNext={handleNextBill}
        lastBill={!isEditMode && lastPurchaseBill && lineItems.length > 0 ? lastPurchaseBill : null}
        showRestoring={isRestoringDraft && lineItems.length === 0}
        shopName={shopDisplayName(currentOrganization)}
        shopFullName={currentOrganization?.name ?? undefined}
      />

      <main className={cn(entryPageMainClass, "purchase-entry-main")}>

        <section className={cn("purchase-bill-details-section bg-white border-b border-slate-100 py-2 shrink-0 shadow-sm", entryPageSectionX)}>
            <PurchaseBillDetailsFields
              softwareBillNo={isEditMode ? softwareBillNo : previewNextPurchaseBillNo(lastPurchaseBill?.software_bill_no, billDate)}
              supplierId={billData.supplier_id}
              suppliers={suppliers}
              onSupplierListOpen={openSupplierList}
              onSupplierChange={handleSupplierPicked}
              onAddSupplier={openAddSupplierDialog}
              supplierInvoiceNo={billData.supplier_invoice_no}
              onSupplierInvoiceNoChange={handleSupplierInvoiceNoChange}
              nextSerial={nextSupplierInvNo}
              billDate={billDate}
              onBillDateChange={setBillDate}
              billEntryAt={billEntryAt}
              isDcPurchase={isDcPurchase}
              dcLocked={isDcUser}
              onDcPurchaseChange={setIsDcPurchase}
              godownField={purchaseGodownField}
            />
            <SupplierBrandDiscountChips discounts={supplierBrandDiscounts} />

            {!isEditMode && (
              <PurchaseSerialHint
                supplierPaperInvoiceNo={supplierPaperInvoiceNo}
                nextSerial={nextSupplierInvNo}
                autoSerialSource={autoSerialSourceBill}
                lastBillSupplierInvoiceNo={lastPurchaseBill?.supplier_invoice_no}
              />
            )}

            {/* DC Warning */}
            {isDcPurchase && <PurchaseDcWarning />}

          </section>

        {/* Locked Banner */}
        {isBillLocked && <PurchaseLockedBanner onUnlock={() => setShowUnlockConfirm(true)} />}

        <section className={cn("purchase-bill-toolbar bg-slate-50 border-b border-slate-200 py-1.5 shrink-0", entryPageSectionX)}>
          {/* One row on PC: search box shrinks, labels shorten on narrower screens. */}
          <div className="flex items-center gap-2 2xl:gap-3 flex-wrap lg:flex-nowrap">
            {sheetSettingOn && (
              <div
                role="radiogroup"
                aria-label="Entry screen"
                className="flex shrink-0 items-center rounded-lg bg-slate-200/70 p-0.5"
                data-testid="purchase-sheet-switch"
              >
                {([
                  { on: true, label: "Sheet" },
                  { on: false, label: "Normal" },
                ] as const).map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    role="radio"
                    aria-checked={sheetView === o.on}
                    onClick={() => setSheetView(o.on)}
                    className={cn(
                      "h-8 rounded-md px-3 text-sm font-medium transition",
                      sheetView === o.on ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
            {sheetActive ? (
              // The item sheet puts its title and Columns button here (PurchaseExcelSheet toolbarTarget).
              <div ref={setSheetToolbarEl} className="flex min-w-0 flex-1 items-center" data-testid="purchase-sheet-toolbar-slot" />
            ) : (
            <>
            {wholesaleOpts.sizeWiseView && (
              <div className="flex shrink-0 items-center rounded-lg bg-slate-100 p-0.5" data-testid="purchase-line-view-switch">
                {([
                  { v: "barcode", label: "Barcode wise" },
                  { v: "size", label: "Size wise" },
                ] as const).map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    onClick={() => chooseLineView(o.v)}
                    className={cn(
                      "h-9 rounded-md px-3 text-sm font-semibold transition",
                      lineViewPref === o.v ? "bg-slate-900 text-white shadow-sm" : "text-slate-500 hover:text-slate-800",
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 shrink-0">
              <span className={cn("text-sm whitespace-nowrap", entryMode === "grid" ? "font-semibold text-foreground" : "text-muted-foreground")}>
                <span className="hidden 2xl:inline">Size </span>Grid
              </span>
              <Switch
                id="entry-mode"
                checked={entryMode === "inline"}
                onCheckedChange={(checked) => setEntryMode(checked ? "inline" : "grid")}
              />
              <span className={cn("text-sm whitespace-nowrap", entryMode === "inline" ? "font-semibold text-foreground" : "text-muted-foreground")}>
                Inline<span className="hidden 2xl:inline"> Rows</span>
              </span>
            </div>

              <div ref={searchDropdownRef} className="relative flex-1 min-w-[160px] xl:min-w-[220px]">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                  <Input
                    ref={searchInputRef}
                    value={searchQuery}
                    onChange={handlePurchaseSearchChange}
                    onPaste={handlePurchaseSearchPaste}
                    disabled={isBillLocked}
                    className="pl-10 h-10 text-sm bg-card border-border uppercase"
                    onFocus={() => {
                      if (searchQuery.length >= 1 && searchResults.length > 0) {
                        setShowSearch(true);
                      }
                    }}
                    onBlur={() => {
                      window.setTimeout(() => setShowSearch(false), 250);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setShowSearch(false);
                        searchInputRef.current?.blur();
                        return;
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (
                          groupBarcodeOffer &&
                          groupBarcodeOffer.barcode === normalizeProductSearchTerm(searchQuery)
                        ) {
                          void resolvePurchaseBarcodeScan(groupBarcodeOffer.barcode);
                          return;
                        }
                        const typedCode = normalizeProductSearchTerm(searchQuery);
                        // 5+ digit codes (12345) go to the exact barcode lookup below: the list on screen may
                        // still be the old search (12340), and picking from it added a wrong extra line.
                        if (
                          isShortNumericProductCode(typedCode) &&
                          !looksLikePurchaseBarcodeScan(typedCode) &&
                          !searchResults.some((r) => String(r.barcode || "") === typedCode)
                        ) {
                          void enterShortProductCode(
                            typedCode,
                            searchResults[selectedSearchIndex] ?? searchResults[0],
                          );
                          return;
                        }
                        if (looksLikePurchaseBarcodeScan(searchQuery)) {
                          // Typing paused and the lookup is already adding this barcode: a second add
                          // here made qty 2 / an extra line.
                          if (barcodeTimerResolvingRef.current === typedCode) return;
                          if (barcodeScanResolveTimerRef.current) {
                            clearTimeout(barcodeScanResolveTimerRef.current);
                            barcodeScanResolveTimerRef.current = null;
                          }
                          void resolvePurchaseBarcodeScan(searchQuery, {
                            autoOpenIfMissing: shouldAutoOpenAddOnMiss(searchQuery),
                          });
                          return;
                        }
                        if (searchResults.length === 0) return;
                        handleProductSelect(searchResults[selectedSearchIndex]);
                        return;
                      }
                      if (searchResults.length === 0) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setSelectedSearchIndex((prev) =>
                          prev < searchResults.length - 1 ? prev + 1 : 0,
                        );
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setSelectedSearchIndex((prev) =>
                          prev > 0 ? prev - 1 : searchResults.length - 1,
                        );
                      }
                    }}
                    placeholder="SEARCH BY NAME, BRAND, CATEGORY OR STYLE..."
                  />
                  {showSearch && searchResults.length > 0 && (
                    <PurchaseToolbarSearchDropdown
                      header={
                        groupBarcodeOffer &&
                        groupBarcodeOffer.barcode === normalizeProductSearchTerm(searchQuery) ? (
                          <PurchaseGroupBarcodeOffer
                            offer={groupBarcodeOffer}
                            loading={groupBarcodeLoading}
                            onLoad={() => void resolvePurchaseBarcodeScan(groupBarcodeOffer.barcode)}
                          />
                        ) : null
                      }
                      results={searchResults}
                      selectedIndex={selectedSearchIndex}
                      onHoverIndex={setSelectedSearchIndex}
                      onSelect={handleProductSelect}
                      nameOnly={wholesaleOpts.searchNameOnly}
                      hideCategoryStyleBrand={wholesaleOpts.hideCategoryStyleBrand}
                      onAddAllVariants={(result) => {
                        if (result.product_id) {
                          addAllVariantsRows(
                            result.product_id,
                            result.groupedProductIds,
                            purchaseGroupTierFilter(result),
                          );
                        }
                      }}
                    />
                  )}
                </div>
                {groupBarcodeOffer &&
                  !(showSearch && searchResults.length > 0) &&
                  groupBarcodeOffer.barcode === normalizeProductSearchTerm(searchQuery) && (
                  <div className="absolute left-0 right-0 top-full z-50 shadow-md">
                  <PurchaseGroupBarcodeOffer
                    offer={groupBarcodeOffer}
                    loading={groupBarcodeLoading}
                    onLoad={() => void resolvePurchaseBarcodeScan(groupBarcodeOffer.barcode)}
                  />
                  </div>
                )}
              </div>

              {purchaseCols.enabled ? (
                <BillColumnOrderReset isCustom={purchaseCols.isCustom} onReset={purchaseCols.reset} testId="purchase-col-order-reset" />
              ) : null}

              <PurchaseToolbarButtons
                importing={excelImportLoading !== null}
                isBillLocked={isBillLocked}
                photoImportOn={photoImportOn}
                onImportExcel={() => setShowExcelImport(true)}
                onImportPhoto={() => setShowPhotoImport(true)}
                onAddProduct={() => void openAddProductDialog()}
                onPrefetchAddProduct={prefetchProductEntryDialog}
              />
            </>
            )}

            <PurchaseTotalQtyBadge totalQty={lineItems.reduce((sum, item) => sum + item.qty, 0)} />
          </div>
        </section>

        <section className={cn("purchase-bill-lines-panel flex-1 min-h-0 pb-1 overflow-hidden bg-slate-100 relative", entryPageSectionX)}>
          {sheetActive && currentOrganization?.id ? (
            <PurchaseExcelSheet
              organizationId={currentOrganization.id}
              lines={lineItems}
              onLinesChange={(next) => {
                lineItemsRef.current = next;
                setLineItems(next);
              }}
              makeLine={makeSheetLine}
              recalc={recalcLineTotal}
              showMrp={purchaseShowMrp}
              showHsn={productFieldSettings.hsn_code?.enabled !== false}
              showMargin={showMarginCols}
              disabled={isBillLocked || loading}
              rowErrors={sheetRowErrors}
              toolbarTarget={sheetToolbarEl}
              columnDragOn={purchaseColDragOn}
              userId={user?.id}
              discountPercentFor={productPurchaseDiscountPercent}
            />
          ) : wholesaleOpts.sizeWiseView && lineViewPref === "size" ? (
            <div className="h-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-sm">
              <Suspense fallback={null}>
                <PurchaseSizeWiseView
                  lines={lineItems}
                  showMrp={showMrp}
                  showGst={showPurCol.gst}
                  showDiscPercent={showPurCol.disc_percent}
                  disabled={isBillLocked}
                  onUpdate={updateLineItemStable}
                  onRemove={removeLineItemStable}
                />
              </Suspense>
            </div>
          ) : (
          <div className="h-full flex flex-col overflow-hidden rounded-lg border border-slate-200 shadow-sm bg-white">
            <PurchaseLargeBillNotice lineCount={lineItems.length} shownCount={visibleItemCount} />
            <PurchaseBarcodeConflictStrip count={barcodeWarnings.size} />
            <div
              className={`purchase-bill-lines-scroll relative flex-1 min-h-0 overflow-x-auto overflow-y-auto isolate ${isBillLocked ? "pointer-events-none" : ""}`}
              onScroll={(e) => {
                const el = e.currentTarget;
                const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 300;
                if (nearBottom && visibleItemCount < lineItems.length) {
                  setVisibleItemCount((prev) => Math.min(prev + ITEMS_PER_PAGE, lineItems.length));
                }
              }}
            >
              {isBillLocked && <PurchaseLockedOverlay />}
              <Table className={cn("table-fixed w-full min-w-0 border-separate border-spacing-0 erp-desktop-table erp-entry-lines-table", noBarcodeMode && "purchase-lines-no-barcode")}>
                <PurchaseLinesTableHeader
                  allSelected={lineItems.length > 0 && lineItems.every((li) => !!selectedForPrintObj[li.temp_id])}
                  onToggleAll={toggleSelectAllStable}
                  isMobileERPMode={isMobileERPMode}
                  showSize={showPurCol.size && !noBarcodeMode}
                  showBarcode={!noBarcodeMode}
                  showMrp={showMrp}
                  showHsn={showHsnCol}
                  hsnLabel={hsnColLabel}
                  showGst={showPurCol.gst}
                  showDiscPercent={showPurCol.disc_percent}
                  showMargin={showMarginCols}
                  colOrder={purchaseCols.order}
                  dragProps={purchaseCols.enabled ? purchaseCols.dragProps : undefined}
                />
                <TableBody>
                  {lineItems.slice(0, visibleItemCount).map((item, index) => (
                    <PurchaseLineRow
                      key={item.temp_id}
                      item={item}
                      index={index}
                      qtyInputRef={index === lineItems.length - 1 ? lastQtyInputRef : undefined}
                      selected={!!selectedForPrintObj[item.temp_id]}
                      barcodeWarning={barcodeWarnings.get(item.temp_id)}
                      updated={updatedRows.has(item.temp_id)}
                      isMobileERPMode={isMobileERPMode}
                      imeiEditable={!!mobileERPSettings?.allow_imei_edit_after_save && !isBillLocked}
                      selectQtyOnFocus={sameBarcodeSeriesEnabled}
                      showSize={showPurCol.size && !noBarcodeMode}
                  showBarcode={!noBarcodeMode}
                      showMrp={showMrp}
                      showHsn={showHsnCol}
                      showGst={showPurCol.gst}
                      showDiscPercent={showPurCol.disc_percent}
                      showMargin={showMarginCols}
                      colOrder={purchaseCols.order}
                      packUnit={packUnitsByProduct[item.product_id] ?? null}
                      onToggleSelect={toggleItemSelection}
                      onUpdate={updateLineItemStable}
                      onRemove={removeLineItemStable}
                      onOpenEdit={openEditPanel}
                      onImeiCorrection={handleImeiCorrectionStable}
                      showBatchExpiry={trackBatchExpiry && !noBarcodeMode}
                      onUpdateText={updateLineTextStable}
                      showPackPcs={packetBarcodesOn}
                      hideCategoryStyleBrand={wholesaleOpts.hideCategoryStyleBrand}
                      onBarcodeEdit={wholesaleOpts.manualBarcodeEdit && !isBillLocked ? handleOwnBarcodeEditStable : undefined}
                    />
                  ))}
                  
                  {/* Inline search row - always at the bottom */}
                  <PurchaseInlineSearchRow
                    nextSrNo={lineItems.length + 1}
                    inputRef={inlineSearchInputRef}
                    query={inlineSearchQuery}
                    onQueryChange={setInlineSearchQuery}
                    resultCount={inlineSearchResults.length}
                    selectedIndex={selectedInlineIndex}
                    onSelectedIndexChange={setSelectedInlineIndex}
                    onPickSelected={() => handleInlineProductSelect(inlineSearchResults[selectedInlineIndex])}
                    onShowMenu={setShowInlineSearch}
                    onAddNew={handleAddNewProductFromInline}
                    showSize={showPurCol.size && !noBarcodeMode}
                  showBarcode={!noBarcodeMode}
                    showMrp={showMrp}
                    showHsn={showHsnCol}
                    showGst={showPurCol.gst}
                    showDiscPercent={showPurCol.disc_percent}
                    showMargin={showMarginCols}
                    colOrder={purchaseCols.order}
                    menu={
                      showInlineSearch && inlineSearchInputRef.current ? (
                        <PurchaseInlineSearchMenu
                          anchor={inlineSearchInputRef.current}
                          query={inlineSearchQuery}
                          results={inlineSearchResults}
                          displayLimit={inlineDisplayLimit}
                          onLoadMore={() => setInlineDisplayLimit((prev) => prev + 100)}
                          selectedIndex={selectedInlineIndex}
                          onHoverIndex={setSelectedInlineIndex}
                          onSelect={handleInlineProductSelect}
                          onAddNew={handleAddNewProductFromInline}
                          nameOnly={wholesaleOpts.searchNameOnly}
                          hideCategoryStyleBrand={wholesaleOpts.hideCategoryStyleBrand}
                        />
                      ) : null
                    }
                  />
                  {lineItems.length > 0 && (
                    <PurchaseLinesTotalRow
                      totalQty={totals.totalQty}
                      showSize={showPurCol.size && !noBarcodeMode}
                  showBarcode={!noBarcodeMode}
                      showMrp={showMrp}
                      showHsn={showHsnCol}
                      showGst={showPurCol.gst}
                      showDiscPercent={showPurCol.disc_percent}
                      showMargin={showMarginCols}
                      colOrder={purchaseCols.order}
                    />
                  )}
                </TableBody>
              </Table>
            </div>
            {lineItems.length === 0 && (
              <p className="text-xs text-center py-2 text-muted-foreground shrink-0">Tip: Press Alt+↓ to copy the last row</p>
            )}
          </div>
          )}
        </section>

      </main>

      <PurchaseTotalsFooter
        hidden={showEditPanel}
        grossAmount={totals.grossAmount}
        itemDiscount={totals.itemDiscount}
        taxableAmount={totals.taxableAmount}
        gstAmount={totals.gstAmount}
        netAmount={totals.netAmount}
        discountAmount={discountAmount}
        otherCharges={otherCharges}
        setDiscountAmount={setDiscountAmount}
        setOtherCharges={setOtherCharges}
        showPrintBarcodes={
          !noBarcodeMode &&
          purchaseBarcodePrintGate.allowed && purchaseBarcodePrintGate.itemSource === "current-edit-lines"
        }
        lineCount={lineItems.length}
        selectedForPrintCount={selectedForPrint.size}
        onPrintBarcodes={handlePrintBarcodesStable}
        onSave={handleSaveStable}
        loading={loading}
        excelImport={excelImportLoading}
        saveProgress={saveProgress}
        isBillLocked={isBillLocked}
      />

        {/* Size Grid Dialog with Color Selection (see sizeGridDialog) */}
        {sizeGridDialog}
        {newSizeBarcodeScanDialog}

        {repurchaseDialog}

        {/* Roll Entry Dialog for MTR products */}
        <RollEntryDialog
          open={showRollEntryDialog}
          onClose={() => { setShowRollEntryDialog(false); setRollEntryProduct(null); }}
          productName={rollEntryProduct?.product_name || ''}
          colors={rollEntryColors}
          rate={rollEntryRate}
          onConfirm={handleRollEntryConfirm}
        />

        {/* Print Barcode Dialog with Smart Selection (PurchaseSavedPrintDialog) */}
        <AlertDialog open={!!deletedLinesBlock} onOpenChange={(open) => !open && !restoringDeleted && setDeletedLinesBlock(null)}>
        <AlertDialogContent data-testid="purchase-deleted-lines-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Cannot save: a product on this bill is deleted</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>These lines point to a product in the Recycle Bin. Nothing was saved.</p>
                <ul className="list-disc space-y-1 pl-5" data-testid="purchase-deleted-lines">
                  {deletedLinesBlock?.summary.map((line, i) => (
                    <li key={`${line.label}-${i}`}>
                      <b>{line.label}</b>
                      <span className="text-muted-foreground">{line.wholeProduct ? " (product deleted)" : " (this size deleted)"}</span>
                    </li>
                  ))}
                </ul>
                <p>Restore puts it back from the Recycle Bin and saves the bill. Or remove these lines and save the rest.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={restoringDeleted}>Back to bill</AlertDialogCancel>
            <Button variant="outline" onClick={removeDeletedLines} disabled={restoringDeleted}>
              Remove these lines
            </Button>
            {canRestoreDeleted ? (
              <Button onClick={() => void restoreDeletedAndSave()} disabled={restoringDeleted}>
                {restoringDeleted ? "Restoring…" : "Restore and save"}
              </Button>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <PurchaseSavedPrintDialog
          open={showPrintDialog}
          onOpenChange={setShowPrintDialog}
          totalLabels={purchaseLabelCount(savedPurchaseItems)}
          hasNewLines={newlyAddedItems.length > 0}
          newLabels={purchaseLabelCount(newlyAddedItems)}
          selectedCount={selectedForPrint.size}
          onPrintAll={() => void printSavedBillLabels("all")}
          onPrintNew={() => void printSavedBillLabels("new")}
          onContinueAdding={() => {
            setShowPrintDialog(false);
            if (savedBillId) {
              // Re-open the same bill in edit mode to add more products
              navigate("/purchase-entry", { state: { editBillId: savedBillId } });
            }
          }}
        />

        {/* Excel Import Dialog */}
        {excelImportDialog("Import Purchase Bill from Excel")}

        {/* Bill Photo Import Dialog */}
        {photoImportDialog}

        {/* Product Entry Dialog */}
        {productEntryDialog}

        {purchaseMrpTierDialog}

        {/* Add Supplier Dialog */}
        {addSupplierDialog(true)}

        {/* Product Edit Panel */}
        <LazyOpen open={showEditPanel}>
        <ProductEditPanel
          open={showEditPanel}
          onClose={() => setShowEditPanel(false)}
          lineItems={lineItems}
          currentIndex={editPanelIndex}
          onIndexChange={setEditPanelIndex}
          onProductUpdated={handleProductUpdated}
          focusField={editPanelFocusField}
          mobileErpMode={mobileERPSettings || undefined}
        />
        </LazyOpen>

      {/* Possible duplicate (content / date) — open the existing bill or save anyway */}
      {duplicatePurchaseBillDialog}

      {/* Unlock Confirmation Dialog */}
      <PurchaseUnlockDialog open={showUnlockConfirm} onOpenChange={setShowUnlockConfirm} onConfirm={handleUnlockBill} />

      {/* Duplicate Bill Warning Dialog */}
      <PurchaseDuplicateBillDialog
        open={showDuplicateBillWarning}
        onOpenChange={setShowDuplicateBillWarning}
        duplicate={duplicateBillInfo}
        onSaveAnyway={() => {
          setShowDuplicateBillWarning(false);
          pendingSaveRef.current = true;
          reportIfFails(handleSave(), "save the purchase bill");
        }}
      />

      {/* Barcode conflict — confirm before save (inline row warnings stay primary) */}
      <PurchaseBarcodeConflictDialog
        open={showBarcodeConflictDialog}
        onOpenChange={setShowBarcodeConflictDialog}
        conflictCount={barcodeWarnings.size}
        onSaveAnyway={() => {
          setShowBarcodeConflictDialog(false);
          pendingBarcodeSaveRef.current = true;
          reportIfFails(handleSave(), "save the purchase bill");
        }}
      />

      {/* Desktop Mobile-ERP: IMEI multi-scan (was only mounted on the mobile layout before). */}
      {imeiScanDialog}
    </div>
  );
};

export default PurchaseEntry;
