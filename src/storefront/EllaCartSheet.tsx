import { thumbImgProps } from "@/lib/photoThumbs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { validateEnquiryInput } from "@/lib/storefrontEnquiry";
import { formatStorefrontPrice } from "@/lib/storefrontStock";
import {
  checkShopOfferCode,
  loadShopperPerks,
  checkStorefrontOnlinePayment,
  checkStorefrontRazorpayPaid,
  markStorefrontOrderUnpaid,
  createStorefrontPaymentLink,
  createStorefrontRazorpayOrder,
  verifyStorefrontRazorpayPayment,
  type StorefrontOnlinePayment,
  type StorefrontRazorpayOrder,
  requestOrderWhatsAppConfirmation,
  submitStorefrontOrder,
  type StorefrontOnlineGateway,
} from "./storefrontClient";
import { EllaUpiPayBlock } from "./EllaUpiPayBlock";
import { loadRazorpayCheckout, openRazorpayCheckout, razorpayTestRequested } from "./razorpayCheckout";
import {
  ellaCartCount,
  ellaCartSummaryText,
  ellaCartTotal,
  removeEllaCartLine,
  updateEllaCartQty,
  type EllaCartLine,
} from "./ellaCart";
import {
  ELLA_ADVANCE_PERCENT,
  buildEllaOrderMessage,
  ellaAdvanceAmount,
  ellaHasMadeToOrder,
  ellaOrderDueLater,
  ellaPayableNow,
  isValidUpiReference,
  validateEllaOrderDetails,
  type EllaCustomerDetails,
  type EllaPaymentMethod,
} from "./ellaOrder";
import {
  ellaOrderSavings,
  ellaRedeemablePoints,
  normalizeShopperMobile,
  offerHasWebsiteDiscount,
  shopperAppUrl,
  type StorefrontOffer,
  type StorefrontPerks,
} from "./ellaPerks";
import { useLockBodyScroll } from "./ellaLockBody";
import { loadSavedShopper, saveShopperDetails, shopperKeyFor } from "./websiteShopper";
import { buildEllaOrderWhatsAppText, ellaShopWhatsAppUrl, openEllaWhatsApp } from "./ellaWhatsApp";
import {
  clearCheckoutDraft,
  clearSavedWebsiteOrder,
  gatewayReturnSaysPaid,
  isPhoneBrowser,
  readCheckoutDraft,
  readSavedWebsiteOrder,
  writeCheckoutDraft,
  writeSavedWebsiteOrder,
} from "./websiteCheckout";

type Step = "bag" | "details" | "payment" | "done";

export function EllaCartSheet({
  slug,
  shopName,
  shopWhatsApp,
  upiId,
  upiBusinessName,
  cart,
  onCartChange,
  onClose,
  onOrderPlaced,
}: {
  slug: string;
  shopName: string;
  shopWhatsApp?: string | null;
  upiId?: string | null;
  upiBusinessName?: string | null;
  cart: EllaCartLine[];
  onCartChange: (next: EllaCartLine[]) => void;
  onClose: () => void;
  /** After an order is saved (the store shows "My orders" for this shopper). */
  onOrderPlaced?: () => void;
}) {
  useLockBodyScroll(true);
  // The phone often reloads the store when the shopper comes back from paying. An order placed
  // just before opens on "Order placed" again; a checkout on its way keeps its details and step.
  const [savedOrder] = useState(() => readSavedWebsiteOrder(slug));
  const [draft] = useState(() => (savedOrder ? null : readCheckoutDraft(slug)));
  const [rawStep, setStep] = useState<Step>(savedOrder ? "done" : draft?.step ?? "bag");
  // A restored checkout waits on the bag until the bag itself is back (it reloads after the page).
  const step: Step = (rawStep === "details" || rawStep === "payment") && cart.length === 0 ? "bag" : rawStep;
  // A shopper who ordered from this phone/computer before gets their details filled in.
  const [saved] = useState(() => loadSavedShopper(slug));
  const [customerName, setCustomerName] = useState(draft?.customerName || saved?.customerName || "");
  const [customerPhone, setCustomerPhone] = useState(draft?.customerPhone || saved?.customerPhone || "");
  const [address, setAddress] = useState(draft?.address || saved?.address || "");
  const [pincode, setPincode] = useState(draft?.pincode || saved?.pincode || "");
  const [method, setMethod] = useState<EllaPaymentMethod>("upi");
  const [upiReference, setUpiReference] = useState("");
  const upiReferenceRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderRef, setOrderRef] = useState(savedOrder?.ref ?? "");
  const [orderWaHref, setOrderWaHref] = useState<string | null>(savedOrder?.waHref ?? null);
  // Shop with its own payment gateway (Razorpay / PhonePe): each order gets a payment page that
  // opens Google Pay / PhonePe / Paytm. Without one, the order's QR / UPI ID (apps refuse a plain
  // UPI ID opened from a website: NPCI allows that only for verified merchants).
  const [onlinePay, setOnlinePay] = useState<StorefrontOnlinePayment | null>(null);
  const gateway: StorefrontOnlineGateway | null = onlinePay?.gateway ?? null;
  // Razorpay popup (Standard Checkout) for the order just placed; reopened by "Pay ₹X".
  const [rzpOrder, setRzpOrder] = useState<StorefrontRazorpayOrder | null>(savedOrder?.razorpay ?? null);
  const [payError, setPayError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [paidTest, setPaidTest] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [paymentUrl, setPaymentUrl] = useState<string | null>(savedOrder?.paymentUrl ?? null);
  const [paidAmount, setPaidAmount] = useState(savedOrder?.amount ?? 0);
  const [linkFailed, setLinkFailed] = useState(false);
  const [paidOnGateway, setPaidOnGateway] = useState(
    () => Boolean(savedOrder?.paid) || (Boolean(savedOrder?.paymentUrl) && gatewayReturnSaysPaid(window.location.search)),
  );
  const [upiCopied, setUpiCopied] = useState(false);
  // Paying the copied UPI ID by hand is a normal UPI payment and goes through for any UPI ID.
  const copyUpiId = async () => {
    if (!upiId) return;
    try {
      await navigator.clipboard.writeText(upiId);
      setUpiCopied(true);
      window.setTimeout(() => setUpiCopied(false), 2500);
    } catch {
      window.prompt("Copy this UPI ID", upiId);
    }
  };
  const onPhone = useMemo(() => isPhoneBrowser(typeof navigator === "undefined" ? "" : navigator.userAgent), []);
  const [perks, setPerks] = useState<StorefrontPerks | null>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [offer, setOffer] = useState<StorefrontOffer | null>(null);
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  const [checkingCode, setCheckingCode] = useState(false);

  const subtotal = useMemo(() => ellaCartTotal(cart), [cart]);
  const count = ellaCartCount(cart);
  const hasMto = useMemo(() => ellaHasMadeToOrder(cart), [cart]);
  const mobile = normalizeShopperMobile(customerPhone);
  const savings = useMemo(
    () => ellaOrderSavings({ subtotal, offer, perks, usePoints }),
    [subtotal, offer, perks, usePoints],
  );
  const total = savings.payable;
  const payNow = ellaPayableNow(total, method);
  const dueLater = ellaOrderDueLater(total, method);
  const pointsOffer = ellaRedeemablePoints(Math.max(0, subtotal - savings.codeDiscount), perks);
  const appUrl = shopperAppUrl(
    perks?.appSubdomain ?? null,
    String(import.meta.env.VITE_CUSTOMER_PAGE_DOMAIN ?? ""),
  );

  // Points live on the mobile number (same customer in the ERP and the app).
  useEffect(() => {
    if (!mobile) {
      setPerks(null);
      setUsePoints(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void loadShopperPerks(slug, mobile).then((next) => {
        if (!cancelled) setPerks(next);
      });
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [slug, mobile]);

  const applyCode = async () => {
    const code = codeInput.trim().toUpperCase();
    if (!code) return;
    setCheckingCode(true);
    setCodeMessage(null);
    const result = await checkShopOfferCode(slug, code);
    setCheckingCode(false);
    if (result.status === "valid") {
      setOffer(result.offer);
      const off = ellaOrderSavings({ subtotal, offer: result.offer, perks: null, usePoints: false }).codeDiscount;
      if (!offerHasWebsiteDiscount(result.offer)) {
        setCodeMessage(`${result.offer.title || "Offer"} added. The shop applies it on your bill.`);
      } else if (off <= 0 && result.offer.minOrder) {
        setCodeMessage(`Add items worth ${formatStorefrontPrice(result.offer.minOrder)} or more to use this code.`);
      } else {
        setCodeMessage(`${result.offer.title || "Offer"} applied.`);
      }
    } else {
      setOffer(null);
      setCodeMessage(
        result.status === "invalid"
          ? "This code is not valid or has ended."
          : "Could not check the code right now. Mention it on WhatsApp and the shop will apply it.",
      );
    }
  };

  // Closing after an order was placed forgets it, so the bag opens normally next time.
  const closeSheet = useCallback(() => {
    if (step === "done") clearSavedWebsiteOrder(slug);
    clearCheckoutDraft(slug);
    onClose();
  }, [step, slug, onClose]);

  useEffect(() => {
    let cancelled = false;
    // ?paytest=1 on the store page: try the shop's Razorpay TEST keys (no real money).
    // Kept for this tab, because opening a product changes the address (?paytest=0 turns it off).
    const test = razorpayTestRequested(window.location.search, window.sessionStorage);
    void checkStorefrontOnlinePayment(slug, { test }).then((next) => {
      if (!cancelled) setOnlinePay(next);
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Keep the checkout for this tab while it is on its way, so a reload after paying loses nothing.
  useEffect(() => {
    if (rawStep !== "details" && rawStep !== "payment") return;
    writeCheckoutDraft(slug, { step: rawStep, customerName, customerPhone, address, pincode, savedAt: Date.now() });
  }, [slug, rawStep, customerName, customerPhone, address, pincode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeSheet]);

  const customer: EllaCustomerDetails = { customerName, customerPhone, address, pincode };

  const goToDetails = () => {
    if (cart.length === 0) return;
    if (subtotal <= 0) {
      setError("Cart total is unavailable — please enquire instead.");
      return;
    }
    setError(null);
    setStep("details");
  };

  const goToPayment = () => {
    const checked = validateEnquiryInput({
      customerName,
      customerPhone,
      message: ellaCartSummaryText(cart),
      productId: cart.length === 1 ? cart[0].productId : null,
    });
    if (checked.ok === false) {
      setError(checked.error);
      return;
    }
    if (!mobile) {
      setError("Please enter a valid 10-digit mobile number");
      return;
    }
    if (address.trim().length < 10) {
      setError("Please enter a full delivery address");
      return;
    }
    if (!/^\d{6}$/.test(pincode.trim())) {
      setError("Please enter a valid 6-digit PIN code");
      return;
    }
    setError(null);
    setStep("payment");
  };

  // Paid: only now is it an order for the shopper; the bag empties.
  const markPaid = () => {
    setPaidOnGateway(true);
    setPayError(null);
    const last = readSavedWebsiteOrder(slug);
    if (last) writeSavedWebsiteOrder(slug, { ...last, paid: true });
    onCartChange([]);
  };

  // Back from the payment page paid (link / PhonePe), or the popup was paid before a reload.
  useEffect(() => {
    if (step !== "done" || paidOnGateway) return;
    const razorpayId = savedOrder?.razorpay?.orderId;
    if (!razorpayId) return;
    let cancelled = false;
    void checkStorefrontRazorpayPaid(slug, razorpayId).then((paid) => {
      if (!cancelled && paid) markPaid();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (paidOnGateway && savedOrder && !savedOrder.paid) markPaid();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** "Place order & pay" saved but not paid: no "Order placed" until the money is in. */
  const payPending = step === "done" && !paidOnGateway && Boolean(rzpOrder || paymentUrl);
  const backToBag = () => {
    clearSavedWebsiteOrder(slug);
    setRzpOrder(null);
    setPaymentUrl(null);
    setPayError(null);
    setStep("bag");
  };

  const openRazorpay = (order: StorefrontRazorpayOrder, ref: string, contact: string) => {
    setPayError(null);
    const opened = openRazorpayCheckout({
      keyId: order.keyId,
      orderId: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name || shopName,
      description: `Order ${ref}`,
      prefill: { name: customerName.trim(), contact: contact.replace(/\D/g, "").slice(-10) },
      onSuccess: async (response) => {
        setVerifying(true);
        const result = await verifyStorefrontRazorpayPayment({ slug, ...response });
        setVerifying(false);
        if (result.ok === false) {
          setPayError(`${result.error}. If money was taken, send the payment screenshot on WhatsApp.`);
          return;
        }
        setPaidTest(result.test);
        markPaid();
      },
      // Closed without paying: the "Payment not completed" panel already says so.
      onDismiss: () => setPayError(null),
      onFailed: (message) => setPayError(message),
    });
    if (!opened) setPayError("The payment window did not open. Please check your connection and tap Pay again.");
  };

  /**
   * `online`: the shop has a payment gateway — the order is saved first (holds the stock), then
   * a payment page for it opens (Google Pay / PhonePe / Paytm / cards); the gateway tells the shop
   * when it is paid. `manual`: the shopper paid the QR / UPI ID and types the UPI reference.
   */
  const placeOrder = async (mode: "online" | "manual" = "manual") => {
    setError(null);
    const online = mode === "online" && gateway !== null && payNow > 0;
    const detailsCheck = validateEllaOrderDetails(customer, payNow > 0 && !online ? method : "cod", upiReference);
    if (detailsCheck.ok === false) {
      setError(detailsCheck.error);
      // The bottom bar can hide the message: take the shopper to the UPI reference box instead.
      if (payNow > 0 && !online && !isValidUpiReference(upiReference)) {
        upiReferenceRef.current?.focus();
        upiReferenceRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      return;
    }
    const message = buildEllaOrderMessage({ cart, total, method, customer, upiReference, savings, payOnline: online });
    const checked = validateEnquiryInput({
      customerName,
      customerPhone: mobile ?? customerPhone,
      message,
      productId: cart.length === 1 ? cart[0].productId : null,
    });
    if (checked.ok === false) {
      setError(checked.error);
      return;
    }
    setSubmitting(true);
    const shopperKey = saved?.key ?? shopperKeyFor(slug);
    try {
      // Holds the stock of every size until the shop bills or cancels the order (Order Book).
      const result = await submitStorefrontOrder({
        slug,
        customerName: checked.value.customerName,
        customerPhone: checked.value.customerPhone,
        message: checked.value.message ?? message,
        productId: checked.value.productId,
        lines: cart.map((line) => ({
          productId: line.productId,
          variantId: line.variantId,
          qty: line.qty,
          madeToOrder: line.madeToOrder,
        })),
        shopper: { key: shopperKey, address: address.trim(), pincode: pincode.trim() },
        // Hidden until paid only when the live payment function understands it (else Booked, as before).
        payOnline: online && onlinePay?.awaiting === true,
      });
      if (!result.ok) {
        setError(
          result.status === 429
            ? "Too many requests. Please try again later."
            : result.error || "Could not place the order",
        );
        return;
      }
      const ref = `EN-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${String(count).padStart(2, "0")}`;
      const waHref = ellaShopWhatsAppUrl(
        buildEllaOrderWhatsAppText({ shopName, orderRef: ref, cart, total, method, customer, upiReference, savings }),
        shopWhatsApp,
      );
      requestOrderWhatsAppConfirmation({
        slug,
        customerPhone: checked.value.customerPhone,
        message: checked.value.message ?? "",
        orderRef: ref,
        lines: cart.map((line) => ({
          productId: line.productId,
          code: line.code,
          size: line.size,
          qty: line.qty,
          priceLabel: line.priceLabel,
        })),
      });
      saveShopperDetails(slug, {
        key: shopperKey,
        customerName: checked.value.customerName,
        customerPhone: checked.value.customerPhone,
        address: address.trim(),
        pincode: pincode.trim(),
      });
      onOrderPlaced?.();
      clearCheckoutDraft(slug);
      setOrderRef(ref);
      setOrderWaHref(waHref);
      if (online && onlinePay?.checkout === "standard") {
        // Razorpay popup on this page; if it cannot start, the payment page below is used.
        const started = await createStorefrontRazorpayOrder({
          slug,
          customerPhone: checked.value.customerPhone,
          message: checked.value.message ?? message,
          orderRef: ref,
          test: onlinePay.test,
        });
        if (started.ok && (await loadRazorpayCheckout())) {
          writeSavedWebsiteOrder(slug, {
            ref,
            waHref,
            paymentUrl: null,
            amount: payNow,
            savedAt: Date.now(),
            razorpay: started.order,
          });
          setRzpOrder(started.order);
          setPaidAmount(payNow);
          setStep("done");
          openRazorpay(started.order, ref, checked.value.customerPhone);
          return;
        }
      }
      if (online) {
        // Saved with the shop: now the bag can go, and a reload still shows this order.
        const link = await createStorefrontPaymentLink({
          slug,
          customerPhone: checked.value.customerPhone,
          message: checked.value.message ?? message,
          orderRef: ref,
          returnUrl: `${window.location.origin}${window.location.pathname}`,
        });
        const url = link.ok ? link.paymentUrl : null;
        writeSavedWebsiteOrder(slug, { ref, waHref, paymentUrl: url, amount: payNow, savedAt: Date.now() });
        setPaymentUrl(url);
        setPaidAmount(payNow);
        setLinkFailed(!url);
        if (!url) {
          // No payment page at all: the shop gets it as Booked and the shopper pays by QR.
          // Always tell the server, also for an order already saved as Booked: that update is what
          // pops the "New website order" alert in the ERP (the INSERT alert waits for payment).
          await markStorefrontOrderUnpaid({
            slug,
            customerPhone: checked.value.customerPhone,
            message: checked.value.message ?? message,
          });
          onCartChange([]);
        }
        setStep("done");
        if (url) window.location.href = url;
      } else {
        setStep("done");
        openEllaWhatsApp(waHref);
      }
    } catch {
      setError("Could not place the order. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const heading =
    step === "details" ? "Your details" : step === "payment" ? "Payment" : step === "done" ? (payPending ? "Complete payment" : "Order placed") : "Your bag";

  return (
    <>
      <button type="button" className="ella-scrim" aria-label="Close bag" onClick={closeSheet} />
      <section
        className="ella-sheet ella-sheet-tall"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ella-cart-title"
      >
        <div className="ella-sheet-scroll">
          <div className="ella-sheet-head">
            <div>
              <div className="ella-eyebrow">Bag</div>
              <h2 id="ella-cart-title" className="ella-display ella-sheet-name">
                {heading}
              </h2>
            </div>
            <button type="button" className="ella-close" onClick={closeSheet} aria-label="Close">
              ×
            </button>
          </div>

          {step !== "done" ? (
            <ol className="ella-steps" aria-label="Checkout progress">
              {(["bag", "details", "payment"] as Step[]).map((id, index) => (
                <li
                  key={id}
                  className={`ella-step${step === id ? " ella-step-active" : ""}${
                    (["bag", "details", "payment"] as Step[]).indexOf(step) > index ? " ella-step-done" : ""
                  }`}
                >
                  <span className="ella-step-n">{index + 1}</span>
                  {id === "bag" ? "Bag" : id === "details" ? "Details" : "Payment"}
                </li>
              ))}
            </ol>
          ) : null}

          {step === "bag" ? (
            <>
              {cart.length === 0 ? (
                <div className="ella-empty-bag">
                  <p className="ella-empty-inline">Your bag is empty.</p>
                  <button type="button" className="ella-btn" onClick={closeSheet}>
                    Continue shopping
                  </button>
                </div>
              ) : (
                <ul className="ella-cart-list">
                  {cart.map((line) => (
                    <li key={line.key} className="ella-cart-line">
                      {line.image ? (
                        <img className="ella-cart-thumb" {...thumbImgProps(line.image)} alt="" loading="lazy" />
                      ) : (
                        <div className="ella-cart-thumb ella-cart-thumb-ph" />
                      )}
                      <div className="ella-cart-meta">
                        <div className="ella-display ella-cart-name">{line.name}</div>
                        <div className="ella-eyebrow">
                          {line.code}
                          {line.size ? ` · Size ${line.size}` : ""}
                        </div>
                        {line.priceLabel ? <div className="ella-price">{line.priceLabel}</div> : null}
                        <div className="ella-cart-line-foot">
                          <div className="ella-qty-controls ella-qty-controls-inline">
                            <button
                              type="button"
                              className="ella-qty-btn"
                              aria-label="Decrease quantity"
                              onClick={() => onCartChange(updateEllaCartQty(cart, line.key, line.qty - 1))}
                            >
                              −
                            </button>
                            <span className="ella-qty-value">{line.qty}</span>
                            <button
                              type="button"
                              className="ella-qty-btn"
                              aria-label="Increase quantity"
                              disabled={line.maxQty != null && line.qty >= line.maxQty}
                              onClick={() => onCartChange(updateEllaCartQty(cart, line.key, line.qty + 1))}
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            className="ella-link-underline"
                            onClick={() => onCartChange(removeEllaCartLine(cart, line.key))}
                          >
                            Remove
                          </button>
                        </div>
                        {line.maxQty != null && line.maxQty <= 3 ? (
                          <div className="ella-stock-note ella-stock-note-low">
                            Only {line.maxQty} left in this size
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {cart.length > 0 ? (
                <>
                  <div className="ella-cart-total">
                    <span>Total</span>
                    <span className="ella-price">{formatStorefrontPrice(subtotal) || "—"}</span>
                  </div>
                  {error ? <p className="ella-error">{error}</p> : null}
                  <div className="ella-form-actions">
                    <button type="button" className="ella-btn" onClick={goToDetails} disabled={subtotal <= 0}>
                      Continue to details
                    </button>
                  </div>
                </>
              ) : null}
            </>
          ) : null}

          {step === "details" ? (
            <form
              className="ella-form"
              onSubmit={(e) => {
                e.preventDefault();
                goToPayment();
              }}
            >
              <label>
                <span>Name</span>
                <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} required autoComplete="name" />
              </label>
              <label>
                <span>Mobile number (WhatsApp)</span>
                <input
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  required
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="10-digit mobile"
                />
              </label>
              <p className="ella-form-note">
                Your bill, reward points and offers are kept on this number.
                {perks?.pointsEnabled && perks.points > 0
                  ? ` You have ${perks.points} reward points.`
                  : ""}
              </p>
              <label>
                <span>Delivery address</span>
                <textarea
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  rows={3}
                  required
                  autoComplete="street-address"
                />
              </label>
              <label>
                <span>PIN code</span>
                <input
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  required
                  inputMode="numeric"
                  autoComplete="postal-code"
                />
              </label>
              {error ? <p className="ella-error">{error}</p> : null}
              <div className="ella-form-actions">
                <button type="submit" className="ella-btn">
                  Continue to payment
                </button>
                <button type="button" className="ella-btn ella-btn-outline" onClick={() => setStep("bag")}>
                  Back to bag
                </button>
              </div>
            </form>
          ) : null}

          {step === "payment" ? (
            <>
              <div className="ella-cart-total">
                <span>
                  {count} {count === 1 ? "piece" : "pieces"}
                </span>
                <span className="ella-price">{formatStorefrontPrice(subtotal)}</span>
              </div>

              <div className="ella-perks">
                <div className="ella-utr-field">
                  <span>Offer code</span>
                  <div className="ella-code-row">
                    <input
                      value={codeInput}
                      onChange={(e) => {
                        setCodeInput(e.target.value.toUpperCase().slice(0, 40));
                        if (offer) setOffer(null);
                        setCodeMessage(null);
                      }}
                      placeholder="Code from the shop's app or message"
                      aria-label="Offer code"
                      autoCapitalize="characters"
                    />
                    <button
                      type="button"
                      className="ella-btn ella-btn-outline"
                      disabled={checkingCode || !codeInput.trim()}
                      onClick={() => void applyCode()}
                    >
                      {checkingCode ? "Checking" : "Apply"}
                    </button>
                  </div>
                </div>
                {codeMessage ? <p className="ella-form-note">{codeMessage}</p> : null}

                {perks?.pointsEnabled && perks.points > 0 ? (
                  pointsOffer.points > 0 ? (
                    <label className="ella-points-toggle">
                      <input type="checkbox" checked={usePoints} onChange={(e) => setUsePoints(e.target.checked)} />
                      <span>
                        Use {pointsOffer.points} of your {perks.points} reward points (
                        {formatStorefrontPrice(pointsOffer.amount)} off)
                      </span>
                    </label>
                  ) : (
                    <p className="ella-form-note">
                      You have {perks.points} reward points. They can be used on a bigger order or at the shop.
                    </p>
                  )
                ) : null}
              </div>

              <div className="ella-pay-options" role="radiogroup" aria-label="Payment method">
                <PayOption
                  id="upi"
                  active={method === "upi"}
                  title={gateway ? "Pay online" : "UPI — pay now"}
                  body={
                    gateway
                      ? onlinePay?.checkout === "standard"
                        ? "Google Pay, PhonePe, Paytm, card or net banking in a secure Razorpay window. The shop sees your payment at once."
                        : "Google Pay, PhonePe, Paytm or card on a secure payment page. The shop sees your payment at once."
                      : onPhone
                        ? "Save the QR and scan it from your gallery in any UPI app, or pay the UPI ID. Then type the UPI reference."
                        : "Scan the QR with any UPI app, then type the UPI reference so the shop can verify it."
                  }
                  amount={formatStorefrontPrice(total)}
                  onPick={setMethod}
                />
                {hasMto ? (
                  <PayOption
                    id="advance"
                    active={method === "advance"}
                    title={`${ELLA_ADVANCE_PERCENT}% advance`}
                    body="For made-to-order pieces. The balance is payable before dispatch."
                    amount={formatStorefrontPrice(ellaAdvanceAmount(total))}
                    onPick={setMethod}
                  />
                ) : null}
              </div>

              {!gateway || payNow <= 0 || showQr ? (
                <>
                  <EllaUpiPayBlock
                    upiId={upiId}
                    upiBusinessName={upiBusinessName || shopName}
                    amount={payNow}
                    note={`Order ${cart.map((l) => l.code).join(",")}`.slice(0, 40)}
                    saveQr={onPhone}
                  />
                  {upiId && payNow > 0 ? (
                    <button type="button" className="ella-btn ella-btn-outline ella-copy-upi" onClick={() => void copyUpiId()}>
                      {upiCopied ? "UPI ID copied" : `Copy UPI ID ${upiId}`}
                    </button>
                  ) : null}
                  <label className="ella-utr-field">
                    <span>UPI reference number</span>
                    <input
                      ref={upiReferenceRef}
                      value={upiReference}
                      onChange={(e) => setUpiReference(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 24))}
                      inputMode="numeric"
                      placeholder="12-digit UTR from your payment app"
                      required
                    />
                  </label>
                </>
              ) : null}

              <div className="ella-pay-summary">
                {savings.codeDiscount > 0 ? (
                  <div>
                    <span>Offer {savings.offerCode}</span>
                    <span>-{formatStorefrontPrice(savings.codeDiscount)}</span>
                  </div>
                ) : null}
                {savings.pointsAmount > 0 ? (
                  <div>
                    <span>{savings.pointsRedeemed} reward points</span>
                    <span>-{formatStorefrontPrice(savings.pointsAmount)}</span>
                  </div>
                ) : null}
                {savings.codeDiscount > 0 || savings.pointsAmount > 0 ? (
                  <div>
                    <span>Order total</span>
                    <span>{formatStorefrontPrice(total)}</span>
                  </div>
                ) : null}
                <div>
                  <span>To pay now</span>
                  <span className="ella-price">{formatStorefrontPrice(payNow) || "—"}</span>
                </div>
                {dueLater > 0 ? (
                  <div>
                    <span>Balance before dispatch</span>
                    <span>{formatStorefrontPrice(dueLater)}</span>
                  </div>
                ) : null}
              </div>

              {gateway && payNow > 0 ? (
                <div className="ella-online-pay">
                  <button
                    type="button"
                    className="ella-btn ella-online-pay-btn"
                    disabled={submitting}
                    onClick={() => void placeOrder("online")}
                  >
                    {submitting ? "Opening payment page" : `Place order & pay ${formatStorefrontPrice(payNow)}`}
                  </button>
                  <p className="ella-form-note">
                    {onlinePay?.checkout === "standard"
                      ? "Your order is saved first, then a secure Razorpay window opens with Google Pay, PhonePe, Paytm, cards and net banking."
                      : "Your order is saved first, then the payment page opens with Google Pay, PhonePe, Paytm and other UPI apps."}
                    {onlinePay?.test ? " Test mode: no real money." : ""}
                  </p>
                  {upiId && !showQr ? (
                    <button type="button" className="ella-link-underline ella-online-pay-alt" onClick={() => setShowQr(true)}>
                      Pay by UPI QR / UPI ID instead
                    </button>
                  ) : null}
                </div>
              ) : null}
              {error ? <p className="ella-error">{error}</p> : null}

              {/* Stays at the bottom of the screen: after paying, the shopper must not have to
                  scroll past the QR to find "I have paid — place order". */}
              <div className={`ella-form-actions${!gateway || payNow <= 0 || showQr ? " ella-pay-actions" : ""}`}>
                {!gateway || payNow <= 0 || showQr ? (
                  <button
                    type="button"
                    className={gateway && payNow > 0 ? "ella-btn ella-btn-outline" : "ella-btn"}
                    disabled={submitting}
                    onClick={() => void placeOrder("manual")}
                  >
                    {submitting ? "Placing order" : payNow > 0 ? "I have paid — place order" : "Place order"}
                  </button>
                ) : null}
                <button type="button" className="ella-btn ella-btn-outline" onClick={() => setStep("details")}>
                  Back
                </button>
              </div>
            </>
          ) : null}

          {payPending ? (
            <div className="ella-success ella-pay-pending" role="status">
              <div className="ella-display ella-success-title">
                {verifying ? "Checking your payment…" : "Payment not completed"}
              </div>
              <p>
                Your order is not placed yet. It is placed as soon as{" "}
                {paidAmount > 0 ? formatStorefrontPrice(paidAmount) : "the amount"} is paid, and your pieces are kept
                for you for 30 minutes.
                {rzpOrder?.test ? " (Test mode: use Razorpay test cards or UPI success@razorpay.)" : ""}
              </p>
              {payError ? (
                <p className="ella-error" role="alert">
                  {payError}
                </p>
              ) : null}
              <div className="ella-form-actions">
                {rzpOrder ? (
                  <button
                    type="button"
                    className="ella-btn"
                    disabled={verifying}
                    onClick={() => openRazorpay(rzpOrder, orderRef, mobile ?? customerPhone)}
                  >
                    {verifying ? "Checking payment" : `Pay ${paidAmount > 0 ? formatStorefrontPrice(paidAmount) : "now"}`}
                  </button>
                ) : paymentUrl ? (
                  <a className="ella-btn" href={paymentUrl}>
                    Pay {paidAmount > 0 ? formatStorefrontPrice(paidAmount) : "now"}
                  </a>
                ) : null}
                <button type="button" className="ella-btn ella-btn-outline" disabled={verifying} onClick={backToBag}>
                  Back to bag
                </button>
              </div>
            </div>
          ) : null}

          {step === "done" && !payPending ? (
            <div className="ella-success" role="status">
              <div className="ella-display ella-success-title">Thank you</div>
              {paidOnGateway ? (
                <p>
                  Order {orderRef} is paid{paidAmount > 0 ? ` (${formatStorefrontPrice(paidAmount)})` : ""}. The shop
                  sees the payment and confirms on WhatsApp.
                  {paidTest || rzpOrder?.test ? " (Test payment: no real money was taken.)" : ""}
                </p>
              ) : linkFailed ? (
                <>
                  <p>
                    Order {orderRef} is saved with the shop, but the payment page did not open. Pay{" "}
                    {paidAmount > 0 ? formatStorefrontPrice(paidAmount) : "the amount"} by the QR or UPI ID below and send
                    the payment screenshot on WhatsApp.
                  </p>
                  <EllaUpiPayBlock
                    upiId={upiId}
                    upiBusinessName={upiBusinessName || shopName}
                    amount={paidAmount}
                    note={`Order ${orderRef}`}
                    saveQr={onPhone}
                  />
                </>
              ) : (
                <p>
                  Order {orderRef} is in. We will mark payment verified once your UPI reference lands — usually within an hour on working days.
                </p>
              )}
              <p className="ella-form-note">
                Your details are saved on this device for next time. See this order and its bill any time under My orders.
              </p>
              <div className="ella-track">
                {[
                  ["Order placed", "Created in Ezzy ERP"],
                  paidOnGateway
                    ? ["Payment verified", rzpOrder?.test || paidTest ? "Test payment (no money)" : "Paid online, confirmed by Razorpay"]
                    : ["Payment verified", "Studio checks the bank feed"],
                  ["Packed at studio", "Stock moved out of your size"],
                  ["Dispatched", "Tracking sent on WhatsApp"],
                ].map(([title, body], index) => (
                  <div
                    key={title}
                    className={`ella-track-row${index === 0 || (index === 1 && paidOnGateway) ? " ella-track-row-done" : ""}`}
                  >
                    <span className="ella-track-dot" aria-hidden />
                    <span>
                      <span className="ella-display ella-track-title">{title}</span>
                      <span className="ella-track-body">{body}</span>
                    </span>
                  </div>
                ))}
              </div>
              {appUrl ? (
                <p className="ella-form-note">
                  Once the shop makes your bill, it shows in the {shopName || "shop"} app with your reward points and
                  offers.{" "}
                  <a className="ella-link-underline" href={appUrl} target="_blank" rel="noreferrer">
                    Open the app
                  </a>
                </p>
              ) : null}
              {orderWaHref ? (
                <div className="ella-wa-confirm">
                  <p>
                    {linkFailed
                      ? "After paying, send the order with your payment screenshot on WhatsApp so the shop can confirm it faster."
                      : "Send your order details to the studio on WhatsApp so we can confirm it faster."}
                  </p>
                  <a className="ella-btn ella-btn-wa" href={orderWaHref} target="_blank" rel="noreferrer">
                    <WhatsAppMark />
                    Send order on WhatsApp
                  </a>
                </div>
              ) : null}
              <div className="ella-form-actions">
                <button
                  type="button"
                  className={orderWaHref ? "ella-btn ella-btn-outline" : "ella-btn"}
                  onClick={() => {
                    clearSavedWebsiteOrder(slug);
                    onCartChange([]);
                    onClose();
                  }}
                >
                  Continue shopping
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}

function PayOption({
  id,
  active,
  disabled,
  title,
  body,
  amount,
  onPick,
}: {
  id: EllaPaymentMethod;
  active: boolean;
  disabled?: boolean;
  title: string;
  body: string;
  amount: string;
  onPick: (next: EllaPaymentMethod) => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      className={`ella-pay-option${active ? " ella-pay-option-active" : ""}`}
      onClick={() => onPick(id)}
    >
      <span className="ella-pay-radio" aria-hidden />
      <span className="ella-pay-copy">
        <span className="ella-pay-head">
          <span className="ella-display ella-pay-title">{title}</span>
          <span className="ella-pay-amount">{amount}</span>
        </span>
        <span className="ella-pay-body">{body}</span>
      </span>
    </button>
  );
}

export function WhatsAppMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2c-5.46 0-9.9 4.44-9.9 9.9 0 1.75.46 3.45 1.32 4.95L2 22l5.3-1.38a9.9 9.9 0 0 0 4.74 1.2h.01c5.46 0 9.9-4.44 9.9-9.9S17.5 2 12.04 2Zm5.8 14.1c-.25.7-1.43 1.33-1.98 1.38-.53.05-1.02.24-3.45-.72-2.9-1.14-4.74-4.1-4.88-4.29-.14-.19-1.16-1.54-1.16-2.94s.73-2.09.99-2.37c.26-.29.57-.36.76-.36l.54.01c.17 0 .41-.07.64.49.24.57.8 1.97.87 2.11.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.37-.43.5-.14.14-.29.29-.12.57.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.41.29.14.45.12.62-.07.17-.19.72-.84.91-1.13.19-.29.38-.24.64-.14.26.09 1.66.78 1.94.93.29.14.48.21.55.33.07.12.07.69-.18 1.39Z" />
    </svg>
  );
}
