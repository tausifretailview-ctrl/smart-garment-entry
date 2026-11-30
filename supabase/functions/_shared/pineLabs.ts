/**
 * Pine Labs card machine (Plutus Smart) — Cloud Based Integration, V1.
 * Source: developer.pinelabs.com/in/instore/cloud-integration and /environments (read 30 Nov 2026).
 *
 * The billing app posts the bill to Pine Labs' cloud (UploadBilledTransaction) and gets a Plutus
 * Transaction Reference ID (PTRN). The cashier opens it on the machine (Payments app → Cloud Based
 * Transaction → Get Open Transaction; with one open bill the machine shows "Confirm Amount?"), the
 * customer pays by card / UPI on the machine, and the app reads the result (GetCloudBasedTxnStatus).
 * An open request can be cancelled (CancelTransaction).
 *
 * Pure logic only (no Deno / browser imports): used by the pine-labs-terminal edge function and by
 * the app, and unit-tested from src.
 *
 * To confirm on Pine Labs' UAT account (their docs do not list these): the response codes while a
 * bill is still waiting on the machine. classifyPineLabsStatus treats anything it does not know as
 * "pending", so an unknown code never marks a bill paid or failed by mistake.
 */
export type PineLabsEnvironment = "uat" | "production";

export const PINE_LABS_BASE_URL: Record<PineLabsEnvironment, string> = {
  uat: "https://www.plutuscloudserviceuat.in:8201",
  production: "https://www.plutuscloudservice.in:8201",
};

export const PINE_LABS_PATH = {
  upload: "/API/CloudBasedIntegration/V1/UploadBilledTransaction",
  status: "/API/CloudBasedIntegration/V1/GetCloudBasedTxnStatus",
  cancel: "/API/CloudBasedIntegration/V1/CancelTransaction",
} as const;

export type PineLabsAction = keyof typeof PINE_LABS_PATH;

export function pineLabsUrl(env: PineLabsEnvironment, action: PineLabsAction): string {
  return `${PINE_LABS_BASE_URL[env === "production" ? "production" : "uat"]}${PINE_LABS_PATH[action]}`;
}

/** What the cashier pressed. AllowedPaymentMode: 0 all modes on the machine, 1 card, 10 UPI sale. */
export type PineLabsMode = "card" | "upi" | "any";
export const PINE_LABS_MODE_CODE: Record<PineLabsMode, string> = { any: "0", card: "1", upi: "10" };

/** Rupees → paise (Pine Labs amounts are in paise). Throws on a non-positive or non-finite amount. */
export function rupeesToPaise(amount: number): number {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) throw new Error("Amount must be more than 0");
  return Math.round(n * 100);
}

const digitsOrText = (v: string): number | string => (/^\d{1,15}$/.test(v) ? Number(v) : v);

export type PineLabsCredentials = {
  merchantId: string;
  securityToken: string;
  storeId: string;
  /** The machine's POS / Client ID; optional when the store has one machine. */
  clientId?: string | null;
};

export type PineLabsUploadInput = PineLabsCredentials & {
  transactionNumber: string;
  sequenceNumber?: number;
  mode: PineLabsMode;
  /** Rupees. */
  amount: number;
  cashier?: string | null;
  autoCancelMinutes?: number | null;
};

/** Body of UploadBilledTransaction (documented field names and types). */
export function buildPineLabsUpload(input: PineLabsUploadInput): Record<string, unknown> {
  const paise = rupeesToPaise(input.amount);
  const body: Record<string, unknown> = {
    TransactionNumber: input.transactionNumber,
    SequenceNumber: input.sequenceNumber ?? 1,
    AllowedPaymentMode: PINE_LABS_MODE_CODE[input.mode] ?? PINE_LABS_MODE_CODE.any,
    Amount: paise,
    MerchantID: digitsOrText(input.merchantId.trim()),
    SecurityToken: input.securityToken.trim(),
    StoreId: digitsOrText(input.storeId.trim()),
    TotalInvoiceAmount: paise,
  };
  const cashier = (input.cashier ?? "").trim();
  if (cashier) body.UserID = cashier.slice(0, 30);
  const clientId = (input.clientId ?? "").trim();
  if (clientId) body.ClientId = digitsOrText(clientId);
  const minutes = Math.floor(Number(input.autoCancelMinutes) || 0);
  if (minutes > 0) body.AutoCancelDurationInMinutes = Math.min(60, minutes);
  return body;
}

/** Body of GetCloudBasedTxnStatus. */
export function buildPineLabsStatus(c: PineLabsCredentials, ptrn: number, transactionNumber?: string | null): Record<string, unknown> {
  const body: Record<string, unknown> = {
    MerchantID: digitsOrText(c.merchantId.trim()),
    SecurityToken: c.securityToken.trim(),
    StoreId: digitsOrText(c.storeId.trim()),
    PlutusTransactionReferenceID: ptrn,
  };
  const clientId = (c.clientId ?? "").trim();
  if (clientId) body.ClientId = digitsOrText(clientId);
  if (transactionNumber) body.TransactionNumber = transactionNumber;
  return body;
}

/** Body of CancelTransaction (only works while the request is still open). */
export function buildPineLabsCancel(c: PineLabsCredentials, ptrn: number, amountRupees: number): Record<string, unknown> {
  const body: Record<string, unknown> = {
    MerchantID: digitsOrText(c.merchantId.trim()),
    SecurityToken: c.securityToken.trim(),
    StoreId: digitsOrText(c.storeId.trim()),
    PlutusTransactionReferenceID: ptrn,
    Amount: rupeesToPaise(amountRupees),
  };
  const clientId = (c.clientId ?? "").trim();
  if (clientId) body.ClientId = digitsOrText(clientId);
  return body;
}

/**
 * The bill's own reference sent to Pine Labs: unique per attempt, letters and digits only,
 * at most 20 characters. Prefix (branch code) + yyMMddHHmmss + 2 random digits.
 */
export function buildPineLabsTransactionNumber(prefix: string | null | undefined, now: Date, random: number): string {
  const p = String(prefix ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    String(now.getFullYear()).slice(-2) + pad(now.getMonth() + 1) + pad(now.getDate()) +
    pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
  const tail = pad(Math.floor(Math.abs(random) * 100) % 100);
  return `${p}${stamp}${tail}`;
}

export type PineLabsResponse = {
  ResponseCode?: number | string | null;
  ResponseMessage?: string | null;
  PlutusTransactionReferenceID?: number | string | null;
  TransactionData?: Array<{ Tag?: string | null; Value?: unknown }> | null;
};

/** Upload answer: the PTRN when accepted (ResponseCode 0), else the reason. */
export function readPineLabsUpload(r: PineLabsResponse | null | undefined): { ok: true; ptrn: number } | { ok: false; message: string } {
  const code = Number(r?.ResponseCode);
  const ptrn = Number(r?.PlutusTransactionReferenceID);
  if (code === 0 && Number.isFinite(ptrn) && ptrn > 0) return { ok: true, ptrn };
  return { ok: false, message: String(r?.ResponseMessage || "Pine Labs did not accept the bill").trim() };
}

export type PineLabsTxnState = "pending" | "approved" | "failed" | "cancelled";

/**
 * Where the payment stands, from a GetCloudBasedTxnStatus answer.
 *  approved : ResponseCode 0 with an APPROVED message (documented: "TXN APPROVED").
 *  cancelled: voided or cancelled (documented: 1008 "TXN VOIDED").
 *  failed   : a message that says it cannot go on (invalid / declined / failed / expired / not found).
 *  pending  : anything else — still waiting on the machine. Unknown codes stay pending.
 */
export function classifyPineLabsStatus(r: PineLabsResponse | null | undefined): PineLabsTxnState {
  const code = Number(r?.ResponseCode);
  const msg = String(r?.ResponseMessage ?? "").toUpperCase().replace(/[\s_]+/g, " ").trim();
  const flat = msg.replace(/ /g, "");
  if (code === 0 && flat.includes("APPROVED")) return "approved";
  if (/VOID|CANCEL/.test(flat)) return "cancelled";
  if (/INVALID|DECLIN|FAIL|EXPIRE|NOTFOUND|TIMEDOUT|TIMEOUT|REJECT|ERROR/.test(flat)) return "failed";
  return "pending";
}

export type PineLabsPayment = {
  paymentMode: string | null;
  /** Rupees as reported by the machine (text; formats differ by mode). */
  amount: string | null;
  rrn: string | null;
  approvalCode: string | null;
  tid: string | null;
  mid: string | null;
  cardNumber: string | null;
  cardType: string | null;
  invoiceNumber: string | null;
  batchNumber: string | null;
  acquirerName: string | null;
};

/** The payment details of an approved status answer (tags are matched without spaces or case). */
export function readPineLabsPayment(r: PineLabsResponse | null | undefined): PineLabsPayment {
  const tags = new Map<string, string>();
  for (const t of r?.TransactionData ?? []) {
    const key = String(t?.Tag ?? "").replace(/[\s_]+/g, "").toLowerCase();
    if (key && t?.Value != null && !tags.has(key)) tags.set(key, String(t.Value).trim());
  }
  const get = (...keys: string[]) => {
    for (const k of keys) {
      const v = tags.get(k);
      if (v) return v;
    }
    return null;
  };
  return {
    paymentMode: get("paymentmode", "paymenmode"),
    amount: get("amount"),
    rrn: get("rrn"),
    approvalCode: get("approvalcode"),
    tid: get("tid", "banktid"),
    mid: get("mid", "bankmid"),
    cardNumber: get("cardnumber"),
    cardType: get("cardtype"),
    invoiceNumber: get("invoicenumber", "invoice"),
    batchNumber: get("batchnumber"),
    acquirerName: get("acquirername"),
  };
}

/** POS payment method for a machine payment mode ("CARD", "UPISALE", "UPI BHARAT QR" …). */
export function posMethodForPineLabsMode(paymentMode: string | null | undefined, asked: PineLabsMode): "card" | "upi" {
  const m = String(paymentMode ?? "").toUpperCase();
  if (/UPI|QR|PHONEPE|BHARAT/.test(m)) return "upi";
  if (/CARD|EMI|DEBIT|CREDIT/.test(m)) return "card";
  return asked === "upi" ? "upi" : "card";
}
