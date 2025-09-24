import { DocumentClient } from "aws-sdk/clients/dynamodb";

export interface OrderEventsDdb {
  pk: string;
  sk: string;
  ttl: number;
  email: string;
  createdAt: number;
  requestId: string;
  eventType: string;
  info: {
    orderId: string;
    productCode: string[];
    messageId: string;
  };
}

export class OrdersEventsRepository {
  private ddbClient: DocumentClient;
  private eventsDdb: string;

  constructor(ddbClient: DocumentClient, eventsDdb: string) {
    this.ddbClient = ddbClient;
    this.eventsDdb = eventsDdb;
  }
  createOrderEvent(OrderEvent: OrderEventsDdb) {
    return this.ddbClient
      .put({
        TableName: this.eventsDdb,
        Item: OrderEvent,
      })
      .promise();
  }
  async getOrderEventsByEmail(email: string) {
    const data = await this.ddbClient
      .query({
        TableName: this.eventsDdb,
        IndexName: "emailIndex",
        KeyConditionExpression: "email = :email AND begins_with(sk, :prefix)",
        ExpressionAttributeValues: {
          ":email": email,
          ":prefix": "ORDER_",
        },
      })
      .promise();

    return data.Items as OrderEventsDdb[];
  }
  async getOrderEventsByEmailAndEventType(email: string, eventType: string) {
    const data = await this.ddbClient
      .query({
        TableName: this.eventsDdb,
        IndexName: "emailIndex",
        KeyConditionExpression: "email = :email AND begins_with(sk, :prefix)",
        ExpressionAttributeValues: {
          ":email": email,
          ":prefix": eventType,
        },
      })
      .promise();

    return data.Items as OrderEventsDdb[];
  }
}
