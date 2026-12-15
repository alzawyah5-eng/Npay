# Npay deployment readiness

The staging target uses the self-hosted Next.js dashboard, Nest API and worker on a dedicated Ubuntu 24.04 EC2 instance, with private RDS PostgreSQL 17. The target HTTPS origin is npay.nukhbapay.com. LWS manages its DNS.

The AWS template, operator commands, host configuration, local integration test instructions, permissions, budget and hosted acceptance checks are in the [AWS staging runbook](../infra/staging/README.md).
