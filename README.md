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
6. **Simple and maintainable** — choose the smallest architecture that satisfies the product requirements.

## Main system areas

| Area | Responsibility |
|---|---|
| Web application | Public pages, authentication, profile, game UI, code editor, Fairy, leaderboard |
| Game engine | Farm state, command interpretation, deterministic execution, mission validation |
| Backend API | Application services, authorization, orchestration, persistence |
| AI service | Fairy conversations, prompt/context assembly, safe tutoring behavior |
| Database | Users, progress, run history, mission results, achievements, leaderboard data |

Core M2 technology choices have been confirmed and are recorded in [Technology Stack](docs/TECH-STACK.md). Supporting decisions (including ORM, authentication, API hosting, and the server-side verification protocol) remain open until separately reviewed.

## Documentation

- [Project roadmap and milestone plan](docs/ROADMAP.md)
- [Confirmed M2 technology stack and open decisions](docs/TECH-STACK.md)
- [Reference library index](docs/references/README.md)
- [Python-like programming and farm automation research](docs/references/python-programming-farm-automation.md)

## Development workflow

`Research → Analysis → Proposal → Approval → Implementation → Testing`

Before adopting a dependency, repository, architecture, or external asset, record why it fits the MVP and verify its license and reuse conditions.

## Run from the repository root

A root-level Python launcher provides one entry point for the currently implemented
application. It starts the Next.js web app from `apps/web`, so you do not need to
change directories manually.

Requirements: Python 3 and Node.js (with npm).

```bash
# Install web dependencies (first run)
python main.py install

# Start the development server (default command)
python main.py
# or explicitly
python main.py dev
```

Other supported commands:

```bash
python main.py build
python main.py start
python main.py lint
```

The launcher currently manages the web app because it is the only runnable
application in the repository. As backend, worker, or other independently
running services are added, register them in the root launcher so one command
can orchestrate the complete development environment.

## Status

<em>Planning / repository foundation.</em> The roadmap is a proposed delivery plan, not a claim that the milestones or features have been implemented.

## License

No project license has been selected yet. Do not assume this repository or its contents are open source until a license is added.
