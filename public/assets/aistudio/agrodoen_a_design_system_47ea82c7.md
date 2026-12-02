---
name: "AgroDoença — Glassmorphic Agritech System"
description: "Light-mode botanical glassmorphism design system for precision crop diagnostics, climate disease-risk telemetry, and satellite NDVI monitoring."
---

## Overview

AgroDoença is a precision agritech platform built for farmers, field technicians, and agronomists working with maize (*milho*) and cassava (*mandioca*). The visual language pairs **botanical glassmorphism**—frosted, sunlit translucent panels floating over soft atmospheric emerald and sky gradients—with **high-clarity dashboard telemetry**.

The interface feels trustworthy, calm, and field-ready: data is never buried in heavy chrome, alerts use clear semantic color paired with explicit labels, and every card maintains generous breathing room so critical disease diagnostics and weather warnings scan at a glance.

## Colors

The palette is anchored in a deep botanical emerald (`#00602A` primary, `#1B7A3C` primary-container) paired with a sage-tinted neutral ground (`#F6FBF2`) and crisp white glass surfaces. Semantic risk tokens (`success`, `warning`, `error`, `info`) communicate disease-risk levels (*baixo*, *médio*, *alto*) and satellite/weather telemetry.

- **Primary:** Deep botanical emerald for primary actions, active navigation pills, and healthy crop indicators.
- **Secondary & Surface:** Soft sage-tinted neutrals and translucent white layers (`bg-light-surface-container-lowest/70` with `backdrop-blur-md`) for frosted glass cards.
- **Semantic Risk & Telemetry:** Amber for moderate risk (`médio`), crimson for high risk (`alto`), emerald for low risk (`baixo`), and sky blue (`info`) for satellite/climate telemetry.

```yaml
colors:
  success: "#1B7A3C"
  on-success: "#FFFFFF"
  success-container: "#D8F5DF"
  on-success-container: "#003916"
  warning: "#B25E00"
  on-warning: "#FFFFFF"
  warning-container: "#FFECD6"
  on-warning-container: "#4D2600"
  info: "#00639B"
  on-info: "#FFFFFF"
  info-container: "#D3E8FF"
  on-info-container: "#003355"
  light:
    primary: "#00602A"
    on-primary: "#FFFFFF"
    primary-container: "#1B7A3C"
    on-primary-container: "#ABFFB7"
    secondary: "#456649"
    on-secondary: "#FFFFFF"
    secondary-container: "#C4E9C5"
    on-secondary-container: "#2E4E33"
    tertiary: "#8E3247"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#AD4A5E"
    on-tertiary-container: "#FFE7E9"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F6FBF2"
    on-background: "#181D18"
    surface: "#F6FBF2"
    surface-dim: "#D7DBD3"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F0F5EC"
    surface-container: "#EBEFE7"
    surface-container-high: "#E5EAE1"
    surface-container-highest: "#DFE4DB"
    on-surface: "#181D18"
    surface-variant: "#DAE6D7"
    on-surface-variant: "#3F493F"
    outline: "#6F7A6E"
    outline-variant: "#BECABC"
    inverse-surface: "#2D322C"
    inverse-on-surface: "#EDF2E9"
    inverse-primary: "#80DA91"
    shadow: "#000000"
    scrim: "#000000"
  dark:
    primary: "#80DA91"
    on-primary: "#003916"
    primary-container: "#1B7A3C"
    on-primary-container: "#ABFFB7"
    secondary: "#ABD0AD"
    on-secondary: "#17371E"
    secondary-container: "#2E4E33"
    on-secondary-container: "#C4E9C5"
    tertiary: "#FFB2BD"
    on-tertiary: "#610E26"
    tertiary-container: "#AD4A5E"
    on-tertiary-container: "#FFE7E9"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#101510"
    on-background: "#DFE4DB"
    surface: "#101510"
    surface-dim: "#101510"
    surface-bright: "#353B35"
    surface-container-lowest: "#0A0F0B"
    surface-container-low: "#181D18"
    surface-container: "#1C211C"
    surface-container-high: "#262B26"
    surface-container-highest: "#313630"
    on-surface: "#DFE4DB"
    surface-variant: "#3F493F"
    on-surface-variant: "#BECABC"
    outline: "#899487"
    outline-variant: "#3F493F"
    inverse-surface: "#DFE4DB"
    inverse-on-surface: "#2D322C"
    inverse-primary: "#026D31"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

**Red Hat Text** leads headlines and KPI figures with crisp geometric authority, **Instrument Sans** handles UI labels and agronomic guidance with high legibility, and **Red Hat Mono** formats coordinates, NDVI scores, and confidence percentages with `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Text"
    fontSize: 52px
    fontWeight: 700
    lineHeight: 58px
    letterSpacing: -1px
  display-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 32px
    fontWeight: 700
    lineHeight: 38px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Red Hat Text"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.5px
  headline-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Red Hat Text"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.25px
  title-lg:
    fontFamily: "Red Hat Text"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Red Hat Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop dashboards use a **12-column Fluid-to-Fixed Grid** capped at `1280px` with `24px` page margins and `20px`–`24px` grid gutters. Landing pages use generous `64px`–`80px` vertical section rhythm. Mobile viewports collapse multi-column grids to a single column with `16px` gutters.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 64px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy is built through **frosted glassmorphism** over soft ambient color fields:
- **Ambient Backdrop:** Soft radial emerald (`primary-95`) and sky (`info-container`) washes behind the canvas so translucent surfaces visibly refract light.
- **Glass Cards:** Semi-transparent white (`bg-light-surface-container-lowest/75`) with `backdrop-blur-md`, a crisp `1px` translucent white/outline border (`border-light-surface-container-lowest/80` or `border-light-outline-variant/40`), and a soft diffused emerald-tinted shadow (`shadow-lg shadow-light-primary/5`).
- **Interactive Controls:** Solid `bg-light-primary` pills and primary buttons sit cleanly above glass panels without competing blurs.

## Shapes

Generous, organic-modern radii soften the technical dashboard without feeling toy-like. Outer glass panels use `xl` (`24px`), nested cards and image frames use `lg` (`16px`), inputs and buttons use `md` (`12px`) or `full` (`9999px`) for segmented controls and status chips.

```yaml
rounded:
  sm: 6px
  DEFAULT: 10px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and responsive. Tab switches, crop toggles, and button hovers settle within `150ms` using `ease-out`, while result panels and modals enter with a gentle `240ms` deceleration curve. Decorative pulsing or continuous loops are avoided.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Direct, encouraging, and agronomically grounded in natural Portuguese (*"Fotografe a folha de perto para confirmar o diagnóstico"* rather than robotic system messages).
- **Capitalisation:** Sentence case across headings, navigation tabs, buttons, and risk badges.
- **Terminology:** Use consistent domain terms: *Diagnóstico*, *Cultura* (*Milho* / *Mandioca*), *Mapa de calor*, *Risco climático*, *Vigor NDVI*, *Técnico agrário*.
- **Action labels:** Verb-led outcomes (*"Analisar folha"*, *"Guardar no histórico"*, *"Marcar propriedade"*).
- **Numbers & units:** Use `tabular-nums`, Portuguese comma decimals in display copy where appropriate (`94,2%`, `0,74`), `°C`, `mm`, `km/h`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
