import React, { useEffect, useRef } from "react";
import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ContextMenuItem {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
  separator?: boolean;
  hidden?: boolean;
  shortcut?: string;
}

interface DesktopContextMenuProps {
  isOpen: boolean;
  position: { x: number; y: number };
  items: ContextMenuItem[];
  onClose: () => void;
}

/**
 * Keyboard in a right-click menu (opened by a right-click, or Shift+F10 / the Menu key on a
 * highlighted table cell): the first item takes the focus, ↑ / ↓ / Home / End move, Enter
 * chooses, Esc or Tab closes and the focus goes back where it was. While open it is marked as
 * an open menu, so Esc does not also go Back and the table's arrow keys wait.
 */
function useContextMenuKeys(isOpen: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!isOpen) return;
    const before = document.activeElement as HTMLElement | null;
    const items = () => Array.from(panelRef.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? []);
    items()[0]?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      const focusAt = (i: number) => list[(i + list.length) % list.length]?.focus({ preventScroll: true });
      if (e.key === "ArrowDown") focusAt(at + 1);
      else if (e.key === "ArrowUp") focusAt(at < 0 ? list.length - 1 : at - 1);
      else if (e.key === "Home") focusAt(0);
      else if (e.key === "End") focusAt(list.length - 1);
      else if (e.key === "Escape" || e.key === "Tab") onCloseRef.current();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      // The menu's item had the focus and is gone: give it back (unless a chosen item moved it).
      const now = document.activeElement;
      if (before?.isConnected && (!now || now === document.body)) before.focus({ preventScroll: true });
    };
  }, [isOpen]);
  return panelRef;
}

/**
 * Windows-style desktop context menu
 * Minimal, compact design compatible with light/dark themes
 */
export const DesktopContextMenu: React.FC<DesktopContextMenuProps> = ({
  isOpen,
  position,
  items,
  onClose,
}) => {
  const panelRef = useContextMenuKeys(isOpen, onClose);
  if (!isOpen) return null;

  const visibleItems = items.filter((item) => !item.hidden);

  const handleItemClick = (item: ContextMenuItem, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (item.disabled) return;
    
    item.onClick();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[9999]"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className={cn(
          "fixed min-w-[180px] max-w-[240px] py-1",
          "bg-popover border border-border shadow-lg",
          "rounded-sm overflow-hidden",
          "animate-in fade-in-0 zoom-in-95 duration-100"
        )}
        style={{
          left: position.x,
          top: position.y,
        }}
        onClick={(e) => e.stopPropagation()}
        ref={panelRef}
        role="menu"
        data-state="open"
      >
        {visibleItems.map((item, index) => {
          if (item.separator) {
            return (
              <div
                key={`sep-${index}`}
                className="h-px bg-border my-1 mx-2"
              />
            );
          }

          const Icon = item.icon;

          return (
            <button
              key={index}
              type="button"
              role="menuitem"
              className={cn(
                "w-full flex items-center gap-2 px-3 py-1.5 text-left text-sm",
                "transition-colors duration-75",
                item.disabled
                  ? "text-muted-foreground cursor-not-allowed opacity-50"
                  : item.destructive
                  ? "text-destructive hover:bg-destructive/10 focus:bg-destructive/10"
                  : "text-foreground hover:bg-accent focus:bg-accent",
                "outline-none focus:outline-none"
              )}
              onClick={(e) => handleItemClick(item, e)}
              disabled={item.disabled}
            >
              {Icon && (
                <Icon
                  className={cn(
                    "h-4 w-4 flex-shrink-0",
                    item.disabled
                      ? "text-muted-foreground"
                      : item.destructive
                      ? "text-destructive"
                      : "text-muted-foreground"
                  )}
                />
              )}
              <span className="truncate">{item.label}</span>
              {item.shortcut && (
                <span className="ml-auto text-[10px] text-muted-foreground/60 font-mono">{item.shortcut}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Empty area context menu for page-level actions
 */
interface PageContextMenuProps {
  isOpen: boolean;
  position: { x: number; y: number };
  items: ContextMenuItem[];
  onClose: () => void;
  title?: string;
}

export const PageContextMenu: React.FC<PageContextMenuProps> = ({
  isOpen,
  position,
  items,
  onClose,
  title,
}) => {
  const panelRef = useContextMenuKeys(isOpen, onClose);
  if (!isOpen) return null;

  const visibleItems = items.filter((item) => !item.hidden);

  const handleItemClick = (item: ContextMenuItem, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (item.disabled) return;
    
    item.onClick();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[9999]"
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className={cn(
          "fixed min-w-[180px] max-w-[240px]",
          "bg-popover border border-border shadow-lg",
          "rounded-sm overflow-hidden",
          "animate-in fade-in-0 zoom-in-95 duration-100"
        )}
        style={{
          left: position.x,
          top: position.y,
        }}
        onClick={(e) => e.stopPropagation()}
        ref={panelRef}
        role="menu"
        data-state="open"
      >
        {title && (
          <div className="px-3 py-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide border-b border-border bg-muted/30">
            {title}
          </div>
        )}
        <div className="py-1">
          {visibleItems.map((item, index) => {
            if (item.separator) {
              return (
                <div
                  key={`sep-${index}`}
                  className="h-px bg-border my-1 mx-2"
                />
              );
            }

            const Icon = item.icon;

            return (
              <button
                key={index}
                type="button"
                role="menuitem"
                className={cn(
                  "w-full flex items-center gap-2 px-3 py-1.5 text-left text-sm",
                  "transition-colors duration-75",
                  item.disabled
                    ? "text-muted-foreground cursor-not-allowed opacity-50"
                    : "text-foreground hover:bg-accent focus:bg-accent",
                  "outline-none focus:outline-none"
                )}
                onClick={(e) => handleItemClick(item, e)}
                disabled={item.disabled}
              >
                {Icon && (
                  <Icon className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{item.label}</span>
                {item.shortcut && (
                  <span className="ml-auto text-[10px] text-muted-foreground/60 font-mono">{item.shortcut}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
