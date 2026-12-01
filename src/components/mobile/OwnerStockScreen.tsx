import { useScreenStep } from "@/hooks/useScreenStep";
import { OwnerStockOverview } from "./OwnerStockOverview";
import { OwnerStockProductDetail } from "./OwnerStockProductDetail";
import { mobilePageScrollWithNavClass } from "@/lib/mobileShell";
import { cn } from "@/lib/utils";

type Screen = "overview" | "detail";

const StockScroll = ({ children }: { children: React.ReactNode }) => (
  <div className={cn(mobilePageScrollWithNavClass, "bg-muted/30")}>{children}</div>
);

export const OwnerStockScreen = () => {
  // The product screen is a history step (?product=<id>): the phone's Back returns to the list.
  const productStep = useScreenStep("product");
  const selectedProductId = productStep.value;
  const screen: Screen = selectedProductId ? "detail" : "overview";

  const handleViewProduct = (productId: string) => productStep.open(productId);

  if (screen === "detail" && selectedProductId) {
    return (
      <StockScroll>
        <OwnerStockProductDetail
          productId={selectedProductId}
          onBack={productStep.close}
        />
      </StockScroll>
    );
  }

  return (
    <StockScroll>
      <OwnerStockOverview onViewProduct={handleViewProduct} />
    </StockScroll>
  );
};
