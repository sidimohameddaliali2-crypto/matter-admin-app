#!/bin/bash

echo "🚀 Starting Matter Delivery Deployment..."

echo "📦 Building client..."
cd client
npm run build
cd ..

echo "🐳 Building Docker images..."
docker-compose build

echo "🛑 Stopping existing containers..."
docker-compose down

echo "✅ Starting new containers..."
docker-compose up -d

echo "🎉 Deployment completed successfully!"
echo "📊 Application running on: http://localhost:5000"
echo "🗄️  MongoDB running on: localhost:27017"