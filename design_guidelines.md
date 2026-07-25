{
  "brand": {
    "name": "Meal Register",
    "attributes": [
      "clear and fast (5-second daily use)",
      "warm + food-friendly but corporate",
      "high-contrast for bright counter lighting",
      "trustworthy + audit-ready",
      "mobile-first PWA + desktop admin"
    ],
    "visual_style": {
      "primary_style": "Warm-neutral modern SaaS with bento-grid structure",
      "secondary_style": "Utility-forward (glanceable counters) + subtle editorial warmth",
      "avoid": [
        "centered marketing layouts",
        "busy gradients",
        "low-contrast neutrals",
        "glass/transparent backgrounds with dark text"
      ]
    }
  },

  "design_tokens": {
    "notes": [
      "Use CSS variables in /frontend/src/index.css under :root and .dark to override shadcn defaults.",
      "Prefer OKLCH where possible; provide HEX fallbacks in comments.",
      "No universal transitions (never transition: all)."
    ],

    "color_system": {
      "light": {
        "background": "oklch(0.985 0.004 90)",
        "foreground": "oklch(0.17 0.01 35)",
        "card": "oklch(0.975 0.006 85)",
        "card_foreground": "oklch(0.17 0.01 35)",
        "popover": "oklch(0.985 0.004 90)",
        "popover_foreground": "oklch(0.17 0.01 35)",

        "primary": "oklch(0.62 0.18 68)",
        "primary_foreground": "oklch(0.985 0.004 90)",

        "secondary": "oklch(0.94 0.01 80)",
        "secondary_foreground": "oklch(0.22 0.01 35)",

        "muted": "oklch(0.95 0.008 85)",
        "muted_foreground": "oklch(0.48 0.02 55)",

        "accent": "oklch(0.92 0.03 140)",
        "accent_foreground": "oklch(0.22 0.02 140)",

        "destructive": "oklch(0.58 0.22 28)",
        "destructive_foreground": "oklch(0.985 0.004 90)",

        "border": "oklch(0.86 0.008 80)",
        "input": "oklch(0.86 0.008 80)",
        "ring": "oklch(0.62 0.18 68)",

        "success": "oklch(0.46 0.15 140)",
        "warning": "oklch(0.72 0.16 75)",
        "info": "oklch(0.44 0.12 190)",

        "surface_1": "oklch(0.985 0.004 90)",
        "surface_2": "oklch(0.97 0.006 85)",
        "surface_3": "oklch(0.94 0.01 80)",

        "meal_breakfast": "oklch(0.78 0.12 85)",
        "meal_lunch": "oklch(0.76 0.12 68)",
        "meal_snacks": "oklch(0.78 0.10 140)",

        "hex_fallbacks": {
          "background": "#FAFAF8",
          "foreground": "#1C1917",
          "card": "#F7F4EF",
          "border": "#D6D3D1",
          "primary": "#D97706",
          "success": "#166534",
          "info": "#0F766E",
          "destructive": "#C2410C"
        }
      },

      "dark": {
        "background": "oklch(0.16 0.01 35)",
        "foreground": "oklch(0.97 0.006 85)",
        "card": "oklch(0.20 0.01 35)",
        "card_foreground": "oklch(0.97 0.006 85)",
        "popover": "oklch(0.18 0.01 35)",
        "popover_foreground": "oklch(0.97 0.006 85)",

        "primary": "oklch(0.72 0.16 75)",
        "primary_foreground": "oklch(0.16 0.01 35)",

        "secondary": "oklch(0.26 0.01 35)",
        "secondary_foreground": "oklch(0.97 0.006 85)",

        "muted": "oklch(0.24 0.01 35)",
        "muted_foreground": "oklch(0.78 0.01 80)",

        "accent": "oklch(0.30 0.05 140)",
        "accent_foreground": "oklch(0.96 0.01 140)",

        "destructive": "oklch(0.62 0.20 28)",
        "destructive_foreground": "oklch(0.16 0.01 35)",

        "border": "oklch(0.30 0.01 35)",
        "input": "oklch(0.30 0.01 35)",
        "ring": "oklch(0.72 0.16 75)",

        "success": "oklch(0.70 0.12 140)",
        "warning": "oklch(0.78 0.14 75)",
        "info": "oklch(0.70 0.10 190)"
      },

      "gradient_policy": {
        "allowed": [
          "Hero/top header background only (max 20% viewport height)",
          "Decorative corner blobs behind content (blurred, low opacity)",
          "Never on text-heavy cards/tables"
        ],
        "recommended_gradients": [
          {
            "name": "Warm header wash",
            "css": "radial-gradient(1200px 600px at 20% -10%, rgba(217,119,6,0.18), transparent 55%), radial-gradient(900px 500px at 90% 0%, rgba(22,101,52,0.14), transparent 60%)"
          }
        ],
        "prohibited": [
          "purple/pink combos",
          "dark saturated gradients",
          "gradients on small UI elements (<100px)",
          "stacked gradients in same viewport"
        ]
      }
    },

    "typography": {
      "font_pairing": {
        "display": {
          "name": "Space Grotesk",
          "google_fonts": "https://fonts.google.com/specimen/Space+Grotesk",
          "usage": "H1/H2, counters, key numbers"
        },
        "body": {
          "name": "Inter",
          "google_fonts": "https://fonts.google.com/specimen/Inter",
          "usage": "Body, forms, tables"
        },
        "mono_optional": {
          "name": "IBM Plex Mono",
          "google_fonts": "https://fonts.google.com/specimen/IBM+Plex+Mono",
          "usage": "Employee IDs, audit log IDs, QR payload preview (admin only)"
        }
      },
      "scale_tailwind": {
        "h1": "text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight",
        "h2": "text-base md:text-lg font-medium text-muted-foreground",
        "section_title": "text-lg font-semibold",
        "card_title": "text-base font-semibold",
        "body": "text-sm md:text-base",
        "small": "text-xs text-muted-foreground"
      },
      "numbers": {
        "kpi": "text-3xl md:text-4xl font-semibold tabular-nums",
        "badge": "text-xs font-medium tabular-nums"
      }
    },

    "spacing": {
      "principles": [
        "Use 2–3x more spacing than feels comfortable.",
        "Touch targets >= 44px height.",
        "Employee Today page: one-thumb zones; primary CTA pinned near bottom on mobile."
      ],
      "layout": {
        "page_padding": "px-4 sm:px-6",
        "section_gap": "space-y-6",
        "card_gap": "gap-3 sm:gap-4",
        "form_gap": "space-y-4"
      }
    },

    "radii": {
      "base": "--radius: 0.75rem",
      "usage": {
        "cards": "rounded-xl",
        "buttons": "rounded-lg",
        "chips_badges": "rounded-full",
        "scanner_frame": "rounded-2xl"
      }
    },

    "elevation": {
      "shadows": {
        "card": "shadow-[0_1px_0_rgba(0,0,0,0.04),0_10px_30px_rgba(0,0,0,0.06)]",
        "floating": "shadow-[0_10px_40px_rgba(0,0,0,0.12)]",
        "focus_ring": "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      },
      "borders": {
        "default": "border border-border",
        "emphasis": "border border-border/70"
      }
    },

    "motion": {
      "library": "framer-motion (already installed)",
      "principles": [
        "Motion communicates state change (registered/cancelled/cutoff).",
        "Keep durations short for operational flows (150–220ms).",
        "Respect prefers-reduced-motion: reduce."
      ],
      "durations": {
        "fast": 0.16,
        "base": 0.22,
        "slow": 0.32
      },
      "easings": {
        "standard": "[0.2, 0.8, 0.2, 1]",
        "snappy": "[0.16, 1, 0.3, 1]"
      }
    }
  },

  "layout_system": {
    "employee_mobile": {
      "pattern": "Single-column, bento cards, sticky bottom action area",
      "container": "max-w-md mx-auto",
      "header": "Top bar with date + status chip (holiday/cutoff) + profile menu",
      "content": "3 meal cards stacked; each card has primary action button",
      "footer": "Optional bottom nav (Today / Upcoming / QR / History)"
    },
    "admin_desktop": {
      "pattern": "Two-column dashboard with left nav + content",
      "container": "max-w-7xl mx-auto",
      "grid": "grid grid-cols-12 gap-6",
      "sidebar": "col-span-12 lg:col-span-3",
      "main": "col-span-12 lg:col-span-9"
    },
    "counter_mobile_tablet": {
      "pattern": "Full-screen utility UI, high contrast, minimal chrome",
      "container": "min-h-dvh",
      "primary_zone": "Camera preview + scan frame",
      "secondary_zone": "Result sheet slides up (Drawer)"
    }
  },

  "components": {
    "component_path": {
      "shadcn_primary": "/app/frontend/src/components/ui",
      "use_components": [
        "button.jsx",
        "card.jsx",
        "badge.jsx",
        "tabs.jsx",
        "table.jsx",
        "dialog.jsx",
        "drawer.jsx",
        "sheet.jsx",
        "input.jsx",
        "select.jsx",
        "calendar.jsx",
        "popover.jsx",
        "tooltip.jsx",
        "sonner.jsx",
        "skeleton.jsx",
        "progress.jsx",
        "separator.jsx"
      ]
    },

    "patterns": {
      "meal_card": {
        "base_structure": {
          "wrapper": "Card (rounded-xl) with left accent bar + icon + title + cutoff meta",
          "meta": "Show cutoff time + status chip",
          "actions": "Primary button toggles Register/Cancel; secondary link opens details"
        },
        "states": {
          "not_registered": {
            "visual": "Neutral card, subtle border, CTA = Register",
            "cta": "Button variant=default (primary amber)",
            "chip": "Badge variant=secondary text-muted"
          },
          "registered": {
            "visual": "Card gets soft success tint (accent/sage wash) + check icon",
            "cta": "Button variant=secondary with destructive outline for Cancel",
            "chip": "Badge with success color",
            "microcopy": "Registered • show timestamp"
          },
          "cancelled": {
            "visual": "Muted card, strike-through optional on status line",
            "cta": "Button returns to Register",
            "chip": "Badge variant=outline"
          },
          "cutoff_passed": {
            "visual": "Card disabled, opacity-70, lock icon",
            "cta": "Button disabled; show tooltip 'Cutoff passed'",
            "chip": "Badge 'Closed' (warning)"
          },
          "holiday": {
            "visual": "Card disabled, show 'Holiday' chip",
            "cta": "No action",
            "chip": "Badge 'Holiday' (muted)"
          }
        },
        "accent_bar_colors": {
          "breakfast": "bg-[color:oklch(0.78_0.12_85)]",
          "lunch": "bg-[color:oklch(0.76_0.12_68)]",
          "snacks": "bg-[color:oklch(0.78_0.10_140)]"
        },
        "recommended_icons_lucide": {
          "breakfast": "Coffee",
          "lunch": "UtensilsCrossed",
          "snacks": "Cookie",
          "registered": "CheckCircle2",
          "cutoff": "Clock",
          "holiday": "CalendarX2",
          "info": "Info"
        },
        "data_testid": {
          "card": "meal-card-{mealKey}",
          "primary_button": "meal-card-{mealKey}-primary-action-button",
          "status_badge": "meal-card-{mealKey}-status-badge"
        }
      },

      "bulk_register": {
        "ui": "Drawer on mobile; Dialog on desktop. Date range picker using Calendar + Popover.",
        "fields": [
          "start date",
          "end date",
          "meal toggles (Breakfast/Lunch/Snacks)",
          "exclude holidays toggle"
        ],
        "components": ["drawer.jsx", "dialog.jsx", "calendar.jsx", "popover.jsx", "toggle-group.jsx", "button.jsx"],
        "data_testid": {
          "open": "bulk-register-open-button",
          "start": "bulk-register-start-date",
          "end": "bulk-register-end-date",
          "submit": "bulk-register-submit-button"
        }
      },

      "employee_qr": {
        "layout": "Full-screen centered QR with warm neutral background; large quiet zone; employee name + ID below.",
        "qr_container": "bg-card rounded-2xl p-4 shadow-[0_10px_40px_rgba(0,0,0,0.10)]",
        "helper": "Show 'Hold steady' + brightness hint",
        "actions": "Button: Increase brightness (optional), Button: Refresh QR (if rotating)",
        "data_testid": {
          "qr_canvas": "employee-qr-code",
          "employee_id": "employee-qr-employee-id",
          "refresh": "employee-qr-refresh-button"
        }
      },

      "counter_scanner": {
        "overlay": {
          "frame": "Centered rounded-2xl frame with thick border; animated corner brackets",
          "hint": "Top chip: 'Ready to scan' / 'Move closer'",
          "torch": "Icon button bottom-right",
          "manual_fallback": "Bottom sheet button: 'Search manually'"
        },
        "feedback": {
          "success": "Green flash border + check animation + short beep (optional)",
          "duplicate": "Amber shake + 'Already checked in' toast",
          "fail": "Red pulse + 'Invalid QR' toast"
        },
        "components": ["drawer.jsx", "sonner.jsx", "button.jsx", "badge.jsx"],
        "data_testid": {
          "scanner_view": "counter-scanner-view",
          "torch": "counter-scanner-torch-button",
          "manual": "counter-scanner-manual-search-button",
          "result_sheet": "counter-scan-result-sheet"
        }
      },

      "admin_kpis": {
        "layout": "Bento KPI cards (3 meals + total) with big numbers and tiny sparkline placeholder.",
        "components": ["card.jsx", "badge.jsx", "separator.jsx"],
        "kpi_card_class": "rounded-xl border bg-card p-4 shadow-[0_1px_0_rgba(0,0,0,0.04),0_10px_30px_rgba(0,0,0,0.06)]",
        "data_testid": {
          "breakfast": "admin-kpi-breakfast-count",
          "lunch": "admin-kpi-lunch-count",
          "snacks": "admin-kpi-snacks-count",
          "total": "admin-kpi-total-count"
        }
      },

      "admin_table": {
        "pattern": "Sticky header table with filters row; row actions in DropdownMenu; bulk actions in top bar.",
        "components": ["table.jsx", "input.jsx", "select.jsx", "dropdown-menu.jsx", "pagination.jsx"],
        "table_classes": {
          "wrapper": "rounded-xl border bg-card overflow-hidden",
          "header": "bg-muted/60",
          "row_hover": "hover:bg-muted/40",
          "cell": "py-3"
        },
        "data_testid": {
          "table": "admin-employees-table",
          "search": "admin-employees-search-input",
          "upload": "admin-employees-csv-upload-button"
        }
      },

      "empty_states": {
        "principles": [
          "Always explain why it's empty and what to do next.",
          "Use one icon + one sentence + one CTA."
        ],
        "examples": {
          "no_registrations_today": {
            "icon": "Inbox",
            "title": "No registrations yet",
            "body": "Employees haven’t registered for this meal today.",
            "cta": "Refresh"
          },
          "holiday": {
            "icon": "CalendarX2",
            "title": "Holiday",
            "body": "Meal registration is disabled for this date.",
            "cta": "View upcoming"
          }
        }
      },

      "toasts": {
        "library": "sonner",
        "rules": [
          "Use success toast for register/cancel.",
          "Use warning toast for cutoff passed.",
          "Use destructive toast for invalid QR.",
          "Toasts must be short and action-oriented."
        ],
        "copy_examples": {
          "registered": "Registered for Lunch",
          "cancelled": "Cancelled Lunch",
          "cutoff": "Lunch is closed (cutoff passed)",
          "duplicate_scan": "Already checked in"
        }
      }
    }
  },

  "page_blueprints": {
    "employee_today": {
      "goal": "Register/cancel in under 5 seconds",
      "layout": [
        "Top: date + office chip + optional holiday banner",
        "3 meal cards stacked",
        "Secondary: Bulk register CTA (Drawer)",
        "Bottom nav"
      ],
      "critical_states": [
        "not registered",
        "registered",
        "cutoff passed",
        "holiday"
      ],
      "data_testid": {
        "page": "employee-today-page",
        "bulk": "employee-today-bulk-register-button"
      }
    },

    "admin_dashboard": {
      "layout": [
        "Header: date picker + export buttons",
        "Row 1: KPI bento cards (Breakfast/Lunch/Snacks/Total)",
        "Row 2: Live registrations table (today) + cutoff config summary",
        "Row 3: Reconciliation preview (registered vs checked-in)"
      ],
      "data_testid": {
        "page": "admin-dashboard-page",
        "date": "admin-dashboard-date-picker",
        "export_pdf": "admin-dashboard-export-pdf-button",
        "export_excel": "admin-dashboard-export-excel-button"
      }
    },

    "counter_scanner": {
      "layout": [
        "Full-screen camera preview",
        "Scan frame overlay + status chip",
        "Bottom: big manual search button",
        "Result Drawer: employee name/id + meal + confirm check-in"
      ],
      "data_testid": {
        "page": "counter-scan-page",
        "confirm": "counter-scan-confirm-checkin-button"
      }
    }
  },

  "micro_interactions": {
    "meal_register": {
      "animation": "Card subtly lifts + success tint fades in; check icon draws",
      "framer_motion_scaffold_js": "const cardVariants = {\n  idle: { y: 0, boxShadow: 'var(--shadow-card)' },\n  registered: { y: -2, transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] } }\n};\n\nconst pulse = {\n  initial: { scale: 1 },\n  animate: { scale: [1, 1.02, 1], transition: { duration: 0.22 } }\n};"
    },
    "meal_cancel": {
      "animation": "Quick fade to muted + tiny shake on destructive confirm",
      "notes": "Avoid dramatic motion; cancellation should feel reversible but clear."
    },
    "qr_scan_success": {
      "animation": "Frame border flashes success + checkmark pops; result drawer slides up",
      "framer_motion_scaffold_js": "const scanSuccess = {\n  initial: { scale: 1 },\n  animate: { scale: [1, 1.02, 1], transition: { duration: 0.18 } }\n};\n\nconst drawerVariants = {\n  hidden: { y: 24, opacity: 0 },\n  show: { y: 0, opacity: 1, transition: { duration: 0.22, ease: [0.2, 0.8, 0.2, 1] } }\n};"
    },
    "qr_scan_fail_duplicate": {
      "animation": "Amber shake (duplicate) / red pulse (invalid)",
      "framer_motion_scaffold_js": "const shake = {\n  initial: { x: 0 },\n  animate: { x: [0, -6, 6, -4, 4, 0], transition: { duration: 0.22 } }\n};"
    }
  },

  "iconography": {
    "library": "lucide-react",
    "mapping": {
      "login": "LogIn",
      "password_reset": "KeyRound",
      "today": "CalendarDays",
      "upcoming": "CalendarClock",
      "qr": "QrCode",
      "history": "History",
      "admin_dashboard": "LayoutDashboard",
      "employees": "Users",
      "csv_upload": "Upload",
      "deactivate": "UserX",
      "temp_password": "RotateCcw",
      "meal_config": "Clock",
      "holidays": "CalendarX2",
      "reports": "FileText",
      "excel": "Sheet",
      "reconciliation": "Scale",
      "audit": "ShieldCheck",
      "counter_scan": "ScanLine",
      "manual_search": "Search",
      "walkin": "UserPlus",
      "warning": "AlertTriangle",
      "success": "CheckCircle2"
    }
  },

  "accessibility": {
    "requirements": [
      "WCAG AA contrast for all text and interactive elements.",
      "Keyboard navigable admin: visible focus ring on all controls.",
      "Touch targets >= 44px; avoid tiny icon-only buttons without labels.",
      "Counter UI: use color + icon + text (never color-only).",
      "Respect prefers-reduced-motion; provide non-animated feedback too."
    ],
    "aria_notes": [
      "Scanner status chip should be aria-live=polite.",
      "Duplicate scan warning should be announced via toast + aria-live.",
      "Meal card buttons must include aria-pressed when toggling registered state."
    ]
  },

  "images": {
    "image_urls": [
      {
        "category": "decorative",
        "description": "Use CSS-only subtle grain/noise overlay instead of photos for this operational app.",
        "url": "(none)"
      }
    ],
    "css_noise_snippet": "/* Add to index.css */\n.noise-overlay {\n  position: relative;\n}\n.noise-overlay:before {\n  content: '';\n  position: absolute;\n  inset: 0;\n  pointer-events: none;\n  background-image: url('data:image/svg+xml;utf8,<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"120\" height=\"120\"><filter id=\"n\"><feTurbulence type=\"fractalNoise\" baseFrequency=\"0.9\" numOctaves=\"2\" stitchTiles=\"stitch\"/></filter><rect width=\"120\" height=\"120\" filter=\"url(%23n)\" opacity=\"0.06\"/></svg>');\n  mix-blend-mode: multiply;\n  opacity: 0.35;\n}"
  },

  "libraries": {
    "recommended": [
      {
        "name": "react-qr-code (or qrcode.react)",
        "why": "Reliable QR rendering for employee QR page",
        "install": "npm i react-qr-code",
        "usage_note": "Render inside Card; ensure quiet zone padding >= 16px. Add data-testid on the SVG wrapper."
      },
      {
        "name": "@zxing/browser",
        "why": "Fast camera QR scanning for counter staff",
        "install": "npm i @zxing/browser",
        "usage_note": "Use continuous decode; throttle duplicate reads; provide torch toggle if supported."
      }
    ],
    "optional": [
      {
        "name": "recharts",
        "why": "Admin dashboard mini trends (registrations over time)",
        "install": "npm i recharts",
        "usage_note": "Keep charts minimal; show last 7 days; ensure empty state."
      }
    ]
  },

  "instructions_to_main_agent": [
    "Rewrite /frontend/src/App.css to remove CRA demo styles; do NOT center the app container.",
    "Override shadcn tokens in /frontend/src/index.css :root and .dark with the palette above.",
    "Use shadcn components from /frontend/src/components/ui only (Button, Card, Drawer, Dialog, Table, Calendar, Sonner).",
    "Every interactive element and key info must include data-testid in kebab-case.",
    "Employee Today: prioritize speed—3 meal cards visible without scrolling on common phones; keep copy short.",
    "Counter Scanner: high contrast, big status chip, immediate feedback; include duplicate scan warning.",
    "Admin: desktop-first grid with KPI bento cards + tables; keyboard focus states must be obvious."
  ]
}

---

<General UI UX Design Guidelines>  
    - You must **not** apply universal transition. Eg: `transition: all`. This results in breaking transforms. Always add transitions for specific interactive elements like button, input excluding transforms
    - You must **not** center align the app container, ie do not add `.App { text-align: center; }` in the css file. This disrupts the human natural reading flow of text
   - NEVER: use AI assistant Emoji characters like`🤖🧠💭💡🔮🎯📚🎭🎬🎪🎉🎊🎁🎀🎂🍰🎈🎨🎰💰💵💳🏦💎🪙💸🤑📊📈📉💹🔢🏆🥇 etc for icons. Always use **FontAwesome cdn** or **lucid-react** library already installed in the package.json

 **GRADIENT RESTRICTION RULE**
NEVER use dark/saturated gradient combos (e.g., purple/pink) on any UI element.  Prohibited gradients: blue-500 to purple 600, purple 500 to pink-500, green-500 to blue-500, red to pink etc
NEVER use dark gradients for logo, testimonial, footer etc
NEVER let gradients cover more than 20% of the viewport.
NEVER apply gradients to text-heavy content or reading areas.
NEVER use gradients on small UI elements (<100px width).
NEVER stack multiple gradient layers in the same viewport.

**ENFORCEMENT RULE:**
    • Id gradient area exceeds 20% of viewport OR affects readability, **THEN** use solid colors

**How and where to use:**
   • Section backgrounds (not content backgrounds)
   • Hero section header content. Eg: dark to light to dark color
   • Decorative overlays and accent elements only
   • Hero section with 2-3 mild color
   • Gradients creation can be done for any angle say horizontal, vertical or diagonal

- For AI chat, voice application, **do not use purple color. Use color like light green, ocean blue, peach orange etc**

</Font Guidelines>

- Every interaction needs micro-animations - hover states, transitions, parallax effects, and entrance animations. Static = dead. 
   
- Use 2-3x more spacing than feels comfortable. Cramped designs look cheap.

- Subtle grain textures, noise overlays, custom cursors, selection states, and loading animations: separates good from extraordinary.
   
- Before generating UI, infer the visual style from the problem statement (palette, contrast, mood, motion) and immediately instantiate it by setting global design tokens (primary, secondary/accent, background, foreground, ring, state colors), rather than relying on any library defaults. Don't make the background dark as a default step, always understand problem first and define colors accordingly
    Eg: - if it implies playful/energetic, choose a colorful scheme
           - if it implies monochrome/minimal, choose a black–white/neutral scheme

**Component Reuse:**
	- Prioritize using pre-existing components from src/components/ui when applicable
	- Create new components that match the style and conventions of existing components when needed
	- Examine existing components to understand the project's component patterns before creating new ones

**IMPORTANT**: Do not use HTML based component like dropdown, calendar, toast etc. You **MUST** always use `/app/frontend/src/components/ui/ ` only as a primary components as these are modern and stylish component

**Best Practices:**
	- Use Shadcn/UI as the primary component library for consistency and accessibility
	- Import path: ./components/[component-name]

**Export Conventions:**
	- Components MUST use named exports (export const ComponentName = ...)
	- Pages MUST use default exports (export default function PageName() {...})

**Toasts:**
  - Use `sonner` for toasts"
  - Sonner component are located in `/app/src/components/ui/sonner.tsx`

Use 2–4 color gradients, subtle textures/noise overlays, or CSS-based noise to avoid flat visuals.
</General UI UX Design Guidelines>
