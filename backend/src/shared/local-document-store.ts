import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LocalTestAccount } from '../modules/auth/local-accounts';
import { LOCAL_TEST_ACCOUNTS } from '../modules/auth/local-accounts';

type Item = Record<string, unknown>;
type LocalState = { formatVersion: 1; tables: Record<string, Item[]> };
type InputCommand = { input: Record<string, unknown>; constructor: { name: string } };
type WriteAction = { Put?: Item; Update?: Item; Delete?: Item };

export const LOCAL_MAIN_TABLE = 'sss-local-main';
export const LOCAL_VAULT_TABLE = 'sss-local-vault';
export const LOCAL_CHAT_TABLE = 'sss-local-chat';
export const LOCAL_GAME_TABLE = 'sss-local-game';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../');
export const LOCAL_DATA_FILE = resolve(repositoryRoot, '.local-data/secret-santa.json');

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const commandError = (name: string, message: string) => Object.assign(new Error(message), { name });
const keyOf = (item: Item) => `${String(item.PK)}\u0000${String(item.SK)}`;
const attributeName = (name: string, names: Record<string, string>) => names[name] ?? name;
const valueOf = (expression: string, values: Record<string, unknown>) => values[expression.trim()];
const capture = (match: RegExpMatchArray, index: number): string => {
  const value = match[index];
  if (value === undefined) throw new Error('Invalid local data-store expression.');
  return value;
};

const seedItems = (accounts: readonly LocalTestAccount[]): LocalState => {
  const organizer = accounts[0];
  const participant1 = accounts[1];
  const participant2 = accounts[2];
  if (!organizer || !participant1 || !participant2) throw new Error('Local test accounts are incomplete.');
  const now = new Date().toISOString();
  const main: Item[] = [];
  const organizationId = 'local-demo-org';
  const eventId = 'local-demo-event';
  const members = [
    { account: organizer, role: 'organisation-administrator' },
    { account: participant1, role: 'participant' },
  ];
  for (const account of accounts) {
    main.push({
      PK: `USER#${account.userId}`, SK: 'PROFILE', entityType: 'USER_PROFILE', userId: account.userId,
      email: account.email, name: account.name, notificationsEnabled: true, updatedAt: now,
    });
  }
  main.push({
    PK: `ORG#${organizationId}`, SK: 'META', entityType: 'ORGANIZATION', name: 'Local Test Organisation',
    description: 'Seeded local workspace for testing Secret Santa, Sorted.', status: 'ACTIVE',
    settings: { defaultBudgetCurrency: 'INR', allowSelfJoinByDomain: false, requireApprovalForEvents: false, allowAnonymousChat: true },
    adminCount: 1, createdAt: now, updatedAt: now,
  });
  for (const { account, role } of members) {
    main.push({
      PK: `ORG#${organizationId}`, SK: `MEMBER#${account.userId}`, GSI1PK: `USER#${account.userId}`,
      GSI1SK: `ORG#${organizationId}`, entityType: 'ORG_MEMBER', orgId: organizationId,
      userId: account.userId, email: account.email, name: account.name, role, joinedAt: now,
    });
  }
  main.push({
    PK: `EVENT#${eventId}`, SK: 'META', GSI1PK: `ORG#${organizationId}`, GSI1SK: `EVENT#2099-12-25#${eventId}`,
    entityType: 'EVENT', id: eventId, orgId: organizationId, ownerUserId: organizer.userId,
    name: 'Local Test Secret Santa', description: 'Seeded event for local testing.', eventDate: '2099-12-25',
    participationDeadline: '2099-12-20', minBudget: 500, maxBudget: 1500, rules: '', status: 'open',
    revision: 0, participantVersion: 1, createdAt: now, updatedAt: now,
    customQuestions: [{ id: '58e7c5b1-45dd-4d34-bc49-21d8e64a37bf', prompt: 'What is one thing your Santa should know?', required: false }],
  });
  main.push({
    PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${participant1.userId}`, entityType: 'EVENT_PARTICIPANT',
    userId: participant1.userId, displayName: participant1.name, joinedAt: now, questionnaireStatus: 'NOT_STARTED',
  });
  main.push({
    PK: `ORG#${organizationId}`, SK: 'INVITE#local-org-invite-p2', entityType: 'ORG_INVITATION',
    inviteId: 'local-org-invite-p2', orgId: organizationId, email: participant2.email,
    role: 'participant', invitedBy: organizer.userId, status: 'PENDING',
    createdAt: now, expiresAt: Math.floor(Date.parse('2099-12-31T23:59:59.999Z') / 1000),
  });
  main.push({
    PK: 'INVITE#LOCAL-P2-JOIN', SK: 'META', entityType: 'EVENT_INVITATION',
    inviteCode: 'LOCAL-P2-JOIN', eventId, orgId: organizationId, status: 'active',
    expiresAt: Math.floor(Date.parse('2099-12-31T23:59:59.999Z') / 1000), createdBy: organizer.userId,
  });
  return { formatVersion: 1, tables: { [LOCAL_MAIN_TABLE]: main, [LOCAL_VAULT_TABLE]: [] } };
};

const splitTopLevel = (text: string, separator: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    else if (text[index] === ')') depth -= 1;
    else if (depth === 0 && text.startsWith(separator, index)) {
      parts.push(text.slice(start, index).trim());
      index += separator.length - 1;
      start = index + 1;
    }
  }
  if (text.slice(start).trim()) parts.push(text.slice(start).trim());
  return parts;
};

const unwrapParens = (text: string): string => {
  let trimmed = text.trim();
  while (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    let depth = 0;
    let wrapsWhole = true;
    for (let index = 0; index < trimmed.length - 1; index += 1) {
      if (trimmed[index] === '(') depth += 1;
      else if (trimmed[index] === ')') depth -= 1;
      if (depth === 0) {
        wrapsWhole = false;
        break;
      }
    }
    if (!wrapsWhole) break;
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
};

const evaluateCondition = (item: Item | undefined, raw: string, names: Record<string, string>, values: Record<string, unknown>): boolean => {
  const expression = unwrapParens(raw);
  if (!expression) return true;
  const orParts = splitTopLevel(expression, ' OR ');
  if (orParts.length > 1) return orParts.some((part) => evaluateCondition(item, part, names, values));
  const andParts = splitTopLevel(expression, ' AND ');
  if (andParts.length > 1) return andParts.every((part) => evaluateCondition(item, part, names, values));

  const absent = expression.match(/^attribute_not_exists\(([^)]+)\)$/);
  if (absent) return item?.[attributeName(capture(absent, 1).trim(), names)] === undefined;
  const exists = expression.match(/^attribute_exists\(([^)]+)\)$/);
  if (exists) return item?.[attributeName(capture(exists, 1).trim(), names)] !== undefined;
  const comparison = expression.match(/^(.+?)\s*(>=|<=|=|>|<)\s*(.+)$/);
  if (!comparison || !item) return false;
  const left = item[attributeName(capture(comparison, 1).trim(), names)];
  const op = capture(comparison, 2);
  const right = valueOf(capture(comparison, 3), values);
  if (op === '=') return left === right;
  if (op === '>=') return typeof left === 'string' && typeof right === 'string' ? left >= right : typeof left === 'number' && typeof right === 'number' && left >= right;
  if (op === '<=') return typeof left === 'string' && typeof right === 'string' ? left <= right : typeof left === 'number' && typeof right === 'number' && left <= right;
  if (typeof left !== 'number' || typeof right !== 'number') return false;
  return op === '>' ? left > right : left < right;
};

const conditionPasses = (item: Item | undefined, expression: unknown, names: Record<string, string>, values: Record<string, unknown>) => {
  if (typeof expression !== 'string' || !expression.trim()) return true;
  return evaluateCondition(item, expression, names, values);
};

const updateItem = (state: LocalState, input: Item): Item | undefined => {
  const tableName = String(input.TableName);
  const items = state.tables[tableName] ?? (state.tables[tableName] = []);
  const key = input.Key as Item;
  const index = items.findIndex((candidate) => keyOf(candidate) === keyOf(key));
  const old = index < 0 ? undefined : items[index];
  const names = (input.ExpressionAttributeNames ?? {}) as Record<string, string>;
  const values = (input.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
  if (!conditionPasses(old, input.ConditionExpression, names, values)) throw commandError('ConditionalCheckFailedException', 'Local conditional update failed.');
  const updated: Item = old ? clone(old) : clone(key);
  const update = String(input.UpdateExpression ?? '');
  const setMatch = update.match(/(?:^|\s)SET\s+(.+?)(?=\s+ADD\s+|\s+REMOVE\s+|$)/);
  if (setMatch) {
    for (const assignment of splitTopLevel(capture(setMatch, 1), ',')) {
      const match = assignment.match(/^(.+?)\s*=\s*(.+)$/);
      if (!match) throw new Error(`Unsupported local SET expression: ${assignment}`);
      const field = attributeName(capture(match, 1).trim(), names);
      const expr = capture(match, 2).trim();
      const increment = expr.match(/^if_not_exists\(([^,]+),\s*(:[\w]+)\)\s*\+\s*(:[\w]+)$/);
      if (increment) {
        const current = updated[attributeName(capture(increment, 1).trim(), names)];
        const initial = valueOf(capture(increment, 2), values);
        const delta = valueOf(capture(increment, 3), values);
        const base = current ?? initial;
        if (typeof base !== 'number' || typeof delta !== 'number') throw new Error('Local numeric update requires numeric attributes.');
        updated[field] = base + delta;
      } else if (expr.startsWith(':')) {
        updated[field] = clone(valueOf(expr, values));
      } else {
        throw new Error(`Unsupported local SET value: ${expr}`);
      }
    }
  }
  const addMatch = update.match(/(?:^|\s)ADD\s+(.+)$/);
  if (addMatch) {
    for (const addition of splitTopLevel(capture(addMatch, 1), ',')) {
      const match = addition.match(/^(.+?)\s+(:[\w]+)$/);
      if (!match) throw new Error(`Unsupported local ADD expression: ${addition}`);
      const field = attributeName(capture(match, 1).trim(), names);
      const delta = valueOf(capture(match, 2), values);
      const current = updated[field] ?? 0;
      if (typeof current !== 'number' || typeof delta !== 'number') throw new Error('Local ADD requires numeric attributes.');
      updated[field] = current + delta;
    }
  }
  if (index < 0) items.push(updated); else items[index] = updated;
  return input.ReturnValues === 'ALL_NEW' ? clone(updated) : undefined;
};

const applyWrite = (state: LocalState, action: WriteAction) => {
  if (action.Put) {
    const input = action.Put;
    const tableName = String(input.TableName);
    const items = state.tables[tableName] ?? (state.tables[tableName] = []);
    const item = input.Item as Item;
    const index = items.findIndex((candidate) => keyOf(candidate) === keyOf(item));
    if (!conditionPasses(index < 0 ? undefined : items[index], input.ConditionExpression, (input.ExpressionAttributeNames ?? {}) as Record<string, string>, (input.ExpressionAttributeValues ?? {}) as Record<string, unknown>)) throw commandError('ConditionalCheckFailedException', 'Local conditional put failed.');
    if (index < 0) items.push(clone(item)); else items[index] = clone(item);
    return;
  }
  if (action.Update) {
    updateItem(state, action.Update);
    return;
  }
  if (action.Delete) {
    const input = action.Delete;
    const items = state.tables[String(input.TableName)] ?? [];
    const key = input.Key as Item;
    const index = items.findIndex((candidate) => keyOf(candidate) === keyOf(key));
    const item = index < 0 ? undefined : items[index];
    if (!conditionPasses(item, input.ConditionExpression, (input.ExpressionAttributeNames ?? {}) as Record<string, string>, (input.ExpressionAttributeValues ?? {}) as Record<string, unknown>)) throw commandError('ConditionalCheckFailedException', 'Local conditional delete failed.');
    if (index >= 0) items.splice(index, 1);
    return;
  }
  throw new Error('Unsupported local transaction action.');
};

export class LocalDocumentStore {
  private tail: Promise<void> = Promise.resolve();

  constructor(
    readonly filePath = LOCAL_DATA_FILE,
    private readonly accounts: readonly LocalTestAccount[] = LOCAL_TEST_ACCOUNTS,
  ) {}

  private async readState(): Promise<LocalState> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.filePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || (parsed as LocalState).formatVersion !== 1 || !(parsed as LocalState).tables) {
        throw new Error('Local test database has an unsupported format. Run npm run local:reset.');
      }
      return parsed as LocalState;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const fresh = seedItems(this.accounts);
      await this.writeState(fresh);
      return fresh;
    }
  }

  private async writeState(state: LocalState): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporaryPath, JSON.stringify(state, null, 2), { encoding: 'utf8', flag: 'wx' });
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }
  }

  async reset(): Promise<void> {
    const operation = this.tail.then(async () => {
      await rm(this.filePath, { force: true });
      await this.writeState(seedItems(this.accounts));
    });
    this.tail = operation.then(() => undefined, () => undefined);
    await operation;
  }

  async send(command: InputCommand): Promise<Record<string, unknown>> {
    const operation = this.tail.then(async () => {
      const state = await this.readState();
      const input = command.input;
      const commandName = command.constructor.name;
      let result: Record<string, unknown> = {};
      let changed = false;
      if (commandName === 'GetCommand') {
        const item = (state.tables[String(input.TableName)] ?? []).find((candidate) => keyOf(candidate) === keyOf(input.Key as Item));
        result = item ? { Item: clone(item) } : {};
      } else if (commandName === 'QueryCommand') {
        const expression = String(input.KeyConditionExpression ?? '');
        const eq = expression.match(/([\w#]+)\s*=\s*(:[\w]+)/);
        const prefix = expression.match(/begins_with\(([^,]+),\s*(:[\w]+)\)/);
        if (!eq) throw new Error(`Unsupported local query expression: ${expression}`);
        const names = (input.ExpressionAttributeNames ?? {}) as Record<string, string>;
        const values = (input.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
        const partitionName = attributeName(capture(eq, 1), names);
        const partitionValue = valueOf(capture(eq, 2), values);
        const sortName = prefix ? attributeName(capture(prefix, 1).trim(), names) : undefined;
        const sortPrefix = prefix ? valueOf(capture(prefix, 2), values) : undefined;
        const matching = [...(state.tables[String(input.TableName)] ?? [])]
          .filter((item) => item[partitionName] === partitionValue && (!sortName || String(item[sortName] ?? '').startsWith(String(sortPrefix ?? ''))))
          .sort((left, right) => String(left[sortName ?? 'SK'] ?? '').localeCompare(String(right[sortName ?? 'SK'] ?? '')));
        const exclusive = input.ExclusiveStartKey as Item | undefined;
        const startIndex = exclusive ? matching.findIndex((item) => keyOf(item) === keyOf(exclusive)) + 1 : 0;
        const limit = typeof input.Limit === 'number' ? input.Limit : matching.length || 1;
        const page = matching.slice(Math.max(0, startIndex), Math.max(0, startIndex) + limit);
        const nextIndex = Math.max(0, startIndex) + page.length;
        const lastItem = page[page.length - 1];
        result = {
          Count: page.length,
          ScannedCount: page.length,
          ...(input.Select === 'COUNT' ? {} : { Items: clone(page) }),
          ...(nextIndex < matching.length && lastItem ? { LastEvaluatedKey: { PK: lastItem.PK, SK: lastItem.SK } } : {}),
        };
      } else if (commandName === 'PutCommand') {
        applyWrite(state, { Put: input }); changed = true;
      } else if (commandName === 'UpdateCommand') {
        const attributes = updateItem(state, input); changed = true;
        if (attributes) result.Attributes = attributes;
      } else if (commandName === 'DeleteCommand') {
        applyWrite(state, { Delete: input }); changed = true;
      } else if (commandName === 'TransactWriteCommand') {
        const transactionState = clone(state);
        try {
          for (const action of (input.TransactItems ?? []) as WriteAction[]) applyWrite(transactionState, action);
        } catch (error) {
          throw commandError('TransactionCanceledException', error instanceof Error ? error.message : 'Local transaction failed.');
        }
        Object.assign(state, transactionState); changed = true;
      } else {
        throw new Error(`Local data store does not support ${commandName}.`);
      }
      if (changed) await this.writeState(state);
      return result;
    });
    this.tail = operation.then(() => undefined, () => undefined);
    return operation;
  }
}
