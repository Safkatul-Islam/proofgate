# Seeded pull-request story

The tracked `base` directory is copied into `.proofgate/demo-repo`; it is never a nested Git repository in source control. `patches/demo-pr.patch` is then applied on `demo/pr`.

The fixture intentionally provides five investigation surfaces for later milestones:

1. **PR correctness regression:** fractional discounts are rounded down instead of to the nearest cent.
2. **PR security regression:** invoice ownership enforcement is removed.
3. **PR browser regression:** the invoice form listens for `change` instead of `submit`.
4. **Pre-existing defect:** a zero balance can receive the minimum late fee on both refs.
5. **Safe false-positive surface:** customer-note HTML uses an HTML sink only after entity escaping.

The app's existing tests stay green on both refs. P0B includes separate reproduction artifacts for the correctness regression, pre-existing defect, and safe false-positive surface without weakening or modifying those tests. P1 detects the deleted invoice-owner guard with a deterministic local rule and requires an agent-authored reproduction to survive the same Base/PR/Patched tribunal. P2 detects the form-event change, requires a typed Browser QA flow, and captures Base/PR/Patched Playwright screenshots through that same tribunal.
