import { Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { describeGroupBarcodeProduct, type GroupBarcodeProduct } from "@/lib/data/orgGroupBarcodes";

/**
 * Purchase search (Common barcode series, SQL 186): the typed barcode is not in this shop, but
 * another shop of the group has it (PRC barcode 196). One click loads that product into this shop
 * with the same barcode and adds it to the bill. Enter or a scan does the same without the click.
 */
export function PurchaseGroupBarcodeOffer({
  offer,
  loading,
  onLoad,
}: {
  offer: GroupBarcodeProduct;
  loading: boolean;
  onLoad: () => void;
}) {
  return (
    <div
      className="mt-1 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
      data-testid="purchase-group-barcode-offer"
    >
      <Store className="h-4 w-4 shrink-0" />
      <span className="flex-1 min-w-0">
        Barcode <b>{offer.barcode}</b> is not in this shop. It is{" "}
        <b>{describeGroupBarcodeProduct(offer)}</b>.
      </span>
      <Button
        type="button"
        size="sm"
        className="h-7 shrink-0"
        disabled={loading}
        // mousedown keeps the search box from closing the offer before the click lands
        onMouseDown={(e) => e.preventDefault()}
        onClick={onLoad}
      >
        {loading ? "Loading…" : "Load & add"}
      </Button>
    </div>
  );
}
