import { useEffect, useState } from "react";
import { formatStorefrontPrice } from "@/lib/storefrontStock";
import { loadStorefrontShopper } from "./storefrontClient";
import { shopperAppUrl } from "./ellaPerks";
import { useLockBodyScroll } from "./ellaLockBody";
import {
  forgetShopper,
  loadSavedShopper,
  shopperOrderStatusLabel,
  type ShopperAccount,
  type ShopperOrder,
} from "./websiteShopper";

function orderDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function OrderCard({ order }: { order: ShopperOrder }) {
  const bill = order.bill;
  const balance = bill ? Math.max(0, Math.round(bill.amount - bill.paid)) : 0;
  const cancelled = order.status === "closed" && !bill;
  return (
    <li className={`ella-order-card${cancelled ? " ella-order-card-off" : ""}`}>
      <div className="ella-order-head">
        <span className="ella-eyebrow">{orderDate(order.createdAt)}</span>
        <span className="ella-order-status">{shopperOrderStatusLabel(order.status, Boolean(bill))}</span>
      </div>
      {order.items.length > 0 ? (
        <ul className="ella-order-items">
          {order.items.map((item, index) => (
            <li key={index}>
              {item.name}
              {item.colour ? ` · ${item.colour}` : ""}
              {item.size ? ` · Size ${item.size}` : ""}
              <span className="ella-order-qty"> × {item.qty}</span>
            </li>
          ))}
        </ul>
      ) : order.itemsText ? (
        <p className="ella-order-items-text">{order.itemsText}</p>
      ) : null}
      <dl className="ella-order-money">
        {order.total !== null ? (
          <>
            <dt>Order total</dt>
            <dd>{formatStorefrontPrice(order.total)}</dd>
          </>
        ) : null}
        {order.payment ? (
          <>
            <dt>Payment</dt>
            <dd>{order.payment}</dd>
          </>
        ) : null}
        {!bill && order.paidNow ? (
          <>
            <dt>Paid at order</dt>
            <dd>{formatStorefrontPrice(order.paidNow)}</dd>
          </>
        ) : null}
        {!bill && order.dueLater ? (
          <>
            <dt>Due later</dt>
            <dd>{formatStorefrontPrice(order.dueLater)}</dd>
          </>
        ) : null}
        {bill ? (
          <>
            <dt>Bill</dt>
            <dd>
              {bill.number}
              {bill.date ? ` · ${orderDate(bill.date)}` : ""}
            </dd>
            <dt>Bill amount</dt>
            <dd>{formatStorefrontPrice(bill.amount)}</dd>
            <dt>Paid</dt>
            <dd>{formatStorefrontPrice(bill.paid)}</dd>
            <dt>Balance</dt>
            <dd className={balance > 0 ? "ella-order-due" : undefined}>
              {balance > 0 ? formatStorefrontPrice(balance) : "Nil"}
            </dd>
          </>
        ) : null}
      </dl>
    </li>
  );
}

/** "My orders": the shopper's details and the orders placed from this phone / computer. */
export function EllaOrdersSheet({
  slug,
  shopName,
  onForget,
  onClose,
}: {
  slug: string;
  shopName: string;
  onForget: () => void;
  onClose: () => void;
}) {
  useLockBodyScroll(true);
  const [saved] = useState(() => loadSavedShopper(slug));
  const [account, setAccount] = useState<ShopperAccount | null>(null);
  const [loading, setLoading] = useState(Boolean(saved));

  useEffect(() => {
    if (!saved) return;
    let cancelled = false;
    void loadStorefrontShopper(slug, saved.key).then((next) => {
      if (cancelled) return;
      setAccount(next);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, saved]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const appUrl = shopperAppUrl(account?.appSubdomain ?? null, String(import.meta.env.VITE_CUSTOMER_PAGE_DOMAIN ?? ""));
  const name = account?.name || saved?.customerName || "";
  const phone = account?.phone || saved?.customerPhone || "";
  const address = account?.address || saved?.address || "";
  const pincode = account?.pincode || saved?.pincode || "";

  return (
    <>
      <button type="button" className="ella-scrim" aria-label="Close my orders" onClick={onClose} />
      <section className="ella-sheet ella-sheet-tall" role="dialog" aria-modal="true" aria-labelledby="ella-orders-title">
        <div className="ella-sheet-scroll">
          <div className="ella-sheet-head">
            <div>
              <div className="ella-eyebrow">{name ? `Hi ${name.split(" ")[0]}` : "Account"}</div>
              <h2 id="ella-orders-title" className="ella-display ella-sheet-name">
                My orders
              </h2>
            </div>
            <button type="button" className="ella-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>

          {!saved ? (
            <p className="ella-form-note">
              Orders you place on this phone or computer show here, with payment and bill details. Your name, mobile
              and address are filled in for you next time.
            </p>
          ) : (
            <>
              <div className="ella-shopper-card">
                <div className="ella-display ella-track-title">{name}</div>
                <div className="ella-track-body">{phone}</div>
                {address ? (
                  <div className="ella-track-body">
                    {address}
                    {pincode ? ` – ${pincode}` : ""}
                  </div>
                ) : null}
              </div>

              {loading ? <p className="ella-form-note">Loading your orders…</p> : null}
              {!loading && account && account.orders.length === 0 ? (
                <p className="ella-empty-inline">No orders yet.</p>
              ) : null}
              {!loading && !account ? (
                <p className="ella-form-note">
                  Your past orders will show here from your next order. Your details are saved on this device.
                </p>
              ) : null}
              {account && account.orders.length > 0 ? (
                <ul className="ella-order-list">
                  {account.orders.map((order) => (
                    <OrderCard key={order.id} order={order} />
                  ))}
                </ul>
              ) : null}
            </>
          )}

          {appUrl ? (
            <p className="ella-form-note">
              All your bills from {shopName || "the shop"} (in the shop and online), payments and reward points are in
              the {shopName || "shop"} app. Log in with your mobile number.{" "}
              <a className="ella-link-underline" href={appUrl} target="_blank" rel="noreferrer">
                Open the app
              </a>
            </p>
          ) : null}

          {saved ? (
            <div className="ella-form-actions">
              <button
                type="button"
                className="ella-btn ella-btn-outline"
                onClick={() => {
                  forgetShopper(slug);
                  onForget();
                  onClose();
                }}
              >
                Not you? Forget me on this device
              </button>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
