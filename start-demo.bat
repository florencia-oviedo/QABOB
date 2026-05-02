@echo off
echo.
echo ========================================
echo   🤖 QABOB - Iniciar Demo con ngrok
echo ========================================
echo.

echo Paso 1: Verificando servicios Docker...
docker-compose ps | findstr "Up" >nul
if %errorlevel% neq 0 (
    echo ❌ Docker no está corriendo. Iniciando servicios...
    docker-compose up -d postgres redis
    timeout /t 10 /nobreak >nul
) else (
    echo ✅ Docker está corriendo
)

echo.
echo Paso 2: Verificando servidor QABOB...
curl -s http://localhost:3000 >nul 2>&1
if %errorlevel% neq 0 (
    echo ⚠️  Servidor no está corriendo
    echo.
    echo Por favor, abre una terminal y ejecuta:
    echo    cd server
    echo    npm run dev
    echo.
    echo Luego presiona cualquier tecla para continuar...
    pause >nul
) else (
    echo ✅ Servidor está corriendo en http://localhost:3000
)

echo.
echo Paso 3: Iniciando ngrok...
echo.
echo ⚠️  IMPORTANTE: Copia la URL que aparecerá (ej: https://abc123.ngrok-free.app)
echo.
timeout /t 3 /nobreak >nul

start cmd /k "ngrok http 3000"

echo.
echo ========================================
echo   📝 Próximos Pasos
echo ========================================
echo.
echo 1. Copia la URL de ngrok (ej: https://abc123.ngrok-free.app)
echo.
echo 2. Ve a tu repositorio en GitHub:
echo    Settings → Webhooks → Add webhook
echo.
echo 3. Configura:
echo    - Payload URL: https://TU-URL.ngrok-free.app/webhook/github
echo    - Content type: application/json
echo    - Secret: watsonx.qabob.2026.261293
echo    - Events: Just the push event
echo.
echo 4. Haz un commit y push para ver QABOB en acción!
echo.
echo 5. Para ver el tráfico en tiempo real:
echo    Abre http://localhost:4040 en tu navegador
echo.
echo ========================================
echo.
pause

@REM Made with Bob
