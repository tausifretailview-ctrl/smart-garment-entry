package com.ezzyerp.app;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  /**
   * Safety: if remote shell never calls SplashScreen.hide() (offline / load fail),
   * dismiss native splash so errorPath / WebView is visible instead of a stuck blue screen.
   */
  @Override
  public void onCreate(Bundle savedInstanceState) {
    // Leads app: "From contacts" (its own plugin, so it must be known before the page loads).
    if (getPackageName().endsWith(".leads")) registerPlugin(LeadsContactsPlugin.class);
    super.onCreate(savedInstanceState);
    keepDesignedTextSize();
    new Handler(Looper.getMainLooper()).postDelayed(() -> {
      try {
        if (getBridge() != null) {
          getBridge()
            .eval(
              "try{window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.SplashScreen&&window.Capacitor.Plugins.SplashScreen.hide();}catch(e){}",
              null
            );
        }
      } catch (Exception ignored) {
        // Bridge may not be ready; ignore.
      }
    }, 18_000);
  }

  /**
   * Dispatch, Leads and Ezzy Messages apps: the WebView scales all text by the phone's Font size setting, so with a large
   * font the order cards, tabs and search box were cut off (Tausif, 28 Dec 2026). These
   * screens are laid out for a phone already, so they keep their own text size.
   */
  private void keepDesignedTextSize() {
    try {
      String app = getPackageName();
      if (!(app.endsWith(".dispatch") || app.endsWith(".leads") || app.endsWith(".whatsapp")) || getBridge() == null) return;
      WebView webView = getBridge().getWebView();
      if (webView != null) webView.getSettings().setTextZoom(100);
    } catch (Exception ignored) {
      // Keep the phone's text size if the WebView is not ready.
    }
  }
}
