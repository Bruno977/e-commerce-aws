import {
  APIGatewayProxyEvent,
  APIGatewayProxyResult,
  Context,
} from "aws-lambda";

import { CognitoIdentityServiceProvider, DynamoDB, Lambda } from "aws-sdk";
import { ProductEvent, ProductEventType } from "/opt/nodejs/productEventsLayer";
import { Product, ProductRepository } from "/opt/nodejs/productLayer";
import * as AWSXRay from "aws-xray-sdk";
import { AuthInfoService } from "/opt/nodejs/authUserInfo";

AWSXRay.captureAWS(require("aws-sdk"));

const productDdb = process.env.PRODUCTS_DDB!;
const ProductEventFunctionName = process.env.PRODUCT_EVENTS_FUNCTION_NAME!;

const ddbClient = new DynamoDB.DocumentClient();
const lambdaClient = new Lambda();
const cognitoIdentityServiceProvider = new CognitoIdentityServiceProvider();

const productRepository = new ProductRepository(ddbClient, productDdb);

const authInfoService = new AuthInfoService(cognitoIdentityServiceProvider);

export async function handler(
  event: APIGatewayProxyEvent,
  context: Context
): Promise<APIGatewayProxyResult> {
  const lambdaRequestId = context.awsRequestId;
  const apiRequestId = event.requestContext?.requestId;

  console.log(
    `API Gateway Request ID: ${apiRequestId} - Lambda Request ID: ${lambdaRequestId}`
  );
  const userEmail = await authInfoService.getUserInfo(
    event.requestContext.authorizer
  );

  if (event.resource === "/products") {
    console.log("POST /products");
    const product = JSON.parse(event.body!);
    const createdProduct = await productRepository.create(product);
    const response = await sendProductEvent(
      createdProduct,
      ProductEventType.CREATED,
      userEmail,
      lambdaRequestId
    );
    console.log(response);
    return {
      statusCode: 201,
      body: JSON.stringify(createdProduct),
    };
  } else if (event.resource === "/products/{id}") {
    const productId = event.pathParameters?.id as string;
    if (event.httpMethod === "PUT") {
      console.log(`PUT /products/${productId}`);
      const product = JSON.parse(event.body!) as Product;
      try {
        const updatedProduct = await productRepository.updateProduct(
          productId,
          product
        );
        const response = await sendProductEvent(
          updatedProduct,
          ProductEventType.UPDATED,
          userEmail,
          lambdaRequestId
        );
        console.log(response);
        return {
          statusCode: 200,
          body: JSON.stringify(updatedProduct),
        };
      } catch (ConditionalCheckFailedException) {
        return {
          statusCode: 404,
          body: JSON.stringify({
            message: `Product with ID ${productId} not found`,
          }),
        };
      }
    } else if (event.httpMethod === "DELETE") {
      console.log(`DELETE /products/${productId}`);
      try {
        const product = await productRepository.deleteProduct(productId);
        const response = await sendProductEvent(
          product,
          ProductEventType.DELETED,
          userEmail,
          lambdaRequestId
        );
        console.log(response);
        return {
          statusCode: 200,
          body: JSON.stringify(product),
        };
      } catch (error) {
        console.error((<Error>error).message);
        return {
          statusCode: 404,
          body: JSON.stringify({ message: (<Error>error).message }),
        };
      }
    }
  }
  return {
    statusCode: 400,
    body: JSON.stringify({
      message: "Bad Request",
    }),
  };
}

function sendProductEvent(
  product: Product,
  eventType: ProductEventType,
  email: string,
  lambdaRequestId: string
) {
  const event: ProductEvent = {
    email,
    eventType,
    productCode: product.code,
    productId: product.id,
    productPrice: product.price,
    requestId: lambdaRequestId,
  };
  return lambdaClient
    .invoke({
      FunctionName: ProductEventFunctionName,
      Payload: JSON.stringify(event),
      InvocationType: "Event",
    })
    .promise();
}
