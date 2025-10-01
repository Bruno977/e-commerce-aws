import * as cdk from "aws-cdk-lib";
import * as apiGatewayV2 from "aws-cdk-lib/aws-apigatewayv2";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as lambdaNodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3n from "aws-cdk-lib/aws-s3-notifications";
import * as ssm from "aws-cdk-lib/aws-ssm";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as event from "aws-cdk-lib/aws-events";

import * as lambdaEventSources from "aws-cdk-lib/aws-lambda-event-sources";

import { Construct } from "constructs";

interface InvoiceWSApiStackProps extends cdk.StackProps {
  eventsDdb: dynamodb.Table;
  auditBus: event.EventBus;
}

export class InvoiceWSApiStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: InvoiceWSApiStackProps) {
    super(scope, id, props);

    //Invoices Transactions Layer
    const invoicesTransactionLayerArn =
      ssm.StringParameter.valueForStringParameter(
        this,
        "InvoicesTransactionLayerVersionArn"
      );
    const invoicesTransactionLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "InvoicesTransactionLayer",
      invoicesTransactionLayerArn
    );

    //Invoice Layer
    const invoicesLayerArn = ssm.StringParameter.valueForStringParameter(
      this,
      "InvoicesRepositoryLayerVersionArn"
    );
    const invoicesLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "InvoicesRepositoryLayer",
      invoicesLayerArn
    );

    //Invoice WebSocket API Layer
    const invoicesWsConnectionLayerArn =
      ssm.StringParameter.valueForStringParameter(
        this,
        "InvoicesWSConnectionLayerVersionArn"
      );
    const invoicesWsConnectionLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "InvoicesWSConnectionLayer",
      invoicesWsConnectionLayerArn
    );

    //Invoice and invoice transactions DDB
    const invoiceDdb = new dynamodb.Table(this, "InvoiceDdb", {
      tableName: "invoices",
      billingMode: dynamodb.BillingMode.PROVISIONED,
      readCapacity: 1,
      writeCapacity: 1,
      partitionKey: {
        name: "pk",
        type: dynamodb.AttributeType.STRING,
      },
      sortKey: {
        name: "sk",
        type: dynamodb.AttributeType.STRING,
      },
      timeToLiveAttribute: "ttl",
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      stream: dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
    });

    //Invoice Bucket
    const bucket = new s3.Bucket(this, "InvoiceBucket", {
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      lifecycleRules: [
        {
          expiration: cdk.Duration.days(1),
        },
      ],
    });

    //WebSocket connection handler

    const connectionHandler = new lambdaNodejs.NodejsFunction(
      this,
      "InvoiceConnectionFunction",
      {
        functionName: "InvoiceConnectionFunction",
        entry: "lambda/invoices/invoiceConnectionFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(2),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },

        tracing: lambda.Tracing.ACTIVE,
      }
    );

    //WebSocket disconnect handler
    const disconnectionHandler = new lambdaNodejs.NodejsFunction(
      this,
      "InvoiceDisconnectionFunction",
      {
        functionName: "InvoiceDisconnectionFunction",
        entry: "lambda/invoices/invoiceDisconnectionFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(2),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        tracing: lambda.Tracing.ACTIVE,
      }
    );

    //WebSocket API
    const webSocketApi = new apiGatewayV2.WebSocketApi(this, "InvoiceWSApi", {
      apiName: "InvoiceWSApi",
      connectRouteOptions: {
        integration: new integrations.WebSocketLambdaIntegration(
          "ConnectionIntegration",
          connectionHandler
        ),
      },
      disconnectRouteOptions: {
        integration: new integrations.WebSocketLambdaIntegration(
          "DisconnectionIntegration",
          disconnectionHandler
        ),
      },
    });

    const stage = "prod";
    const wsApiEndpoint = `${webSocketApi.apiEndpoint}/${stage}`;
    new apiGatewayV2.WebSocketStage(this, "InvoiceWSApiStage", {
      webSocketApi: webSocketApi,
      stageName: stage,
      autoDeploy: true,
    });

    //Invoice URL handler
    const getUrlHandler = new lambdaNodejs.NodejsFunction(
      this,
      "InvoiceGetUrlFunction",
      {
        functionName: "InvoiceGetUrlFunction",
        entry: "lambda/invoices/invoiceGetUrlFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(2),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        layers: [invoicesTransactionLayer, invoicesWsConnectionLayer],
        tracing: lambda.Tracing.ACTIVE,
        environment: {
          INVOICE_DDB: invoiceDdb.tableName,
          BUCKET_NAME: bucket.bucketName,
          INVOICE_WSAPI_ENDPOINT: wsApiEndpoint,
        },
      }
    );
    const invoicesDdbWriteTransactionPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ["dynamodb:PutItem"],
      resources: [invoiceDdb.tableArn],
      conditions: {
        ["ForAllValues:StringLike"]: {
          "dynamodb:LeadingKeys": ["#transaction"],
        },
      },
    });
    const invoicesBucketPutObjectPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ["s3:PutObject"],
      resources: [`${bucket.bucketArn}/*`],
    });

    getUrlHandler.addToRolePolicy(invoicesDdbWriteTransactionPolicy);
    getUrlHandler.addToRolePolicy(invoicesBucketPutObjectPolicy);
    webSocketApi.grantManageConnections(getUrlHandler);

    //Invoice import handler
    const invoiceImportHandler = new lambdaNodejs.NodejsFunction(
      this,
      "InvoiceImportFunction",
      {
        functionName: "InvoiceImportFunction",
        entry: "lambda/invoices/invoiceImportFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(2),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        layers: [
          invoicesLayer,
          invoicesWsConnectionLayer,
          invoicesTransactionLayer,
        ],
        tracing: lambda.Tracing.ACTIVE,
        environment: {
          INVOICE_DDB: invoiceDdb.tableName,
          INVOICE_WSAPI_ENDPOINT: wsApiEndpoint,
          AUDIT_BUS_NAME: props.auditBus.eventBusName,
        },
      }
    );
    props.auditBus.grantPutEventsTo(invoiceImportHandler);
    invoiceDdb.grantReadWriteData(invoiceImportHandler);
    bucket.addEventNotification(
      s3.EventType.OBJECT_CREATED_PUT,
      new s3n.LambdaDestination(invoiceImportHandler)
    );
    const invoicesBucketGetDeleteObjectPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ["s3:GetObject", "s3:DeleteObject"],
      resources: [`${bucket.bucketArn}/*`],
    });
    invoiceImportHandler.addToRolePolicy(invoicesBucketGetDeleteObjectPolicy);
    webSocketApi.grantManageConnections(invoiceImportHandler);

    //Cancel import handler
    const cancelImportHandler = new lambdaNodejs.NodejsFunction(
      this,
      "CancelImportFunction",
      {
        functionName: "CancelImportFunction",
        entry: "lambda/invoices/cancelImportFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(2),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        layers: [invoicesTransactionLayer, invoicesWsConnectionLayer],
        tracing: lambda.Tracing.ACTIVE,
        environment: {
          INVOICE_DDB: invoiceDdb.tableName,
          INVOICE_WSAPI_ENDPOINT: wsApiEndpoint,
        },
      }
    );
    const invoicesDdbReadWriteTransactionPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ["dynamodb:UpdateItem", "dynamodb:GetItem"],
      resources: [invoiceDdb.tableArn],
      conditions: {
        ["ForAllValues:StringLike"]: {
          "dynamodb:LeadingKeys": ["#transaction"],
        },
      },
    });
    cancelImportHandler.addToRolePolicy(invoicesDdbReadWriteTransactionPolicy);
    webSocketApi.grantManageConnections(cancelImportHandler);

    //WebSocket API routes
    webSocketApi.addRoute("getImportUrl", {
      integration: new integrations.WebSocketLambdaIntegration(
        "GetUrlHandler",
        getUrlHandler
      ),
    });
    webSocketApi.addRoute("cancelImport", {
      integration: new integrations.WebSocketLambdaIntegration(
        "CancelImportHandler",
        cancelImportHandler
      ),
    });

    const invoiceEventsHandler = new lambdaNodejs.NodejsFunction(
      this,
      "InvoiceEventsFunction",
      {
        functionName: "InvoiceEventsFunction",
        entry: "lambda/invoices/invoiceEventsFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(2),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        tracing: lambda.Tracing.ACTIVE,
        environment: {
          EVENTS_DDB: props.eventsDdb.tableName,
          INVOICE_WSAPI_ENDPOINT: wsApiEndpoint,
          AUDIT_BUS_NAME: props.auditBus.eventBusName,
        },
        layers: [invoicesWsConnectionLayer],
      }
    );
    props.auditBus.grantPutEventsTo(invoiceEventsHandler);
    const eventsDdbPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ["dynamodb:PutItem"],
      resources: [props.eventsDdb.tableArn],
      conditions: {
        ["ForAllValues:StringLike"]: {
          "dynamodb:LeadingKeys": ["#invoice_*"],
        },
      },
    });
    invoiceEventsHandler.addToRolePolicy(eventsDdbPolicy);
    webSocketApi.grantManageConnections(invoiceEventsHandler);

    const invoiceEventsDlq = new sqs.Queue(this, "InvoiceEventsDlq", {
      queueName: "invoice-events-dlq",
    });

    invoiceEventsHandler.addEventSource(
      new lambdaEventSources.DynamoEventSource(invoiceDdb, {
        startingPosition: lambda.StartingPosition.TRIM_HORIZON,
        batchSize: 5,
        bisectBatchOnError: true,
        onFailure: new lambdaEventSources.SqsDlq(invoiceEventsDlq),
        retryAttempts: 3,
      })
    );
  }
}
