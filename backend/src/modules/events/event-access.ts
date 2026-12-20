import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { loadEnv } from '../../config/env';
import { AppError } from '../../shared/http';
import { dynamo } from '../../shared/dynamo';
import { isPlatformAdministrator, parseOrganizationRole, type Principal } from '../auth/identity';

export const mainTable = (): string => {
  const name = loadEnv().MAIN_TABLE_NAME;
  if (!name) throw new AppError(503, 'NOT_CONFIGURED', 'Event storage is not configured.');
  return name;
};

export const vaultTable = (): string => {
  const name = loadEnv().VAULT_TABLE_NAME;
  if (!name) throw new AppError(503, 'NOT_CONFIGURED', 'Private questionnaire storage is not configured.');
  return name;
};

export const getEventRecord = async (eventId: string) => {
  const result = await dynamo.send(new GetCommand({
    TableName: mainTable(),
    Key: { PK: `EVENT#${eventId}`, SK: 'META' },
    ConsistentRead: true,
  }));
  if (!result.Item) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
  return result.Item;
};

export const assertEventScope = (orgId: string | undefined, record: Record<string, unknown>): void => {
  if (typeof record.orgId === 'string') {
    if (!orgId || record.orgId !== orgId) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
  } else if (orgId) {
    throw new AppError(404, 'NOT_FOUND', 'Event not found.');
  }
};

export const canManageEvent = async (orgId: string | undefined, record: Record<string, unknown>, principal: Principal): Promise<boolean> => {
  assertEventScope(orgId, record);
  if (isPlatformAdministrator(principal)) return true;
  if (!orgId) return record.ownerUserId === principal.userId;
  const member = await dynamo.send(new GetCommand({
    TableName: mainTable(),
    Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${principal.userId}` },
    ConsistentRead: true,
  }));
  const role = parseOrganizationRole(member.Item?.role);
  return role === 'organisation-administrator' || (role === 'event-organizer' && record.ownerUserId === principal.userId);
};

export const requireEventManager = async (orgId: string | undefined, record: Record<string, unknown>, principal: Principal): Promise<void> => {
  if (!(await canManageEvent(orgId, record, principal))) throw new AppError(403, 'FORBIDDEN', 'Only the event organizer or organisation administrator can manage this event.');
};

export const requireEventParticipant = async (eventId: string, principal: Principal): Promise<void> => {
  const result = await dynamo.send(new GetCommand({
    TableName: mainTable(),
    Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${principal.userId}` },
    ConsistentRead: true,
  }));
  if (!result.Item) throw new AppError(403, 'FORBIDDEN', 'Join this event before accessing its questionnaire.');
};
