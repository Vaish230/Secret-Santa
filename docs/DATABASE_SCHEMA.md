# DynamoDB access model

All tables use `PK`/`SK` string keys, on-demand capacity, encryption at rest, PITR, and stage-specific
retention. Tables use TTL only for records with an explicit expiry time. No LSIs are created.

| Table | Items (PK / SK) | Indexes | TTL | Access boundary |
| --- | --- | --- | --- | --- |
| Main | `USER#sub` / `PROFILE`; `ORG#id` / `META`, `MEMBER#sub`; `EVENT#id` / `META`, `PARTICIPANT#sub` | GSI1: user orgs/events; GSI2: org events | expiring invitations | tenant and membership checks |
| Vault | `EVENT#id` / `GIVER#sub`; private answers `EVENT#id` / `PRIVATE#sub` | none | none | own item only; no admin reads |
| Chat | `CONV#randomId` / `META`, `MSG#time#id` | GSI1: user's inbox | retention | members only; sender id never returned |
| Game | `EVENT#id` / `GAME#id`; `GAME#id` / `RESPONSE#sub`, `SCORE#sub` | GSI1: leaderboard | old sessions | event members |

## Role model

- `PlatformAdministrator`: Cognito group `PlatformAdministrator`, assigned only by platform operators.
- `organisation-administrator`, `event-organizer`, and `participant`: `role` on the member record
  keyed by both organisation and user. They are not global Cognito groups, so membership in one
  organisation does not grant access to another.
- Event metadata includes `orgId` and `ownerUserId`. A participant item is required to access an
  event as a participant. The URL's organisation id is checked against the event record.

## Access patterns

- Get profile by full key; combine Cognito claims with `USER#sub / PROFILE`.
- Get membership by full key before returning organisation data.
- Get event by full key; verify organisation, membership role, owner or participant record before
  returning the safe event summary.
- Query a user's organisations/events or an organisation's events through declared GSIs in future
  list endpoints. Do not scan a tenant table.
- Vault records are not returned from these APIs. Add a separately scoped handler and IAM grant for
  any later assignment reveal flow.
