# Product

## Register

product

## Platform

web

## Users

Proofgate primarily serves release engineers and reviewers deciding whether a pull request is safe to merge. During the hackathon demo, judges are an equally important audience: they need to understand the causal evidence quickly without taking the agent conclusions on trust.

## Product Purpose

Proofgate turns pull-request review findings into reproducible evidence. Specialized agents investigate and patch in disposable worktrees, while deterministic code independently executes the same reproduction against base, PR, and patched revisions. Success means a reviewer can watch a real run, understand why each verdict is justified, and record a human decision without Proofgate changing a contributor branch or GitHub state.

## Positioning

Proofgate creates proof-carrying pull requests: findings reach humans only after causal reproduction and independent verification.

## Brand Personality

Forensic, decisive, trustworthy. The interface speaks in plain technical language, distinguishes agents from deterministic stages, and makes uncertainty visible instead of smoothing it over.

## Anti-references

- Neon hacker terminals and cyber-security theater
- Generic card-grid SaaS dashboards
- Glassmorphism, purple-blue gradients, and decorative agent animations
- Chatbot-first interfaces that hide workflow state in prose
- Dashboards that imply planned agents, fabricated metrics, or GitHub mutations that did not occur

## Design Principles

- Evidence before assertion: every important status links back to executions or an explicit event.
- Make causality the focal point: Base, PR, and Patched remain visually connected.
- Separate intelligence from control: agents and deterministic stages are labeled honestly.
- Progressive depth: the release verdict is immediate, while detailed evidence remains one selection away.
- Local means local: human decisions state clearly that no branch, pull request, or deployment changed.

## Accessibility & Inclusion

Meet WCAG AA contrast and interaction requirements. Never rely on color alone for status. Support keyboard navigation, visible focus, 200% zoom, reduced motion, touch targets of at least 44 by 44 pixels, and structural responsive layouts down to 320 pixels.
