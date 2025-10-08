import "dotenv/config";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as cdk from "aws-cdk-lib";
import * as lambdaNodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as ssm from "aws-cdk-lib/aws-ssm";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import * as iam from "aws-cdk-lib/aws-iam";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as event from "aws-cdk-lib/aws-events";
import * as lambdaEventSource from "aws-cdk-lib/aws-lambda-event-sources";
import * as logs from "aws-cdk-lib/aws-logs";
import * as cw from "aws-cdk-lib/aws-cloudwatch";
import * as cw_actions from "aws-cdk-lib/aws-cloudwatch-actions";
import { Construct } from "constructs";

interface OrdersAppStackProps extends cdk.StackProps {
  productsDdb: dynamodb.Table;
  eventsDdb: dynamodb.Table;
  auditBus: event.EventBus;
}

const email = process.env.EMAIL!;

export class OrdersAppStack extends cdk.Stack {
  readonly ordersHandler: lambdaNodejs.NodejsFunction;
  readonly orderEventsFetchHandler: lambdaNodejs.NodejsFunction;

  constructor(scope: Construct, id: string, props: OrdersAppStackProps) {
    super(scope, id, props);

    const ordersDdb = new dynamodb.Table(this, "OrdersDdb", {
      tableName: "Orders",
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PROVISIONED,
      readCapacity: 1,
      writeCapacity: 1,
    });

    const writeThrottleEventsMetric = ordersDdb.metric("WriteThrottleEvents", {
      statistic: "SampleCount",
      period: cdk.Duration.minutes(2),
      unit: cw.Unit.COUNT,
    });

    writeThrottleEventsMetric.createAlarm(this, "WriteThrottleEvents", {
      alarmName: "WriteThrottleEvents",
      actionsEnabled: false,
      evaluationPeriods: 1,
      threshold: 10,
      comparisonOperator:
        cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cw.TreatMissingData.NOT_BREACHING,
    });

    //Orders Layer
    const ordersLayerArn = ssm.StringParameter.valueForStringParameter(
      this,
      "OrdersLayerVersionArn"
    );
    const ordersLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "OrdersLayerVersionArn",
      ordersLayerArn
    );

    //Orders API Layer
    const ordersApiLayerArn = ssm.StringParameter.valueForStringParameter(
      this,
      "OrdersApiLayerVersionArn"
    );
    const ordersApiLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "OrdersApiLayerVersionArn",
      ordersApiLayerArn
    );

    //Orders Events Layer
    const ordersEventsLayerArn = ssm.StringParameter.valueForStringParameter(
      this,
      "OrdersEventsLayerVersionArn"
    );
    const ordersEventsLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "OrdersEventsLayerVersionArn",
      ordersEventsLayerArn
    );

    //Orders Events Repository Layer
    const ordersEventsRepositoryLayerArn =
      ssm.StringParameter.valueForStringParameter(
        this,
        "OrdersEventsRepositoryLayerVersionArn"
      );
    const ordersEventsRepositoryLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "OrdersEventsRepositoryLayerVersionArn",
      ordersEventsRepositoryLayerArn
    );

    //Products Layer
    const productsLayerArn = ssm.StringParameter.valueForStringParameter(
      this,
      "ProductsLayerVersionArn"
    );
    const productsLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "ProductsLayerVersion",
      productsLayerArn
    );

    //Auth User Info Layer
    const authUserInfoLayerArn = ssm.StringParameter.valueForStringParameter(
      this,
      "AuthUserInfoLayerVersionArn"
    );
    const authUserInfoLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "AuthUserInfoLayerVersionArn",
      authUserInfoLayerArn
    );

    const ordersTopic = new sns.Topic(this, "OrdersTopic", {
      topicName: "order-event-topic",
      displayName: "order-events",
    });

    this.ordersHandler = new lambdaNodejs.NodejsFunction(
      this,
      "OrdersFunction",
      {
        functionName: "OrdersFunction",
        entry: "lambda/orders/ordersFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(5),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        environment: {
          ORDERS_DDB: ordersDdb.tableName,
          PRODUCTS_DDB: props.productsDdb.tableName,
          ORDERS_EVENTS_TOPIC_ARN: ordersTopic.topicArn,
          AUDIT_BUS_NAME: props.auditBus.eventBusName,
        },
        layers: [
          productsLayer,
          ordersLayer,
          ordersApiLayer,
          ordersEventsLayer,
          authUserInfoLayer,
        ],
        tracing: lambda.Tracing.ACTIVE,
        // insightsVersion: lambda.LambdaInsightsVersion.VERSION_1_0_119_0,
      }
    );
    ordersDdb.grantReadWriteData(this.ordersHandler);
    props.productsDdb.grantReadData(this.ordersHandler);
    ordersTopic.grantPublish(this.ordersHandler);
    props.auditBus.grantPutEventsTo(this.ordersHandler);

    const productNotFoundMetricFilter =
      this.ordersHandler.logGroup.addMetricFilter(
        "ProductNotFoundMetricFilter",
        {
          metricName: "OrderWithNonValidProduct",
          metricNamespace: "ProductNotFound",
          filterPattern: logs.FilterPattern.literal(
            "Some product was not found"
          ),
        }
      );

    const productNotFoundAlarm = productNotFoundMetricFilter
      .metric()
      .with({
        statistic: "Sum",
        period: cdk.Duration.minutes(2),
      })
      .createAlarm(this, "ProductNotFoundAlarm", {
        alarmName: "OrderWithNonValidProduct",
        alarmDescription:
          "Some Product was not found while creating a new Order",
        evaluationPeriods: 1,
        threshold: 2,
        actionsEnabled: true,
        comparisonOperator:
          cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      });

    const orderAlarmsTopic = new sns.Topic(this, "OrderAlarmsTopic", {
      topicName: "order-alarms-topic",
      displayName: "order-alarms",
    });

    orderAlarmsTopic.addSubscription(new subs.EmailSubscription(email));
    productNotFoundAlarm.addAlarmAction(
      new cw_actions.SnsAction(orderAlarmsTopic)
    );

    const orderEventsHandler = new lambdaNodejs.NodejsFunction(
      this,
      "OrdersEventsFunction",
      {
        functionName: "OrdersEventsFunction",
        entry: "lambda/orders/ordersEventsFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(5),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        environment: {
          EVENTS_DDB: props.eventsDdb.tableName,
        },
        layers: [ordersEventsLayer, ordersEventsRepositoryLayer],
        tracing: lambda.Tracing.ACTIVE,
        insightsVersion: lambda.LambdaInsightsVersion.VERSION_1_0_119_0,
      }
    );
    ordersTopic.addSubscription(
      new subs.LambdaSubscription(orderEventsHandler)
    );
    const eventsDdbPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ["dynamodb:PutItem"],
      resources: [props.eventsDdb.tableArn],
      conditions: {
        ["ForAllValues:StringLike"]: {
          "dynamodb:LeadingKeys": ["#order_*"],
        },
      },
    });
    orderEventsHandler.addToRolePolicy(eventsDdbPolicy);

    const billingHandler = new lambdaNodejs.NodejsFunction(
      this,
      "BillingFunction",
      {
        functionName: "BillingFunction",
        entry: "lambda/orders/billingFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(5),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        tracing: lambda.Tracing.ACTIVE,
        insightsVersion: lambda.LambdaInsightsVersion.VERSION_1_0_119_0,
      }
    );
    ordersTopic.addSubscription(
      new subs.LambdaSubscription(billingHandler, {
        filterPolicy: {
          eventType: sns.SubscriptionFilter.stringFilter({
            allowlist: ["ORDER_CREATED"],
          }),
        },
      })
    );
    const orderEventsDlq = new sqs.Queue(this, "OrderEventsDLQ", {
      queueName: "order-events-dlq",
      enforceSSL: false,
      encryption: sqs.QueueEncryption.UNENCRYPTED,
      retentionPeriod: cdk.Duration.days(10),
    });
    const orderEventsQueue = new sqs.Queue(this, "OrderEventsQueue", {
      queueName: "order-events",
      enforceSSL: false,
      encryption: sqs.QueueEncryption.UNENCRYPTED,
      deadLetterQueue: {
        maxReceiveCount: 3,
        queue: orderEventsDlq,
      },
    });
    ordersTopic.addSubscription(
      new subs.SqsSubscription(orderEventsQueue, {
        filterPolicy: {
          eventType: sns.SubscriptionFilter.stringFilter({
            allowlist: ["ORDER_CREATED"],
          }),
        },
      })
    );

    const orderEmailsHandler = new lambdaNodejs.NodejsFunction(
      this,
      "OrderEmailsFunction",
      {
        functionName: "OrderEmailsFunction",
        entry: "lambda/orders/orderEmailsFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(5),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        layers: [ordersEventsLayer],
        tracing: lambda.Tracing.ACTIVE,
        insightsVersion: lambda.LambdaInsightsVersion.VERSION_1_0_119_0,
      }
    );
    orderEmailsHandler.addEventSource(
      new lambdaEventSource.SqsEventSource(orderEventsQueue, {
        batchSize: 5,
        enabled: true,
        maxBatchingWindow: cdk.Duration.minutes(1),
      })
    );
    orderEventsQueue.grantConsumeMessages(orderEmailsHandler);
    const orderEmailSesPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ["ses:SendEmail", "ses:SendRawEmail"],
      resources: ["*"],
    });
    orderEmailsHandler.addToRolePolicy(orderEmailSesPolicy);
    this.orderEventsFetchHandler = new lambdaNodejs.NodejsFunction(
      this,
      "OrderEventsFetchFunction",
      {
        functionName: "OrderEventsFetchFunction",
        entry: "lambda/orders/orderEventsFetchFunction.ts",
        handler: "handler",
        memorySize: 512,
        timeout: cdk.Duration.seconds(5),
        runtime: lambda.Runtime.NODEJS_20_X,
        bundling: {
          minify: true,
          sourceMap: false,
          nodeModules: ["aws-xray-sdk-core"],
        },
        environment: {
          EVENTS_DDB: props.eventsDdb.tableName,
        },
        layers: [ordersEventsRepositoryLayer],
        tracing: lambda.Tracing.ACTIVE,
        insightsVersion: lambda.LambdaInsightsVersion.VERSION_1_0_119_0,
      }
    );
    const eventsFetchDdbPolicy = new iam.PolicyStatement({
      effect: iam.Effect.ALLOW,
      actions: ["dynamodb:Query"],
      resources: [`${props.eventsDdb.tableArn}/index/emailIndex`],
    });
    this.orderEventsFetchHandler.addToRolePolicy(eventsFetchDdbPolicy);
  }
}
