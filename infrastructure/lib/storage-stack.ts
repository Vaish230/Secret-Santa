import { CfnOutput, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { BlockPublicAccess, Bucket, BucketEncryption, HttpMethods } from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';

export class StorageStack extends Stack {
  readonly uploadsBucket: Bucket;

  constructor(scope: Construct, id: string, props: StackProps & { stage: string; origin: string; origins?: string[] }) {
    super(scope, id, props);
    const production = props.stage === 'prod';

    this.uploadsBucket = new Bucket(this, 'Uploads', {
      bucketName: `sss-${props.stage}-${Stack.of(this).account}-${Stack.of(this).region}-uploads`,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      // Versioning is useful for production recovery, but can retain old uploads and add storage cost.
      versioned: production,
      cors: [{
        allowedOrigins: props.origins ?? [props.origin],
        allowedMethods: [HttpMethods.GET, HttpMethods.PUT],
        allowedHeaders: ['authorization', 'content-type', 'x-amz-*'],
        exposedHeaders: ['ETag'],
        maxAge: 3600,
      }],
      removalPolicy: production ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      autoDeleteObjects: !production,
    });

    new CfnOutput(this, 'UploadsBucketName', { value: this.uploadsBucket.bucketName });
  }
}
