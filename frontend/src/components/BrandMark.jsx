import React from "react";
import { cn } from "../lib/utils";

/**
 * Geometric ink brand mark — Meal Register (no Lucide glyph).
 */
export function BrandMark({ className, size = 36 }) {
  const s = typeof size === "number" ? size : 36;
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0", className)}
      aria-hidden
    >
      <rect width="36" height="36" rx="2" fill="#003763" />
      <path
        d="M8 12h4.5v12H8V12zm7.5 0H20v12h-4.5V12zM24 12h4v7.5c0 2.5-1.8 4.5-4.5 4.5H22v-3h1c.8 0 1.5-.7 1.5-1.5V12z"
        fill="#82BC00"
      />
      <rect x="8" y="26" width="20" height="2" rx="1" fill="#2F9CCC" />
    </svg>
  );
}
