---
name: tradeX Campus Marketplace
description: Warm Studio & Soft Bento staff operations console and campus marketplace for Mekelle University.
colors:
  studio-ground: "#F6F3EC"
  studio-surface: "#FFFFFF"
  studio-surface-subtle: "#FAF8F4"
  studio-dock: "#0C231D"
  studio-dock-active: "#163B31"
  studio-dock-text: "#D7EBE4"
  studio-dock-muted: "#93B8AC"
  studio-ink: "#11241E"
  studio-ink-muted: "#4E675F"
  studio-border: "#E5E0D5"
  studio-border-strong: "#D2CBB8"
  studio-emerald: "#047857"
  studio-emerald-hover: "#065F46"
  studio-emerald-soft: "#D1FAE5"
  studio-amber: "#D97706"
  studio-amber-soft: "#FEF3C7"
  studio-rose: "#E11D48"
  studio-rose-soft: "#FFE4E6"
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

tradeX Admin Console uses a **Warm Studio & Soft Bento** architecture: a floating deep-emerald dock (`#0C231D`) paired with a warm linen data workspace (`#F6F3EC`) and crisp white bento cards (`#FFFFFF`).

## Colors

- **Dock (`--studio-dock` / `--studio-dock-active`)**: `#0C231D` and `#163B31`
- **Workspace (`--studio-ground` / `--studio-surface` / `--studio-surface-subtle`)**: `#F6F3EC`, `#FFFFFF`, `#FAF8F4`
- **Ink (`--studio-ink` / `--studio-ink-muted`)**: `#11241E` and `#4E675F`
- **Actions & States**: Emerald `#047857` (WCAG AA >= 4.5:1 with `#FFFFFF`), Amber `#D97706`, Rose `#E11D48`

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
