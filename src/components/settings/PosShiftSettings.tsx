import { useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { Input } from "@/components/ui/input";
import { SettingsField, SettingsGrid, SettingsSection, SettingsToggle } from "@/components/settings/settingsLayout";
import { cleanCounterNames, readPosShiftSettings, toPosShiftSettingsRow } from "@/lib/data/posShifts";

type Props = {
  saleSettings: unknown;
  onChange: (next: ReturnType<typeof toPosShiftSettingsRow>) => void;
};

/**
 * Settings → POS → Counter shifts (supermarket phase 2, step 4; needs SQL 82). Each computer
 * picks its counter once; a cashier opens a shift with the cash in the drawer and closes it with
 * a cash count. The discount limit per cashier is in User Rights.
 */
export function PosShiftSettings({ saleSettings, onChange }: Props) {
  const cfg = readPosShiftSettings(saleSettings);
  const [countersText, setCountersText] = useState(cfg.counters.join(", "));
  // Settings loaded after the first draw (or reset): show what is saved.
  const saved = cfg.counters.join(", ");
  useEffect(() => setCountersText(saved), [saved]);

  const patch = (p: Partial<typeof cfg>) => onChange(toPosShiftSettingsRow({ ...cfg, ...p }));

  return (
    <SettingsSection
      title="Counter shifts"
      subtitle="Open and close a shift with a cash count; every POS bill shows its counter and cashier"
      icon={MonitorSmartphone}
      tone="violet"
    >
      <SettingsGrid cols={2}>
        <SettingsToggle
          id="pos_shifts_enabled"
          label="Use counter shifts at POS"
          description="Needs SQL 82. Report: Reports → Shift Report. The discount limit per cashier is in User Rights."
          className="col-span-full"
          checked={cfg.enabled}
          onCheckedChange={(checked) => patch({ enabled: checked })}
        />
        {cfg.enabled ? (
          <>
            <SettingsField
              label="Counters"
              htmlFor="pos_shift_counters"
              help="Comma separated, e.g. Counter 1, Counter 2. Each computer picks its counter once."
              span="full"
            >
              <Input
                id="pos_shift_counters"
                value={countersText}
                onChange={(e) => setCountersText(e.target.value)}
                onBlur={() => {
                  const counters = cleanCounterNames(countersText.split(","));
                  patch({ counters });
                  setCountersText((counters.length ? counters : cfg.counters).join(", "));
                }}
              />
            </SettingsField>
            <SettingsToggle
              id="pos_shifts_require"
              label="A shift must be open to bill"
              description="Off: cashiers can bill without a shift (bills then have no counter)."
              className="col-span-full"
              checked={cfg.requireShift}
              onCheckedChange={(checked) => patch({ requireShift: checked })}
            />
          </>
        ) : null}
      </SettingsGrid>
    </SettingsSection>
  );
}
