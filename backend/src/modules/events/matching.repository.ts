import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { dynamo } from '../../shared/dynamo';
import type { ExclusionPair, GeneratedAssignment } from './matching-algorithm';

export const DRAW_LEASE_MS = 30_000;
const DYNAMO_TRANSACTION_LIMIT = 100;

export interface StoredExclusion extends ExclusionPair {
  createdAt: string;
  createdBy?: string;
}

export interface DrawLockResult {
  status: 'acquired';
  participantVersion: number;
  exclusionVersion: number;
}

export interface StoredAssignment {
  eventId: string;
  drawId: string;
  giverUserId: string;
  recipientUserId: string;
  createdAt: string;
}

export class DynamoMatchingRepository {
  constructor(
    private readonly mainTableName: string,
    private readonly vaultTableName: string,
  ) {}

  async listExclusions(eventId: string): Promise<StoredExclusion[]> {
    const items: Array<Record<string, unknown>> = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const result = await dynamo.send(new QueryCommand({
        TableName: this.mainTableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: { ':pk': `EVENT#${eventId}`, ':prefix': 'EXCLUSION#' },
        ConsistentRead: true,
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      }));
      items.push(...(result.Items ?? []));
      exclusiveStartKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (exclusiveStartKey);

    return items.flatMap((item) => {
      if (typeof item.giverUserId !== 'string' || typeof item.excludedUserId !== 'string') return [];
      return [{
        giverUserId: item.giverUserId,
        excludedUserId: item.excludedUserId,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date(0).toISOString(),
        ...(typeof item.createdBy === 'string' ? { createdBy: item.createdBy } : {}),
      }];
    });
  }

  async addExclusions(eventId: string, pairs: ExclusionPair[], createdBy: string, createdAt: string): Promise<void> {
    await dynamo.send(new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            TableName: this.mainTableName,
            Key: { PK: `EVENT#${eventId}`, SK: 'META' },
            UpdateExpression: 'SET #exclusionVersion = if_not_exists(#exclusionVersion, :zero) + :one',
            ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(activeDrawId)',
            ExpressionAttributeNames: { '#exclusionVersion': 'exclusionVersion' },
            ExpressionAttributeValues: { ':zero': 0, ':one': 1 },
          },
        },
        ...pairs.map((pair) => ({
          Put: {
            TableName: this.mainTableName,
            Item: {
              PK: `EVENT#${eventId}`,
              SK: `EXCLUSION#${pair.giverUserId}#${pair.excludedUserId}`,
              entityType: 'EVENT_EXCLUSION',
              eventId,
              giverUserId: pair.giverUserId,
              excludedUserId: pair.excludedUserId,
              createdBy,
              createdAt,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        })),
      ],
    }));
  }

  async removeExclusion(eventId: string, giverUserId: string, excludedUserId: string): Promise<void> {
    await dynamo.send(new TransactWriteCommand({
      TransactItems: [
        {
          Update: {
            TableName: this.mainTableName,
            Key: { PK: `EVENT#${eventId}`, SK: 'META' },
            UpdateExpression: 'SET #exclusionVersion = if_not_exists(#exclusionVersion, :zero) + :one',
            ConditionExpression: 'attribute_exists(PK) AND attribute_not_exists(activeDrawId)',
            ExpressionAttributeNames: { '#exclusionVersion': 'exclusionVersion' },
            ExpressionAttributeValues: { ':zero': 0, ':one': 1 },
          },
        },
        {
          Delete: {
            TableName: this.mainTableName,
            Key: { PK: `EVENT#${eventId}`, SK: `EXCLUSION#${giverUserId}#${excludedUserId}` },
            ConditionExpression: 'attribute_exists(PK)',
          },
        },
      ],
    }));
  }

  async acquireDrawLock(
    eventId: string,
    drawId: string,
    nowMs: number,
    leaseExpiresAtMs: number,
  ): Promise<DrawLockResult> {
    const result = await dynamo.send(new UpdateCommand({
      TableName: this.mainTableName,
      Key: { PK: `EVENT#${eventId}`, SK: 'META' },
      UpdateExpression:
        'SET drawInProgress = :true, drawAttemptId = :drawId, drawLeaseExpiresAt = :leaseExpiresAt, ' +
        'participantVersion = if_not_exists(participantVersion, :zero) + :zero, ' +
        'exclusionVersion = if_not_exists(exclusionVersion, :zero) + :zero',
      ConditionExpression:
        'attribute_exists(PK) AND attribute_not_exists(activeDrawId) AND ' +
        '(attribute_not_exists(drawInProgress) OR drawInProgress = :false OR drawLeaseExpiresAt < :now)',
      ExpressionAttributeValues: {
        ':true': true,
        ':false': false,
        ':drawId': drawId,
        ':leaseExpiresAt': leaseExpiresAtMs,
        ':now': nowMs,
        ':zero': 0,
      },
      ReturnValues: 'ALL_NEW',
    }));

    const attributes = result.Attributes ?? {};
    return {
      status: 'acquired',
      participantVersion: typeof attributes.participantVersion === 'number' ? attributes.participantVersion : 0,
      exclusionVersion: typeof attributes.exclusionVersion === 'number' ? attributes.exclusionVersion : 0,
    };
  }

  async acquireRematchLock(
    eventId: string,
    previousDrawId: string,
    drawId: string,
    nowMs: number,
    leaseExpiresAtMs: number,
  ): Promise<DrawLockResult> {
    const result = await dynamo.send(new UpdateCommand({
      TableName: this.mainTableName,
      Key: { PK: `EVENT#${eventId}`, SK: 'META' },
      UpdateExpression:
        'SET drawInProgress = :true, drawAttemptId = :drawId, drawLeaseExpiresAt = :leaseExpiresAt, ' +
        'participantVersion = if_not_exists(participantVersion, :zero) + :zero, ' +
        'exclusionVersion = if_not_exists(exclusionVersion, :zero) + :zero',
      ConditionExpression:
        'attribute_exists(PK) AND activeDrawId = :previousDrawId AND ' +
        '(attribute_not_exists(drawInProgress) OR drawInProgress = :false OR drawLeaseExpiresAt < :now)',
      ExpressionAttributeValues: {
        ':true': true, ':false': false, ':drawId': drawId, ':previousDrawId': previousDrawId,
        ':leaseExpiresAt': leaseExpiresAtMs, ':now': nowMs, ':zero': 0,
      },
      ReturnValues: 'ALL_NEW',
    }));
    const attributes = result.Attributes ?? {};
    return {
      status: 'acquired',
      participantVersion: typeof attributes.participantVersion === 'number' ? attributes.participantVersion : 0,
      exclusionVersion: typeof attributes.exclusionVersion === 'number' ? attributes.exclusionVersion : 0,
    };
  }

  async releaseDrawLock(eventId: string, drawId: string): Promise<void> {
    try {
      await dynamo.send(new UpdateCommand({
        TableName: this.mainTableName,
        Key: { PK: `EVENT#${eventId}`, SK: 'META' },
        UpdateExpression: 'SET drawInProgress = :false',
        ConditionExpression: 'drawAttemptId = :drawId AND drawInProgress = :true AND attribute_not_exists(activeDrawId)',
        ExpressionAttributeValues: {
          ':drawId': drawId,
          ':true': true,
          ':false': false,
        },
      }));
    } catch (error) {
      // If lease expired and was reclaimed, or draw was already activated, never interfere with newer state.
      if (error instanceof Error && error.name === 'ConditionalCheckFailedException') return;
      throw error;
    }
  }

  async releaseRematchLock(eventId: string, previousDrawId: string, drawId: string): Promise<void> {
    try {
      await dynamo.send(new UpdateCommand({
        TableName: this.mainTableName,
        Key: { PK: `EVENT#${eventId}`, SK: 'META' },
        UpdateExpression: 'SET drawInProgress = :false',
        ConditionExpression: 'activeDrawId = :previousDrawId AND drawAttemptId = :drawId AND drawInProgress = :true',
        ExpressionAttributeValues: { ':previousDrawId': previousDrawId, ':drawId': drawId, ':true': true, ':false': false },
      }));
    } catch (error) {
      if (error instanceof Error && error.name === 'ConditionalCheckFailedException') return;
      throw error;
    }
  }

  async writeStagedAssignments(
    eventId: string,
    drawId: string,
    assignments: GeneratedAssignment[],
    createdAt: string,
  ): Promise<void> {
    for (let offset = 0; offset < assignments.length; offset += DYNAMO_TRANSACTION_LIMIT) {
      const chunk = assignments.slice(offset, offset + DYNAMO_TRANSACTION_LIMIT);
      await dynamo.send(new TransactWriteCommand({
        TransactItems: chunk.map((assignment) => ({
          Put: {
            TableName: this.vaultTableName,
            Item: {
              PK: `EVENT#${eventId}`,
              SK: `ASSIGNMENT#${drawId}#${assignment.giverUserId}`,
              entityType: 'EVENT_ASSIGNMENT',
              eventId,
              drawId,
              giverUserId: assignment.giverUserId,
              recipientUserId: assignment.recipientUserId,
              createdAt,
            },
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        })),
      }));
    }
  }

  async activateDraw(params: {
    eventId: string;
    drawId: string;
    nowMs: number;
    participantCount: number;
    expectedParticipantVersion: number;
    expectedExclusionVersion: number;
    generatedAt: string;
  }): Promise<void> {
    await dynamo.send(new UpdateCommand({
      TableName: this.mainTableName,
      Key: { PK: `EVENT#${params.eventId}`, SK: 'META' },
      UpdateExpression:
        'SET activeDrawId = :drawId, drawVersion = if_not_exists(drawVersion, :zero) + :one, ' +
        'drawParticipantCount = :count, drawParticipantVersion = :expectedParticipantVersion, ' +
        'drawExclusionVersion = :expectedExclusionVersion, drawGeneratedAt = :generatedAt, ' +
        'drawInProgress = :false, revealState = :notStarted',
      ConditionExpression:
        'attribute_exists(PK) AND attribute_not_exists(activeDrawId) AND ' +
        'drawAttemptId = :drawId AND drawInProgress = :true AND drawLeaseExpiresAt > :now AND ' +
        'participantVersion = :expectedParticipantVersion AND exclusionVersion = :expectedExclusionVersion',
      ExpressionAttributeValues: {
        ':drawId': params.drawId,
        ':zero': 0,
        ':one': 1,
        ':count': params.participantCount,
        ':expectedParticipantVersion': params.expectedParticipantVersion,
        ':expectedExclusionVersion': params.expectedExclusionVersion,
        ':generatedAt': params.generatedAt,
        ':notStarted': 'not_started',
        ':true': true,
        ':false': false,
        ':now': params.nowMs,
      },
    }));
  }

  async activateRematch(params: {
    eventId: string;
    previousDrawId: string;
    drawId: string;
    nowMs: number;
    participantCount: number;
    expectedParticipantVersion: number;
    nextParticipantVersion: number;
    expectedExclusionVersion: number;
    generatedAt: string;
    hostParticipant?: { userId: string; displayName?: string; joinedAt: string };
  }): Promise<void> {
    const actions: NonNullable<TransactWriteCommandInput['TransactItems']> = [{ Update: {
      TableName: this.mainTableName,
      Key: { PK: `EVENT#${params.eventId}`, SK: 'META' },
      UpdateExpression:
        'SET activeDrawId = :drawId, drawVersion = if_not_exists(drawVersion, :zero) + :one, ' +
        'drawParticipantCount = :count, participantVersion = :nextParticipantVersion, ' +
        'drawParticipantVersion = :nextParticipantVersion, drawExclusionVersion = :expectedExclusionVersion, ' +
        'drawGeneratedAt = :generatedAt, drawInProgress = :false, revealState = :notStarted',
      ConditionExpression:
        'attribute_exists(PK) AND activeDrawId = :previousDrawId AND drawAttemptId = :drawId AND drawInProgress = :true AND ' +
        'drawLeaseExpiresAt > :now AND participantVersion = :expectedParticipantVersion AND exclusionVersion = :expectedExclusionVersion',
      ExpressionAttributeValues: {
        ':drawId': params.drawId, ':previousDrawId': params.previousDrawId, ':zero': 0, ':one': 1,
        ':count': params.participantCount, ':expectedParticipantVersion': params.expectedParticipantVersion,
        ':nextParticipantVersion': params.nextParticipantVersion, ':expectedExclusionVersion': params.expectedExclusionVersion,
        ':generatedAt': params.generatedAt, ':notStarted': 'not_started', ':false': false, ':true': true, ':now': params.nowMs,
      },
    } }];
    if (params.hostParticipant) actions.push({ Put: {
      TableName: this.mainTableName,
      Item: {
        PK: `EVENT#${params.eventId}`, SK: `PARTICIPANT#${params.hostParticipant.userId}`, entityType: 'EVENT_PARTICIPANT',
        GSI2PK: `USER#${params.hostParticipant.userId}`, GSI2SK: `EVENT#${params.hostParticipant.joinedAt}#${params.eventId}`,
        userId: params.hostParticipant.userId,
        ...(params.hostParticipant.displayName ? { displayName: params.hostParticipant.displayName } : {}),
        joinedAt: params.hostParticipant.joinedAt, questionnaireStatus: 'NOT_STARTED',
      },
      ConditionExpression: 'attribute_not_exists(PK)',
    } });
    await dynamo.send(new TransactWriteCommand({ TransactItems: actions }));
  }

  async getActiveAssignment(
    eventId: string,
    activeDrawId: string,
    giverUserId: string,
  ): Promise<StoredAssignment | undefined> {
    const result = await dynamo.send(new GetCommand({
      TableName: this.vaultTableName,
      Key: { PK: `EVENT#${eventId}`, SK: `ASSIGNMENT#${activeDrawId}#${giverUserId}` },
      ConsistentRead: true,
    }));
    const item = result.Item;
    if (!item || typeof item.recipientUserId !== 'string' || item.drawId !== activeDrawId || item.giverUserId !== giverUserId) {
      return undefined;
    }
    return {
      eventId,
      drawId: item.drawId,
      giverUserId,
      recipientUserId: item.recipientUserId,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date(0).toISOString(),
    };
  }
}
