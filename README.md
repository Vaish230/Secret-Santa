# Secret Santa, Sorted

Requires Node 22+ and npm.

## Run locally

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
