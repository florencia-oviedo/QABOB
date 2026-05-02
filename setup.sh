#!/bin/bash

# QABOB Setup Script
# This script sets up the entire development environment

set -e

echo "🤖 QABOB - Setup Script"
echo "======================="
echo ""

# Colors for output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Check if Docker is installed
if ! command -v docker &> /dev/null; then
    echo -e "${RED}❌ Docker is not installed. Please install Docker first.${NC}"
    exit 1
fi

if ! command -v docker-compose &> /dev/null; then
    echo -e "${RED}❌ Docker Compose is not installed. Please install Docker Compose first.${NC}"
    exit 1
fi

echo -e "${GREEN}✅ Docker and Docker Compose are installed${NC}"
echo ""

# Check if .env exists
if [ ! -f .env ]; then
    echo -e "${YELLOW}⚠️  .env file not found. Copying from .env.example...${NC}"
    cp .env.example .env
    echo -e "${RED}⚠️  Please edit .env file with your credentials before continuing!${NC}"
    exit 1
fi

echo -e "${GREEN}✅ .env file found${NC}"
echo ""

# Start Docker services
echo "🐳 Starting Docker services (PostgreSQL + Redis)..."
docker-compose up -d postgres redis

# Wait for services to be healthy
echo "⏳ Waiting for services to be ready..."
sleep 5

# Check if services are running
if docker-compose ps | grep -q "postgres.*Up"; then
    echo -e "${GREEN}✅ PostgreSQL is running${NC}"
else
    echo -e "${RED}❌ PostgreSQL failed to start${NC}"
    exit 1
fi

if docker-compose ps | grep -q "redis.*Up"; then
    echo -e "${GREEN}✅ Redis is running${NC}"
else
    echo -e "${RED}❌ Redis failed to start${NC}"
    exit 1
fi

echo ""

# Install dependencies
echo "📦 Installing dependencies..."
npm install

echo ""
echo "📦 Installing server dependencies..."
cd server
npm install

echo ""

# Generate Prisma Client
echo "🔧 Generating Prisma Client..."
npx prisma generate

echo ""

# Run database migrations
echo "🗄️  Running database migrations..."
npx prisma migrate dev --name init

echo ""

# Go back to root
cd ..

echo ""
echo -e "${GREEN}✅ Setup complete!${NC}"
echo ""
echo "📝 Next steps:"
echo "   1. Make sure your .env file has all required credentials"
echo "   2. Run: npm run dev:server (in one terminal)"
echo "   3. Run: npm run dev:dashboard (in another terminal)"
echo ""
echo "🔗 Server will be available at: http://localhost:3000"
echo "🔗 Dashboard will be available at: http://localhost:5173"
echo ""
echo "📊 To view database: cd server && npx prisma studio"
echo "🐳 To stop Docker services: docker-compose down"
echo ""

# Made with Bob
