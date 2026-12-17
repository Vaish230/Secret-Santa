import { RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table, TableEncryption } from 'aws-cdk-lib/aws-dynamodb';
import type { Construct } from 'constructs';

const s = (name: string) => ({ name, type: AttributeType.STRING });

export class DataStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { stage: string }) {
    super(scope, id, props);
    const prod = props.stage === 'prod';
    const table = (
      name: string,
      indexes: number,
      ttl: boolean,
      encryption = TableEncryption.AWS_MANAGED,
    ) => {
      const t = new Table(this, name, {
        partitionKey: s('PK'),
        sortKey: s('SK'),
        billingMode: BillingMode.PAY_PER_REQUEST,
        encryption,
        timeToLiveAttribute: ttl ? 'expiresAt' : undefined,
        pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
        deletionProtection: prod,
        removalPolicy: prod ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      });
      for (let i = 1; i <= indexes; i++) {
        t.addGlobalSecondaryIndex({
          indexName: `GSI${i}`,
          partitionKey: s(`GSI${i}PK`),
          sortKey: s(`GSI${i}SK`),
        });
      }
    };
    table('Main', 2, true);
    table('Vault', 0, false, TableEncryption.CUSTOMER_MANAGED);
    table('Chat', 1, true);
    table('Game', 1, true);
  }
}
