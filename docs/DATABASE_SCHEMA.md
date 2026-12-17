# DynamoDB (proposed key design; only tables and indexes exist)

All tables: `PK`/`SK` strings, on demand, PITR. No LSIs.

| Table | Items (PK / SK)                                                                                | Indexes                                               | TTL          | Access boundary                        |
| ----- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------ | -------------------------------------- |
| Main  | `USER#id`/`PROFILE`; `ORG#id`/`META`, `MEMBER#userId`; `EVENT#id`/`META`, `PARTICIPANT#userId` | GSI1: a user's orgs and events. GSI2: an org's events | invitations  | tenant and membership checks           |
| Vault | `EVENT#id`/`GIVER#userId`; sensitive answers `EVENT#id`/`PRIVATE#userId`                       | none, to avoid reverse lookups                        | none         | own item only; no admin read           |
| Chat  | `CONV#randomId`/`META`, `MSG#time#id`                                                          | GSI1: a user's inbox                                  | retention    | members only; sender id never returned |
| Game  | `EVENT#id`/`GAME#id`; `GAME#id`/`RESPONSE#userId`, `SCORE#userId`                              | GSI1: leaderboard                                     | old sessions | event members                          |

Access patterns: get by full key; list by PK with an SK prefix; the GSI queries above.
