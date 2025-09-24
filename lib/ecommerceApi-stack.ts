import * as cdk from "aws-cdk-lib";
import * as lambdaNodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as apiGateway from "aws-cdk-lib/aws-apigateway";
import * as cwLogs from "aws-cdk-lib/aws-logs";
import { Construct } from "constructs";

interface EcommerceApiStackProps extends cdk.StackProps {
  productsFetchHandler: lambdaNodejs.NodejsFunction;
  productsAdminHandler: lambdaNodejs.NodejsFunction;
  ordersHandler: lambdaNodejs.NodejsFunction;
  orderEventsFetchHandler: lambdaNodejs.NodejsFunction;
}

export class EcommerceApiStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: EcommerceApiStackProps) {
    super(scope, id, props);

    const logGroup = new cwLogs.LogGroup(this, "ApiGatewayAccessLogs");
    const api = new apiGateway.RestApi(this, "EcommerceApi", {
      restApiName: "EcommerceApi",
      cloudWatchRole: true,
      deployOptions: {
        accessLogDestination: new apiGateway.LogGroupLogDestination(logGroup),
        accessLogFormat: apiGateway.AccessLogFormat.jsonWithStandardFields({
          httpMethod: true,
          ip: true,
          protocol: true,
          requestTime: true,
          resourcePath: true,
          responseLength: true,
          status: true,
          caller: true,
          user: true,
        }),
      },
    });

    this.createProductService(props, api);
    this.createOrdersService(props, api);
  }

  private createOrdersService(
    props: EcommerceApiStackProps,
    api: apiGateway.RestApi
  ) {
    const ordersIntegration = new apiGateway.LambdaIntegration(
      props.ordersHandler
    );

    // /orders
    const ordersResource = api.root.addResource("orders");
    ordersResource.addMethod("GET", ordersIntegration);

    const orderDeletionValidator = new apiGateway.RequestValidator(
      this,
      "OrderDeletionValidator",
      {
        restApi: api,
        requestValidatorName: "OrderDeletionValidator",
        validateRequestParameters: true,
      }
    );
    // DELETE /orders?email=abc&orderId=123
    ordersResource.addMethod("DELETE", ordersIntegration, {
      requestParameters: {
        "method.request.querystring.email": true,
        "method.request.querystring.orderId": true,
      },
      requestValidator: orderDeletionValidator,
    });

    // POST /orders
    const orderRequestValidator = new apiGateway.RequestValidator(
      this,
      "OrderRequestValidator",
      {
        restApi: api,
        requestValidatorName: "Order Request Validator",
        validateRequestBody: true,
      }
    );

    const orderModel = new apiGateway.Model(this, "OrderModel", {
      restApi: api,
      modelName: "OrderModel",
      schema: {
        type: apiGateway.JsonSchemaType.OBJECT,
        properties: {
          email: { type: apiGateway.JsonSchemaType.STRING },
          productIds: {
            type: apiGateway.JsonSchemaType.ARRAY,
            minItems: 1,
            items: { type: apiGateway.JsonSchemaType.STRING },
          },
          payment: {
            type: apiGateway.JsonSchemaType.STRING,
            enum: ["CREDIT_CARD", "DEBIT_CARD", "CASH"],
          },
        },
        required: ["email", "productIds", "payment"],
      },
    });

    ordersResource.addMethod("POST", ordersIntegration, {
      requestValidator: orderRequestValidator,
      requestModels: {
        "application/json": orderModel,
      },
    });

    // /order/events
    const orderEventsResource = ordersResource.addResource("events");

    const orderEventsFetchValidator = new apiGateway.RequestValidator(
      this,
      "OrderEventsFetchValidator",
      {
        restApi: api,
        requestValidatorName: "OrderEventsFetchValidator",
        validateRequestParameters: true,
      }
    );
    const orderEventsFunctionIntegration = new apiGateway.LambdaIntegration(
      props.orderEventsFetchHandler
    );
    // GET /orders/events?email=abc
    orderEventsResource.addMethod("GET", orderEventsFunctionIntegration, {
      requestParameters: {
        "method.request.querystring.email": true,
        "method.request.querystring.eventType": false,
      },
      requestValidator: orderEventsFetchValidator,
    });
  }

  private createProductService(
    props: EcommerceApiStackProps,
    api: apiGateway.RestApi
  ) {
    const productsFetchIntegration = new apiGateway.LambdaIntegration(
      props.productsFetchHandler
    );

    // /products
    const productsResource = api.root.addResource("products");
    productsResource.addMethod("GET", productsFetchIntegration);

    // GET /products/{id}
    const productIdResource = productsResource.addResource("{id}");
    productIdResource.addMethod("GET", productsFetchIntegration);

    const productsAdminIntegration = new apiGateway.LambdaIntegration(
      props.productsAdminHandler
    );

    // POST /products
    const productsRequestValidator = new apiGateway.RequestValidator(
      this,
      "ProductsRequestValidator",
      {
        restApi: api,
        requestValidatorName: "Products Request Validator",
        validateRequestBody: true,
      }
    );
    const productsModel = new apiGateway.Model(this, "ProductsModel", {
      restApi: api,
      modelName: "ProductsModel",
      schema: {
        type: apiGateway.JsonSchemaType.OBJECT,
        properties: {
          productName: { type: apiGateway.JsonSchemaType.STRING },
          code: { type: apiGateway.JsonSchemaType.STRING },
          price: { type: apiGateway.JsonSchemaType.NUMBER },
          model: { type: apiGateway.JsonSchemaType.STRING },
          productUrl: { type: apiGateway.JsonSchemaType.STRING },
        },
        required: ["productName", "code"],
      },
    });

    productsResource.addMethod("POST", productsAdminIntegration, {
      requestValidator: productsRequestValidator,
      requestModels: {
        "application/json": productsModel,
      },
    });

    // PUT /products/{id}
    productIdResource.addMethod("PUT", productsAdminIntegration, {
      requestValidator: productsRequestValidator,
      requestModels: {
        "application/json": productsModel,
      },
    });

    // DELETE /products/{id}
    productIdResource.addMethod("DELETE", productsAdminIntegration);
  }
}
