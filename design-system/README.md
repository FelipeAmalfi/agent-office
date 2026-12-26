# Agent Office UI — AO-020

Standalone presentation library; **not connected to production pages yet**.
Review the dev gallery before migrating the shell and all screens through separate
behavior-preserving PRs. No application state, gateway, auth, routing, business
rules or IO belongs here.

## Sole visual source after migration

All visual primitives, iconography, colors, typography, spacing, radius, borders,
shadows, badges and controls must originate in this design system. Feature modules
compose UI, own business logic and workflow-specific presentation/layout using
DS tokens. No new ad-hoc styles, raw icons or duplicate color/font scales.
An exception requires Guardian review, explicit ADR and human approval. Existing
legacy components/styles remain untouched temporarily during this standalone PR,
then migrate all usages; enforce consumption after those migration PRs. The
current AST guard enforces inward UI dependencies and deliberately does not
invalidate legacy product screens. No claim that migration is complete.

## Component catalog

| Module | Finite API |
| --- | --- |
| primitives.tsx | Panel (section/article/div), PanelHeader, Eyebrow, Badge (accent/neutral/good/warn/bad) |
| Button.tsx | primary/quiet/text; native type defaults to button; explicit submit, disabled and ref |
| Icon.tsx | all nine legacy glyphs unchanged: today, office, build, projects, operate, knowledge, settings, arrow, empty; sizes 16/19/20/22/24/29/32 include all current usage |
| BrandMark.tsx + brand/ | approved logo 01 orchestration, app/light/dark native SVG and outlined lockup asset; decorative by default, optional explicit meaningful label |
| fields.tsx | Field, Label, Input, Select, Textarea, Help, ErrorText; native props and refs, caller-owned label/description/invalid IDs |
| feedback.tsx | Feedback info/static, status/polite atomic, error/alert; EmptyState with h2/h3 |
| layout.tsx | Stack/Grid small/medium/large gaps; 2/3 columns collapsing to one; native Facts dl |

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

After merge migrate shell/session/budget/chat/runs/feed/home, preserve existing
state/security contracts, extract run-specific copy/presentation in its feature.
Tables, filters, tabs, dialogs, timelines, whiteboard/chat-message primitives
remain catalog candidates until actual contracts and use cases justify them.
