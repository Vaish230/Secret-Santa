# Architecture

React/Vite (Amplify Hosting) → API Gateway HTTP API → Lambda → DynamoDB. CDK owns the backend.

Workspaces: `shared` (API contracts), `backend`, `frontend`, `infrastructure`.

Each domain gets `backend/src/modules/<name>/` with handler, service, repository, validator and types,
added in the phase that needs them. Handlers hold no business logic.

Phase 2: add an auth stack (Cognito), a JWT authorizer in `api-stack.ts`, and per-function table grants.
Real time: WebSocket API vs AppSync is undecided until Phase 8.
