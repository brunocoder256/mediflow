import {
  Rocket,
  Package,
  ShoppingCart,
  Truck,
  RotateCcw,
  BarChart3,
  Users,
  WifiOff,
  LifeBuoy,
  Info,
  BookOpen,
  type LucideIcon,
} from "lucide-react";
import type { DocIconKey } from "@/lib/docs/navigation";

const CATEGORY_ICONS: Record<DocIconKey, LucideIcon> = {
  rocket: Rocket,
  package: Package,
  "shopping-cart": ShoppingCart,
  truck: Truck,
  "rotate-ccw": RotateCcw,
  "bar-chart": BarChart3,
  users: Users,
  "wifi-off": WifiOff,
  "life-buoy": LifeBuoy,
  info: Info,
};

export function getDocCategoryIcon(icon: DocIconKey): LucideIcon {
  return CATEGORY_ICONS[icon] ?? BookOpen;
}

export function DocCategoryIcon({
  icon,
  className,
}: {
  icon: DocIconKey;
  className?: string;
}) {
  const Icon = getDocCategoryIcon(icon);
  return <Icon className={className} aria-hidden="true" />;
}
