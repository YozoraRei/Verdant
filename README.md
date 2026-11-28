# Verdant

> Learn to think like a programmer by building and automating a living farm.

Verdant is a web-based educational game that teaches programming through a farm simulation. Players write a small, purpose-built set of commands to control farm activities, solve progressively harder challenges, and automate repetitive work. **Fairy**, an AI learning companion, helps explain concepts, interpret errors, and offer contextual hints without replacing the player's problem-solving.

## Project goals

- Make programming concepts tangible through enjoyable farm gameplay.
- Introduce programming progressively: sequence, variables and data, loops, conditionals, functions and parameters, then algorithms and optimization.
- Provide contextual, hint-oriented AI tutoring through Fairy.
- Persist accounts, progress, program run history, achievements, and scores.
- Keep scoring and task completion authoritative on the server.

## MVP scope

- One cohesive Programming Farm experience (not a portal of mini-games).
- Approximately 10–15 progressive learning missions.
- A project-defined command language; no arbitrary user code execution in the first version.
- Fairy chatbot with programming help and game/task context.
- Registration, login, and user profiles.
- Saved progress and play results.
- A basic leaderboard with server-verified scores.

## Product principles

1. **Research before implementation** — inspect relevant public repositories and documentation, evaluate licenses and reuse constraints, then propose an approach before coding.
2. **New foundation** — build this repository as the primary project; treat older repositories as references only after inspection.
3. **MVP first** — finish one complete, coherent learning experience before expanding scope.
4. **AI as a tutor** — encourage reasoning with explanations and graduated hints rather than immediately giving complete solutions.
5. **Server-authoritative results** — never trust client-submitted scores or completion claims.
6. **Simple and maintainable** — choose the smallest architecture that satisfies the MVP requirements.

## Technology foundation

- **Web tooling:** Vite 7, React 19, TypeScript 5.9, pnpm workspaces.
- **3D rendering:** Babylon.js 8.
- **Build flow:** TypeScript typecheck, tests, then Vite production build.
- **Development server:** Vite, launched from the repository root through `python main.py`.

The frontend uses React for interface composition and Babylon.js for the 3D farm world. Game simulation logic should remain separable from rendering so that authoritative validation can later run on the server.

## Repository structure

```text
Verdant/
├── apps/
│   └── web/
│       ├── index.html
│       ├── vite.config.ts
│       └── src/
│           ├── main.tsx
│           ├── App.tsx
│           ├── components/
│           └── styles/
├── packages/
├── pnpm-workspace.yaml
├── package.json
└── main.py
```

## Development workflow

`Research → Analysis → Proposal → Approval → Implementation → Testing`

Before adopting a dependency, repository, architecture, or external asset, record why it fits the MVP and verify its license and reuse conditions.

## Run from the repository root

Requirements: Python 3, Node.js 22+, and pnpm.

```bash
# Install dependencies (first run)
python main.py install

# Start the Vite development server
python main.py

# Quality checks and production build
python main.py typecheck
python main.py test
python main.py lint
python main.py build

# Preview production output
python main.py start
```

The root launcher delegates to pnpm workspace scripts. It does not compile the project during `git pull`; Vite serves modules during development and produces optimized output only during a production build.

## Status

*Repository foundation / early implementation.* The roadmap and product goals describe intended scope, not a claim that those features are complete.

## License

No project license has been selected yet. Do not assume this repository or its contents are open source until a license is added.
