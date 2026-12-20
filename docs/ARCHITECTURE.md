# Architecture

React/Vite (Amplify Auth) → API Gateway HTTP API (Cognito JWT authorizer) → Lambda → DynamoDB.
CDK owns Cognito, the API, Lambda functions, DynamoDB tables, and a private uploads bucket.

Workspaces: `shared` (API contracts), `backend`, `frontend`, `infrastructure`.

## Phase 2 identity and access

- Cognito email sign-up requires email confirmation. The web app uses Amplify Auth for sign-up,
  confirmation, sign-in, sign-out, forgot/reset password, access-token refresh, and session restore.
- API Gateway applies a Cognito issuer/client JWT authorizer and the
  `aws.cognito.signin.user.admin` access-token scope by default. Only `GET /health` opts out. API
  Gateway validates the token signature, issuer, client audience, scope, and expiration before
  invoking protected route Lambdas. The scope check keeps ID tokens out of API calls.
- Lambdas derive the principal from API Gateway's verified JWT claims. They never accept a user id
  from a request body or URL as the acting identity.
- `PlatformAdministrator` is a Cognito group. Organisation roles are stored on
  `ORG#<orgId> / MEMBER#<userId>` records and are checked on each tenant-scoped request.
- Event reads verify the event's stored organisation, the caller's organisation membership, and
  owner or participant records. A client-side route guard is for navigation only; backend checks
  decide authorization.
- `/me` returns the verified Cognito identity with a profile overlay from `USER#<sub> / PROFILE`.
- A Cognito post-confirmation trigger upserts the verified user's basic profile into the Main table
  with only `UpdateItem` permission.
- Lambda roles receive item-read access only to the Main table for these read endpoints. The Vault
  table is not granted to general profile, organisation, or event handlers.
- The uploads bucket blocks public access, enforces TLS, and is stage-specific. Gift submissions use
  short-lived pre-signed uploads only after event membership and assignment checks. Reveal downloads
  are signed only for the recipient currently shown in an active Reveal Party round.
- Bedrock gift recommendations run in a protected Lambda. The Lambda uses only the assigned
  recipient's consented questionnaire fields and the event budget; the model ID and narrowly scoped
  invocation resource are configured through CDK context or deployment environment variables.

## Environment stages

`infrastructure/bin/app.ts` creates separate `dev`, `staging`, and `prod` stacks. Production tables
and buckets are retained and DynamoDB deletion protection is enabled. Other stages can be removed.
Set `-c origin=<frontend origin>` when synthesizing or deploying so API and bucket CORS match the
deployed frontend.

## Local auth

Protected API routes in the local server require a real Cognito access token and verify it against
the pool JWKS. Set Cognito pool/client values in `backend/.env` and `frontend/.env` after deploying
the auth stack. Without those values, protected local routes fail closed with 401; `/health` remains
public. No mock identity is accepted by default.

Real time: WebSocket API vs AppSync is undecided until Phase 8.
