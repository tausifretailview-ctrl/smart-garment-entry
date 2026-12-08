import { useState, useRef, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { DECIMAL_QTY_PATTERN, parseQtyValue } from "@/utils/qtyInput";

interface QuickServiceProductDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serviceCode: string;
  productName?: string;
  /** Pre-fill MRP from product/variant master (sale price or MRP set at product entry). */
  defaultMrp?: number;
  /** Show Discount (₹) field — used for regular goods qty dialog; service codes may hide it. */
  showDiscountField?: boolean;
  /** Quantity pre-filled when the popup opens (Settings > Reports > Service product default qty). */
  defaultQuantity?: number;
  /** Service lines: accept up to 3 decimals (0.5 kg). Off where qty must stay whole (goods, delivery challan). */
  allowDecimalQty?: boolean;
  /** Sales Invoice goods (Settings → Sale "Ask size in the Qty window"): a Size box after the price. */
  showSizeField?: boolean;
  /** The barcode's own size, filled in the Size box. */
  defaultSize?: string;
  onAdd: (data: {
    code: string;
    quantity: number;
    mrp: number;
    discountAmount?: number;
    description?: string;
    /** Only when the Size box is shown. */
    size?: string;
  }) => void;
}

export const QuickServiceProductDialog = ({
  open,
  onOpenChange,
  serviceCode,
  productName,
  defaultMrp,
  showDiscountField = false,
  defaultQuantity = 1,
  allowDecimalQty = false,
  showSizeField = false,
  defaultSize = "",
  onAdd,
}: QuickServiceProductDialogProps) => {
  const defaultQtyText = String(Number.isFinite(defaultQuantity) && defaultQuantity >= 1 ? Math.floor(defaultQuantity) : 1);
  const qtyUnit = allowDecimalQty ? { productType: "service" } : null;
  const [quantity, setQuantity] = useState(defaultQtyText);
  const [mrp, setMrp] = useState<string>("");
  const [discountAmount, setDiscountAmount] = useState<string>("");
  const [description, setDescription] = useState("");
  const [size, setSize] = useState("");
  const sizeInputRef = useRef<HTMLInputElement>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const mrpInputRef = useRef<HTMLInputElement>(null);
  const discountInputRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setMrp(defaultMrp && defaultMrp > 0 ? String(defaultMrp) : "");
      setDiscountAmount("");
      setDescription("");
      setSize(defaultSize);
      setQuantity(defaultQtyText);
      setTimeout(() => {
        // A quick Enter may already have moved on to the price (or further): leave it there.
        const active = document.activeElement;
        const later = [mrpInputRef, discountInputRef, sizeInputRef, descriptionRef].some((r) => r.current && r.current === active);
        if (later) return;
        quantityInputRef.current?.focus();
        quantityInputRef.current?.select();
      }, 100);
    }
  }, [open, defaultMrp, defaultQtyText, defaultSize]);

  const parsedQuantity = parseQtyValue(quantity, qtyUnit) ?? NaN;

  const handleSubmit = () => {
    const mrpValue = parseFloat(mrp);
    if (!mrpValue || mrpValue <= 0) return;
    const qty = parsedQuantity;
    if (!Number.isFinite(qty) || qty <= 0) return;
    const disc = showDiscountField ? parseFloat(discountAmount) || 0 : 0;
    onAdd({
      code: serviceCode,
      quantity: qty,
      mrp: mrpValue,
      discountAmount: disc > 0 ? disc : undefined,
      description: description.trim() || undefined,
      ...(showSizeField ? { size: size.trim() || undefined } : {}),
    });
  };

  const handleQuantityKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" || e.key === "Enter") {
      e.preventDefault();
      mrpInputRef.current?.focus();
    }
  };

  const handleMrpKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" || e.key === "Enter") {
      e.preventDefault();
      if (showDiscountField) {
        discountInputRef.current?.focus();
      } else if (showSizeField) {
        sizeInputRef.current?.focus();
      } else {
        descriptionRef.current?.focus();
      }
    }
  };

  const handleSizeKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" || e.key === "Enter") {
      e.preventDefault();
      descriptionRef.current?.focus();
    }
  };

  const handleDiscountKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" || e.key === "Enter") {
      e.preventDefault();
      if (showSizeField) sizeInputRef.current?.focus();
      else descriptionRef.current?.focus();
    }
  };

  const handleDescriptionKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xs p-5 gap-3">
        <DialogHeader className="pb-0">
          <DialogTitle className="text-base">
            {productName ? productName : `Quick Service Item #${serviceCode}`}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <Label className="text-xs">Quantity</Label>
            <Input
              ref={quantityInputRef}
              type="text"
              inputMode={allowDecimalQty ? "decimal" : "numeric"}
              value={quantity}
              onChange={(e) => {
                if (allowDecimalQty) {
                  if (DECIMAL_QTY_PATTERN.test(e.target.value)) setQuantity(e.target.value);
                  return;
                }
                setQuantity(e.target.value.replace(/\D/g, ""));
              }}
              onBlur={() => {
                if (!quantity.trim() || !Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
                  setQuantity(defaultQtyText);
                }
              }}
              onKeyDown={handleQuantityKeyDown}
              onFocus={(e) => e.currentTarget.select()}
              className="h-9 mt-1 tabular-nums"
            />
          </div>
          <div>
            <Label className="text-xs">MRP / Price</Label>
            <Input
              ref={mrpInputRef}
              type="number"
              min={0}
              step="0.01"
              value={mrp}
              onChange={(e) => setMrp(e.target.value)}
              onKeyDown={handleMrpKeyDown}
              placeholder="Enter price"
              className="h-9 mt-1"
            />
          </div>
          {showDiscountField && (
            <div>
              <Label className="text-xs">Discount (₹)</Label>
              <Input
                ref={discountInputRef}
                type="number"
                min={0}
                step="0.01"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                onKeyDown={handleDiscountKeyDown}
                placeholder="Line discount in rupees"
                className="h-9 mt-1"
              />
            </div>
          )}
          {showSizeField && (
            <div>
              <Label className="text-xs" htmlFor="quick-qty-size">Size</Label>
              <Input
                id="quick-qty-size"
                ref={sizeInputRef}
                type="text"
                value={size}
                onChange={(e) => setSize(e.target.value.slice(0, 30))}
                onKeyDown={handleSizeKeyDown}
                onFocus={(e) => e.currentTarget.select()}
                placeholder="e.g. 38, XL, 6-8"
                className="h-9 mt-1"
              />
            </div>
          )}
          <div>
            <Label className="text-xs">
              Description <span className="text-muted-foreground">(optional)</span>
            </Label>
            <Input
              ref={descriptionRef}
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={handleDescriptionKeyDown}
              placeholder="Design no, brand, barcode..."
              className="h-9 mt-1"
            />
          </div>
          <Button
            onClick={handleSubmit}
            disabled={!mrp || parseFloat(mrp) <= 0 || !Number.isFinite(parsedQuantity) || parsedQuantity <= 0}
            className="w-full h-9"
          >
            Add to Cart
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
