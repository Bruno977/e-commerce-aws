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
}
