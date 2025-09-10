export enum OrderEventsType {
  CREATED = "ORDER_CREATED",
  DELETED = "ORDER_DELETED",
}

export interface Envelope {
  eventType: OrderEventsType;
  data: string;
}

export interface OrderEvent {
  orderId: string;
  email: string;
  shipping: {
    type: string;
    carrier: string;
  };
  billing: {
    payment: string;
    totalPrice: number;
  };
  productCodes: string[];
  requestId: string;
}
