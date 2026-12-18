import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { UpdateProfileInput } from '@sss/shared';
import { dynamo } from '../../shared/dynamo';

export interface StoredUserProfile {
  userId: string;
  email?: string;
  name?: string;
  department?: string;
  jobTitle?: string;
  bio?: string;
  wishlist?: string;
  notificationsEnabled: boolean;
  updatedAt?: string;
}

export interface ProfileRepository {
  getByUserId(userId: string): Promise<StoredUserProfile | undefined>;
  upsert(userId: string, input: UpdateProfileInput & { email?: string }): Promise<StoredUserProfile>;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

export class DynamoProfileRepository implements ProfileRepository {
  constructor(private readonly tableName: string) {}

  async getByUserId(userId: string): Promise<StoredUserProfile | undefined> {
    const result = await dynamo.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `USER#${userId}`, SK: 'PROFILE' },
        ConsistentRead: true,
      }),
    );
    if (!result.Item) return undefined;
    return {
      userId,
      ...(str(result.Item.email) ? { email: str(result.Item.email) } : {}),
      ...(str(result.Item.name) ? { name: str(result.Item.name) } : {}),
      ...(str(result.Item.department) ? { department: str(result.Item.department) } : {}),
      ...(str(result.Item.jobTitle) ? { jobTitle: str(result.Item.jobTitle) } : {}),
      ...(str(result.Item.bio) ? { bio: str(result.Item.bio) } : {}),
      ...(str(result.Item.wishlist) ? { wishlist: str(result.Item.wishlist) } : {}),
      notificationsEnabled: result.Item.notificationsEnabled !== false,
      ...(str(result.Item.updatedAt) ? { updatedAt: str(result.Item.updatedAt) } : {}),
    };
  }

  async upsert(
    userId: string,
    input: UpdateProfileInput & { email?: string },
  ): Promise<StoredUserProfile> {
    const now = new Date().toISOString();
    const sets: string[] = ['updatedAt = :updatedAt'];
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = { ':updatedAt': now };

    const addField = (attr: string, value: unknown) => {
      if (value === undefined) return;
      names[`#${attr}`] = attr;
      values[`:${attr}`] = value;
      sets.push(`#${attr} = :${attr}`);
    };

    addField('email', input.email);
    addField('name', input.name);
    addField('department', input.department);
    addField('jobTitle', input.jobTitle);
    addField('bio', input.bio);
    addField('wishlist', input.wishlist);
    addField('notificationsEnabled', input.notificationsEnabled);

    const result = await dynamo.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `USER#${userId}`, SK: 'PROFILE' },
        UpdateExpression: `SET ${sets.join(', ')}`,
        ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW',
      }),
    );

    const item = result.Attributes ?? {};
    return {
      userId,
      ...(str(item.email) ? { email: str(item.email) } : {}),
      ...(str(item.name) ? { name: str(item.name) } : {}),
      ...(str(item.department) ? { department: str(item.department) } : {}),
      ...(str(item.jobTitle) ? { jobTitle: str(item.jobTitle) } : {}),
      ...(str(item.bio) ? { bio: str(item.bio) } : {}),
      ...(str(item.wishlist) ? { wishlist: str(item.wishlist) } : {}),
      notificationsEnabled: item.notificationsEnabled !== false,
      updatedAt: now,
    };
  }
}
