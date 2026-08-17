# Beamer Pipeline Public

Convert academic papers or structured paper notes into a Chinese academic Beamer deliverable through the same seven-phase pipeline shape as the original `/beamer` shortcut, while keeping the public package free of private Telegram queue, worker, session, and local-path coupling.

## Installation

```bash
clawhub install beamer-pipeline-public
```

## Usage

See [SKILL.md](./SKILL.md) for full documentation.

## Quality gates

```bash
npm run verify:repo
npm run verify:output -- --out out --source paper.md
npm run verify
npm run setup-hooks
```

The checks are deterministic and read-only. CI compiles the bundled fixture without calling an agent, model, Telegram, OpenClaw runtime, or private database.

## License

MIT-0
