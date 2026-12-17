import { CfnOutput, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table, TableEncryption } from 'aws-cdk-lib/aws-dynamodb';
import type { Construct } from 'constructs';

const stringAttribute = (name: string) => ({ name, type: AttributeType.STRING });

export class DataStack extends Stack {
  readonly mainTable: Table;
  readonly vaultTable: Table;
  readonly chatTable: Table;
  readonly gameTable: Table;

  constructor(scope: Construct, id: string, props: StackProps & { stage: string }) {
    super(scope, id, props);
    const production = props.stage === 'prod';
    const createTable = (name: string, indexes: number, ttl: boolean) => {
      const table = new Table(this, name, {
        tableName: `sss-${props.stage}-${name.toLowerCase()}`,
        partitionKey: stringAttribute('PK'),
        sortKey: stringAttribute('SK'),
        billingMode: BillingMode.PAY_PER_REQUEST,
        encryption: TableEncryption.AWS_MANAGED,
        timeToLiveAttribute: ttl ? 'expiresAt' : undefined,
        // Point-in-time recovery adds ongoing storage charges; enable it for production only.
        pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: production },
        deletionProtection: production,
        removalPolicy: production ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      });

      for (let index = 1; index <= indexes; index += 1) {
        table.addGlobalSecondaryIndex({
          indexName: `GSI${index}`,
          partitionKey: stringAttribute(`GSI${index}PK`),
          sortKey: stringAttribute(`GSI${index}SK`),
        });
      }
      return table;
    };

    this.mainTable = createTable('Main', 2, true);
    this.vaultTable = createTable('Vault', 0, false);
    this.chatTable = createTable('Chat', 1, true);
    this.gameTable = createTable('Game', 1, true);

    new CfnOutput(this, 'MainTableName', { value: this.mainTable.tableName });
    new CfnOutput(this, 'VaultTableName', { value: this.vaultTable.tableName });
    new CfnOutput(this, 'ChatTableName', { value: this.chatTable.tableName });
    new CfnOutput(this, 'GameTableName', { value: this.gameTable.tableName });
  }
}
