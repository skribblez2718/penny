# Penny service definitions

Use this directory for deployment definitions and operating notes for Penny jobs that run independently of an interactive Pi session. Keep the executable and state rules in the workspace that owns them. Scheduled maintenance should run as a one-shot job unless it needs a resident process.

Service definitions are opt-in. Use operator-supplied locations and configuration; do not store credentials, live state, logs, or machine-specific paths here. Adding a definition does not install or enable it.

[**`artifact-cleanup`**](artifact-cleanup/README.md) ships an opt-in user service and daily timer for the [read-only inventory](../docs/humans/state-management/state-management.md#inspect-artifact-cleanup-readiness). The service cannot delete artifacts.
