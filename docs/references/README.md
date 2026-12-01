# Reference Library

This directory contains external references used during Verdant research and design.

## Research notes

- [TFWR fidelity: verification matrix](tfwr-verification.md) — what is verified, flagged or missing in the Game API/mechanics.
- [Python-like Programming & Function-based Farm Automation](python-programming-farm-automation.md) — M1 research on Python/Python-like player code, game-provided APIs, farm/robot automation, and step-based execution.

## What belongs here

Add a reference only when it informs a concrete product or engineering decision, for example:

- Public repositories and implementation examples.
- Official framework, language, and API documentation.
- Research papers or educational-design resources.
- Security guidance and relevant standards.
- License texts or attribution records when required.

## Before adding a reference

For each reference, record:

1. Title and source URL.
2. Publisher/author and date (or access date).
3. Why it is relevant to Verdant and which milestone it supports.
4. License and reuse conditions, if code, assets, or text may be reused.
5. A concise summary of useful findings and limitations.
6. The decision or question it informs.

Prefer linking to the original source over copying its content. Do not place third-party source code, assets, or large excerpts here unless their license and attribution requirements have been checked.

## Suggested organization

```text
docs/references/
├── README.md
├── python-programming-farm-automation.md
├── repositories/       # Evaluated public repositories (create when needed)
├── technologies/       # Official technical documentation
├── game-design/        # Game and learning design research
├── ai/                 # AI integration and tutoring references
└── security/            # Security guidance and standards
```

Create subdirectories only when there is material to put in them. Keep this index current as references are added.
