# 🚀 QABOB - Quick Start Guide

Esta guía te ayudará a levantar QABOB en tu máquina local para la demo del hackathon.

---

## 📋 Prerequisitos

Antes de comenzar, asegúrate de tener instalado:

- ✅ **Node.js 20+** - [Descargar](https://nodejs.org/)
- ✅ **Docker Desktop** - [Descargar](https://www.docker.com/products/docker-desktop/)
- ✅ **Git** - [Descargar](https://git-scm.com/)

### Verificar instalación:

```bash
node --version    # Debe ser v20 o superior
docker --version  # Debe mostrar la versión de Docker
git --version     # Debe mostrar la versión de Git
```

---

## 🎯 Opción 1: Setup Automático (Recomendado)

### Windows:

```bash
# 1. Ejecutar el script de setup
setup.bat

# 2. Esperar a que termine (instalará todo automáticamente)

# 3. En una terminal, iniciar el servidor:
npm run dev:server

# 4. En OTRA terminal, iniciar el dashboard (opcional):
npm run dev:dashboard
```

### Linux/Mac:

```bash
# 1. Dar permisos de ejecución
chmod +x setup.sh

# 2. Ejecutar el script
./setup.sh

# 3. En una terminal, iniciar el servidor:
npm run dev:server

# 4. En OTRA terminal, iniciar el dashboard (opcional):
npm run dev:dashboard
```

---

## 🔧 Opción 2: Setup Manual

Si el script automático falla, sigue estos pasos:

### 1. Iniciar servicios Docker

```bash
# Iniciar PostgreSQL y Redis
docker-compose up -d postgres redis

# Verificar que estén corriendo
docker-compose ps
```

Deberías ver algo como:
```
NAME                IMAGE               STATUS
qabob-postgres      postgres:16-alpine  Up
qabob-redis         redis:7-alpine      Up
```

### 2. Instalar dependencias

```bash
# En la raíz del proyecto
npm install

# En el directorio del servidor
cd server
npm install
```

### 3. Configurar la base de datos

```bash
# Dentro de /server
npx prisma generate
npx prisma migrate dev --name init
```

### 4. Iniciar el servidor

```bash
# Desde /server
npm run dev
```

Deberías ver:
```
🤖 QABOB Server starting...
✅ Database connected
✅ Redis connected
🚀 Server running on http://localhost:3000
```

---

## 🧪 Verificar que todo funciona

### 1. Verificar el servidor

Abre tu navegador en: http://localhost:3000

Deberías ver:
```json
{
  "status": "ok",
  "message": "QABOB Server is running"
}
```

### 2. Verificar PostgreSQL

```bash
# En otra terminal
cd server
npx prisma studio
```

Esto abrirá una interfaz web en http://localhost:5555 donde puedes ver las tablas de la base de datos.

### 3. Verificar Redis

```bash
docker exec -it qabob-redis redis-cli ping
```

Debería responder: `PONG`

---

## 🎬 Hacer una Demo

### Opción A: Usar el webhook localmente con ngrok

1. **Instalar ngrok**: https://ngrok.com/download

2. **Exponer el servidor local:**
   ```bash
   ngrok http 3000
   ```

3. **Copiar la URL pública** (ej: `https://abc123.ngrok.io`)

4. **Configurar webhook en GitHub:**
   - Ve a tu repositorio → Settings → Webhooks → Add webhook
   - Payload URL: `https://abc123.ngrok.io/webhook/github`
   - Content type: `application/json`
   - Secret: El valor de `GITHUB_WEBHOOK_SECRET` en tu `.env`
   - Events: Solo `push`

5. **Hacer un commit** y ver cómo QABOB procesa automáticamente

### Opción B: Simular un webhook manualmente

```bash
# Crear un archivo test-webhook.json con un payload de ejemplo
curl -X POST http://localhost:3000/webhook/github \
  -H "Content-Type: application/json" \
  -H "X-Hub-Signature-256: sha256=..." \
  -d @test-webhook.json
```

### Opción C: Usar los samples para la demo

Los archivos en `/samples/` ya muestran el resultado de QABOB:

- **Input**: `samples/input/OrderProcessor.js` (código sin tests)
- **Output**: `samples/output/OrderProcessor.test.js` (47 tests generados)
- **Análisis**: `samples/README.md` (métricas de calidad)

---

## 📊 Ver logs en tiempo real

```bash
# Logs del servidor
cd server
npm run dev

# Logs de Docker
docker-compose logs -f postgres
docker-compose logs -f redis
```

---

## 🛑 Detener todo

```bash
# Detener el servidor: Ctrl+C en la terminal

# Detener Docker
docker-compose down

# Detener y eliminar volúmenes (limpieza completa)
docker-compose down -v
```

---

## 🐛 Troubleshooting

### Error: "Port 5432 already in use"

Ya tienes PostgreSQL corriendo localmente. Opciones:

1. Detener tu PostgreSQL local
2. Cambiar el puerto en `docker-compose.yml`:
   ```yaml
   ports:
     - "5433:5432"  # Usar puerto 5433 en lugar de 5432
   ```
   Y actualizar `.env`:
   ```
   DATABASE_URL=postgresql://postgres:postgres@localhost:5433/commitguard
   ```

### Error: "Port 6379 already in use"

Ya tienes Redis corriendo localmente. Opciones:

1. Detener tu Redis local
2. Cambiar el puerto en `docker-compose.yml`:
   ```yaml
   ports:
     - "6380:6379"  # Usar puerto 6380
   ```
   Y actualizar `.env`:
   ```
   REDIS_URL=redis://localhost:6380
   ```

### Error: "Cannot connect to database"

```bash
# Verificar que PostgreSQL esté corriendo
docker-compose ps

# Ver logs de PostgreSQL
docker-compose logs postgres

# Reiniciar PostgreSQL
docker-compose restart postgres
```

### Error: "Prisma Client not generated"

```bash
cd server
npx prisma generate
```

### Error: "Module not found"

```bash
# Reinstalar dependencias
rm -rf node_modules
npm install

cd server
rm -rf node_modules
npm install
```

---

## 📝 Variables de Entorno Importantes

Asegúrate de que tu `.env` tenga estos valores configurados:

```env
# GitHub (necesario para webhooks y PRs)
GITHUB_WEBHOOK_SECRET=tu_secret_aqui
GITHUB_TOKEN=ghp_tu_token_aqui

# watsonx.ai (necesario para generar tests)
WATSONX_API_KEY=tu_api_key_aqui
WATSONX_PROJECT_ID=tu_project_id_aqui
WATSONX_URL=https://us-south.ml.cloud.ibm.com

# Database (debe coincidir con docker-compose.yml)
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/commitguard

# Redis (debe coincidir con docker-compose.yml)
REDIS_URL=redis://localhost:6379

# Server
PORT=3000
NODE_ENV=development
```

---

## 🎯 Comandos Útiles

```bash
# Ver estado de Docker
docker-compose ps

# Ver logs de todos los servicios
docker-compose logs -f

# Reiniciar un servicio específico
docker-compose restart postgres

# Acceder a la base de datos
docker exec -it qabob-postgres psql -U postgres -d commitguard

# Acceder a Redis CLI
docker exec -it qabob-redis redis-cli

# Ver base de datos con interfaz gráfica
cd server && npx prisma studio

# Limpiar todo y empezar de cero
docker-compose down -v
rm -rf server/node_modules node_modules
npm install
cd server && npm install
npx prisma generate
npx prisma migrate dev
```

---

## 🆘 Ayuda Adicional

Si tienes problemas:

1. Revisa los logs: `docker-compose logs -f`
2. Verifica que Docker Desktop esté corriendo
3. Asegúrate de que los puertos 3000, 5432 y 6379 estén libres
4. Revisa que tu `.env` tenga todas las variables configuradas

---

## ✅ Checklist Pre-Demo

Antes de hacer la demo, verifica:

- [ ] Docker Desktop está corriendo
- [ ] `docker-compose ps` muestra postgres y redis como "Up"
- [ ] `http://localhost:3000` responde con status "ok"
- [ ] Tu `.env` tiene todas las credenciales configuradas
- [ ] Puedes ver la base de datos con `npx prisma studio`
- [ ] Los logs del servidor no muestran errores

---

¡Listo! Ahora estás preparado para hacer la demo de QABOB 🚀