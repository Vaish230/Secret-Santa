import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type {
  OrganizationInvitation,
  OrganizationMember,
  OrganizationRole,
  OrganizationSettings,
  OrganizationSummary,
} from '@sss/shared';
import { dynamo } from '../../shared/dynamo';
import { parseOrganizationRole } from '../auth/identity';

export const DEFAULT_ORG_SETTINGS: OrganizationSettings = {
  defaultBudgetCurrency: 'INR',
  allowSelfJoinByDomain: false,
  requireApprovalForEvents: false,
  allowAnonymousChat: true,
};

export interface OrganizationRepository {
  getOrganization(orgId: string): Promise<OrganizationSummary | undefined>;
  listUserOrganizations(userId: string): Promise<OrganizationSummary[]>;
  createOrganization(org: OrganizationSummary, creator: OrganizationMember): Promise<void>;
  updateOrganization(
    orgId: string,
    patch: Partial<Pick<OrganizationSummary, 'name' | 'description' | 'status' | 'settings'>>,
  ): Promise<OrganizationSummary | undefined>;
  getMembership(orgId: string, userId: string): Promise<OrganizationMember | undefined>;
  listMembers(orgId: string): Promise<OrganizationMember[]>;
  upsertMember(member: OrganizationMember): Promise<void>;
  deleteMember(orgId: string, userId: string): Promise<void>;
  getInvitation(orgId: string, inviteId: string): Promise<OrganizationInvitation | undefined>;
  listInvitations(orgId: string): Promise<OrganizationInvitation[]>;
  createInvitation(invite: OrganizationInvitation): Promise<void>;
  updateInvitationStatus(
    orgId: string,
    inviteId: string,
    status: OrganizationInvitation['status'],
  ): Promise<void>;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

const parseSettings = (raw: unknown): OrganizationSettings => {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ORG_SETTINGS };
  const rec = raw as Record<string, unknown>;
  return {
    defaultBudgetCurrency:
      typeof rec.defaultBudgetCurrency === 'string' && rec.defaultBudgetCurrency
        ? rec.defaultBudgetCurrency
        : DEFAULT_ORG_SETTINGS.defaultBudgetCurrency,
    allowSelfJoinByDomain: Boolean(rec.allowSelfJoinByDomain),
    requireApprovalForEvents: Boolean(rec.requireApprovalForEvents),
    allowAnonymousChat: rec.allowAnonymousChat !== false,
  };
};

const toOrganization = (orgId: string, item: Record<string, unknown>, role?: OrganizationRole): OrganizationSummary => ({
  id: orgId,
  name: str(item.name) ?? 'Organisation',
  ...(str(item.description) ? { description: str(item.description) } : {}),
  status: item.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
  ...(role ? { role } : {}),
  settings: parseSettings(item.settings),
  createdAt: str(item.createdAt) ?? new Date(0).toISOString(),
  ...(str(item.updatedAt) ? { updatedAt: str(item.updatedAt) } : {}),
});

const toMember = (orgId: string, item: Record<string, unknown>): OrganizationMember | undefined => {
  const userId = str(item.userId);
  const role = parseOrganizationRole(item.role);
  if (!userId || !role) return undefined;
  return {
    orgId,
    userId,
    ...(str(item.email) ? { email: str(item.email) } : {}),
    ...(str(item.name) ? { name: str(item.name) } : {}),
    ...(str(item.department) ? { department: str(item.department) } : {}),
    role,
    joinedAt: str(item.joinedAt) ?? new Date(0).toISOString(),
  };
};

const toInvitation = (orgId: string, item: Record<string, unknown>): OrganizationInvitation | undefined => {
  const id = str(item.inviteId);
  const email = str(item.email);
  const role = parseOrganizationRole(item.role);
  const invitedBy = str(item.invitedBy);
  if (!id || !email || !role || !invitedBy) return undefined;
  const status =
    item.status === 'ACCEPTED' || item.status === 'REVOKED' ? item.status : 'PENDING';
  return {
    id,
    orgId,
    email,
    role,
    status,
    invitedBy,
    createdAt: str(item.createdAt) ?? new Date(0).toISOString(),
    ...(typeof item.expiresAt === 'number' ? { expiresAt: item.expiresAt } : {}),
  };
};

export class DynamoOrganizationRepository implements OrganizationRepository {
  constructor(private readonly tableName: string) {}

  async getOrganization(orgId: string): Promise<OrganizationSummary | undefined> {
    const result = await dynamo.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `ORG#${orgId}`, SK: 'META' },
        ConsistentRead: true,
      }),
    );
    return result.Item ? toOrganization(orgId, result.Item) : undefined;
  }

  async listUserOrganizations(userId: string): Promise<OrganizationSummary[]> {
    const memberships = await dynamo.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `USER#${userId}`,
          ':prefix': 'ORG#',
        },
      }),
    );
    const items = memberships.Items ?? [];
    const results = await Promise.all(
      items.map(async (item) => {
        const orgId = str(item.orgId);
        const role = parseOrganizationRole(item.role);
        if (!orgId) return undefined;
        const org = await this.getOrganization(orgId);
        return org ? { ...org, ...(role ? { role } : {}) } : undefined;
      }),
    );
    return results.filter((org): org is OrganizationSummary => Boolean(org));
  }

  async createOrganization(org: OrganizationSummary, creator: OrganizationMember): Promise<void> {
    await dynamo.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `ORG#${org.id}`,
                SK: 'META',
                entityType: 'ORGANIZATION',
                orgId: org.id,
                name: org.name,
                ...(org.description ? { description: org.description } : {}),
                status: org.status,
                settings: org.settings,
                createdAt: org.createdAt,
              },
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `ORG#${org.id}`,
                SK: `MEMBER#${creator.userId}`,
                GSI1PK: `USER#${creator.userId}`,
                GSI1SK: `ORG#${org.id}`,
                entityType: 'ORG_MEMBER',
                orgId: org.id,
                userId: creator.userId,
                ...(creator.email ? { email: creator.email } : {}),
                ...(creator.name ? { name: creator.name } : {}),
                role: creator.role,
                joinedAt: creator.joinedAt,
              },
            },
          },
        ],
      }),
    );
  }

  async updateOrganization(
    orgId: string,
    patch: Partial<Pick<OrganizationSummary, 'name' | 'description' | 'status' | 'settings'>>,
  ): Promise<OrganizationSummary | undefined> {
    const now = new Date().toISOString();
    const sets: string[] = ['updatedAt = :updatedAt'];
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = { ':updatedAt': now };

    if (patch.name !== undefined) {
      names['#name'] = 'name';
      values[':name'] = patch.name;
      sets.push('#name = :name');
    }
    if (patch.description !== undefined) {
      names['#description'] = 'description';
      values[':description'] = patch.description;
      sets.push('#description = :description');
    }
    if (patch.status !== undefined) {
      names['#status'] = 'status';
      values[':status'] = patch.status;
      sets.push('#status = :status');
    }
    if (patch.settings !== undefined) {
      names['#settings'] = 'settings';
      values[':settings'] = patch.settings;
      sets.push('#settings = :settings');
    }

    const result = await dynamo.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `ORG#${orgId}`, SK: 'META' },
        UpdateExpression: `SET ${sets.join(', ')}`,
        ConditionExpression: 'attribute_exists(PK)',
        ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW',
      }),
    );
    return result.Attributes ? toOrganization(orgId, result.Attributes) : undefined;
  }

  async getMembership(orgId: string, userId: string): Promise<OrganizationMember | undefined> {
    const result = await dynamo.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${userId}` },
        ConsistentRead: true,
      }),
    );
    return result.Item ? toMember(orgId, result.Item) : undefined;
  }

  async listMembers(orgId: string): Promise<OrganizationMember[]> {
    const result = await dynamo.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `ORG#${orgId}`,
          ':prefix': 'MEMBER#',
        },
        ConsistentRead: true,
      }),
    );
    return (result.Items ?? [])
      .map((item) => toMember(orgId, item))
      .filter((m): m is OrganizationMember => Boolean(m));
  }

  async upsertMember(member: OrganizationMember): Promise<void> {
    await dynamo.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `ORG#${member.orgId}`,
          SK: `MEMBER#${member.userId}`,
          GSI1PK: `USER#${member.userId}`,
          GSI1SK: `ORG#${member.orgId}`,
          entityType: 'ORG_MEMBER',
          orgId: member.orgId,
          userId: member.userId,
          ...(member.email ? { email: member.email } : {}),
          ...(member.name ? { name: member.name } : {}),
          ...(member.department ? { department: member.department } : {}),
          role: member.role,
          joinedAt: member.joinedAt,
        },
      }),
    );
  }

  async deleteMember(orgId: string, userId: string): Promise<void> {
    await dynamo.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: { PK: `ORG#${orgId}`, SK: `MEMBER#${userId}` },
      }),
    );
  }

  async getInvitation(orgId: string, inviteId: string): Promise<OrganizationInvitation | undefined> {
    const result = await dynamo.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `ORG#${orgId}`, SK: `INVITE#${inviteId}` },
        ConsistentRead: true,
      }),
    );
    return result.Item ? toInvitation(orgId, result.Item) : undefined;
  }

  async listInvitations(orgId: string): Promise<OrganizationInvitation[]> {
    const result = await dynamo.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `ORG#${orgId}`,
          ':prefix': 'INVITE#',
        },
        ConsistentRead: true,
      }),
    );
    return (result.Items ?? [])
      .map((item) => toInvitation(orgId, item))
      .filter((inv): inv is OrganizationInvitation => Boolean(inv));
  }

  async createInvitation(invite: OrganizationInvitation): Promise<void> {
    await dynamo.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `ORG#${invite.orgId}`,
          SK: `INVITE#${invite.id}`,
          GSI1PK: `INVITE_EMAIL#${invite.email.toLowerCase()}`,
          GSI1SK: `ORG#${invite.orgId}#${invite.id}`,
          entityType: 'ORG_INVITATION',
          inviteId: invite.id,
          orgId: invite.orgId,
          email: invite.email.toLowerCase(),
          role: invite.role,
          status: invite.status,
          invitedBy: invite.invitedBy,
          createdAt: invite.createdAt,
          ...(invite.expiresAt ? { expiresAt: invite.expiresAt } : {}),
        },
      }),
    );
  }

  async updateInvitationStatus(
    orgId: string,
    inviteId: string,
    status: OrganizationInvitation['status'],
  ): Promise<void> {
    await dynamo.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `ORG#${orgId}`, SK: `INVITE#${inviteId}` },
        UpdateExpression: 'SET #status = :status',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':status': status },
      }),
    );
  }
}
