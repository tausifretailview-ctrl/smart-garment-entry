/**
 * Meta's own sign-up window (Embedded Signup): the shop signs in with Facebook, picks its business and
 * number, and Meta hands back a code. Meta's script loads only when a shop opens the connect card.
 */
interface MetaSdk {
  init(options: Record<string, unknown>): void;
  login(done: (response: { authResponse?: { code?: string } | null }) => void, options: Record<string, unknown>): void;
}
type MetaWindow = Window & { FB?: MetaSdk; fbAsyncInit?: () => void };

const SDK_URL = "https://connect.facebook.net/en_US/sdk.js";
let sdk: Promise<MetaSdk> | null = null;

export function loadMetaSdk(appId: string, version: string): Promise<MetaSdk> {
  sdk ??= new Promise<MetaSdk>((resolve, reject) => {
    const w = window as MetaWindow;
    w.fbAsyncInit = () => {
      if (!w.FB) return;
      w.FB.init({ appId, version, autoLogAppEvents: false, xfbml: false });
      resolve(w.FB);
    };
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.onerror = () => {
      sdk = null;
      script.remove();
      reject(new Error("Facebook could not be opened. Turn off the ad blocker for this page, then try again"));
    };
    document.head.appendChild(script);
  });
  return sdk;
}

export interface MetaSignupResult {
  code: string;
  wabaId?: string;
  phoneNumberId?: string;
  businessId?: string;
}

/** The window was closed before the last step. */
export class SignupCancelled extends Error {}

const isMeta = (origin: string) => {
  try {
    const host = new URL(origin).hostname;
    return host === "facebook.com" || host.endsWith(".facebook.com");
  } catch {
    return false;
  }
};

/** Call straight from the click: a browser blocks the window otherwise. */
export function openMetaSignup(fb: MetaSdk, configId: string): Promise<MetaSignupResult> {
  return new Promise((resolve, reject) => {
    let picked: Omit<MetaSignupResult, "code"> | null = null;
    let problem = "";
    const onMessage = (e: MessageEvent) => {
      if (!isMeta(e.origin) || typeof e.data !== "string") return;
      let msg: { type?: string; event?: string; data?: Record<string, string> };
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg?.type !== "WA_EMBEDDED_SIGNUP") return;
      if (msg.data?.waba_id) {
        picked = { wabaId: msg.data.waba_id, phoneNumberId: msg.data.phone_number_id, businessId: msg.data.business_id };
      }
      if (msg.data?.error_message) problem = msg.data.error_message;
    };
    window.addEventListener("message", onMessage);
    fb.login(
      (response) => {
        const code = response.authResponse?.code;
        // The picked account is announced just before or after the window closes; without it the server
        // reads it from the key.
        setTimeout(
          () => {
            window.removeEventListener("message", onMessage);
            if (code) resolve({ code, ...(picked ?? {}) });
            else reject(problem ? new Error(problem) : new SignupCancelled("The Meta window was closed before the last step"));
          },
          code && !picked ? 1500 : 0,
        );
      },
      {
        config_id: configId,
        response_type: "code",
        override_default_response_type: true,
        // Lets a shop keep the number that is open in its WhatsApp Business app.
        extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" },
      },
    );
  });
}
