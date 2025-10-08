# E-Commerce AWS Serverless

Uma aplicação completa de e-commerce construída com arquitetura serverless utilizando AWS Lambda, TypeScript e AWS CDK.

## 📋 Sobre o Projeto

Este projeto é uma aplicação de e-commerce desenvolvida durante um curso de AWS Serverless, implementando diversos conceitos e serviços da AWS para criar uma solução robusta, escalável e monitorada.

## 🏗️ Arquitetura

A aplicação utiliza uma arquitetura serverless completamente distribuída, organizando os recursos em diferentes stacks:

- **API Gateway**
- **Lambda Functions**
- **DynamoDB**
- **SNS/SQS**
- **S3**
- **EventBridge**
- **Cognito**
- **CloudWatch**
- **X-Ray**

## 🚀 Tecnologias Utilizadas

- **TypeScript/Node.js**
- **AWS CDK**
- **AWS Lambda**
- **AWS API Gateway**
- **Amazon DynamoDB**
- **Amazon SNS**
- **Amazon SQS**
- **Amazon S3**
- **AWS EventBridge**
- **Amazon Cognito**
- **AWS X-Ray**
- **AWS CloudWatch**

## 📁 Estrutura do Projeto

```
├── bin/                          
├── lib/                           
│   ├── ecommerceApi-stack.ts     
│   ├── productsApp-stack.ts     
│   ├── ordersApp-stack.ts        
│   ├── invoiceWSApi-stack.ts     
│   ├── eventsDdb-stack.ts        
│   ├── auditEventBus-stack.ts   
│   └── ...
├── lambda/                        
│   ├── products/                 
│   ├── orders/                   
│   ├── invoices/                
│   ├── audit/                    
│   └── auth/    
│   └── ...                                     
```

## 🎯 Funcionalidades Implementadas

### 📦 Gestão de Produtos
- CRUD completo de produtos
- Eventos assíncronos para criação/atualização/remoção
- Layers compartilhadas para repositórios
- Monitoramento com X-Ray

### 🛒 Gestão de Pedidos
- Criação e consulta de pedidos
- Validação de produtos
- Publicação de eventos no SNS
- Integração com EventBridge para auditoria

### 📄 Processamento de Faturas
- Upload de arquivos via S3
- WebSocket API para comunicação em tempo real
- Processamento assíncrono com SQS
- Dead Letter Queue para tratamento de erros

### 🔐 Autenticação e Autorização
- Cognito User Pools para diferentes tipos de usuários
- Autorizadores customizados
- Controle de acesso baseado em roles

### 📊 Monitoramento e Auditoria
- Sistema completo de auditoria com EventBridge
- Logs estruturados no CloudWatch
- Rastreamento distribuído com X-Ray
- Alarmes e métricas personalizadas

## 🔧 Configuração e Deploy

### Pré-requisitos
- Node.js 18+
- AWS CLI configurado
- AWS CDK v2.x instalado

### Instalação
```bash
# Clone o repositório
git clone <repository-url>
cd e-commerce-aws

# Instale as dependências
npm install

# Configure as variáveis de ambiente
cp .env.example .env
# Edite o arquivo .env com suas configurações
```

### Deploy
```bash
# Build do projeto
npm run build

# Bootstrap do CDK (primeira vez)
cdk bootstrap

# Deploy de todos os stacks
cdk deploy --all

# Ou deploy individual
cdk deploy ProductsAppLayers
cdk deploy ProductsApp
cdk deploy EcommerceApi
```

## 📚 Conceitos Aprendidos

### AWS Serverless
- ✅ Funções Lambda com TypeScript e Node.js
- ✅ API Gateway REST e WebSocket
- ✅ DynamoDB com chaves compostas
- ✅ SNS/SQS para mensageria
- ✅ S3 para armazenamento de arquivos

### Infrastructure as Code
- ✅ AWS CDK com TypeScript
- ✅ CloudFormation e organização em stacks
- ✅ Modelagem e provisionamento de recursos

### Monitoramento e Observabilidade
- ✅ AWS X-Ray para rastreamento distribuído
- ✅ CloudWatch Logs e CloudWatch Insights
- ✅ CloudWatch Alarms para alertas
- ✅ Controle de custos com tags

### Comunicação Assíncrona
- ✅ Invocação síncrona e assíncrona de Lambda
- ✅ Publicação e consumo de mensagens SNS
- ✅ Filas SQS com filtros de mensagens
- ✅ Dead Letter Queue (DLQ)
- ✅ WebSockets bidirecionais

### Banco de Dados
- ✅ DynamoDB com modo provisionado e on-demand
- ✅ Auto scaling de tabelas
- ✅ Índices secundários globais
- ✅ DynamoDB Streams
- ✅ Pesquisas com chaves compostas

### Segurança e Autenticação
- ✅ Amazon Cognito User Pools
- ✅ Autorizadores personalizados
- ✅ Políticas IAM granulares
- ✅ Controle de acesso a itens específicos

### Integração e Eventos
- ✅ EventBridge para auditoria
- ✅ Regras de redirecionamento de eventos
- ✅ SES para envio de e-mails
- ✅ S3 Events para processamento de arquivos

### Layers e Reutilização
- ✅ Lambda Layers para código compartilhado
- ✅ Repositórios e utilitários reutilizáveis
- ✅ Separação de responsabilidades

## 📄 Licença

Este projeto foi desenvolvido para fins educacionais durante um curso de AWS Serverless.

---
