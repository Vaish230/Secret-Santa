import type { PostConfirmationTriggerEvent } from 'aws-lambda';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { loadEnv } from '../../config/env';
import { dynamo } from '../../shared/dynamo';

export const handler = async (event: PostConfirmationTriggerEvent): Promise<PostConfirmationTriggerEvent> => {
  const tableName = loadEnv().MAIN_TABLE_NAME;
  const attributes = event.request.userAttributes;
  const userId = attributes.sub;
  if (!tableName || !userId) throw new Error('Profile storage is not configured.');

  const now = new Date().toISOString();
  const names: Record<string, string> = {};
  const values: Record<string, string> = { ':now': now };
  const fields = ['SET createdAt = if_not_exists(createdAt, :now), updatedAt = :now'];
  if (attributes.email) {
    fields.push('email = :email');
    values[':email'] = attributes.email;
  }
  if (attributes.name) {
    names['#name'] = 'name';
    fields.push('#name = :name');
    values[':name'] = attributes.name;
  }

  await dynamo.send(new UpdateCommand({
    TableName: tableName,
    Key: { PK: `USER#${userId}`, SK: 'PROFILE' },
    UpdateExpression: fields.join(', '),
    ExpressionAttributeNames: Object.keys(names).length ? names : undefined,
    ExpressionAttributeValues: values,
  }));
  return event;
};
