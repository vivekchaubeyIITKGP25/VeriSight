# VeriSight Design Notes

This file documents the current design direction for VeriSight so I can keep the product visually consistent while I keep building it.

## Design Goal

I want VeriSight to feel:

- calm
- trustworthy
- minimal
- product-grade
- readable in both light and dark mode

The interface should look like a serious verification tool, not a flashy demo page.

## Brand Direction

- Product name: `VeriSight`
- Core idea: media authenticity checking with explainable results
- Visual mood: security product + modern review workspace
- Logo: eye mark from [`assets/verisight-eye.svg`](/home/max/project/truthlens/assets/verisight-eye.svg)

## Theme Rules

### Light mode

Light mode is the default experience.

- Base surface: white
- Background: soft bluish-white gradient
- Text: dark navy / slate for strong readability
- Accent: deep blue / indigo
- Supporting success: soft green
- Supporting alert: soft red

Light mode should never appear gray-black or inherit the operating system dark palette by accident.

### Dark mode

Dark mode is an intentional alternate view.

- Background: luxury black / charcoal
- Panels: near-black elevated surfaces
- Text: warm light neutral
- Accent: slightly luminous blue

Dark mode should feel premium and focused, not neon or overly saturated.

## Color Intent

### Core colors

- Primary accent: trust blue
- Secondary positive: verification green
- Secondary alert: risk red
- Neutral text: deep slate in light mode, soft ivory in dark mode
- Borders: subtle and low-noise

### Usage rules

- Blue is for selected states, active tabs, trusted actions, and key highlights
- Green is for authentic or safe indicators
- Red is for likely fake or critical warnings
- Orange is for uncertain or suspicious states
- Large gradient areas should stay soft and understated

## Typography

- Primary font: `Inter`
- Monospace support: `Space Mono`

### Typography behavior

- Headlines should be bold, compact, and easy to scan
- Body text should stay clean and neutral
- Supporting copy should not be too faint in light mode
- Tiny uppercase labels should be used sparingly for structure, not decoration

## Layout Principles

The product should feel compact like an extension but expandable like a full review console.

### Main structure

- Sticky top header
- Centered application shell
- Large primary scanner surface
- Clear split between input, result, evidence, and history

### Spacing

- Use generous whitespace
- Avoid dense stacking of cards
- Keep sections clearly separated with spacing before adding borders

## Key UI Areas

### Header

The header should include:

- VeriSight logo
- product label
- navigation tabs
- light/dark toggle
- backend/runtime status

It should remain slim, readable, and stable while scrolling.

### Input workspace

This is the main action area. It should support:

- drag and drop
- upload
- link paste
- forwarded message paste

The primary action should stay obvious without overpowering the page.

### Result card

The result area should communicate:

- verdict
- confidence
- short explanation
- trust level

This section must be immediately understandable within a few seconds.

### Model breakdown

The breakdown section should:

- show multiple lanes clearly
- avoid technical clutter
- let users expand details only when needed

### Timeline / trace

The trace area should feel structured and minimal. It should show possible origin and modification flow without turning into a noisy forensic chart.

### Preview panel

The preview area should present:

- original media
- analyzed media or heatmap
- manipulation hints

The media frame should always have clear contrast in both themes.

### History

History should be useful, compact, and easy to clear.

- recent items should be scannable
- status badges should be easy to distinguish
- `Delete History` should remain accessible

## Component Rules

### Cards

- Rounded corners: `12px` to `20px`
- Soft borders
- Soft shadows
- No heavy glass effects

### Buttons

- Rounded pill or soft rounded rectangle
- 200ms ease-in-out motion
- subtle lift on hover
- clear active state

### Tabs

- Minimal pill style
- Strong enough contrast in light mode
- Active state should use blue tint and darker text

### Status badges

- Small and readable
- Color-coded but never color-only
- Should still make sense with accompanying text

## Interaction Rules

- Motion should be subtle
- Expand/collapse should feel smooth
- Loading states should not flash aggressively
- Hover should add slight elevation, not dramatic scaling
- Theme switching should be immediate and persistent

## Accessibility Rules

- Text must remain readable in light mode
- Light mode should default to a bright surface
- Important controls should not rely on faint outlines alone
- Color contrast must remain strong for buttons, tabs, and helper text
- State should never rely on color alone

## Extension Design Notes

The extension popup should follow the same design language as the main app:

- same theme behavior
- same blue accent
- same logo
- same clean spacing

The popup should feel like a compact shortcut to the full console, not a separate product.

## What To Avoid

- flashy gradients
- oversized shadows
- low-contrast light mode text
- dark mode leaking into light mode
- too much decorative glassmorphism
- cluttered dashboards
- marketing-style visual noise

## Implementation References

The current design is primarily implemented in:

- [index.html](/home/max/project/truthlens/index.html)
- [css/style.css](/home/max/project/truthlens/css/style.css)
- [js/app.js](/home/max/project/truthlens/js/app.js)
- [extension/popup.html](/home/max/project/truthlens/extension/popup.html)
- [extension/popup.css](/home/max/project/truthlens/extension/popup.css)
- [extension/popup.js](/home/max/project/truthlens/extension/popup.js)

## Short Design Summary

If I make new screens or refine existing ones, I should keep asking:

- Is it readable immediately?
- Does it feel trustworthy?
- Is the light mode actually light?
- Is the interface cleaner after this change?
- Does it still feel like VeriSight?
