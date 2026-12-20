import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dynamo } from '../src/shared/dynamo';
import { getEvent } from '../src/modules/events/get.handler';
import { manageEvents } from '../src/modules/events/manage.handler';
import { TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const makeEvent = (options: {
  method: string;
  path: string;
  params?: Record<string, string>;
  body?: unknown;
  groups?: string[];
  name?: string | null;
}): APIGatewayProxyEventV2 => ({
  rawPath: options.path,
  pathParameters: options.params,
  body: options.body === undefined ? undefined : JSON.stringify(options.body),
  requestContext: {
    http: { method: options.method },
    authorizer: { jwt: { claims: { sub: 'user-a', email: 'a@example.com', name: options.name === undefined ? 'User A' : options.name, 'cognito:groups': options.groups ?? [] } } },
  },
} as unknown as APIGatewayProxyEventV2);

describe('event API fixes', () => {
  const originalTable = process.env.MAIN_TABLE_NAME;
  const originalVaultTable = process.env.VAULT_TABLE_NAME;
  afterEach(() => {
    vi.restoreAllMocks();
    if (originalTable === undefined) delete process.env.MAIN_TABLE_NAME;
    else process.env.MAIN_TABLE_NAME = originalTable;
    if (originalVaultTable === undefined) delete process.env.VAULT_TABLE_NAME;
    else process.env.VAULT_TABLE_NAME = originalVaultTable;
  });

  it('creates organization membership and participant records atomically when joining', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { eventId: 'event-1', orgId: 'org-1', status: 'active', expiresAt: Math.floor(Date.now() / 1000) + 60 } } as never);
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', name: 'Exchange', status: 'open', participationDeadline: '2099-12-20' } } as never);
    send.mockResolvedValueOnce({} as never); // host/participant lookup
    send.mockResolvedValueOnce({} as never); // existing organization membership
    send.mockResolvedValueOnce({ Item: { name: 'Profile Name', email: 'private@example.com' } } as never);
    send.mockResolvedValueOnce({} as never);

    const result = await manageEvents(makeEvent({ method: 'POST', path: '/events/join', body: { inviteCode: 'CODE' } }));
    expect(result).toMatchObject({ eventId: 'event-1', orgId: 'org-1', joined: true });
    const transaction = send.mock.calls[5]?.[0];
    expect(transaction).toBeInstanceOf(TransactWriteCommand);
    expect((transaction as TransactWriteCommand).input.TransactItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ Update: expect.objectContaining({ Key: { PK: 'EVENT#event-1', SK: 'META' }, UpdateExpression: expect.stringContaining('participantVersion'), ConditionExpression: '#status = :open AND attribute_not_exists(activeDrawId)' }) }),
      expect.objectContaining({ Put: expect.objectContaining({ Item: expect.objectContaining({ PK: 'EVENT#event-1', SK: 'PARTICIPANT#user-a', displayName: 'Profile Name' }) }) }),
      expect.objectContaining({ Put: expect.objectContaining({ Item: expect.objectContaining({ PK: 'ORG#org-1', SK: 'MEMBER#user-a', name: 'Profile Name', role: 'participant', GSI1PK: 'USER#user-a' }) }) }),
    ]));
    const participantRecord = (transaction as TransactWriteCommand).input.TransactItems?.find((item) => 'Put' in item && item.Put?.Item?.SK === 'PARTICIPANT#user-a');
    expect(participantRecord && 'Put' in participantRecord ? participantRecord.Put?.Item : undefined).not.toHaveProperty('email');
  });

  it('handles a missing profile name without using the account email as display name', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { eventId: 'event-1', orgId: 'org-1', status: 'active', expiresAt: Math.floor(Date.now() / 1000) + 60 } } as never);
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', name: 'Exchange', status: 'open', participationDeadline: '2099-12-20' } } as never);
    send.mockResolvedValueOnce({} as never);
    send.mockResolvedValueOnce({} as never);
    send.mockResolvedValueOnce({ Item: { email: 'private@example.com' } } as never);
    send.mockResolvedValueOnce({} as never);

    await manageEvents(makeEvent({ method: 'POST', path: '/events/join', body: { inviteCode: 'CODE' }, name: null }));
    const transaction = send.mock.calls[5]?.[0] as TransactWriteCommand;
    const participantRecord = transaction.input.TransactItems?.find((item) => 'Put' in item && item.Put?.Item?.SK === 'PARTICIPANT#user-a');
    expect(participantRecord && 'Put' in participantRecord ? participantRecord.Put?.Item : undefined).not.toHaveProperty('displayName');
  });

  it('increments the event revision on edits so deletion detects concurrent event changes', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'user-a', status: 'draft', revision: 2, eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 0, maxBudget: 20 } } as never);
    send.mockResolvedValueOnce({} as never);

    await manageEvents(makeEvent({ method: 'PATCH', path: '/orgs/org-1/events/event-1/manage', params: { orgId: 'org-1', eventId: 'event-1' }, body: { name: 'Changed name' }, groups: ['PlatformAdministrator'] }));
    const update = send.mock.calls[1]?.[0] as UpdateCommand;
    expect(update?.input.UpdateExpression).toContain('#revision = if_not_exists(#revision, :zero) + :one');
    expect(update?.input.ExpressionAttributeValues).toMatchObject({ ':zero': 0, ':one': 1 });
  });

  it('returns eventDate and participationDeadline under the creation field names', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { role: 'organisation-administrator' } } as never);
    send.mockResolvedValueOnce({ Item: { name: 'Host Display Name' } } as never);
    send.mockResolvedValueOnce({} as never);
    const created = await manageEvents(makeEvent({ method: 'POST', path: '/orgs/org-1/events', params: { orgId: 'org-1' }, body: {
      name: 'Exchange', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 10, maxBudget: 20,
    } })) as Record<string, unknown>;
    expect(created.eventDate).toBe('2099-12-25');
    expect(created.participationDeadline).toBe('2099-12-20');
    const creationTransaction = send.mock.calls[2]?.[0] as TransactWriteCommand;
    expect(creationTransaction.input.TransactItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ Put: expect.objectContaining({ Item: expect.objectContaining({ SK: 'PARTICIPANT#user-a', displayName: 'Host Display Name', questionnaireStatus: 'NOT_STARTED' }) }) }),
    ]));

    send.mockReset();
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'user-a', name: 'Exchange', status: 'open', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 10, maxBudget: 40, currency: 'INR', createdAt: '2026-12-01T00:00:00Z', activeDrawId: 'existing-draw' } } as never);
    send.mockResolvedValueOnce({ Item: { role: 'organisation-administrator' } } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'user-a' } } as never);
    send.mockResolvedValueOnce({ Count: 3 } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'user-a', displayName: 'Host Display Name' } } as never);
    send.mockResolvedValueOnce({ Item: { name: 'Host Display Name' } } as never);
    const retrieved = await getEvent(makeEvent({ method: 'GET', path: '/orgs/org-1/events/event-1', params: { orgId: 'org-1', eventId: 'event-1' } }));
    expect(retrieved).toMatchObject({ eventDate: '2099-12-25', participationDeadline: '2099-12-20', participantCount: 3, minBudget: 10, maxBudget: 40, canManage: true });
    expect(retrieved).not.toHaveProperty('startsAt');
    expect(retrieved).not.toHaveProperty('endsAt');
  });

  it('stores event invitation TTL as Unix seconds and authorizes platform-admin deletion against the real owner', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    process.env.VAULT_TABLE_NAME = 'test-vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'event-owner', status: 'open', participationDeadline: '2099-12-20' } } as never);
    send.mockResolvedValueOnce({} as never);
    const invitation = await manageEvents(makeEvent({ method: 'POST', path: '/orgs/org-1/events/event-1/invite', params: { orgId: 'org-1', eventId: 'event-1' }, groups: ['PlatformAdministrator'] })) as { expiresAt: unknown };
    expect(typeof invitation.expiresAt).toBe('number');
    expect(invitation.expiresAt).toBe(Math.floor(Date.parse('2099-12-20T23:59:59.999Z') / 1000));

    send.mockReset();
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'event-owner', status: 'draft', revision: 4, participantVersion: 0 } } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockResolvedValueOnce({} as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    await manageEvents(makeEvent({ method: 'DELETE', path: '/orgs/org-1/events/event-1/manage', params: { orgId: 'org-1', eventId: 'event-1' }, groups: ['PlatformAdministrator'] }));
    const deletion = send.mock.calls[3]?.[0];
    expect(deletion?.input).toMatchObject({
      ConditionExpression: expect.stringContaining('#status = :status'),
      ExpressionAttributeValues: { ':owner': 'event-owner', ':status': 'draft', ':revision': 4, ':participantVersion': 0 },
    });
  });

  it('returns a conflict if a cancelled event is reopened after dependencies are checked', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    process.env.VAULT_TABLE_NAME = 'test-vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'user-a', status: 'cancelled', revision: 7, participantVersion: 2 } } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockRejectedValueOnce(Object.assign(new Error('Condition failed after status changed to open.'), { name: 'ConditionalCheckFailedException' }));

    await expect(manageEvents(makeEvent({ method: 'DELETE', path: '/orgs/org-1/events/event-1/manage', params: { orgId: 'org-1', eventId: 'event-1' }, groups: ['PlatformAdministrator'] })))
      .rejects.toMatchObject({ status: 409, code: 'EVENT_CHANGED' });
    expect(send.mock.calls[3]?.[0].input).toMatchObject({
      ExpressionAttributeValues: { ':status': 'cancelled', ':revision': 7, ':participantVersion': 2 },
    });
  });

  it('fences deletion against a participant join racing after the dependency query', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    process.env.VAULT_TABLE_NAME = 'test-vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'user-a', status: 'cancelled', revision: 8, participantVersion: 3 } } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockRejectedValueOnce(Object.assign(new Error('Participant version changed during join.'), { name: 'ConditionalCheckFailedException' }));

    await expect(manageEvents(makeEvent({ method: 'DELETE', path: '/orgs/org-1/events/event-1/manage', params: { orgId: 'org-1', eventId: 'event-1' }, groups: ['PlatformAdministrator'] })))
      .rejects.toMatchObject({ status: 409, code: 'EVENT_CHANGED' });
    expect(send.mock.calls[3]?.[0].input).toMatchObject({
      ConditionExpression: expect.stringContaining('#participantVersion = :participantVersion'),
      ExpressionAttributeValues: { ':participantVersion': 3 },
    });
  });

  it('maps a conditional delete failure to a refresh-and-retry conflict', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    process.env.VAULT_TABLE_NAME = 'test-vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'user-a', status: 'draft', revision: 1, participantVersion: 0 } } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockRejectedValueOnce(Object.assign(new Error('Conditional request failed.'), { name: 'ConditionalCheckFailedException' }));

    await expect(manageEvents(makeEvent({ method: 'DELETE', path: '/orgs/org-1/events/event-1/manage', params: { orgId: 'org-1', eventId: 'event-1' }, groups: ['PlatformAdministrator'] })))
      .rejects.toMatchObject({ status: 409, code: 'EVENT_CHANGED', message: 'The event changed while deletion was in progress. Refresh the event and try again.' });
  });

  it('blocks event deletion when participant records exist', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    process.env.VAULT_TABLE_NAME = 'test-vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'user-a', status: 'cancelled' } } as never);
    send.mockResolvedValueOnce({ Items: [{ PK: 'EVENT#event-1', SK: 'PARTICIPANT#user-b' }] } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);

    await expect(manageEvents(makeEvent({ method: 'DELETE', path: '/orgs/org-1/events/event-1/manage', params: { orgId: 'org-1', eventId: 'event-1' }, groups: ['PlatformAdministrator'] })))
      .rejects.toMatchObject({ status: 409, code: 'EVENT_HAS_DEPENDENT_DATA' });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('blocks event deletion when private questionnaire rows exist without participant rows', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    process.env.VAULT_TABLE_NAME = 'test-vault';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { id: 'event-1', orgId: 'org-1', ownerUserId: 'user-a', status: 'draft' } } as never);
    send.mockResolvedValueOnce({ Items: [] } as never);
    send.mockResolvedValueOnce({ Items: [{ PK: 'EVENT#event-1', SK: 'PRIVATE#user-b' }] } as never);

    await expect(manageEvents(makeEvent({ method: 'DELETE', path: '/orgs/org-1/events/event-1/manage', params: { orgId: 'org-1', eventId: 'event-1' }, groups: ['PlatformAdministrator'] })))
      .rejects.toMatchObject({ status: 409, code: 'EVENT_HAS_DEPENDENT_DATA' });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('rejects legacy or malformed invite expiry values instead of comparing them as strings', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    const send = vi.spyOn(dynamo, 'send').mockResolvedValueOnce({ Item: { eventId: 'event-1', status: 'active', expiresAt: '2099-12-20T23:59:59.999Z' } } as never);
    await expect(manageEvents(makeEvent({ method: 'POST', path: '/events/join', body: { inviteCode: 'CODE' } }))).rejects.toMatchObject({ code: 'INVALID_INVITE' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('lists only events visible to an organization member and returns their backend data', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { role: 'event-organizer' } } as never);
    send.mockResolvedValueOnce({ Items: [
      { id: 'owned', orgId: 'org-1', ownerUserId: 'user-a', activeDrawId: 'existing-draw', name: 'Owned Exchange', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 10, maxBudget: 40, status: 'open', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'others', orgId: 'org-1', ownerUserId: 'another-user', name: 'Other Exchange', eventDate: '2099-12-25', participationDeadline: '2099-12-20', minBudget: 10, maxBudget: 40, status: 'open', createdAt: '2026-12-01T00:00:00Z' },
    ] } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'user-a' } } as never);
    send.mockResolvedValueOnce({} as never);
    send.mockResolvedValueOnce({ Count: 3 } as never);
    send.mockResolvedValueOnce({ Item: { name: 'Host Name' } } as never);
    send.mockResolvedValueOnce({ Item: { userId: 'user-a', displayName: 'Host Name' } } as never);

    const result = await manageEvents(makeEvent({ method: 'GET', path: '/orgs/org-1/events', params: { orgId: 'org-1' } }));
    expect(result).toEqual([expect.objectContaining({
      id: 'owned', name: 'Owned Exchange', orgId: 'org-1', eventDate: '2099-12-25',
      participationDeadline: '2099-12-20', participantCount: 3, canManage: true,
    })]);
    expect(send).toHaveBeenCalledTimes(7);
  });

  it('rejects event listing for a user without organization membership', async () => {
    process.env.MAIN_TABLE_NAME = 'test-main';
    const send = vi.spyOn(dynamo, 'send').mockResolvedValueOnce({} as never);
    await expect(manageEvents(makeEvent({ method: 'GET', path: '/orgs/org-1/events', params: { orgId: 'org-1' } })))
      .rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
