---
name: tradeX Campus Marketplace
description: Midnight Obsidian & Electric Emerald staff operations console and campus marketplace for Mekelle University.
colors:
  studio-ground: "#090D16"
  studio-surface: "#131B2E"
  studio-surface-subtle: "#18223A"
  studio-dock: "#0D1322"
  studio-dock-active: "#1E293B"
  studio-dock-text: "#F8FAFC"
  studio-dock-muted: "#94A3B8"
  studio-ink: "#F8FAFC"
  studio-ink-muted: "#94A3B8"
  studio-border: "#1E293B"
  studio-border-strong: "#334155"
  studio-emerald: "#047857"
  studio-emerald-hover: "#059669"
  studio-emerald-text: "#34D399"
  studio-emerald-soft: "rgba(16, 185, 129, 0.16)"
  studio-amber: "#FBBF24"
  studio-amber-soft: "rgba(245, 158, 11, 0.16)"
  studio-rose: "#FB7185"
  studio-rose-soft: "rgba(244, 63, 94, 0.18)"
typography:
  display:
    fontFamily: "Plus Jakarta Sans, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  heading:
    fontFamily: "Plus Jakarta Sans, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Plus Jakarta Sans, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "11.5px"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  sm: "10px"
  md: "14px"
  lg: "18px"
  xl: "22px"
  pill: "999px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
---

## Overview

tradeX Admin Console uses a **Midnight Obsidian & Electric Emerald** architecture: a floating deep-slate dock (`#0D1322`) paired with an obsidian workspace (`#090D16`) and elevated slate-navy bento cards (`#131B2E`).

## Colors

- **Dock (`--studio-dock` / `--studio-dock-active`)**: `#0D1322` and `#1E293B`
- **Workspace (`--studio-ground` / `--studio-surface` / `--studio-surface-subtle`)**: `#090D16`, `#131B2E`, `#18223A`
- **Ink (`--studio-ink` / `--studio-ink-muted`)**: `#F8FAFC` and `#94A3B8`
- **Actions & States**: Emerald `#047857` (button fill with `#FFFFFF` >= 4.5:1), Electric Emerald text `#34D399`, Amber `#FBBF24`, Rose `#FB7185`

## Typography

- **UI Sans**: `Plus Jakarta Sans` with `tabular-nums` on KPI metrics.
- **Technical / Badges**: `JetBrains Mono`.

## Layout

- Floating `248px` left dock (`22px` radius) inside an `18px`-padded grid; responsive collapse to top dock below `820px`.

## Elevation & Depth

- Soft offset shadows (`0 2px 10px rgba(17, 36, 30, 0.04)`) over `#E5E0D5` hairline borders.

## Shapes

- Soft bento radii (`10px`, `14px`, `18px`, `22px`, and `999px` pills).

## Components

- Hero strip, 4-column bento KPI grid, 2-column triage cards, filterable tables, and profile-based approval dossier.

## Do's and Don'ts

- **Do**: Keep `#047857` / `#065F46` for accessible emerald text/buttons (>= 4.5:1 contrast).
- **Don't**: Use emojis as UI icons, gradient text, or heavy dark-only walls.
