# Security

## Reporting

Use the repository's private vulnerability reporting feature on GitHub if it is available. If it is unavailable, open an issue asking for a private reporting channel and keep the vulnerability details out of the public issue.

Include the Req version, operating system, affected feature, observed impact, and a synthetic way to reproduce the behavior. Remove credentials, private URLs, request bodies, and workspace data before sharing logs or screenshots.

## Scope

Req processes untrusted HTTP responses and import documents locally. Req's database is unencrypted. Use the private field controls and OS-backed credential storage for sensitive values. Review exports and clipboard contents before sharing. Servers may echo credentials in their responses.

The security review describes the IPC, network, storage, and import boundaries and the outstanding dependency advisories. [Release security review](docs/security-review.md) · [Data and credentials](docs/usage.md#local-database-and-credentials)
