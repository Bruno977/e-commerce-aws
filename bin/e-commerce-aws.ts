#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { ECommerceAwsStack } from "../lib/e-commerce-aws-stack";
import { ProductsAppStack } from "../lib/productsApp-stack";
import { EcommerceApiStack } from "../lib/ecommerceApi-stack";
import { ProductsAppLayersStack } from "../lib/productsAppLayers-stack";

const app = new cdk.App();

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION,
};

const tags = {
  project: "ECommerce",
  team: "Bruno",
};

const productsAppLayersStack = new ProductsAppLayersStack(
  app,
  "ProductsAppLayers",
  {
    env,
    tags,
  }
);

const productsAppStack = new ProductsAppStack(app, "ProductsApp", {
  env,
  tags,
});

productsAppStack.addDependency(productsAppLayersStack);

const eCommerceApiStack = new EcommerceApiStack(app, "EcommerceApi", {
  productsFetchHandler: productsAppStack.productsFetchHandler,
  productsAdminHandler: productsAppStack.productsAdminHandler,
  tags,
  env,
});

eCommerceApiStack.addDependency(productsAppStack);
