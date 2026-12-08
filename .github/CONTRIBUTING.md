# Contributing

Issues and pull requests are welcome.

- **Set up and run it:** `pnpm install`, then `pnpm demo`. No keys are needed. [docs/development.md](../docs/development.md) has the rest.
- **Before a pull request:** `pnpm check-types`, `pnpm check` and `pnpm test` pass. CI runs the same three.
- **A change to a screen** follows [docs/design.md](../docs/design.md) and comes with screenshots: `pnpm --filter @world-ledger/qa shot` takes them and checks accessibility.
- **A change to how the ledger writes** starts in [docs/writing.md](../docs/writing.md), with the failure that prompted it, then goes into a prompt or a check. A prompt change is a version bump with a test.
- **A new source** meets the bar in [docs/sources.md](../docs/sources.md) §2. Say how you checked it.
- **A measurement** goes into [docs/findings.md](../docs/findings.md) with its numbers.

[docs/roadmap.md](../docs/roadmap.md) lists what is not built, which is the best place to find something to work on.
