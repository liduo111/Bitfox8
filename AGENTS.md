# Bitfox 8 project context

- Start with git status, the relevant issue or latest request, CHANGELOG.md and the code touched by the task. Preserve unrelated user changes. The main tree is the current V4.1 engineering project. V1 and combined V2/V3 are historical tags.
- Work in small, reviewable changes. For a new feature, state the observable outcome, the existing behavior to preserve and a focused test. The user can work in Chinese. Keep the public README pair consistent when claims, controls, setup or entry points change.
- Edit firmware in site/*.asm, hardware in rtl/*.v and the browser shell in site/. sim/carts.cjs assembles the ROM. build.py bundles the current precompiled model. Building the HTML alone will not rebuild Verilog.
- Run python scripts/check.py for a quick replay. Changes to RTL or firmware need the rebuild and independent hardware tests described in guides/verification.md. Explain changed pixels or timing before accepting new reference results. Keep generated logs local and separate reference reports under reports/.
- After intentional demo changes, run python scripts/check.py --publish-copy and verify the published file matches the tested bundle. Keep docs/cpu and docs/compare stable as historical examples.
- Record user-visible changes in CHANGELOG.md. Use ROADMAP.md for unimplemented proposals. Small fixes do not need a README rewrite. Present the test command, observed result and any untested hardware assumptions when handing work back.
- Publish or release within the user's requested scope. Keep credentials, employer material and local machine paths out of public artifacts. No hardware timing or board claim without measurement.
