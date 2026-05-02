# 🌐 Configurar ngrok para Demo en Vivo

Esta guía te ayudará a exponer tu servidor local de QABOB a internet para recibir webhooks de GitHub.

---

## 📥 Paso 1: Instalar ngrok

### Opción A: Descargar desde el sitio oficial

1. Ve a: https://ngrok.com/download
2. Descarga la versión para Windows
3. Descomprime el archivo `ngrok.exe`
4. Mueve `ngrok.exe` a una carpeta en tu PATH (ej: `C:\Windows\System32`)

### Opción B: Instalar con Chocolatey (si lo tienes)

```bash
choco install ngrok
```

### Opción C: Instalar con npm

```bash
npm install -g ngrok
```

---

## 🔑 Paso 2: Crear cuenta en ngrok (Opcional pero recomendado)

1. Ve a: https://dashboard.ngrok.com/signup
2. Crea una cuenta gratuita
3. Copia tu authtoken desde: https://dashboard.ngrok.com/get-started/your-authtoken
4. Ejecuta:
   ```bash
   ngrok config add-authtoken TU_TOKEN_AQUI
   ```

**Nota**: Sin cuenta, ngrok funciona pero con URLs que cambian cada 2 horas.

---

## 🚀 Paso 3: Iniciar ngrok

Abre una **NUEVA terminal** (deja el servidor corriendo en la otra) y ejecuta:

```bash
ngrok http 3000
```

Deberías ver algo como:

```
ngrok

Session Status                online
Account                       tu_email@example.com
Version                       3.x.x
Region                        United States (us)
Latency                       45ms
Web Interface                 http://127.0.0.1:4040
Forwarding                    https://abc123.ngrok-free.app -> http://localhost:3000

Connections                   ttl     opn     rt1     rt5     p50     p90
                              0       0       0.00    0.00    0.00    0.00
```

**¡IMPORTANTE!** Copia la URL de "Forwarding" (ej: `https://abc123.ngrok-free.app`)

---

## 🔗 Paso 4: Configurar Webhook en GitHub

1. Ve a tu repositorio de prueba en GitHub
2. Click en **Settings** → **Webhooks** → **Add webhook**

3. Configura:
   - **Payload URL**: `https://abc123.ngrok-free.app/webhook/github`
     (Reemplaza con tu URL de ngrok + `/webhook/github`)
   
   - **Content type**: `application/json`
   
   - **Secret**: `watsonx.qabob.2026.261293`
     (El valor de `GITHUB_WEBHOOK_SECRET` en tu `.env`)
   
   - **Which events**: Selecciona "Just the push event"
   
   - **Active**: ✅ Marcado

4. Click en **Add webhook**

---

## ✅ Paso 5: Verificar la Configuración

GitHub enviará un "ping" automáticamente. Deberías ver:

### En la terminal de ngrok:
```
POST /webhook/github          200 OK
```

### En la terminal del servidor QABOB:
```
[INFO] Webhook received: ping event
```

### En GitHub:
- Ve a Settings → Webhooks → Click en tu webhook
- Deberías ver un ✅ verde en "Recent Deliveries"

---

## 🎬 Paso 6: Hacer la Demo

### 1. Preparar un commit de prueba

Crea o modifica un archivo en tu repositorio:

```bash
# Ejemplo: Modificar un archivo de pagos (riesgo CRÍTICO)
echo "// Test payment function" >> src/payments.js
git add src/payments.js
git commit -m "Add payment processing logic"
git push origin main
```

### 2. Ver el proceso en tiempo real

**Terminal del servidor QABOB** mostrará:
```
[INFO] Webhook received from repository: user/repo
[INFO] Commit: abc123 - "Add payment processing logic"
[INFO] Phase 1: Analyzing risk...
[INFO] File: src/payments.js - Risk: CRITICAL
[INFO] Phase 2: Generating tests...
[INFO] Calling watsonx.ai...
[INFO] Tests generated: 23 tests
[INFO] Creating branch: commitguard/abc123
[INFO] Opening Pull Request...
[INFO] PR created: #42
[INFO] Process completed in 28.5s
```

**Terminal de ngrok** mostrará:
```
POST /webhook/github          200 OK
```

### 3. Ver el resultado en GitHub

1. Ve a tu repositorio
2. Verás una nueva Pull Request: "🤖 QABOB — Tests para abc123"
3. Abre la PR y verás:
   - Tests generados automáticamente
   - Análisis de riesgo detallado
   - Reporte de calidad

---

## 🐛 Troubleshooting

### Error: "ngrok not found"

**Solución**: Agrega ngrok al PATH o usa la ruta completa:
```bash
C:\ruta\a\ngrok.exe http 3000
```

### Error: "Failed to complete tunnel connection"

**Solución**: 
1. Verifica tu conexión a internet
2. Intenta con otra región:
   ```bash
   ngrok http 3000 --region=sa  # South America
   ngrok http 3000 --region=eu  # Europe
   ```

### Error: "Webhook delivery failed" en GitHub

**Solución**:
1. Verifica que el servidor QABOB esté corriendo
2. Verifica que ngrok esté corriendo
3. Verifica que la URL del webhook sea correcta
4. Verifica que el secret coincida con tu `.env`

### Error: "Invalid signature" en los logs

**Solución**: El secret en GitHub no coincide con tu `.env`
- Secret correcto: `watsonx.qabob.2026.261293`

### ngrok muestra "ERR_NGROK_108"

**Solución**: Tu sesión expiró. Necesitas autenticarte:
```bash
ngrok config add-authtoken TU_TOKEN
```

---

## 📊 Ver Tráfico en Tiempo Real

ngrok incluye una interfaz web para ver todas las peticiones:

1. Abre en tu navegador: http://localhost:4040
2. Verás todas las peticiones HTTP en tiempo real
3. Puedes inspeccionar headers, body, respuestas, etc.

Esto es útil para debuggear si algo no funciona.

---

## 🎯 Tips para la Demo

1. **Prepara el commit antes**: Ten el código listo para hacer `git push`
2. **Mantén las terminales visibles**: Muestra los logs en tiempo real
3. **Abre GitHub en otra pestaña**: Para mostrar la PR inmediatamente
4. **Usa la interfaz de ngrok**: http://localhost:4040 para mostrar el tráfico

---

## 🛑 Detener ngrok

En la terminal de ngrok, presiona `Ctrl+C`

---

## 📝 Comandos Rápidos

```bash
# Iniciar ngrok
ngrok http 3000

# Iniciar con región específica
ngrok http 3000 --region=sa

# Ver configuración
ngrok config check

# Ver versión
ngrok version

# Ver ayuda
ngrok help
```

---

## ✅ Checklist Pre-Demo

- [ ] ngrok instalado y funcionando
- [ ] Servidor QABOB corriendo en http://localhost:3000
- [ ] ngrok corriendo y mostrando URL pública
- [ ] Webhook configurado en GitHub con la URL de ngrok
- [ ] Webhook verificado (ping exitoso)
- [ ] Commit de prueba preparado
- [ ] Terminales visibles para mostrar logs
- [ ] GitHub abierto en el navegador

---

¡Listo para la demo en vivo! 🚀