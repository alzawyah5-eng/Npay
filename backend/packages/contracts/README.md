# Contracts

Reserved module directory. No implementation yet. Follow the architecture and release gates under the repository-root `docs/` directory. Use synthetic fixtures only.

Public API schemas support generation of typed clients for both frontend applications. Keep public client schemas separate from private adapter contracts. Frontend builds must not import backend services, database models, secrets or provider adapters.
