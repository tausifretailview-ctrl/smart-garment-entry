import { useEffect, useState } from "react";
import { Copy, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useOrganization } from "@/contexts/OrganizationContext";
import { waAppLink } from "@/lib/orgPwaManifest";
import { WA_APP_NAME } from "@/lib/waApp";

/** "Phone app": the QR code and link that open this shop's WhatsApp phone app (Ezzy Messages). */
export function WhatsAppPhoneAppButton({ size = "default", className }: { size?: "default" | "sm"; className?: string }) {
  const { currentOrganization } = useOrganization();
  const slug = currentOrganization?.slug;
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState("");
  const link = slug ? waAppLink(slug) : "";

  useEffect(() => {
    if (!open || !link) return;
    let cancelled = false;
    void import("qrcode")
      .then((m) => m.default.toDataURL(link, { width: 440, margin: 1 }))
      .then((url) => !cancelled && setQr(url))
      .catch(() => undefined); // the link below still works
    return () => {
      cancelled = true;
    };
  }, [open, link]);

  if (!slug) return null;
  const copy = () =>
    void navigator.clipboard.writeText(link).then(
      () => toast.success("Link copied"),
      () => toast.error("Could not copy. Select the link and copy it."),
    );

  return (
    <>
      <Button type="button" variant="outline" size={size} className={className} onClick={() => setOpen(true)}>
        <Smartphone className="mr-2 h-4 w-4" />
        Phone app
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md" data-testid="wa-phone-app-dialog">
          <DialogHeader>
            <DialogTitle>{WA_APP_NAME}: WhatsApp on your phone</DialogTitle>
            <DialogDescription>
              See sent messages and their analysis, link WhatsApp again with a code when it logs out, and send bulk messages where Bulk WhatsApp is on.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-3">
            <div className="flex h-[220px] w-[220px] items-center justify-center rounded-lg border bg-white p-1">
              {qr && <img src={qr} alt="QR code of the phone app link" className="h-full w-full" />}
            </div>
            <ol className="w-full list-decimal space-y-1 pl-5 text-sm">
              <li>Scan this with the phone&apos;s camera.</li>
              <li>Log in with your Ezzy ERP login.</li>
              <li>Tap Install the app to keep its icon on the phone.</li>
            </ol>
            <div className="flex w-full items-center gap-2">
              <span className="min-w-0 flex-1 select-all break-all rounded-md border bg-muted px-3 py-2 font-mono text-xs">{link}</span>
              <Button type="button" variant="outline" size="sm" onClick={copy}>
                <Copy className="mr-2 h-4 w-4" />
                Copy
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
