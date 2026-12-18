# Secret Santa, Sorted

Requires Node 22+ and npm.

## Run locally

### Local Testing Mode (no AWS required)

Local Testing Mode runs the existing API handlers against a persistent JSON database and uses
server-issued local tokens. It is intended only for local development; the backend requires both
`STAGE=local` and `LOCAL_TEST_MODE=1`, and the frontend also requires Vite development mode plus
`VITE_LOCAL_TEST_MODE=1` on `localhost` or `127.0.0.1`.

In one PowerShell terminal, start the API:

```powershell
$env:STAGE = 'local'
$env:LOCAL_TEST_MODE = '1'
npm run dev:api
```

In a second PowerShell terminal, start the web app:

```powershell
$env:VITE_LOCAL_TEST_MODE = '1'
$env:VITE_API_URL = 'http://127.0.0.1:3001'
npm run dev:web
```

Open `http://localhost:5173/auth`. Select one of the server-provided accounts and choose **Sign in
locally**. No email or password is used. The seeded accounts are:

| Role | Account |
| --- | --- |
| Organiser | `organizer@test.local` |
| Participant 1 | `participant1@test.local` |
| Participant 2 | `participant2@test.local` |

The database is stored at `.local-data/secret-santa.json` and is ignored by Git. The seed includes a
demo organisation, an open event, a participant, and invitations for exercising the existing
organisation and event workflows. Use the in-app sign-out control to return to the account selector
and switch users. Local tokens last one hour and are invalidated when the API process restarts.

Stop the API server, then reset only the local test database and reseed the demo data with:

```powershell
npm run local:reset
```

### Cognito-backed local development

To use the real Cognito flow instead, leave `VITE_LOCAL_TEST_MODE` unset and configure the Cognito
values in the frontend and backend environment files as described below.

```powershell
npm ci
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
npm run dev:api
npm run dev:web
```

The public health endpoint works without AWS configuration at `http://localhost:3001/health`.
Authentication flows and protected API routes require a deployed Cognito pool and its values in the
two `.env` files. Protected local API routes fail closed until configured.

## Deploy Phase 2 infrastructure

Configure AWS credentials for the target account and region, then run:

```powershell
npm run synth -w infrastructure -- -c stage=dev -c origin=http://localhost:5173
npm run deploy -w infrastructure -- -c stage=dev -c origin=http://localhost:5173
```

The deployment creates separate auth, data, storage, and API stacks. Copy `UserPoolId`,
`UserPoolClientId`, and `CognitoRegion` from the auth stack outputs into `frontend/.env` as
`VITE_COGNITO_USER_POOL_ID` and `VITE_COGNITO_CLIENT_ID`. Set `MAIN_TABLE_NAME`,
`COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, and `AWS_REGION` in `backend/.env` for local protected
API calls. Set `VITE_API_URL` to the API stack's `ApiUrl` when using the deployed API.
`MainTableName` is a data stack output. The post-confirmation trigger creates a basic user profile
after email verification.

Use `-c stage=staging` or `-c stage=prod` for the other stages. Production data tables and uploads
are retained and DynamoDB deletion protection is enabled. Deploying creates billable AWS resources.

## Checks

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run synth -w infrastructure
```

Auth, API routes, tenant boundaries, and deployment structure are described in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md).
