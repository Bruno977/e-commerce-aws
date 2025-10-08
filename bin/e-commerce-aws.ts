#!/usr/bin/env node
import "dotenv/config";
import * as cdk from "aws-cdk-lib";
import { ECommerceAwsStack } from "../lib/e-commerce-aws-stack";
import { ProductsAppStack } from "../lib/productsApp-stack";
import { EcommerceApiStack } from "../lib/ecommerceApi-stack";
import { ProductsAppLayersStack } from "../lib/productsAppLayers-stack";
import { EventsDdbStack } from "../lib/eventsDdb-stack";
import { OrdersAppLayersStack } from "../lib/ordersAppLayers-stack";
import { OrdersAppStack } from "../lib/ordersApp-stack";
import { InvoiceWSApiStack } from "../lib/invoiceWSApi-stack";
import { InvoicesAppLayersStack } from "../lib/invoicesAppLayers-stack";
import { AuditEventBusStack } from "../lib/auditEventBus-stack";
import { AuthLayersStack } from "../lib/authLayers-stack";

const app = new cdk.App();

const team = process.env.TEAM ?? "";

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION,
};

const tags = {
  project: "ECommerce",
  team: team,
};

const auditEventBus = new AuditEventBusStack(app, "AuditEvent", {
  tags: {
    cost: "Audit",
    team,
  },
  env,
});

const authLayersStack = new AuthLayersStack(app, "AuthLayers", {
  env,
  tags,
});

const productsAppLayersStack = new ProductsAppLayersStack(
  app,
  "ProductsAppLayers",
  {
    env,
    tags,
  }
);

const eventsDdbStack = new EventsDdbStack(app, "EventsDdb", {
  env,
  tags,
});

const productsAppStack = new ProductsAppStack(app, "ProductsApp", {
  eventDdb: eventsDdbStack.table,
  env,
  tags,
});

productsAppStack.addDependency(productsAppLayersStack);
productsAppStack.addDependency(authLayersStack);
productsAppStack.addDependency(eventsDdbStack);

const ordersAppLayersStack = new OrdersAppLayersStack(app, "OrdersAppLayers", {
  env,
  tags,
});

const ordersAppStack = new OrdersAppStack(app, "OrdersApp", {
  productsDdb: productsAppStack.productsDdb,
  env,
  tags,
  eventsDdb: eventsDdbStack.table,
  auditBus: auditEventBus.bus,
});

ordersAppStack.addDependency(productsAppStack);
ordersAppStack.addDependency(ordersAppLayersStack);
ordersAppStack.addDependency(eventsDdbStack);
ordersAppStack.addDependency(auditEventBus);

const eCommerceApiStack = new EcommerceApiStack(app, "EcommerceApi", {
  productsFetchHandler: productsAppStack.productsFetchHandler,
  productsAdminHandler: productsAppStack.productsAdminHandler,
  ordersHandler: ordersAppStack.ordersHandler,
  orderEventsFetchHandler: ordersAppStack.orderEventsFetchHandler,
  tags,
  env,
});

eCommerceApiStack.addDependency(productsAppStack);
eCommerceApiStack.addDependency(ordersAppStack);

const invoicesAppLayerStack = new InvoicesAppLayersStack(
  app,
  "InvoicesAppLayer",
  {
    tags: {
      cost: "InvoiceApp",
      team,
    },
    env,
  }
);

const invoiceWSApiStack = new InvoiceWSApiStack(app, "InvoiceApi", {
  eventsDdb: eventsDdbStack.table,
  auditBus: auditEventBus.bus,
  tags: {
    cost: "InvoiceApp",
    team,
  },
  env,
});

invoiceWSApiStack.addDependency(invoicesAppLayerStack);
invoiceWSApiStack.addDependency(eventsDdbStack);
invoiceWSApiStack.addDependency(auditEventBus);
