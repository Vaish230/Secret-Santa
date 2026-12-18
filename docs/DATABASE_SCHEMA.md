# DynamoDB access model

All tables use `PK`/`SK` string keys, on-demand capacity, encryption at rest, PITR, and stage-specific
retention. Tables use TTL only for records with an explicit expiry time. No LSIs are created.

| Table | Items (PK / SK) | Indexes | TTL | Access boundary |
| --- | --- | --- | --- | --- |
| Main | `USER#sub` / `PROFILE`; `ORG#id` / `META`, `MEMBER#sub`; `EVENT#id` / `META`, `PARTICIPANT#sub` | GSI1: user orgs and org events; GSI2 currently unused | expiring invitations | tenant and membership checks; participant rows contain questionnaire completion metadata only |
| Vault | `EVENT#id` / `PRIVATE#sub` | none | none | participant-only read/write through the questionnaire handler; organizers do not receive private answer fields |
| Chat | `CONV#randomId` / `META`, `MSG#time#id` | GSI1: user's inbox | retention | members only; sender id never returned |
| Game | `EVENT#id` / `GAME#id`; `GAME#id` / `RESPONSE#sub`, `SCORE#sub` | GSI1: leaderboard | old sessions | event members |

## Role model

- `PlatformAdministrator`: Cognito group `PlatformAdministrator`, assigned only by platform operators.
- `organisation-administrator`, `event-organizer`, and `participant`: `role` on the member record
  keyed by both organisation and user. They are not global Cognito groups, so membership in one
  organisation does not grant access to another.
- Event metadata includes `orgId` and `ownerUserId`. A participant item is required to access an
  event as a participant. The URL's organisation id is checked against the event record.
- Event participant rows contain the JWT subject, optional participant display name, join timestamp,
  and questionnaire completion status/timestamp. Participant registration conditionally writes the
  participant row and any required organisation membership in one transaction.
- Questionnaire definitions are stored on the event metadata item as `customQuestions`, with up to
  ten prompt records (`id`, `prompt`, `required`). Standard response fields and custom answers are
  stored only in Vault at `EVENT#<id> / PRIVATE#<sub>`, together with a consent preference for
  possible future sharing of gift preferences with an assigned recipient. Questionnaire saves
  transactionally replace the Vault response and update the matching participant's completion
  metadata in Main. Consent does not grant access by itself; no assignment-based reader exists yet.

## Access patterns

- Get profile by full key; combine Cognito claims with `USER#sub / PROFILE`.
- Get membership by full key before returning organisation data.
- Get event by full key; verify organisation, membership role, owner or participant record before
  returning the safe event summary.
- List event participants only for event organizers, organisation administrators, and platform
  administrators. The response includes identity/display information and questionnaire completion
  status, never questionnaire answers.
- Read or replace a questionnaire only at the participant's own Vault key, derived from the verified
  JWT subject. The handler first verifies event membership. No assigned-recipient read path exists;
  add one only after matching/assignment records and authorization are implemented.
- Query a user's organisations or an organisation's events through GSI1. Do not scan a tenant table.
- Vault is accessed only by the questionnaire and participant-removal handlers with table-scoped
  IAM grants. No matching/assigned-recipient API currently exposes Vault data.
