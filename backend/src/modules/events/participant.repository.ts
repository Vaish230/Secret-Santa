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
      { Delete: { TableName: this.mainTableName, Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${userId}` }, ConditionExpression: 'attribute_exists(PK)' } },
      { Delete: { TableName: this.vaultTableName, Key: { PK: `EVENT#${eventId}`, SK: `PRIVATE#${userId}` } } },
    ] }));
  }
}
