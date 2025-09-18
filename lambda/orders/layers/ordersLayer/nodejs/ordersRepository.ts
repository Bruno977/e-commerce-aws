import { DocumentClient } from "aws-sdk/clients/dynamodb";

export interface OrderProduct {
  code: string;
  price: number;
}

export interface Order {
  pk: string;
  sk: string;
  createdAt: number;
  shipping: {
    type: "URGENT" | "ECONOMIC";
    carrier: "CORREIOS" | "FEDEX";
  };
  billing: {
    payment: "CREDIT_CARD" | "DEBIT_CARD" | "CASH";
    totalPrice: number;
  };
  products?: OrderProduct[];
}

export class OrdersRepository {
  private ddbClient: DocumentClient;
  private ordersDdb: string;

  constructor(ddbClient: DocumentClient, ordersDdb: string) {
    this.ddbClient = ddbClient;
    this.ordersDdb = ordersDdb;
  }
  async createOrder(order: Order): Promise<Order> {
    await this.ddbClient
      .put({
        TableName: this.ordersDdb,
        Item: order,
      })
      .promise();
    return order;
  }
  async getAllOrders(): Promise<Order[]> {
    const result = await this.ddbClient
      .scan({
        TableName: this.ordersDdb,
        ProjectionExpression: "pk, sk, createdAt, shipping, billing",
      })
      .promise();
    return result.Items as Order[];
  }
  async getOrdersByEmail(email: string): Promise<Order[]> {
    const result = await this.ddbClient
      .query({
        TableName: this.ordersDdb,
        KeyConditionExpression: "pk = :email",
        ExpressionAttributeValues: {
          ":email": email,
        },
        ProjectionExpression: "pk, sk, createdAt, shipping, billing",
      })
      .promise();
    return result.Items as Order[];
  }
  async getOrder(email: string, orderId: string): Promise<Order> {
    const result = await this.ddbClient
      .get({
        TableName: this.ordersDdb,
        Key: {
          pk: email,
          sk: orderId,
        },
      })
      .promise();

    if (!result.Item) {
      throw new Error("Order not found");
    }

    return result.Item as Order;
  }
  async deleteOrder(email: string, orderId: string): Promise<Order> {
    const result = await this.ddbClient
      .delete({
        TableName: this.ordersDdb,
        Key: {
          pk: email,
          sk: orderId,
        },
        ReturnValues: "ALL_OLD",
      })
      .promise();

    if (!result.Attributes) {
      throw new Error("Order not found");
    }

    return result.Attributes as Order;
  }
}
