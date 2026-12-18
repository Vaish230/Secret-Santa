import { GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { EventQuestionnaireAnswers, QuestionnaireCustomQuestion } from '@sss/shared';
import { dynamo } from '../../shared/dynamo';

export class DynamoQuestionnaireRepository {
  constructor(private readonly mainTableName: string, private readonly vaultTableName: string) {}

  async getAnswers(eventId: string, userId: string): Promise<EventQuestionnaireAnswers | undefined> {
    const result = await dynamo.send(new GetCommand({
      TableName: this.vaultTableName,
      Key: { PK: `EVENT#${eventId}`, SK: `PRIVATE#${userId}` },
      ConsistentRead: true,
    }));
    return result.Item?.answers as EventQuestionnaireAnswers | undefined;
  }

  async saveAnswers(eventId: string, userId: string, answers: EventQuestionnaireAnswers): Promise<void> {
    const updatedAt = answers.updatedAt ?? new Date().toISOString();
    await dynamo.send(new TransactWriteCommand({ TransactItems: [
      { Put: { TableName: this.vaultTableName, Item: {
        PK: `EVENT#${eventId}`, SK: `PRIVATE#${userId}`, entityType: 'PRIVATE_QUESTIONNAIRE', eventId, userId, answers, updatedAt,
      } } },
      { Update: {
        TableName: this.mainTableName,
        Key: { PK: `EVENT#${eventId}`, SK: `PARTICIPANT#${userId}` },
        UpdateExpression: 'SET questionnaireStatus = :status, questionnaireUpdatedAt = :updatedAt',
        ConditionExpression: 'attribute_exists(PK)',
        ExpressionAttributeValues: { ':status': 'SUBMITTED', ':updatedAt': updatedAt },
      } },
    ] }));
  }

  async saveQuestions(eventId: string, questions: QuestionnaireCustomQuestion[]): Promise<void> {
    await dynamo.send(new UpdateCommand({
      TableName: this.mainTableName,
      Key: { PK: `EVENT#${eventId}`, SK: 'META' },
      UpdateExpression: 'SET customQuestions = :questions, updatedAt = :now, #revision = if_not_exists(#revision, :zero) + :one',
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeNames: { '#revision': 'revision' },
      ExpressionAttributeValues: { ':questions': questions, ':now': new Date().toISOString(), ':zero': 0, ':one': 1 },
    }));
  }
}
