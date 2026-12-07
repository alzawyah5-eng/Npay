# Dedicated PostgreSQL persistence

The current schema lives in `dedicated/`. Start with the [database-to-backend contract and runbook](../../docs/database-handoff.md) and the [generated catalog and ERD](../../docs/database-dictionary.md). Historical migrations 001–003 describe the retired disposable aggregate. The dedicated runner validates each manifest checksum and the target catalog before executing any pending SQL.
