import {
  CognitoIdentityServiceProvider,
  DynamoDB,
  EventBridge,
  SNS,
} from "aws-sdk";
import { Order, OrderProduct, OrdersRepository } from "/opt/nodejs/ordersLayer";
import { Product, ProductRepository } from "/opt/nodejs/productLayer";
import {
  OrderEvent,
  OrderEventsType,
  Envelope,
} from "/opt/nodejs/ordersEventsLayer";
import * as AWSXRay from "aws-xray-sdk";
import {
  APIGatewayProxyEvent,
  APIGatewayProxyResult,
  Context,
} from "aws-lambda";
import {
  CarrierType,
  OrderProductResponse,
  OrderRequest,
  OrderResponse,
  PaymentType,
  ShippingType,
} from "/opt/nodejs/ordersApiLayer";

import { v4 as uuid } from "uuid";
import { AuthInfoService } from "/opt/nodejs/authUserInfo";

AWSXRay.captureAWS(require("aws-sdk"));

const ordersDdb = process.env.ORDERS_DDB!;
const productsDdb = process.env.PRODUCTS_DDB!;
const ordersEventsTopicArn = process.env.ORDERS_EVENTS_TOPIC_ARN!;
const auditBusName = process.env.AUDIT_BUS_NAME!;

const ddbClient = new DynamoDB.DocumentClient();
const snsClient = new SNS();
const eventBridgeClient = new EventBridge();
const cognitoIdentityServiceProvider = new CognitoIdentityServiceProvider();

const orderRepository = new OrdersRepository(ddbClient, ordersDdb);
const productRepository = new ProductRepository(ddbClient, productsDdb);
const authInfoService = new AuthInfoService(cognitoIdentityServiceProvider);

export async function handler(
  event: APIGatewayProxyEvent,
  context: Context
): Promise<APIGatewayProxyResult> {
  const method = event.httpMethod;
  const apiRequestId = event.requestContext.requestId;
  const lambdaRequestId = context.awsRequestId;

  console.log(
    `API Gateway RequestId: ${apiRequestId} - Lambda RequestId: ${lambdaRequestId}`
  );

  if (method === "GET") {
    if (event.queryStringParameters) {
      const email = event.queryStringParameters!.email;
      const orderId = event.queryStringParameters!.orderId;
      if (email) {
        if (orderId) {
          //Get one order from an user
          try {
            const order = await orderRepository.getOrder(email, orderId);
            return {
              statusCode: 200,
              body: JSON.stringify(convertToOrderResponse(order)),
            };
          } catch (error) {
            console.log((<Error>error).message);
            return {
              statusCode: 404,
              body: (<Error>error).message,
            };
          }
        } else {
          //Get all orders from an user
          const orders = await orderRepository.getOrdersByEmail(email);
          return {
            statusCode: 200,
            body: JSON.stringify(orders.map(convertToOrderResponse)),
          };
        }
      }
    } else {
      //Get all orders
      if (authInfoService.isAdminUser(event.requestContext.authorizer)) {
        const orders = await orderRepository.getAllOrders();
        return {
          statusCode: 200,
          body: JSON.stringify(orders.map(convertToOrderResponse)),
        };
      } else {
        return {
          statusCode: 403,
          body: JSON.stringify("Forbidden"),
        };
      }
    }
  } else if (method === "POST") {
    console.log("POST /orders");
    const orderRequest = JSON.parse(event.body!) as OrderRequest;
    const products = await productRepository.getProductsByIds(
      orderRequest.productIds
    );
    if (products.length === orderRequest.productIds.length) {
      const order = buildOrder(orderRequest, products);
      const orderCreatedPromise = orderRepository.createOrder(order);

      const eventResultPromise = sendOrderEvent(
        order,
        OrderEventsType.CREATED,
        lambdaRequestId
      );

      const result = await Promise.all([
        orderCreatedPromise,
        eventResultPromise,
      ]);

      console.log(
        `Order created event sent - OrderId: ${order.sk} - MessageId: ${result[1].MessageId}`
      );

      return {
        statusCode: 201,
        body: JSON.stringify(convertToOrderResponse(order)),
      };
    } else {
      const result = await eventBridgeClient
        .putEvents({
          Entries: [
            {
              Source: "app.order",
              EventBusName: auditBusName,
              DetailType: "order",
              Time: new Date(),
              Detail: JSON.stringify({
                reason: "PRODUCT_NOT_FOUND",
                orderRequest: orderRequest,
              }),
            },
          ],
        })
        .promise();
      console.log(result);
      return {
        statusCode: 404,
        body: JSON.stringify("One or more products not found"),
      };
    }
  } else if (method === "DELETE") {
    console.log("DELETE /orders");
    const email = event.queryStringParameters!.email;
    const orderId = event.queryStringParameters!.orderId;
    try {
      const orderDeleted = await orderRepository.deleteOrder(email!, orderId!);

      const eventResult = await sendOrderEvent(
        orderDeleted,
        OrderEventsType.DELETED,
        lambdaRequestId
      );

      console.log(
        `Order deleted event sent - OrderId: ${orderDeleted.sk} - MessageId: ${eventResult.MessageId}`
      );

      return {
        statusCode: 200,
        body: JSON.stringify(convertToOrderResponse(orderDeleted)),
      };
    } catch (error) {
      console.log((<Error>error).message);
      return {
        statusCode: 404,
        body: (<Error>error).message,
      };
    }
  }
  return {
    statusCode: 400,
    body: JSON.stringify("Bad request"),
  };
}

function sendOrderEvent(
  order: Order,
  eventType: OrderEventsType,
  lambdaRequestId: string
) {
  const productCodes: string[] = [];
  order.products?.forEach((product: OrderProduct) => {
    productCodes.push(product.code);
  });
  const orderEvent: OrderEvent = {
    email: order.pk,
    orderId: order.sk!,
    billing: order.billing,
    shipping: order.shipping,
    productCodes: productCodes,
    requestId: lambdaRequestId,
  };
  const envelope: Envelope = {
    eventType,
    data: JSON.stringify(orderEvent),
  };
  return snsClient
    .publish({
      TopicArn: ordersEventsTopicArn,
      Message: JSON.stringify(envelope),
      MessageAttributes: {
        eventType: {
          DataType: "String",
          StringValue: eventType,
        },
      },
    })
    .promise();
}

function convertToOrderResponse(order: Order): OrderResponse {
  const orderProducts: OrderProductResponse[] = [];
  order.products?.forEach((product: OrderProduct) => {
    orderProducts.push({
      code: product.code,
      price: product.price,
    });
  });
  const orderResponse: OrderResponse = {
    email: order.pk,
    id: order.sk!,
    createdAt: order.createdAt!,
    billing: {
      payment: order.billing.payment as PaymentType,
      totalPrice: order.billing.totalPrice,
    },
    shipping: {
      type: order.shipping.type as ShippingType,
      carrier: order.shipping.carrier as CarrierType,
    },
    products: orderProducts.length ? orderProducts : undefined,
  };
  return orderResponse;
}

function buildOrder(orderRequest: OrderRequest, products: Product[]): Order {
  const orderProducts: OrderProductResponse[] = [];
  let totalPrice = 0;

  products.forEach((product) => {
    totalPrice += product.price;
    orderProducts.push({
      code: product.code,
      price: product.price,
    });
  });
  const order: Order = {
    pk: orderRequest.email,
    sk: uuid(),
    createdAt: Date.now(),
    billing: {
      payment: orderRequest.payment,
      totalPrice,
    },
    shipping: {
      type: orderRequest.shipping.type,
      carrier: orderRequest.shipping.carrier,
    },
    products: orderProducts,
  };
  return order;
}
