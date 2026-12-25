const TOLERANCE = 0.01;

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export type PosUpdateCreditPlan = {
  /** Credit the bill already holds (row S/R or live CN vouchers, whichever is larger). */
  heldCredit: number;
  /** Run release_sale_credit before the bill is rewritten. */
  release: boolean;
  /** sale_return_adjust written with the bill update. */
  headerSaleReturnAdjust: number;
  /** Apply S/R + Cr credit through apply_pos_credit after the update (as a new bill does). */
  applyCredit: boolean;
  /** Pass the exchange excess to applyPosBillCredit (only when nothing was released). */
  passExchangeExcess: boolean;
  /**
   * S/R kept on the bill row as it is (not taken from the customer's credit notes again).
   * applyPosBillCredit gets only the S/R above this amount.
   */
  keptOnRow: number;
};

/**
 * POS full edit (Save / Mix on an existing bill): decide what happens to the
 * S/R + Cr credit already applied to the bill.
 *
 * Credit that is unchanged stays on the bill and is not taken from the
 * customer's returns again. Before this, every edit of a bill with S/R ran
 * the S/R consume a second time: the return was already used by this bill,
 * so the save failed with "no available credit notes" after the items had
 * been rewritten, or it silently used up another pending return.
 */
export function planPosUpdateCredit(params: {
  customerId: string | null | undefined;
  previousCustomerId: string | null | undefined;
  storedSaleReturnAdjust: number;
  liveCreditNoteAdjust: number;
  saleReturnAdjust: number;
  creditApplied: number;
}): PosUpdateCreditPlan {
  const customerId = String(params.customerId || "").trim() || null;
  const previousCustomerId = String(params.previousCustomerId || "").trim() || null;
  const stored = Math.max(0, roundMoney(params.storedSaleReturnAdjust));
  const live = Math.max(0, roundMoney(params.liveCreditNoteAdjust));
  const heldCredit = Math.max(stored, live);
  const nextSr = Math.max(0, roundMoney(params.saleReturnAdjust));
  const nextCredit = roundMoney(nextSr + Math.max(0, roundMoney(params.creditApplied)));
  // S/R stored on the row with no credit-note voucher behind it: a same-bill exchange return
  // saved on a walk-in bill (or a mobile linked only at save). That return is already tied to
  // this bill, so it is not in any customer's credit pool. Before, picking a customer on edit
  // (or any change to S/R / Cr) released it and asked the customer's credit notes for it:
  // none there, so the bill went Partial with the S/R as balance (VELVET POS/26-27/4441 with
  // SR/26-27/466, 25 Dec 2026).
  const rowStored = Math.max(0, roundMoney(stored - live));

  if (!customerId) {
    // Walk-in: the same-bill return is stored directly on the row (as on a new bill).
    // Credit vouchers left from a customer who was removed from the bill go back to them.
    return {
      heldCredit,
      release: !!previousCustomerId && heldCredit > TOLERANCE,
      headerSaleReturnAdjust: nextSr,
      applyCredit: false,
      passExchangeExcess: false,
      keptOnRow: nextSr,
    };
  }

  const customerChanged = previousCustomerId !== customerId;
  const changed = customerChanged || Math.abs(nextCredit - heldCredit) > TOLERANCE;
  if (!changed) {
    return {
      heldCredit,
      release: false,
      headerSaleReturnAdjust: heldCredit,
      applyCredit: false,
      passExchangeExcess: false,
      keptOnRow: heldCredit,
    };
  }

  // Row-stored S/R stays on the row (up to the new S/R). Only credit-note credit is released
  // and only the S/R + Cr above what stays is applied from the customer's credit notes.
  const keptOnRow = roundMoney(Math.min(rowStored, nextSr));
  const release = live > TOLERANCE;
  return {
    heldCredit,
    release,
    // apply_pos_credit adds the credit to the row; writing it here would double it.
    headerSaleReturnAdjust: keptOnRow,
    applyCredit: nextCredit - keptOnRow > TOLERANCE,
    // A released bill's earlier exchange consume is not given back by the release,
    // so consuming the excess again would take it twice. With S/R kept on the row the
    // exchange return is already this bill's, so there is no excess to take either.
    passExchangeExcess: !release && keptOnRow <= TOLERANCE,
    keptOnRow,
  };
}
