import { Building2, Check, ChevronsUpDown } from "lucide-react";
import { shopsWithoutMovedCopies } from "@/lib/myShopLinks";
import { Button } from "@/components/ui/button";
import { shopIdentityLabel } from "@/lib/shopIdentity";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useOrganizationSwitcher } from "@/hooks/useOrganizationSwitcher";
import { shopDisplayName } from "@/lib/shopShortName";

export const OrganizationSelector = () => {
  const {
    currentOrganization,
    organizations,
    open,
    setOpen,
    handleSwitchOrganization,
  } = useOrganizationSwitcher();

  if (organizations.length === 0) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-[320px] max-w-[400px] justify-between"
        >
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4" />
            <span className="truncate">
              {shopDisplayName(currentOrganization, "Select organization")}
            </span>
          </div>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[320px] max-w-[400px] p-0">
        <Command>
          <CommandInput placeholder="Search organization..." />
          <CommandList>
            <CommandEmpty>No organization found.</CommandEmpty>
            <CommandGroup>
              {shopsWithoutMovedCopies(organizations).map((org) => (
                <CommandItem
                  key={org.id}
                  value={org.id}
                  onSelect={() => handleSwitchOrganization(org)}
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4",
                      currentOrganization?.id === org.id ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <div className="flex flex-col">
                    <span title={org.name}>{shopDisplayName(org)}</span>
                    <span className="text-xs text-muted-foreground" data-testid="org-switcher-identity">
                      {shopIdentityLabel(org) || `${org.subscription_tier} tier`}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
