import React from "react";
import { cn } from "../lib/utils";
import excelacomLogo from "../assets/excelacom-logo.svg";
import excelacomLogoDarkBg from "../assets/excelacom-logo-dark-bg.svg";

const LOGO_ASPECT_RATIO = 310.7 / 22;

/**
 * Excelacom wordmark. Use `onDark` on ink/ `bg-primary` surfaces so the
 * white/light variant renders instead of the navy-on-transparent default.
 */
export function BrandMark({ className, size = 28, onDark = false }) {
  const height = typeof size === "number" ? size : 28;
  const width = Math.round(height * LOGO_ASPECT_RATIO);
  return (
    <img
      src={onDark ? excelacomLogoDarkBg : excelacomLogo}
      alt="Excelacom"
      width={width}
      height={height}
      className={cn("shrink-0", className)}
    />
  );
}
