# Historical migrations

001–003 are preserved SQL for the earlier public-schema aggregate. The dedicated PostgreSQL 17 runner uses the [forward migration manifest](../dedicated/manifest.json). The runner rejects an occupied target with missing or unknown history.
