import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A menu of actions opened by a button (elevation 2). Radix gives the roles, arrow keys,
 * type-ahead, Échap and the focus back to the trigger.
 */
export const Menu = MenuPrimitive.Root;
export const MenuTrigger = MenuPrimitive.Trigger;

export function MenuContent({ children, align = "end" }: { children: ReactNode; align?: "start" | "end" }) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        align={align}
        sideOffset={4}
        className="z-50 flex min-w-48 flex-col rounded-md border border-border bg-surface-elevated p-1 shadow-e2"
      >
        {children}
      </MenuPrimitive.Content>
    </MenuPrimitive.Portal>
  );
}

export function MenuItem({
  children,
  onSelect,
  disabled,
  tone = "default",
}: {
  children: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
  tone?: "default" | "danger";
}) {
  return (
    <MenuPrimitive.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        "flex h-control-md items-center gap-2 rounded-sm px-3 text-body outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-surface-hover",
        tone === "danger" ? "text-error" : "text-fg",
      )}
    >
      {children}
    </MenuPrimitive.Item>
  );
}
