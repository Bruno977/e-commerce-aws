import * as cdk from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as ssm from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";

export class InvoicesAppLayersStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    //Invoice Transaction Layer
    const invoicesTransactionLayer = new lambda.LayerVersion(
      this,
      "InvoicesTransactionLayer",
      {
        code: lambda.Code.fromAsset(
          "lambda/invoices/layers/invoicesTransaction"
        ),
        compatibleRuntimes: [lambda.Runtime.NODEJS_20_X],
        layerVersionName: "InvoicesTransactionLayer",
        removalPolicy: cdk.RemovalPolicy.RETAIN,
      }
    );
    new ssm.StringParameter(this, "InvoicesTransactionLayerVersionArn", {
      parameterName: "InvoicesTransactionLayerVersionArn",
      stringValue: invoicesTransactionLayer.layerVersionArn,
    });

    //Invoice Layer
    const invoicesLayer = new lambda.LayerVersion(this, "InvoicesLayer", {
      code: lambda.Code.fromAsset("lambda/invoices/layers/invoicesRepository"),
      compatibleRuntimes: [lambda.Runtime.NODEJS_20_X],
      layerVersionName: "InvoicesRepository",
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    new ssm.StringParameter(this, "InvoicesRepositoryLayerVersionArn", {
      parameterName: "InvoicesRepositoryLayerVersionArn",
      stringValue: invoicesLayer.layerVersionArn,
    });

    //Invoice WebSocket API Layer
    const invoicesWSConnectionLayer = new lambda.LayerVersion(
      this,
      "InvoicesWSConnectionLayer",
      {
        code: lambda.Code.fromAsset(
          "lambda/invoices/layers/invoicesWSConnection"
        ),
        compatibleRuntimes: [lambda.Runtime.NODEJS_20_X],
        layerVersionName: "InvoicesWSConnectionLayer",
        removalPolicy: cdk.RemovalPolicy.RETAIN,
      }
    );
    new ssm.StringParameter(this, "InvoicesWSConnectionLayerVersionArn", {
      parameterName: "InvoicesWSConnectionLayerVersionArn",
      stringValue: invoicesWSConnectionLayer.layerVersionArn,
    });
  }
}
