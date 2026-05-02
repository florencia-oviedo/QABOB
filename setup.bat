@echo off
REM QABOB Setup Script for Windows
REM This script sets up the entire development environment

echo.
echo 🤖 QABOB - Setup Script (Windows)
echo ==================================
echo.

REM Check if Docker is installed
docker --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Docker is not installed. Please install Docker Desktop first.
    exit /b 1
)

docker-compose --version >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Docker Compose is not installed. Please install Docker Desktop first.
    exit /b 1
)

echo ✅ Docker and Docker Compose are installed
echo.

REM Check if .env exists
if not exist .env (
    echo ⚠️  .env file not found. Copying from .env.example...
    copy .env.example .env
    echo ⚠️  Please edit .env file with your credentials before continuing!
    pause
    exit /b 1
)

echo ✅ .env file found
echo.

REM Start Docker services
echo 🐳 Starting Docker services (PostgreSQL + Redis)...
docker-compose up -d postgres redis

REM Wait for services to be ready
echo ⏳ Waiting for services to be ready...
timeout /t 10 /nobreak >nul

REM Check if services are running
docker-compose ps | findstr "postgres" | findstr "Up" >nul
if %errorlevel% equ 0 (
    echo ✅ PostgreSQL is running
) else (
    echo ❌ PostgreSQL failed to start
    exit /b 1
)

docker-compose ps | findstr "redis" | findstr "Up" >nul
if %errorlevel% equ 0 (
    echo ✅ Redis is running
) else (
    echo ❌ Redis failed to start
    exit /b 1
)

echo.

REM Install dependencies
echo 📦 Installing dependencies...
call npm install

echo.
echo 📦 Installing server dependencies...
cd server
call npm install

echo.

REM Generate Prisma Client
echo 🔧 Generating Prisma Client...
call npx prisma generate

echo.

REM Run database migrations
echo 🗄️  Running database migrations...
call npx prisma migrate dev --name init

echo.

REM Go back to root
cd ..

echo.
echo ✅ Setup complete!
echo.
echo 📝 Next steps:
echo    1. Make sure your .env file has all required credentials
echo    2. Run: npm run dev:server (in one terminal)
echo    3. Run: npm run dev:dashboard (in another terminal)
echo.
echo 🔗 Server will be available at: http://localhost:3000
echo 🔗 Dashboard will be available at: http://localhost:5173
echo.
echo 📊 To view database: cd server ^&^& npx prisma studio
echo 🐳 To stop Docker services: docker-compose down
echo.
pause

@REM Made with Bob
