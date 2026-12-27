# Agent Office UI — AO-020

Standalone presentation library. AO-038 organizes existing components internally
without changing their public API, theme, visual behavior, or consumer usage.
No application state, gateway, auth, routing, business rules or IO belongs here.

## Sole visual source

All visual primitives, iconography, colors, typography, spacing, radius, borders,
shadows, badges and controls must originate in this design system. Feature modules
compose UI, own business logic and workflow-specific presentation/layout using
DS tokens. No new ad-hoc styles, raw icons or duplicate color/font scales.
An exception requires Guardian review, explicit ADR and human approval.

## Atomic organization

The taxonomy is pragmatic: foundations contain visual infrastructure and generic
layout; atoms contain indivisible reusable primitives and native controls;
molecules group reusable structure, feedback, and data presentation. Organisms,
templates and pages remain feature-owned compositions until a shared,
behavior-independent component actually warrants promotion. No empty layers or
product behavior belong in this library.

Components import other internal modules directly, never through the public
facade. Atoms remain independent of molecules and foundations; foundations
remain independent of atoms and molecules, and may use root theme tokens.
Molecules can compose atoms and foundations. No production module imports tests.

| Internal location (under src/) | Public API |
| --- | --- |
| foundations/ThemeScope.tsx + root theme.ts | ThemeScope, theme presets, createTheme, roles and types |
| foundations/layout.tsx | Stack/Grid, small/medium/large gaps, 2/3 columns collapsing to one; Gap |
| atoms/Button.tsx | primary/quiet/text/selection; native type defaults to button; explicit submit, disabled and ref |
| atoms/Icon.tsx | all nine legacy glyphs unchanged: today, office, build, projects, operate, knowledge, settings, arrow, empty; sizes 16/19/20/22/24/29/32 |
| atoms/BrandMark.tsx + root brand/ | approved logo 01 orchestration, app/light/dark native SVG and outlined lockup asset; decorative by default, optional explicit meaningful label |
| atoms/primitives.tsx | Eyebrow, Badge (accent/neutral/good/warn/bad), StatusDot (decorative with visible status text); BadgeTone |
| atoms/fields.tsx | Label, Input, Select, Textarea, Help, ErrorText, FieldMessage; native props and refs, caller-owned label/description/invalid IDs |
| molecules/Panel.tsx | Panel (section/article/div; default/subtle), PanelHeader |
| molecules/Field.tsx | Field wrapper; compose native controls and labels |
| molecules/feedback.tsx | Feedback info/static, status/polite atomic, error/alert; EmptyState with h2/h3 |
| molecules/data.tsx | Facts (native dl; stack/tiles), ItemList (unordered/ordered) |

Root index.ts remains the public named export facade. Root theme.ts, ui.css and
brand/*.svg remain at their stable paths for package exports and existing token
and asset checks. These paths are intentionally not moved into layer folders;
consumers do not import internal modules by path.

Import the public stylesheet and ThemeScope from the package; do not deep-import source. ThemeScope applies scoped variables only for a validated configuration. Typography classes:
ao-ui-heading, ao-ui-description, ao-ui-eyebrow; ao-ui-link styles a caller-owned
anchor, not a router Link. State text accompanies colors; consumer decides
loading, empty, unavailable/offline, denied, error and success. Use explicit
native labels and ARIA at call sites. Logo source geometry and colors immutable;
SVG assets are local and outlined where needed (no font download or injection).

## Theme setup

Material Design 3-inspired semantic roles (not full Material Design or a third-party UI package).
Public API: LIGHT_THEME, DARK_THEME, COLOR_ROLES, ThemeConfig, ThemeColors,
ColorRole, ThemeResult, createTheme and ThemeScope. Pass a complete role map
with mode light or dark; configure by copying a preset and replacing any
semantic role, then call createTheme. Valid returns an immutable normalized
copy, invalid returns only {kind:"invalid"} (no value echo or hidden fallback).
Only exact own data records and six-digit opaque hex are accepted, no extras,
accessors/inherited properties, CSS payloads, malformed/proxy errors or low
contrast. Every named intended text pair >=4.5, outline/focus >=3 on intended
surface/background combinations. Caller handles invalid result explicitly;
ThemeScope refuses invalid config and does not render children. Nested scopes
independent. Default presets verified; no font download, storage, custom
theme persistence, global theme switch or login. Color scheme is scoped.

```tsx
import { createTheme, LIGHT_THEME, ThemeScope, Button } from '@agent-office/design-system';
import '@agent-office/design-system/styles.css';
const result = createTheme({mode:'light', colors:{...LIGHT_THEME.colors,primary:'#194DAB'}});
// caller may select another validated preset or show an explicit error.
if (result.kind === 'valid') {
  // Render <ThemeScope theme={result.theme}><Button>Action</Button></ThemeScope>
}
```

## Tokens / usage

Atlas Azul base navy #142a4c, accent #245fd7, highlight #97bbff, canvas #f4f6fa;
ink #172a43, muted #52647e, white surface, semantic accent/neutral/success/
warning/error pairs. Separate decorative and control borders (#73849A);
focus #245fd7, spacing 4/8/12/16/20/24px, radius 8/13/pill, subtle shadow,
44px control height, system-font fallback 15px body/13px small/18px title.
Focus-visible uses 3px outline and offset. Grid collapses at 700px, honors
reduced motion. All selectors scoped to ao-ui; no global reset or remote assets.

From the repository root run npm ci --ignore-scripts --no-fund, then npm run dev --workspace agent-office-frontend; open
http://127.0.0.1:5173/e2e/harness/design-system.html.
Gallery examples are synthetic, local-only; no storage, API, auth, provider, real
data or product route, and no Vite production input. Existing demo/entry,
features, app, components and styles unchanged. Root JS workspace lock and
CI wiring change only as documented by ADR-0020; no external package drift.

Unit/typecheck and actual desktop/mobile gallery checks target native semantics,
keyboard, focus, responsive widths, computed normal text contrast 4.5:1 / large
3:1 and meaningful border/focus 3:1, all icons and logo, and production exclusion.
These are targeted checks, not a full WCAG certification. AST import guard is
static, not a runtime sandbox. No new dependency or external provider.

Preserve state and security contracts when composing feature views; keep
workflow-specific copy and presentation in its feature.
Tables, filters, tabs, dialogs, timelines, whiteboard/chat-message primitives
remain catalog candidates until actual contracts and use cases justify them.
