# Security Policy

## Security Boundaries

`@pianner/dsh-subagent-routes` enforces strict host-owned authorization boundaries:

- **No allowlist bypass**: Explicit model routing always intersects `subagentModelSelection.allowedRoutes()` with live `llm` provider models, and re-validates the allowlist immediately before child activation.
- **No hidden storage or credential access**: The plugin persists nothing on disk and never reads, logs, or stores provider credentials.

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.0.x` | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.
Use GitHub's **Private Vulnerability Reporting** (Security Advisories) on this repository to report issues confidentially.
