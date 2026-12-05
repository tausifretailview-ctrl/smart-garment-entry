import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Cheque no. and date on a "Record payment" dialog. They go into the receipt voucher's
 * description (" | Cheque No: …, Date: …", as Accounts → Customer Payment writes it) and on the
 * receipt's WhatsApp message (KS Footwear, Dec 2026).
 */
export function ChequeDetailsInputs({
  chequeNumber,
  chequeDate,
  onChequeNumberChange,
  onChequeDateChange,
}: {
  chequeNumber: string;
  /** yyyy-MM-dd */
  chequeDate: string;
  onChequeNumberChange: (v: string) => void;
  onChequeDateChange: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3" data-testid="cheque-details">
      <div>
        <Label htmlFor="payment-cheque-number">Cheque No.</Label>
        <Input
          id="payment-cheque-number"
          value={chequeNumber}
          onChange={(e) => onChequeNumberChange(e.target.value)}
          placeholder="Cheque number"
          autoComplete="off"
        />
      </div>
      <div>
        <Label htmlFor="payment-cheque-date">Cheque Date</Label>
        <Input id="payment-cheque-date" type="date" value={chequeDate} onChange={(e) => onChequeDateChange(e.target.value)} />
      </div>
    </div>
  );
}
