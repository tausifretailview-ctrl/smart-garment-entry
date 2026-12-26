import { useState, useEffect, useRef, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { Plus, X } from "lucide-react";
import { compareSizes } from "@/utils/sizeSort";
import { displaySaleStockQty, isNonStockTrackedProduct } from "@/utils/productStockDisplay";
import { advanceSizeQtyFocus } from "@/components/sizeGridEnter";
import { splitVariantsBySizeGroup } from "@/utils/sizeGridSizeGroupSections";
import { pricesForTypedMrp, sizeGridNewSizePrices, typedPriceOr } from "@/utils/sizeGridNewSizePrices";

interface Variant {
  id: string;
  size: string;
  stock_qty?: number;
  sale_price?: number;
  pur_price?: number;
  mrp?: number;
  color?: string;
  barcode?: string;
  isCustomSize?: boolean;
  /** Size of the size group with no size line yet (Sale Bill): shown at 0 stock, cannot take qty. */
  missingSize?: boolean;
  /** Size group of the box (Sale Order: a colour's sizes are shown split by size group). */
  size_group_id?: string | null;
}

interface Product {
  id: string;
  product_name: string;
  gst_per?: number;
  hsn_code?: string;
  color?: string;
  product_type?: string;
  default_pur_price?: number;
  default_sale_price?: number;
}

interface CustomSizeEntry {
  id: string;
  size: string;
  qty: number;
  pur_price: number;
  sale_price: number;
  mrp: number;
}

interface SizeGridDialogProps {
  open: boolean;
  onClose: () => void;
  product: Product | null;
  variants: Variant[];
  onConfirm: (items: Array<{ variant: Variant; qty: number }>, newColor?: string) => void;
  showStock?: boolean;
  validateStock?: boolean;
  title?: string;
  allowCustomSizes?: boolean;
  allowAddColor?: boolean;
  allowMultiColor?: boolean;
  defaultPurPrice?: number;
  defaultSalePrice?: number;
  defaultMrp?: number;
  showMrp?: boolean;
  showSizePrices?: boolean;
  onColorAdded?: (color: string) => void;
  reviewMode?: boolean;
  showPurPrice?: boolean;
  /**
   * Purchase: Pur / Sale / MRP boxes on the per-colour "Add Size" form, so a new
   * colour can carry its own prices. Off elsewhere (Sale Order shows Size + Qty only).
   */
  newSizePriceFields?: boolean;
  /** When true, dialog is open while variants are still loading. */
  isLoading?: boolean;
  /**
   * Sale Order: Enter moves to the next size box. Ctrl+A (or Enter on Add) confirms.
   * Other screens keep Enter = confirm.
   */
  enterAdvancesSize?: boolean;
  /**
   * Sale Order: qty of each variant (by id) already pending on other open Sale
   * Orders. Shown as an amber "Reserved" tag under Stock; never blocks entry.
   */
  reservedByVariant?: Record<string, { qty: number; tooltip: string }>;
  /**
   * Size group names by id. When given and a colour's sizes come from more than one size group
   * (kids 8-10 and adult 6-11 of one article), each group is its own labelled row of boxes.
   */
  sizeGroupNames?: Record<string, string>;
  /**
   * Sale Bill wholesale search: each size group row's heading also shows that group's sale price
   * ("Size group 1-13 · ₹436.90"), since each size group of an article sells at its own price.
   */
  showGroupPrice?: boolean;
}

/** "₹436.90" or "₹405.65–₹418.15" from a size group row's boxes; empty when none has a price. */
function groupPriceText(list: ReadonlyArray<{ sale_price?: number }>): string {
  const prices = list.map((v) => Number(v.sale_price) || 0).filter((n) => n > 0);
  if (!prices.length) return "";
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const f = (n: number) => `₹${n.toFixed(2)}`;
  return hi - lo < 0.005 ? f(lo) : `${f(lo)}–${f(hi)}`;
}

export function SizeGridDialog({
  open,
  onClose,
  product,
  variants,
  onConfirm,
  showStock = false,
  validateStock = false,
  title = "Enter Size-wise Qty",
  allowCustomSizes = false,
  allowAddColor = false,
  allowMultiColor = false,
  defaultPurPrice,
  defaultSalePrice,
  defaultMrp,
  showMrp = false,
  showSizePrices = true,
  onColorAdded,
  reviewMode = false,
  showPurPrice = false,
  isLoading = false,
  newSizePriceFields = false,
  enterAdvancesSize = false,
  reservedByVariant,
  sizeGroupNames,
  showGroupPrice = false,
}: SizeGridDialogProps) {
  const { toast } = useToast();
  const [sizeQty, setSizeQty] = useState<{ [size: string]: string }>({});
  const [sizePrices, setSizePrices] = useState<{ [variantId: string]: string }>({});
  const [sizePurPrices, setSizePurPrices] = useState<{ [variantId: string]: string }>({});
  const [sizeMrps, setSizeMrps] = useState<{ [variantId: string]: string }>({});
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [customSizes, setCustomSizes] = useState<CustomSizeEntry[]>([]);
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [newSize, setNewSize] = useState("");
  const [newQty, setNewQty] = useState("");
  const [newPurPrice, setNewPurPrice] = useState("");
  const [newSalePrice, setNewSalePrice] = useState("");
  const [newMrp, setNewMrp] = useState("");
  const [showAddColor, setShowAddColor] = useState(false);
  const [newColorName, setNewColorName] = useState("");
  const [addedColors, setAddedColors] = useState<string[]>([]);
  // Multi-color mode state: { [color]: { [variantId]: qty } }
  const [multiColorQty, setMultiColorQty] = useState<{ [color: string]: { [variantId: string]: string } }>({});
  const [multiColorPrices, setMultiColorPrices] = useState<{ [color: string]: { [variantId: string]: string } }>({});
  const [multiColorPurPrices, setMultiColorPurPrices] = useState<{ [color: string]: { [variantId: string]: string } }>({});
  const [multiColorMrps, setMultiColorMrps] = useState<{ [color: string]: { [variantId: string]: string } }>({});
  const [multiColorCustomSizes, setMultiColorCustomSizes] = useState<{ [color: string]: CustomSizeEntry[] }>({});
  const [activeCustomSizeColor, setActiveCustomSizeColor] = useState<string | null>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const customSizeInputRef = useRef<HTMLInputElement>(null);
  const colorInputRef = useRef<HTMLInputElement>(null);
  const addCustomSizeBtnRef = useRef<HTMLButtonElement>(null);
  const addColorBtnRef = useRef<HTMLButtonElement>(null);
  const addMultiColorSizeBtnRef = useRef<HTMLButtonElement>(null);

  // Get unique colors from variants including newly added colors
  const uniqueColors = useMemo(() => {
    const colors = new Set<string>();
    variants.forEach((v) => {
      if (v.color) colors.add(v.color);
    });
    // Add any colors that were added during this session
    addedColors.forEach(c => colors.add(c));
    return Array.from(colors);
  }, [variants, addedColors]);

  // Check if product has multiple colors (truly needs color selection)
  const hasMultipleColors = uniqueColors.length > 1;

  // Standard garment size sort helper
  const sortBySize = (a: Variant, b: Variant) => compareSizes(a.size, b.size);

  /** One colour's boxes as size group rows (one unlabelled row when there is one group). */
  const sizeGroupSectionsOf = (list: Variant[]) => splitVariantsBySizeGroup(list, sizeGroupNames);

  // Filter variants by selected color and sort by size
  const filteredVariants = useMemo(() => {
    let result: Variant[];
    if (hasMultipleColors) {
      if (!selectedColor) return [];
      result = variants.filter((v) => v.color === selectedColor);
    } else {
      result = [...variants];
    }
    return result.sort(sortBySize);
  }, [variants, selectedColor, hasMultipleColors]);

  // Get default prices
  // Prices a new size starts with: this colour's own sizes / last typed new size first,
  // never the sale price as MRP while the product has a real MRP.
  const newSizePricesFor = (colorVariants: Variant[], addedSizes: CustomSizeEntry[]) =>
    sizeGridNewSizePrices({
      colorVariants,
      allVariants: variants,
      addedSizes,
      defaultPurPrice,
      defaultSalePrice,
      defaultMrp,
      productPurPrice: product?.default_pur_price,
      productSalePrice: product?.default_sale_price,
    });
  const singleNewSizePrices = newSizePricesFor(filteredVariants, customSizes);
  const effectiveMrp = singleNewSizePrices.mrp;
  /**
   * Existing size with typed overrides. A new MRP alone also moves Sale and Pur by the
   * same margin, so the line does not keep the old sale price (KS Footwear IRE2).
   */
  const variantWithPriceOverrides = (
    variant: Variant,
    typedSale?: string,
    typedPur?: string,
    typedMrp?: string,
  ): Variant => {
    const start = pricesForTypedMrp(
      {
        pur_price: Number(variant.pur_price) || 0,
        sale_price: Number(variant.sale_price) || 0,
        mrp: Number(variant.mrp) || 0,
      },
      typedPriceOr(typedMrp, 0),
    );
    const mrpChanged = typedPriceOr(typedMrp, 0) > 0;
    return {
      ...variant,
      ...(mrpChanged ? { mrp: start.mrp } : {}),
      ...(typedPriceOr(typedSale, 0) > 0
        ? { sale_price: typedPriceOr(typedSale, 0) }
        : mrpChanged && start.sale_price > 0 ? { sale_price: start.sale_price } : {}),
      ...(typedPriceOr(typedPur, 0) > 0
        ? { pur_price: typedPriceOr(typedPur, 0) }
        : mrpChanged && start.pur_price > 0 ? { pur_price: start.pur_price } : {}),
    };
  };
  const multiColorNewSizePrices = (color: string) =>
    newSizePricesFor(
      variants.filter((v) => v.color === color),
      multiColorCustomSizes[color] || [],
    );
  /** Service/combo virtual stock (999999…) → show 1 in size grid. */
  const stockForDisplay = (raw: number | null | undefined) =>
    displaySaleStockQty(product?.product_type, raw);

  const renderReservedTag = (variantId: string) => {
    const reserved = reservedByVariant?.[variantId];
    if (!reserved || reserved.qty <= 0) return null;
    return (
      <span
        title={reserved.tooltip}
        className="text-[10px] font-semibold leading-tight rounded px-1 py-0.5 bg-amber-100 text-amber-800 border border-amber-300 whitespace-nowrap cursor-help"
      >
        Reserved: {reserved.qty}
      </span>
    );
  };

  // Put the cursor in the first qty box once the sizes show, but not when the user is already in a
  // qty box: the delayed focus would pull the next digit typed into the first colour (BLUE 6 then
  // RED 3 read as BLUE 63, RED empty).
  const focusFirstQtyUnlessTyping = () => {
    const active = document.activeElement as HTMLElement | null;
    if (active?.getAttribute("data-size-qty") === "1") return;
    firstInputRef.current?.focus();
  };

  // Reset quantities and color selection when dialog opens with new product
  useEffect(() => {
    if (open) {
      setSizeQty({});
      setSizePrices({});
      setSizePurPrices({});
      setSizeMrps({});
      setCustomSizes([]);
      setShowAddCustom(false);
      setShowAddColor(false);
      setNewSize("");
      setNewQty("");
      setNewPurPrice("");
      setNewSalePrice("");
      setNewMrp("");
      setNewColorName("");
      setAddedColors([]);
      setMultiColorQty({});
      setMultiColorPrices({});
      setMultiColorPurPrices({});
      setMultiColorMrps({});
      setMultiColorCustomSizes({});
      setActiveCustomSizeColor(null);
      // If only one color, auto-select it (for single-color mode)
      if (!allowMultiColor && uniqueColors.length === 1) {
        setSelectedColor(uniqueColors[0]);
      }
      const t = setTimeout(focusFirstQtyUnlessTyping, 100);
      return () => clearTimeout(t);
    }
  }, [open, product?.id, allowMultiColor]);

  // Focus first input when color is selected
  useEffect(() => {
    if (selectedColor && filteredVariants.length > 0) {
      const t = setTimeout(focusFirstQtyUnlessTyping, 100);
      return () => clearTimeout(t);
    }
  }, [selectedColor, filteredVariants.length]);

  // Focus custom size input when shown
  useEffect(() => {
    if (showAddCustom) {
      const t = setTimeout(() => customSizeInputRef.current?.focus(), 100);
      return () => clearTimeout(t);
    }
  }, [showAddCustom]);

  // Focus color input when shown
  useEffect(() => {
    if (showAddColor) {
      const t = setTimeout(() => colorInputRef.current?.focus(), 100);
      return () => clearTimeout(t);
    }
  }, [showAddColor]);

  const handleAddColor = () => {
    if (!newColorName.trim()) {
      toast({ title: "Error", description: "Please enter a color name", variant: "destructive" });
      return;
    }

    const colorUpperCase = newColorName.trim().toUpperCase();

    // Check if color already exists
    if (uniqueColors.some(c => c.toUpperCase() === colorUpperCase)) {
      toast({ title: "Color Exists", description: "This color already exists", variant: "destructive" });
      return;
    }

    // Add to added colors list
    setAddedColors(prev => [...prev, colorUpperCase]);
    
    // Notify parent if callback provided
    if (onColorAdded) {
      onColorAdded(colorUpperCase);
    }

    // Auto-select the new color
    setSelectedColor(colorUpperCase);
    
    // Reset input
    setNewColorName("");
    setShowAddColor(false);

    toast({ title: "Color Added", description: `${colorUpperCase} added. You can now enter quantities for this color.` });
  };

  const handleAddCustomSize = () => {
    if (!newSize.trim()) {
      toast({ title: "Error", description: "Please enter a size name", variant: "destructive" });
      return;
    }
    if (!newQty || Number(newQty) <= 0) {
      toast({ title: "Error", description: "Please enter a valid quantity", variant: "destructive" });
      return;
    }

    // MRP typed, Pur/Sale blank → same margin on the new MRP (not the old ₹ amounts).
    const startPrices = pricesForTypedMrp(singleNewSizePrices, typedPriceOr(newMrp, 0));
    const purPrice = typedPriceOr(newPurPrice, startPrices.pur_price);
    const salePrice = typedPriceOr(newSalePrice, startPrices.sale_price);
    const mrpValue = startPrices.mrp;

    // Check if size already exists in variants or custom sizes
    const existsInVariants = filteredVariants.some(v => v.size.toLowerCase() === newSize.trim().toLowerCase());
    const existsInCustom = customSizes.some(c => c.size.toLowerCase() === newSize.trim().toLowerCase());

    if (existsInVariants) {
      toast({ title: "Size Exists", description: "This size already exists. Enter quantity in the grid above.", variant: "destructive" });
      return;
    }

    if (existsInCustom) {
      // Update existing custom size quantity
      setCustomSizes(prev => prev.map(c =>
        c.size.toLowerCase() === newSize.trim().toLowerCase()
          ? { ...c, qty: c.qty + Number(newQty) }
          : c
      ));
    } else {
      // Add new custom size
      setCustomSizes(prev => [...prev, {
        id: `custom-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        size: newSize.trim(),
        qty: Number(newQty),
        pur_price: purPrice,
        sale_price: salePrice,
        mrp: mrpValue,
      }]);
    }

    // Reset inputs
    setNewSize("");
    setNewQty("");
    setNewPurPrice("");
    setNewSalePrice("");
    setNewMrp("");
    setShowAddCustom(false);
  };

  const removeCustomSize = (id: string) => {
    setCustomSizes(prev => prev.filter(c => c.id !== id));
  };

  const handleConfirm = () => {
    // Multi-color mode: collect items from all colors
    if (allowMultiColor && hasMultipleColors) {
      const items: Array<{ variant: Variant; qty: number }> = [];
      
      for (const color of uniqueColors) {
        const colorVariants = variants.filter(v => v.color === color);
        const colorQtyMap = multiColorQty[color] || {};
        
        // Add existing variant items for this color
        for (const [variantId, qtyStr] of Object.entries(colorQtyMap)) {
          const qty = Number(qtyStr);
          if (qty > 0) {
            const variant = colorVariants.find(v => v.id === variantId);
            if (variant) {
              const updatedVariant = variantWithPriceOverrides(
                variant,
                (multiColorPrices[color] || {})[variantId],
                (multiColorPurPrices[color] || {})[variantId],
                (multiColorMrps[color] || {})[variantId],
              );
              items.push({ variant: updatedVariant, qty });
            }
          }
        }
        
        // Add custom size items for this color
        const colorCustomSizes = multiColorCustomSizes[color] || [];
        for (const custom of colorCustomSizes) {
          const customVariant: Variant = {
            id: custom.id,
            size: custom.size,
            stock_qty: 0,
            pur_price: custom.pur_price,
            sale_price: custom.sale_price,
            mrp: custom.mrp,
            color: color,
            barcode: undefined,
            isCustomSize: true,
          };
          items.push({ variant: customVariant, qty: custom.qty });
        }
      }
      
      if (items.length === 0) {
        toast({
          title: "No Items",
          description: "Please enter quantities for at least one size",
          variant: "destructive",
        });
        return;
      }
      
      onConfirm(items);
      onClose();
      return;
    }
    
    // Single-color mode (original logic)
    const entries = Object.entries(sizeQty);
    const hasExistingQty = entries.some(([_, qty]) => Number(qty) > 0);
    const hasCustomQty = customSizes.length > 0;

    if (!hasExistingQty && !hasCustomQty) {
      toast({
        title: "No Items",
        description: "Please enter quantities for at least one size",
        variant: "destructive",
      });
      return;
    }

    // Validate stock if required (skip service/combo — virtual unlimited stock)
    if (validateStock && !isNonStockTrackedProduct(product?.product_type)) {
      for (const [sizeKey, qtyStr] of entries) {
        const qty = Number(qtyStr);
        if (qty > 0) {
          // sizeKey format: "variantId" or just size for single-color products
          const variant = filteredVariants.find((v) => v.id === sizeKey) || 
                         filteredVariants.find((v) => v.size === sizeKey);
          const stockQty = variant?.stock_qty || 0;
          if (qty > stockQty) {
            toast({
              title: "Insufficient Stock",
              description: `${product?.product_name} (${variant?.size}): Only ${stockQty} available, requested ${qty}`,
              variant: "destructive",
            });
            return;
          }
        }
      }
    }

    // Build items array
    const items: Array<{ variant: Variant; qty: number }> = [];
    
    // Add existing variant items
    for (const [sizeKey, qtyStr] of entries) {
      const qty = Number(qtyStr);
      if (qty > 0) {
        const variant = filteredVariants.find((v) => v.id === sizeKey) || 
                       filteredVariants.find((v) => v.size === sizeKey);
        if (variant) {
          const updatedVariant = variantWithPriceOverrides(
            variant,
            sizePrices[variant.id],
            sizePurPrices[variant.id],
            sizeMrps[variant.id],
          );
          items.push({ variant: updatedVariant, qty });
        }
      }
    }

    // Add custom size items
    for (const custom of customSizes) {
      const customVariant: Variant = {
        id: custom.id,
        size: custom.size,
        stock_qty: 0,
        pur_price: custom.pur_price,
        sale_price: custom.sale_price,
        mrp: custom.mrp,
        color: selectedColor || uniqueColors[0] || undefined,
        barcode: undefined,
        isCustomSize: true,
      };
      items.push({ variant: customVariant, qty: custom.qty });
    }

    // Pass newColor if it's a newly added color
    const isNewColor = addedColors.includes(selectedColor || "");
    onConfirm(items, isNewColor ? selectedColor || undefined : undefined);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey && e.key === "a") {
      e.preventDefault();
      handleConfirm();
      return;
    }

    const target = e.target as HTMLElement;
    const isOnButton = target.tagName === "BUTTON" || !!target.closest("button");
    const isAddingSizeOrColor = showAddCustom || showAddColor || !!activeCustomSizeColor;

    // Let focused Add/Cancel/etc. buttons handle Enter/Space themselves
    if (isOnButton && (e.key === "Enter" || e.key === " ")) {
      return;
    }

    if (
      enterAdvancesSize &&
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !isAddingSizeOrColor &&
      (e.target as HTMLElement).getAttribute("data-size-qty") === "1"
    ) {
      e.preventDefault();
      e.stopPropagation();
      advanceSizeQtyFocus(e.target as HTMLElement);
      return;
    }

    if (e.key === "Enter" && !e.shiftKey && !isAddingSizeOrColor) {
      // In review mode, if focus is on a qty/price input, Tab to next input instead of confirming
      if (reviewMode) {
        const isInput = target.tagName === "INPUT";
        if (isInput) {
          // Find all tabbable inputs within the dialog
          const dialog = target.closest('[role="dialog"]');
          if (dialog) {
            const inputs = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="number"]:not([tabindex="-1"]):not([readonly])'));
            const currentIndex = inputs.indexOf(target as HTMLInputElement);
            if (currentIndex >= 0 && currentIndex < inputs.length - 1) {
              // Move to next input
              e.preventDefault();
              inputs[currentIndex + 1].focus();
              inputs[currentIndex + 1].select();
              return;
            }
          }
        }
      }
      e.preventDefault();
      handleConfirm();
      return;
    }

    // In review mode, Tab between size qty fields — but never steal Tab from Add Size / Add Color
    // forms, and never skip Add buttons in multi-color purchase grids (native tab order).
    if (reviewMode && e.key === "Tab" && !e.shiftKey) {
      if (isAddingSizeOrColor || target.closest("[data-size-grid-add-form]")) {
        return;
      }
      if (allowMultiColor && hasMultipleColors) {
        return; // Size → Add Size → next color → Add Colour via normal Tab
      }
      const isInput = target.tagName === "INPUT";
      if (isInput) {
        const dialog = target.closest('[role="dialog"]');
        if (dialog) {
          const inputs = Array.from(dialog.querySelectorAll<HTMLInputElement>('input[type="number"]:not([tabindex="-1"]):not([readonly])'));
          const currentIndex = inputs.indexOf(target as HTMLInputElement);
          if (currentIndex >= 0 && currentIndex < inputs.length - 1) {
            e.preventDefault();
            inputs[currentIndex + 1].focus();
            inputs[currentIndex + 1].select();
          }
        }
      }
    }
  };

  // Global Ctrl+A shortcut while dialog is open
  useEffect(() => {
    if (!open) return;
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "a") {
        e.preventDefault();
        handleConfirm();
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [open, sizeQty, sizePrices, sizePurPrices, sizeMrps, customSizes]);

  const handleColorSelect = (color: string) => {
    setSelectedColor(color);
    setSizeQty({});
    setSizePrices({});
    setSizePurPrices({});
    setSizeMrps({});
    setCustomSizes([]);
  };

  // Calculate total quantity - different for multi-color mode
  const totalQty = allowMultiColor && hasMultipleColors
    ? Object.values(multiColorQty).reduce((colorSum, colorQtyMap) => 
        colorSum + Object.values(colorQtyMap).reduce((sum, qty) => sum + (Number(qty) || 0), 0), 0) +
      Object.values(multiColorCustomSizes).reduce((colorSum, colorSizes) =>
        colorSum + colorSizes.reduce((sum, c) => sum + c.qty, 0), 0)
    : Object.values(sizeQty).reduce((sum, qty) => sum + (Number(qty) || 0), 0) +
      customSizes.reduce((sum, c) => sum + c.qty, 0);

  // Helper function to add custom size in multi-color mode
  const handleAddMultiColorCustomSize = (color: string) => {
    if (!newSize.trim()) {
      toast({ title: "Error", description: "Please enter a size name", variant: "destructive" });
      return;
    }
    if (!newQty || Number(newQty) <= 0) {
      toast({ title: "Error", description: "Please enter a valid quantity", variant: "destructive" });
      return;
    }

    // MRP typed, Pur/Sale blank → same margin on the new MRP (not the old ₹ amounts).
    const colorDefaults = pricesForTypedMrp(multiColorNewSizePrices(color), typedPriceOr(newMrp, 0));
    const purPrice = typedPriceOr(newPurPrice, colorDefaults.pur_price);
    const salePrice = typedPriceOr(newSalePrice, colorDefaults.sale_price);
    const mrpValue = colorDefaults.mrp;

    const colorVariants = variants.filter(v => v.color === color);
    const existingCustom = multiColorCustomSizes[color] || [];
    
    const existsInVariants = colorVariants.some(v => v.size.toLowerCase() === newSize.trim().toLowerCase());
    const existsInCustom = existingCustom.some(c => c.size.toLowerCase() === newSize.trim().toLowerCase());

    if (existsInVariants) {
      toast({ title: "Size Exists", description: "This size already exists. Enter quantity in the grid above.", variant: "destructive" });
      return;
    }

    if (existsInCustom) {
      setMultiColorCustomSizes(prev => ({
        ...prev,
        [color]: prev[color].map(c =>
          c.size.toLowerCase() === newSize.trim().toLowerCase()
            ? { ...c, qty: c.qty + Number(newQty) }
            : c
        )
      }));
    } else {
      setMultiColorCustomSizes(prev => ({
        ...prev,
        [color]: [...(prev[color] || []), {
          id: `custom-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
          size: newSize.trim(),
          qty: Number(newQty),
          pur_price: purPrice,
          sale_price: salePrice,
          mrp: mrpValue,
        }]
      }));
    }

    setNewSize("");
    setNewQty("");
    setNewPurPrice("");
    setNewSalePrice("");
    setNewMrp("");
    setActiveCustomSizeColor(null);
  };

  const removeMultiColorCustomSize = (color: string, id: string) => {
    setMultiColorCustomSizes(prev => ({
      ...prev,
      [color]: (prev[color] || []).filter(c => c.id !== id)
    }));
  };

  if (!product) return null;

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        className="max-w-4xl max-h-[90vh] overflow-auto"
        onKeyDown={handleKeyDown}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <div className="space-y-3 py-2" aria-busy="true" aria-label="Loading sizes">
            <Skeleton className="h-6 w-48" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          </div>
        ) : (
          <>
        <div className="mb-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-lg">{product?.product_name || "…"}</h3>
            {/* Add Colour Button - Prominently at top for multi-color mode */}
            {allowMultiColor && hasMultipleColors && allowAddColor && !showAddColor && (
              <Button
                variant="outline"
                size="sm"
                className="border-dashed border-primary text-primary hover:bg-primary/10"
                onClick={() => setShowAddColor(true)}
              >
                <Plus className="h-4 w-4 mr-1" />
                Add Colour
              </Button>
            )}
          </div>
          {!allowMultiColor && selectedColor && (
            <Badge variant="outline" className="mt-1">{selectedColor}</Badge>
          )}
        </div>

        {/* MULTI-COLOR MODE: Show all colors with their sizes in a vertical grid */}
        {allowMultiColor && hasMultipleColors && (
          <>
            <div className="space-y-4">
              {uniqueColors.map((color, colorIndex) => {
                const colorVariants = variants.filter(v => v.color === color).sort(sortBySize);
                const colorQtyMap = multiColorQty[color] || {};
                const colorCustomSizes = multiColorCustomSizes[color] || [];
                
                // Calculate color total
                const colorTotal = Object.values(colorQtyMap).reduce((sum, qty) => sum + (Number(qty) || 0), 0) +
                                   colorCustomSizes.reduce((sum, c) => sum + c.qty, 0);
                
                return (
                  <div key={color} className="p-3 border rounded-lg bg-muted/30">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="font-semibold">{color}</Badge>
                        {addedColors.includes(color) && (
                          <Badge variant="secondary" className="text-xs bg-amber-200 text-amber-800 dark:bg-amber-800 dark:text-amber-200">New</Badge>
                        )}
                      </div>
                      <span className="text-sm text-muted-foreground">
                        Qty: <span className="font-semibold text-foreground">{colorTotal}</span>
                      </span>
                    </div>
                    
                    {/* Size inputs for this color */}
                    {colorVariants.length > 0 && sizeGroupSectionsOf(colorVariants).map((section, sectionIndex) => (
                      <div key={section.key} className="mb-2">
                        {section.label && (
                          <div className="mb-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                            Size group {section.label}
                            {showGroupPrice && groupPriceText(section.variants) ? (
                              <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-primary" data-testid="size-group-price">
                                {groupPriceText(section.variants)}
                              </span>
                            ) : null}
                          </div>
                        )}
                      <div className="flex gap-3 flex-wrap">
                        {section.variants.map((v, index) => (
                          <div key={v.id} className="flex flex-col items-center gap-1">
                            <span className="text-sm font-medium">{v.size.toLowerCase() === 'free' ? 'Qty' : v.size}</span>
                            <input
                              ref={colorIndex === 0 && sectionIndex === 0 && index === 0 ? firstInputRef : undefined}
                              type="number"
                              min="0"
                              data-size-qty="1"
                              className="w-16 text-center border rounded p-2 bg-background disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60"
                              disabled={!!v.missingSize}
                              title={v.missingSize ? "No stock: this size is not made yet" : undefined}
                              value={colorQtyMap[v.id] || ""}
                              onChange={(e) =>
                                setMultiColorQty(prev => ({
                                  ...prev,
                                  [color]: { ...(prev[color] || {}), [v.id]: e.target.value }
                                }))
                              }
                              placeholder="0"
                            />
                            {showStock && (
                              <span className={`text-xs ${stockForDisplay(v.stock_qty) > 0 ? 'text-green-600' : 'text-red-500'}`}>
                                Stock: {stockForDisplay(v.stock_qty)}
                              </span>
                            )}
                            {renderReservedTag(v.id)}
                            {showSizePrices && (
                              <input
                                type="number"
                                min="0"
                                tabIndex={-1}
                                className="w-16 text-center border rounded p-1 text-xs bg-background"
                                value={(multiColorPrices[color] || {})[v.id] ?? (variantWithPriceOverrides(v, undefined, undefined, (multiColorMrps[color] || {})[v.id]).sale_price || "")}
                                onChange={(e) =>
                                  setMultiColorPrices(prev => ({
                                    ...prev,
                                    [color]: { ...(prev[color] || {}), [v.id]: e.target.value }
                                  }))
                                }
                                placeholder="Price"
                                title="Sale Price"
                              />
                            )}
                            {showSizePrices && (reviewMode || showPurPrice) && (
                              <input
                                type="number"
                                min="0"
                                tabIndex={-1}
                                className="w-16 text-center border rounded p-1 text-xs bg-background border-orange-300"
                                value={(multiColorPurPrices[color] || {})[v.id] ?? (variantWithPriceOverrides(v, undefined, undefined, (multiColorMrps[color] || {})[v.id]).pur_price || "")}
                                onChange={(e) =>
                                  setMultiColorPurPrices(prev => ({
                                    ...prev,
                                    [color]: { ...(prev[color] || {}), [v.id]: e.target.value }
                                  }))
                                }
                                placeholder="Pur₹"
                                title="Purchase Price"
                              />
                            )}
                            {showSizePrices && showMrp && (
                              <input
                                type="number"
                                min="0"
                                tabIndex={-1}
                                className="w-16 text-center border rounded p-1 text-xs bg-background border-sky-300"
                                value={(multiColorMrps[color] || {})[v.id] ?? (v.mrp || "")}
                                onChange={(e) =>
                                  setMultiColorMrps(prev => ({
                                    ...prev,
                                    [color]: { ...(prev[color] || {}), [v.id]: e.target.value }
                                  }))
                                }
                                placeholder="MRP"
                                title="MRP"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                      </div>
                    ))}
                    
                    {/* Custom sizes for this color */}
                    {colorCustomSizes.length > 0 && (
                      <div className="flex gap-2 flex-wrap mb-2">
                        {colorCustomSizes.map((custom) => (
                          <div key={custom.id} className="flex items-center gap-1 bg-amber-50 dark:bg-amber-900/20 px-2 py-1 rounded border border-amber-200 dark:border-amber-800">
                            <span className="text-sm">{custom.size}</span>
                            <span className="text-sm font-semibold">×{custom.qty}</span>
                            {newSizePriceFields && (
                              <span className="text-xs text-muted-foreground">
                                ₹{custom.pur_price} / ₹{custom.sale_price}
                                {showMrp && ` / MRP ₹${custom.mrp}`}
                              </span>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-5 w-5"
                              onClick={() => removeMultiColorCustomSize(color, custom.id)}
                            >
                              <X className="h-3 w-3 text-destructive" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                    
                    {/* Add custom size for this color */}
                    {allowCustomSizes && (
                      <>
                        {activeCustomSizeColor !== color ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-primary"
                            onClick={() => setActiveCustomSizeColor(color)}
                          >
                            <Plus className="h-3 w-3 mr-1" />
                            Add Size
                          </Button>
                        ) : (
                          <div
                            className="flex flex-wrap gap-2 items-end mt-2 p-2 bg-background rounded border"
                            data-size-grid-add-form="size"
                          >
                            <Input
                              placeholder="Size"
                              value={newSize}
                              onChange={(e) => setNewSize(e.target.value)}
                              className="w-20"
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const qtyEl = (e.currentTarget.parentElement?.querySelector(
                                    'input[placeholder="Qty"]',
                                  ) as HTMLInputElement | null);
                                  qtyEl?.focus();
                                  qtyEl?.select();
                                }
                              }}
                            />
                            <Input
                              type="number"
                              min="1"
                              placeholder="Qty"
                              value={newQty}
                              onChange={(e) => setNewQty(e.target.value)}
                              className="w-20"
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  // MRP next (new colours carry their own MRP), then Add.
                                  const mrpInput = e.currentTarget.parentElement?.querySelector<HTMLInputElement>(
                                    'input[data-new-size-mrp="1"]',
                                  );
                                  if (mrpInput) {
                                    mrpInput.focus();
                                    mrpInput.select();
                                    return;
                                  }
                                  handleAddMultiColorCustomSize(color);
                                  return;
                                }
                                if (e.key === "Tab" && !e.shiftKey) {
                                  e.preventDefault();
                                  addMultiColorSizeBtnRef.current?.focus();
                                }
                              }}
                            />
                            {newSizePriceFields && (() => {
                              const colorStart = multiColorNewSizePrices(color);
                              const colorDefaults = pricesForTypedMrp(colorStart, typedPriceOr(newMrp, 0));
                              const addOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleAddMultiColorCustomSize(color);
                                }
                              };
                              return (
                                <>
                                  <Input
                                    type="number"
                                    placeholder={`Pur ₹${colorDefaults.pur_price}`}
                                    title="Purchase Price"
                                    value={newPurPrice}
                                    onChange={(e) => setNewPurPrice(e.target.value)}
                                    onKeyDown={addOnEnter}
                                    className="w-24"
                                  />
                                  <Input
                                    type="number"
                                    placeholder={`Sale ₹${colorDefaults.sale_price}`}
                                    title="Sale Price"
                                    value={newSalePrice}
                                    onChange={(e) => setNewSalePrice(e.target.value)}
                                    onKeyDown={addOnEnter}
                                    className="w-24"
                                  />
                                  {showMrp && (
                                    <Input
                                      type="number"
                                      data-new-size-mrp="1"
                                      placeholder={`MRP ₹${colorStart.mrp}`}
                                      title="MRP"
                                      value={newMrp}
                                      onChange={(e) => setNewMrp(e.target.value)}
                                      onKeyDown={addOnEnter}
                                      className="w-24"
                                    />
                                  )}
                                </>
                              );
                            })()}
                            <Button
                              ref={addMultiColorSizeBtnRef}
                              type="button"
                              size="sm"
                              onClick={() => handleAddMultiColorCustomSize(color)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.stopPropagation();
                                }
                              }}
                            >
                              Add
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setActiveCustomSizeColor(null);
                                setNewSize("");
                                setNewQty("");
                                setNewPurPrice("");
                                setNewSalePrice("");
                                setNewMrp("");
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            
            {/* Add New Color Button for multi-color mode */}
            {allowAddColor && !showAddColor && (
              <div className="mt-4">
                <Button
                  variant="outline"
                  className="border-dashed border-primary text-primary hover:bg-primary/10"
                  onClick={() => setShowAddColor(true)}
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Add Colour
                </Button>
              </div>
            )}
            
            {/* Add New Color Input for multi-color mode */}
            {allowAddColor && showAddColor && (
              <div className="mt-4 p-3 bg-muted/50 rounded-lg border flex flex-wrap gap-2 items-end" data-size-grid-add-form="color">
                <div className="space-y-2">
                  <Label>Color Name *</Label>
                  <Input
                    ref={colorInputRef}
                    placeholder="e.g., BK, RD, BL"
                    value={newColorName}
                    onChange={(e) => setNewColorName(e.target.value.toUpperCase())}
                    className="w-32"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.stopPropagation();
                        handleAddColor();
                        return;
                      }
                      if (e.key === "Tab" && !e.shiftKey) {
                        e.preventDefault();
                        addColorBtnRef.current?.focus();
                      }
                    }}
                  />
                </div>
                <Button
                  ref={addColorBtnRef}
                  type="button"
                  size="sm"
                  onClick={handleAddColor}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") e.stopPropagation();
                  }}
                >
                  Add
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => {
                  setShowAddColor(false);
                  setNewColorName("");
                }}>
                  Cancel
                </Button>
                <p className="text-xs text-muted-foreground w-full">
                  💡 New color variant will be created for this product when you confirm.
                </p>
              </div>
            )}
            
            {/* Total Quantity Summary for multi-color mode */}
            <div className="flex items-center justify-between p-3 bg-muted rounded-lg my-4">
              <span className="font-medium">Total Quantity (All Colors):</span>
              <span className="text-xl font-bold text-primary">
                {totalQty}
              </span>
            </div>
          </>
        )}

        {/* SINGLE-COLOR MODE: Original color selection and grid */}
        {(!allowMultiColor || !hasMultipleColors) && (
          <>
            {/* Color Selection - Show ONLY if multiple colors truly exist (required selection) */}
            {hasMultipleColors && !selectedColor && (
              <div className="mb-4">
                <Label className="mb-2 block">Select Color</Label>
                <div className="flex flex-wrap gap-2 items-center">
                  {uniqueColors.map((color) => (
                    <Button
                      key={color}
                      variant="outline"
                      className="min-w-[80px]"
                      onClick={() => handleColorSelect(color)}
                    >
                      {color}
                      {addedColors.includes(color) && (
                        <Badge variant="secondary" className="ml-1 text-xs bg-amber-200 text-amber-800 dark:bg-amber-800 dark:text-amber-200">New</Badge>
                      )}
                    </Button>
                  ))}
                  
                  {/* Add New Color Button - also show here for multi-color products */}
                  {allowAddColor && !showAddColor && (
                    <Button
                      variant="outline"
                      className="min-w-[80px] border-dashed border-primary text-primary hover:bg-primary/10"
                      onClick={() => setShowAddColor(true)}
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Add Color
                    </Button>
                  )}
                </div>

                {/* Add New Color Input */}
                {showAddColor && (
                  <div className="mt-3 p-3 bg-muted/50 rounded-lg border flex flex-wrap gap-2 items-end" data-size-grid-add-form="color">
                    <div className="space-y-2">
                      <Label>Color Name *</Label>
                      <Input
                        ref={colorInputRef}
                        placeholder="e.g., BK, RD, BL"
                        value={newColorName}
                        onChange={(e) => setNewColorName(e.target.value.toUpperCase())}
                        className="w-32"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.stopPropagation();
                            handleAddColor();
                            return;
                          }
                          if (e.key === "Tab" && !e.shiftKey) {
                            e.preventDefault();
                            addColorBtnRef.current?.focus();
                          }
                        }}
                      />
                    </div>
                    <Button
                      ref={addColorBtnRef}
                      type="button"
                      size="sm"
                      onClick={handleAddColor}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
                      }}
                    >
                      Add
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => {
                      setShowAddColor(false);
                      setNewColorName("");
                    }}>
                      Cancel
                    </Button>
                    <p className="text-xs text-muted-foreground w-full">
                      💡 New color variant will be created for this product when you confirm.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* For single/no color products - show badge if exists, and optional Add Color */}
            {!hasMultipleColors && (
              <div className="mb-4 flex flex-wrap gap-2 items-center">
                {uniqueColors.length === 1 && (
                  <Badge variant="outline">{uniqueColors[0]}</Badge>
                )}
                {/* Optional Add Color for single/no color products when color is enabled */}
                {allowAddColor && !showAddColor && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-dashed border-primary text-primary hover:bg-primary/10"
                    onClick={() => setShowAddColor(true)}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Add Color
                  </Button>
                )}
                {/* Add New Color Input for single/no color products */}
                {allowAddColor && showAddColor && (
                  <div className="w-full mt-2 p-3 bg-muted/50 rounded-lg border flex flex-wrap gap-2 items-end" data-size-grid-add-form="color">
                    <div className="space-y-2">
                      <Label>Color Name *</Label>
                      <Input
                        ref={colorInputRef}
                        placeholder="e.g., BK, RD, BL"
                        value={newColorName}
                        onChange={(e) => setNewColorName(e.target.value.toUpperCase())}
                        className="w-32"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.stopPropagation();
                            handleAddColor();
                            return;
                          }
                          if (e.key === "Tab" && !e.shiftKey) {
                            e.preventDefault();
                            addColorBtnRef.current?.focus();
                          }
                        }}
                      />
                    </div>
                    <Button
                      ref={addColorBtnRef}
                      type="button"
                      size="sm"
                      onClick={handleAddColor}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") e.stopPropagation();
                      }}
                    >
                      Add
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => {
                      setShowAddColor(false);
                      setNewColorName("");
                    }}>
                      Cancel
                    </Button>
                    <p className="text-xs text-muted-foreground w-full">
                      💡 New color variant will be created for this product when you confirm.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Size Grid - Show when color is selected OR product has 0/1 colors */}
            {(selectedColor || !hasMultipleColors) && (
              <>
                {/* Back to color selection button - only for multi-color products */}
                {hasMultipleColors && selectedColor && (
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="mb-2"
                    onClick={() => {
                      setSelectedColor(null);
                      setSizeQty({});
                      setCustomSizes([]);
                    }}
                  >
                    ← Change Color
                  </Button>
                )}

                {/* Show message for new color */}
                {selectedColor && addedColors.includes(selectedColor) && (
                  <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg border border-amber-200 dark:border-amber-800">
                    <p className="text-sm text-amber-800 dark:text-amber-200">
                      💡 This is a new color. Add sizes below to create variants for "{selectedColor}".
                    </p>
                  </div>
                )}

                {/* Existing Variants Grid */}
                {filteredVariants.length > 0 && sizeGroupSectionsOf(filteredVariants).map((section, sectionIndex) => (
                  <div key={section.key} className="mb-4">
                    {section.label && (
                          <div className="mb-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
                            Size group {section.label}
                            {showGroupPrice && groupPriceText(section.variants) ? (
                              <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-primary" data-testid="size-group-price">
                                {groupPriceText(section.variants)}
                              </span>
                            ) : null}
                          </div>
                        )}
                  <div className="flex gap-3 flex-wrap">
                    {section.variants.map((v, index) => (
                      <div key={v.id} className="flex flex-col items-center gap-1">
                        <span className="text-sm font-medium">{v.size.toLowerCase() === 'free' ? 'Qty' : v.size}</span>
                        <input
                          ref={sectionIndex === 0 && index === 0 ? firstInputRef : undefined}
                          type="number"
                          min="0"
                          data-size-qty="1"
                          className="w-16 text-center border rounded p-2 bg-background disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60"
                          disabled={!!v.missingSize}
                          title={v.missingSize ? "No stock: this size is not made yet" : undefined}
                          value={sizeQty[v.id] || ""}
                          onChange={(e) =>
                            setSizeQty({ ...sizeQty, [v.id]: e.target.value })
                          }
                          placeholder="0"
                        />
                        {showStock && (
                          <span className={`text-xs ${stockForDisplay(v.stock_qty) > 0 ? 'text-green-600' : 'text-red-500'}`}>
                            Stock: {stockForDisplay(v.stock_qty)}
                          </span>
                        )}
                        {renderReservedTag(v.id)}
                        {showSizePrices && (
                          <input
                            type="number"
                            min="0"
                            tabIndex={reviewMode ? 0 : -1}
                            className="w-16 text-center border rounded p-1 text-xs bg-background"
                            value={sizePrices[v.id] ?? (variantWithPriceOverrides(v, undefined, undefined, sizeMrps[v.id]).sale_price || "")}
                            onChange={(e) =>
                              setSizePrices({ ...sizePrices, [v.id]: e.target.value })
                            }
                            placeholder="Price"
                            title="Sale Price"
                          />
                         )}
                        {(reviewMode || showPurPrice) && (
                          <input
                            type="number"
                            min="0"
                            tabIndex={reviewMode ? 0 : -1}
                            className="w-16 text-center border rounded p-1 text-xs bg-background border-orange-300"
                            value={sizePurPrices[v.id] ?? (variantWithPriceOverrides(v, undefined, undefined, sizeMrps[v.id]).pur_price || "")}
                            onChange={(e) =>
                              setSizePurPrices({ ...sizePurPrices, [v.id]: e.target.value })
                            }
                            placeholder="Pur₹"
                            title="Purchase Price"
                          />
                        )}
                        {showSizePrices && showMrp && (
                          <input
                            type="number"
                            min="0"
                            tabIndex={-1}
                            className="w-16 text-center border rounded p-1 text-xs bg-background border-sky-300"
                            value={sizeMrps[v.id] ?? (v.mrp || "")}
                            onChange={(e) =>
                              setSizeMrps({ ...sizeMrps, [v.id]: e.target.value })
                            }
                            placeholder="MRP"
                            title="MRP"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  </div>
                ))}

                {/* Custom Sizes List */}
                {customSizes.length > 0 && (
                  <div className="mb-4">
                    <Label className="mb-2 block text-sm font-medium">New Sizes (Will be created)</Label>
                    <div className="flex gap-3 flex-wrap">
                      {customSizes.map((custom) => (
                        <div key={custom.id} className="flex flex-col items-center gap-1 bg-amber-50 dark:bg-amber-900/20 p-2 rounded border border-amber-200 dark:border-amber-800">
                          <div className="flex items-center gap-1">
                            <span className="text-sm font-medium">{custom.size}</span>
                            <Badge variant="secondary" className="text-xs bg-amber-200 text-amber-800 dark:bg-amber-800 dark:text-amber-200">New</Badge>
                          </div>
                          <span className="text-lg font-semibold">{custom.qty}</span>
                          <span className="text-xs text-muted-foreground">
                            ₹{custom.pur_price} / ₹{custom.sale_price}
                            {showMrp && ` / MRP ₹${custom.mrp}`}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={() => removeCustomSize(custom.id)}
                          >
                            <X className="h-3 w-3 text-destructive" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Add Custom Size Section - Show if allowCustomSizes is true OR if new color with no variants */}
                {(allowCustomSizes || (selectedColor && addedColors.includes(selectedColor))) && (
                  <>
                    {!showAddCustom && !(selectedColor && addedColors.includes(selectedColor) && customSizes.length === 0) ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mb-4 border-dashed border-primary text-primary hover:bg-primary/10"
                        onClick={() => setShowAddCustom(true)}
                      >
                        <Plus className="h-4 w-4 mr-1" />
                        Add New Size
                      </Button>
                    ) : (
                      <div className="mb-4 p-3 bg-muted/50 rounded-lg border" data-size-grid-add-form="size">
                        <Label className="mb-2 block text-sm font-medium">Add New Size</Label>
                        <div className="flex flex-wrap gap-2 items-end">
                          <div className="space-y-1">
                            <Label className="text-xs">Size Name *</Label>
                            <Input
                              ref={customSizeInputRef}
                              placeholder="e.g., 8, XL, 42"
                              value={newSize}
                              onChange={(e) => setNewSize(e.target.value)}
                              className="w-24"
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const qtyInput = e.currentTarget
                                    .closest("[data-size-grid-add-form]")
                                    ?.querySelector<HTMLInputElement>('input[placeholder="Qty"]');
                                  qtyInput?.focus();
                                  qtyInput?.select();
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Quantity *</Label>
                            <Input
                              type="number"
                              min="1"
                              placeholder="Qty"
                              value={newQty}
                              onChange={(e) => setNewQty(e.target.value)}
                              className="w-20"
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  // Prefer next price field if present; else Add
                                  const form = e.currentTarget.closest("[data-size-grid-add-form]");
                                  const priceInput = form?.querySelector<HTMLInputElement>(
                                    'input[placeholder^="₹"]',
                                  );
                                  if (priceInput) {
                                    priceInput.focus();
                                    priceInput.select();
                                    return;
                                  }
                                  handleAddCustomSize();
                                  return;
                                }
                                if (e.key === "Tab" && !e.shiftKey) {
                                  // Skip price fields with Tab → land on Add (prices stay mouse/Shift editable)
                                  e.preventDefault();
                                  addCustomSizeBtnRef.current?.focus();
                                }
                              }}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Pur. Price</Label>
                            <Input
                              type="number"
                              placeholder={`₹${pricesForTypedMrp(singleNewSizePrices, typedPriceOr(newMrp, 0)).pur_price}`}
                              value={newPurPrice}
                              onChange={(e) => setNewPurPrice(e.target.value)}
                              className="w-24"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Sale Price</Label>
                            <Input
                              type="number"
                              placeholder={`₹${pricesForTypedMrp(singleNewSizePrices, typedPriceOr(newMrp, 0)).sale_price}`}
                              value={newSalePrice}
                              onChange={(e) => setNewSalePrice(e.target.value)}
                              className="w-24"
                            />
                          </div>
                          {showMrp && (
                            <div className="space-y-1">
                              <Label className="text-xs">MRP</Label>
                              <Input
                                type="number"
                                placeholder={`₹${effectiveMrp}`}
                                value={newMrp}
                                onChange={(e) => setNewMrp(e.target.value)}
                                className="w-24"
                              />
                            </div>
                          )}
                          <Button
                            ref={addCustomSizeBtnRef}
                            type="button"
                            size="sm"
                            onClick={handleAddCustomSize}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") e.stopPropagation();
                            }}
                          >
                            Add
                          </Button>
                          {/* Only show cancel if we have existing variants or custom sizes */}
                          {(filteredVariants.length > 0 || customSizes.length > 0 || !(selectedColor && addedColors.includes(selectedColor))) && (
                            <Button type="button" size="sm" variant="ghost" onClick={() => {
                              setShowAddCustom(false);
                              setNewSize("");
                              setNewQty("");
                              setNewPurPrice("");
                              setNewSalePrice("");
                              setNewMrp("");
                            }}>
                              Cancel
                            </Button>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-2">
                          💡 New size variant will be created for this product when you confirm.
                        </p>
                      </div>
                    )}
                  </>
                )}

                {filteredVariants.length > 0 && (
                  <div className={`grid ${showSizePrices ? 'grid-cols-2' : 'grid-cols-1'} gap-3 mb-4`}>
                    {showSizePrices && (
                      <div className="space-y-2">
                        <Label className="text-xs text-muted-foreground">Sale Price (editable per size above)</Label>
                      </div>
                    )}
                    <div className="space-y-2">
                      <Label>GST %</Label>
                      <Input
                        type="number"
                        value={product.gst_per || 0}
                        readOnly
                        className="bg-muted"
                      />
                    </div>
                  </div>
                )}

                {/* Total Quantity Summary */}
                <div className="flex items-center justify-between p-3 bg-muted rounded-lg mb-4">
                  <span className="font-medium">Total Quantity:</span>
                  <span className="text-xl font-bold text-primary">
                    {totalQty}
                  </span>
                </div>
              </>
            )}
          </>
        )}
          </>
        )}

        <div className="flex justify-end gap-2 items-center">
          {enterAdvancesSize && (
            <p className="mr-auto text-xs text-muted-foreground">
              Enter next size · Ctrl+A add
            </p>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel (Esc)
          </Button>
        {/* Multi-color mode confirm button */}
          {!isLoading && allowMultiColor && hasMultipleColors && (enterAdvancesSize || totalQty > 0) && (
            <Button type="button" data-size-grid-add="" onClick={handleConfirm}>
              {enterAdvancesSize ? "Add (Ctrl+A)" : reviewMode ? "Add to Bill (Ctrl+A / Enter)" : "Confirm (Enter)"}
            </Button>
          )}
          {/* Single-color mode confirm button - show when in single-color mode (either disabled multi-color OR single-color product) */}
          {!isLoading && (!allowMultiColor || !hasMultipleColors) && (selectedColor || !hasMultipleColors) && (filteredVariants.length > 0 || customSizes.length > 0) && (
            <Button type="button" data-size-grid-add="" onClick={handleConfirm}>
              {enterAdvancesSize ? "Add (Ctrl+A)" : reviewMode ? "Add to Bill (Ctrl+A / Enter)" : "Confirm (Enter)"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
