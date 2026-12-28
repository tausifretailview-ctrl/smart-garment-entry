package com.ezzyerp.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Leads app: "From contacts" when adding a lead (src/lib/pickContact.ts). Opens the phone's own
 * contact picker; Android then lets the app read only the one number that was picked, so no
 * contacts permission is asked.
 */
@CapacitorPlugin(name = "LeadsContacts")
public class LeadsContactsPlugin extends Plugin {

  @PluginMethod
  public void pick(PluginCall call) {
    try {
      startActivityForResult(call, new Intent(Intent.ACTION_PICK, Phone.CONTENT_URI), "picked");
    } catch (ActivityNotFoundException e) {
      call.reject("This phone has no contacts app.");
    }
  }

  @ActivityCallback
  private void picked(PluginCall call, ActivityResult result) {
    if (call == null) return;
    Uri uri = result.getResultCode() == Activity.RESULT_OK && result.getData() != null ? result.getData().getData() : null;
    JSObject out = new JSObject();
    if (uri == null) {
      out.put("cancelled", true);
      call.resolve(out);
      return;
    }
    String[] columns = { Phone.DISPLAY_NAME, Phone.NUMBER };
    try (Cursor c = getContext().getContentResolver().query(uri, columns, null, null, null)) {
      if (c == null || !c.moveToFirst()) {
        call.reject("The contact could not be read.");
        return;
      }
      out.put("name", c.getString(0) == null ? "" : c.getString(0));
      out.put("number", c.getString(1) == null ? "" : c.getString(1));
      call.resolve(out);
    } catch (Exception e) {
      call.reject("The contact could not be read.");
    }
  }
}
