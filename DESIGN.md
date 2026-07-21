---
name: Proofgate
description: A forensic evidence workspace for causally verified pull requests.
colors:
  canvas-graphite: "oklch(15% 0.012 145)"
  surface-ledger: "oklch(18% 0.014 145)"
  surface-raised: "oklch(21% 0.016 145)"
  surface-active: "oklch(25% 0.018 145)"
  divider: "oklch(34% 0.022 145)"
  text-primary: "oklch(94% 0.012 125)"
  text-muted: "oklch(70% 0.018 125)"
  proof-moss: "oklch(76% 0.13 137)"
  warning-amber: "oklch(78% 0.13 78)"
  failure-red: "oklch(67% 0.17 28)"
  activity-blue: "oklch(73% 0.09 235)"
typography:
  display:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "3.5rem"
    fontWeight: 700
    lineHeight: 0.98
    letterSpacing: "-0.04em"
  display-mobile:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 700
    lineHeight: 0.98
    letterSpacing: "-0.04em"
  title:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.018em"
  subtitle:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.25
  lead:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.55
  hero-body:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.96rem"
    fontWeight: 400
    lineHeight: 1.65
  body:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "SFMono-Regular, Consolas, Liberation Mono, monospace"
    fontSize: "0.6875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.12em"
rounded:
  control: "4px"
  panel: "8px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
  section: "48px"
components:
  button-primary:
    backgroundColor: "{colors.proof-moss}"
    textColor: "{colors.canvas-graphite}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 16px"
    height: "44px"
  panel:
    backgroundColor: "{colors.surface-ledger}"
    textColor: "{colors.text-primary}"
    rounded: "{rounded.panel}"
    padding: "12px 16px 16px"
  evidence-chip:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "2px 6px"
---

# Design System: Proofgate

## Overview

**Creative North Star: "The Causal Tribunal"**

Proofgate feels like a release review already in progress: forensic, decisive, and calm under pressure. The interface combines a release theater's immediate three-stage comparison with an evidence desk's inspection depth. It is dense because the decisions are technical, but never obscure; a judge should understand why a verdict exists before trusting it.

The composition is deliberately asymmetric. The Base/PR/Patched tribunal is the dominant plane, while a narrower evidence inspector and human gate provide progressive depth. Agent activity is a compact rail, not a cast of animated characters. At 860px the inspector moves below the tribunal, and at 620px controls and lanes reflow for touch without hiding evidence.

**Key Characteristics:**

- Causality is visually connected across Base, PR, and Patched.
- Moss is rare and therefore authoritative.
- Evidence density comes from alignment, dividers, and monospace metadata rather than card proliferation.
- Motion is limited to live-state feedback and short control transitions.

## Colors

Graphite-green neutrals evoke a physical evidence ledger without imitating a terminal. Proof Moss carries proof, focus, selection, and the primary action; amber, red, and blue remain strictly semantic.

### Primary

- **Proof Moss:** The sole brand accent for the run action, focus rings, affirmative evidence, and current selection.

### Secondary

- **Activity Blue:** A temporary process color used only while deterministic or agent work is active.
- **Warning Amber:** Reserved for risk, uncertainty, pre-existing defects, and inconclusive outcomes.
- **Failure Red:** Reserved for failed executions, blocked outcomes, and rejected human disposition.

### Neutral

- **Canvas Graphite:** The uninterrupted application ground.
- **Ledger Surface:** The default evidence plane.
- **Raised and Active Surfaces:** Tonal steps for selection, fields, and compact controls.
- **Primary and Muted Text:** High-contrast content with quieter metadata and descriptions.

**The Restrained Evidence Rule.** Proof Moss occupies less than ten percent of the screen. If moss becomes atmosphere, it has lost its authority.

**The Semantic Pairing Rule.** Color never carries a verdict alone; every state also has text, an icon, or both.

## Typography

**Display Font:** Native system sans
**Body Font:** Native system sans
**Label/Mono Font:** SFMono-Regular, Consolas, Liberation Mono

**Character:** A single technical sans keeps the system direct and contemporary. Monospace is reserved for identifiers, revisions, timestamps, durations, paths, and compact state labels so machine evidence reads differently from explanation.

### Hierarchy

- **Display** (700, 3.5rem desktop / 2.5rem mobile, 0.98): Empty-state thesis only; never routine dashboard headings.
- **Title** (600, 1.125rem, 1.25): Panel and inspector headings.
- **Subtitle** (600, 1rem, 1.25): Compact rail and product headings.
- **Lead** (400, 0.875rem, 1.55): Prominent controls and supporting empty-state copy on mobile.
- **Hero body** (400, 0.96rem, 1.65): Empty-state explanation on larger screens.
- **Body** (400, 0.8125rem, 1.55): Explanations and evidence summaries, capped by their panel width.
- **Label** (700, 0.6875rem, 0.1em, uppercase): Eyebrows, state categories, and evidence metadata.

**The Evidence Register Rule.** Use monospace for machine facts, never for prose. Proofgate must not become a neon hacker terminal by typography alone.

## Elevation

Proofgate has no ambient shadows. Depth comes from three tonal surface steps, one-pixel dividers, and an occasional inset moss selection bar. The sticky inspector preserves spatial continuity without pretending to float above the evidence.

**The Flat Ledger Rule.** Every surface is flat at rest. A darker canvas and lighter ledger planes establish hierarchy; diffuse glow and glass blur are forbidden.

## Components

### Buttons

- **Shape:** Compact, squared controls with gently eased corners (4px) and a minimum 44px touch target.
- **Primary:** Proof Moss on Canvas Graphite, used only for starting a proof gate.
- **Hover / Focus:** A small one-pixel lift on pointer hover and a two-pixel moss outline on keyboard focus; reduced-motion users receive an immediate state change.
- **Secondary:** Tonal graphite with a divider border. Human decisions retain semantic text and borders without becoming competing primary actions.

### Chips

- **Style:** Two-pixel category corners, monospace uppercase text, tonal fill, and a one-pixel semantic border.
- **State:** Severity and run-state chips always retain explicit text labels.

### Cards / Containers

- **Corner Style:** Restrained panel radius (8px), never nested rounded-card stacks.
- **Background:** Ledger Surface by default; Raised Surface only for a selected or contained sub-region.
- **Shadow Strategy:** None; see the Flat Ledger Rule.
- **Border:** One-pixel Divider on every major evidence plane.
- **Internal Padding:** 12px top with 16px sides and bottom.

### Inputs / Fields

- **Style:** Canvas fill, one-pixel divider, 4px corners, plain technical copy.
- **Focus:** A two-pixel Proof Moss outline outside the control.
- **Error / Disabled:** Disabled controls retain their structure at reduced opacity; errors use Failure Red plus text.

### Navigation

The fixed product header presents identity, real revision context, previous runs, and the single run action. Below 620px it becomes a two-row control surface with full-width touch targets; no hamburger hides critical run state.

### Causal Tribunal

The signature component keeps Finding, Base, PR, Patched, and Verdict in one aligned row. The PR column has a quiet vertical field so the introduced change remains legible; selection uses an inset moss bar. On narrow screens, the comparison scrolls as one intact unit rather than collapsing causality into disconnected cards.

### Agent Rail and Evidence Timeline

The rail shows only implemented agents and distinguishes running, completed, and failed states. The timeline is reverse chronological, sequence-backed, and compact; it is an audit trail, not an activity feed fabricated for drama.

## Do's and Don'ts

### Do:

- **Do** keep Base, PR, and Patched aligned in one causal reading direction.
- **Do** use Proof Moss only for proof, focus, selection, and the primary action.
- **Do** preserve 44px controls, visible keyboard focus, reduced motion, and layouts down to 320px.
- **Do** label local review plainly: no branch is modified and nothing is pushed.
- **Do** expose uncertainty and execution failure instead of smoothing either into a verdict.

### Don't:

- **Don't** use neon hacker terminals and cyber-security theater.
- **Don't** create generic card-grid SaaS dashboards; alignment and evidence planes must carry the composition.
- **Don't** use glassmorphism, purple-blue gradients, or decorative agent animations.
- **Don't** create chatbot-first interfaces that hide workflow state in prose.
- **Don't** imply planned agents, fabricated metrics, or GitHub mutations that did not occur.
- **Don't** use shadows, decorative gradients, or moss as a broad background treatment.
