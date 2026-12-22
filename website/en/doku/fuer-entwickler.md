---
title: 'For developers: architecture, security, business rules'
description: The technical documentation in the repository – architecture, security rules, data model, business rules and conventions – and which document to read when.
---

# For developers: architecture, security, business rules

Besides this website, the repository carries the technical documentation in `docs/`. It is written in English and describes what is built; what is only planned is marked "planned". Here is an overview of which document you need when.

## The five documents

- **[Architecture](__REPO_URL__/blob/main/docs/architecture.md)** – the two-minute overview: monorepo, modules and their boundaries, kernel, how a request flows, jobs and events, the AI layer, the MCP server. Start here.
- **[Security](__REPO_URL__/blob/main/docs/security.md)** – the rules every change must keep: sign-in, tenant separation, secrets, uploads, immutability, supply chain, AI. It ends with the **known limitations**. Report vulnerabilities privately as described in [`SECURITY.md`](__REPO_URL__/blob/main/SECURITY.md), not in a public issue.
- **[Data model](__REPO_URL__/blob/main/docs/data-model.md)** – the tables, their relations and what the database itself guards (row-level security, triggers against later changes).
- **[Business rules](__REPO_URL__/blob/main/docs/business-rules.md)** – every rule with its ID (`R-…`) and where it is implemented. Tax statements in it are **not tax advice**.
- **[Features](__REPO_URL__/blob/main/docs/features.md)** – the feature list with the IDs (`INV-20`, `RCP-13` …) that comments and tests refer to, and the status of each: built, partly built or planned.

In addition there are the [conventions](__REPO_URL__/blob/main/docs/conventions.md) for code, tests, database, Git and the UI library, and [`CONTRIBUTING.md`](__REPO_URL__/blob/main/CONTRIBUTING.md) for how a contribution works.

## Where to start

| You want to …                               | Read …                                                                                              |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| understand how BillJack is built            | Architecture                                                                                        |
| add a business module                       | Architecture (anatomy of a module), conventions                                                     |
| change a table or a migration               | Data model, conventions (database)                                                                  |
| change something that calculates or blocks  | Business rules – the rule ID goes into the comment and the test                                     |
| touch an endpoint, an upload or the sign-in | Security, above all the checklist for a change                                                      |
| build an interface for AI or automation     | Architecture (AI layer), [connect via MCP](/en/doku/mcp-verbinden), [API quick start](/en/doku/api) |

The local setup and the rules for pull requests are on the [Development](/en/doku/entwicklung) page.
