# Security policy

BillJack handles invoices, bank transactions, receipts and mailbox credentials. We take
vulnerabilities seriously.

## Reporting a vulnerability

Please **do not** open a public issue. Report privately through GitHub: open the **Security**
tab of this repository and choose **Report a vulnerability** (private vulnerability reporting).
Only the maintainers see the report.

Include what you found, how to reproduce it and the affected version or commit – with invented
data only, never with real invoices, bank statements or credentials. We will acknowledge the
report and keep you informed about the fix.

## Supported versions

Until the first release, only the latest commit on `main` is supported.

## Design principles

The full rules and the list of known limitations are in [`docs/security.md`](docs/security.md).

- Security never relies on the source code being secret.
- Every route requires a session and is bound to a workspace (deny by default).
- Two database roles: migrations run with DDL rights, the application without.
- Secrets come from the environment and are never logged or returned by the API.
