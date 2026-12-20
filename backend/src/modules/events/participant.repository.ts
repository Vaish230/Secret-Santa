import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { AppError } from '../../shared/http';
import { dynamo } from '../../shared/dynamo';

export class DynamoParticipantRepository {
  constructor(private readonly mainTableName: string, private readonly vaultTableName?: string) {}

  async list(eventId: string): Promise<Array<Record<string, unknown>>> {
    const participants: Array<Record<string, unknown>> = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const result = await dynamo.send(new QueryCommand({
        TableName: this.mainTableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'PARTICIPANT#' },
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      }));
      participants.push(...(result.Items ?? []));
      exclusiveStartKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (exclusiveStartKey);
    return participants;
  }

  async get(eventId: string, userId: string): Promise<Record<string, unknown> | undefined> {
    const result = await dynamo.send(new GetCommand({
      TableName: this.mainTableName,
      Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${userId}` },
      ConsistentRead: true,
    }));
    return result.Item;
  }

  /** Backfills the event owner as a participant only while no draw is active. */
  async ensureHostParticipant(eventId: string, hostUserId: string): Promise<boolean> {
    if (await this.get(eventId, hostUserId)) return true;
    const profileNames = await this.getProfileNames([hostUserId]);
    const joinedAt = new Date().toISOString();
    try {
      await dynamo.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName: this.mainTableName,
          Key: { PK: `EVENT#${eventId}`, SK: 'META' },
          UpdateExpression: 'SET #participantVersion = if_not_exists(#participantVersion, :zero) + :one',
          ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(activeDrawId)',
          ExpressionAttributeNames: { '#participantVersion': 'participantVersion' },
          ExpressionAttributeValues: { ':zero': 0, ':one': 1 },
        } },
        { Put: {
          TableName: this.mainTableName,
          Item: {
            PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${hostUserId}`, entityType: 'EVENT_PARTICIPANT',
            GSI2PK: `USER#${hostUserId}`, GSI2SK: `EVENT#${joinedAt}#${eventId}`,
            userId: hostUserId, ...(profileNames.get(hostUserId) ? { displayName: profileNames.get(hostUserId) } : {}),
            joinedAt, questionnaireStatus: 'NOT_STARTED',
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        } },
      ] }));
      return true;
    } catch (error) {
      // Concurrent event reads or a matching activation may win this race.
      if (error instanceof Error && (error.name === 'TransactionCanceledException' || error.name === 'ConditionalCheckFailedException')) {
        if (await this.get(eventId, hostUserId)) return true;
        return false;
      }
      throw error;
    }
  }

  async getProfileNames(userIds: string[]): Promise<Map<string, string>> {
    const uniqueIds = [...new Set(userIds.filter((id) => typeof id === 'string' && id.length > 0))];
    const names = new Map<string, string>();
    await Promise.all(uniqueIds.map(async (userId) => {
      const result = await dynamo.send(new GetCommand({
        TableName: this.mainTableName,
        Key: { PK: `USER#${userId}`, SK: 'PROFILE' },
        ConsistentRead: true,
      }));
      const rawName = result.Item?.name;
      if (typeof rawName === 'string' && rawName.trim().length > 0) {
        names.set(userId, rawName.trim());
      }
    }));
    return names;
  }

  async updateDisplayName(eventId: string, userId: string, displayName: string): Promise<void> {
    await dynamo.send(new UpdateCommand({
      TableName: this.mainTableName,
      Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${userId}` },
      UpdateExpression: 'SET displayName = :name, updatedAt = :now',
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeValues: { ':name': displayName, ':now': new Date().toISOString() },
    }));
  }

  async remove(eventId: string, userId: string): Promise<void> {
    if (!this.vaultTableName) throw new AppError(503, 'NOT_CONFIGURED', 'Private questionnaire storage is not configured.');
    await dynamo.send(new TransactWriteCommand({ TransactItems: [
      { Update: {
        TableName: this.mainTableName,
        Key: { PK: `EVENT#${eventId}`, SK: 'META' },
        UpdateExpression: 'SET #participantVersion = if_not_exists(#participantVersion, :zero) + :one',
        ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(activeDrawId)',
        ExpressionAttributeNames: { '#participantVersion': 'participantVersion' },
        ExpressionAttributeValues: { ':zero': 0, ':one': 1 },
      } },
      { Delete: { TableName: this.mainTableName, Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${userId}` }, ConditionExpression: 'attribute_exists(PK)' } },
      { Delete: { TableName: this.vaultTableName, Key: { PK: `EVENT#${eventId}`, SK: `PRIVATE#${userId}` } } },
    ] }));
  }
}
