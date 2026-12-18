import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DynamoOrganizationRepository } from '../src/modules/organizations/organization.repository';
import { dynamo } from '../src/shared/dynamo';
import type { OrganizationInvitation, OrganizationMember } from '@sss/shared';

const admin: OrganizationMember = {
  orgId: 'org-1', userId: 'user-1', role: 'organisation-administrator', joinedAt: '2026-01-01T00:00:00.000Z',
};
const invitation: OrganizationInvitation = {
  id: 'invite-1', orgId: 'org-1', email: 'user-2@example.com', role: 'participant',
  status: 'PENDING', invitedBy: 'user-1', createdAt: '2026-01-01T00:00:00.000Z',
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
};

describe('atomic organization repository operations', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses a transaction condition on the org admin counter for administrator removal', async () => {
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { orgId: 'org-1', name: 'Org', status: 'ACTIVE', settings: {}, createdAt: '2026-01-01T00:00:00.000Z' } } as never);
    send.mockResolvedValueOnce({ Items: [{ role: 'organisation-administrator' }, { role: 'organisation-administrator' }] } as never);
    send.mockResolvedValueOnce({} as never);
    send.mockResolvedValueOnce({} as never);

    const result = await new DynamoOrganizationRepository('main').removeMemberAtomically('org-1', 'user-1', 'organisation-administrator');
    expect(result).toBe('removed');
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(GetCommand);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(QueryCommand);
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(UpdateCommand);
    const transaction = send.mock.calls[3]?.[0] as TransactWriteCommand;
    expect(transaction).toBeInstanceOf(TransactWriteCommand);
    expect(transaction.input.TransactItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ Update: expect.objectContaining({ UpdateExpression: 'ADD adminCount :delta', ConditionExpression: 'adminCount > :one' }) }),
      expect.objectContaining({ Delete: expect.objectContaining({ ConditionExpression: '#role = :previousRole' }) }),
    ]));
  });

  it('maps a competing last-admin transaction to the protected last-admin result', async () => {
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { PK: 'ORG#org-1', SK: 'META' } } as never);
    send.mockResolvedValueOnce({ Items: [{ role: 'organisation-administrator' }, { role: 'organisation-administrator' }] } as never);
    send.mockResolvedValueOnce({} as never);
    send.mockRejectedValueOnce(Object.assign(new Error('transaction cancelled'), { name: 'TransactionCanceledException' }));
    send.mockResolvedValueOnce({ Item: { adminCount: 1 } } as never);

    const result = await new DynamoOrganizationRepository('main').removeMemberAtomically('org-1', 'user-1', 'organisation-administrator');
    expect(result).toBe('last-admin');
  });

  it('persists invite acceptance and membership in one transaction with pending/expiry conditions', async () => {
    const send = vi.spyOn(dynamo, 'send').mockResolvedValueOnce({} as never);
    const member: OrganizationMember = {
      orgId: invitation.orgId, userId: 'user-2', email: invitation.email,
      role: invitation.role, joinedAt: new Date().toISOString(),
    };
    await new DynamoOrganizationRepository('main').acceptInvitationAtomically(invitation, member);
    const command = send.mock.calls[0]?.[0] as TransactWriteCommand;
    expect(command).toBeInstanceOf(TransactWriteCommand);
    expect(command.input.TransactItems).toHaveLength(2);
    expect(command.input.TransactItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ Put: expect.objectContaining({ Item: expect.objectContaining({ SK: 'MEMBER#user-2' }) }) }),
      expect.objectContaining({ Update: expect.objectContaining({ Key: { PK: 'ORG#org-1', SK: 'INVITE#invite-1' }, ConditionExpression: '#status = :pending AND expiresAt > :now' }) }),
    ]));
  });

  it('updates the administrator count transactionally when an accepted invitation grants admin', async () => {
    const send = vi.spyOn(dynamo, 'send');
    send.mockResolvedValueOnce({ Item: { orgId: 'org-1', name: 'Org', status: 'ACTIVE', settings: {}, createdAt: '2026-01-01T00:00:00.000Z' } } as never);
    send.mockResolvedValueOnce({ Items: [{ role: 'organisation-administrator' }] } as never);
    send.mockResolvedValueOnce({} as never);
    send.mockResolvedValueOnce({} as never);
    const adminInvite = { ...invitation, role: 'organisation-administrator' as const };
    const member = { ...admin, userId: 'user-2', email: adminInvite.email };
    await new DynamoOrganizationRepository('main').acceptInvitationAtomically(adminInvite, member);
    const transaction = send.mock.calls[3]?.[0] as TransactWriteCommand;
    expect(transaction.input.TransactItems).toHaveLength(3);
    expect(transaction.input.TransactItems?.[0]).toHaveProperty('Update.UpdateExpression', 'ADD adminCount :one');
  });
});
