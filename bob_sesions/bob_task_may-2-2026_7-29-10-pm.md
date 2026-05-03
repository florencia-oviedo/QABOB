**User:**

<task>
# PROJECT: CommitGuard — AI-Powered Automatic Test Generation on Every Commit

## CONCEPTO
CommitGuard es un agente que se activa automáticamente en cada commit
de un repositorio GitHub. Analiza el código modificado usando watsonx.ai
(modelo Granite de IBM), genera tests relevantes y abre una Pull Request
con los tests listos, sin que el developer tenga que hacer nada.

## STACK TECNOLÓGICO
- Backend: Node.js + TypeScript + Express
- AI: watsonx.ai REST API con modelo ibm/granite-3-3-8b-instruct
- GitHub: Webhooks + REST API via Octokit
- Testing generado: Jest (JS/TS) / Pytest (Python)
- Dashboard: React + TypeScript + Tailwind + Recharts
- Queue: Bull + Redis (o array en memoria para MVP)
- Base de datos: PostgreSQL + Prisma
- Deploy: Railway (backend + Redis + DB) + Vercel (dashboard)

---

## ESTRUCTURA DEL PROYECTO
commitguard/
├── server/                 → Backend Node.js
│   ├── src/
│   │   ├── webhooks/       → Recepción y validación de GitHub webhooks
│   │   ├── github/         → Integración con GitHub API (Octokit)
│   │   ├── watsonx/        → Integración con watsonx.ai API
│   │   ├── risk/           → Algoritmo de Risk Score
│   │   ├── queue/          → Queue asíncrona de procesamiento
│   │   ├── api/            → Endpoints REST para el dashboard
│   │   └── db/             → Prisma client y modelos
│   └── prisma/
│       └── schema.prisma
└── dashboard/              → React App
└── src/
├── pages/
├── components/
└── hooks/
---

## VARIABLES DE ENTORNO

```env
# GitHub
GITHUB_WEBHOOK_SECRET=
GITHUB_TOKEN=

# watsonx.ai
WATSONX_API_KEY=
WATSONX_PROJECT_ID=
WATSONX_URL=https://us-south.ml.cloud.ibm.com

# Base de datos
DATABASE_URL=

# Redis (opcional para MVP, usar array en memoria)
REDIS_URL=
```

---

## MODELOS DE BASE DE DATOS (Prisma)

```prisma
model Repository {
  id              String           @id @default(cuid())
  githubRepoId    String           @unique
  nombre          String
  owner           String
  lenguaje        String           // "javascript" | "typescript" | "python"
  activo          Boolean          @default(true)
  commits         CommitAnalysis[]
  createdAt       DateTime         @default(now())
}

model CommitAnalysis {
  id                   String          @id @default(cuid())
  repositoryId         String
  repository           Repository      @relation(fields: [repositoryId])
  commitSha            String
  commitMessage        String
  autor                String
  archivos_modificados Json
  tests_generados      Int             @default(0)
  cobertura_estimada   Float           @default(0)
  pr_url               String?
  pr_numero            Int?
  estado               String          @default("procesando")
  tiempoMs             Int?
  fileScores           FileRiskScore[]
  createdAt            DateTime        @default(now())
}

model FileRiskScore {
  id               String         @id @default(cuid())
  commitAnalysisId String
  commitAnalysis   CommitAnalysis @relation(fields: [commitAnalysisId])
  nombre_archivo   String
  riesgo           String         // "critico" | "alto" | "medio" | "bajo"
  dependencias     Int            @default(0)
  tests_previos    Int            @default(0)
  tests_generados  Int            @default(0)
  razon_riesgo     String
}
```

---

## MÓDULO 1: WEBHOOK RECEIVER
### src/webhooks/githubWebhook.ts

Crear endpoint POST /webhook/github que:

1. Valide la firma HMAC SHA-256 del header x-hub-signature-256
   usando el GITHUB_WEBHOOK_SECRET

2. Acepte solo eventos de tipo "push" (ignorar el resto)

3. Ignore commits que vengan de CommitGuard para evitar loop:
   if (commit.message.startsWith("🤖 CommitGuard:")) return

4. Ignore commits al branch main/master directamente
   (solo analizar feature branches)

5. Responda HTTP 200 inmediatamente antes de procesar
   (para no superar el timeout de 10 segundos de GitHub)

6. Encolar el trabajo de forma asíncrona para procesarlo
   después de responder el 200

Estructura del job a encolar:
```typescript
interface CommitJob {
  repoOwner: string
  repoName: string
  repoId: string
  commitSha: string
  commitMessage: string
  autor: string
  branch: string
  archivosModificados: string[]
}
```

---

## MÓDULO 2: GITHUB CLIENT
### src/github/githubClient.ts

Usando @octokit/rest crear funciones:

### getDiff(owner, repo, sha)
- GET /repos/{owner}/{repo}/commits/{sha}
- Retornar array de archivos con su patch (diff)
- Filtrar solo extensiones: .js .ts .jsx .tsx .py
- Ignorar archivos: test, spec, .min.js, vendor, node_modules
- Si el archivo tiene más de 200 líneas, tomar solo las 
  primeras 150 para no saturar el contexto de watsonx.ai

### getFileContent(owner, repo, path, sha)
- GET /repos/{owner}/{repo}/contents/{path}?ref={sha}
- Retornar el contenido completo del archivo antes del commit
- Útil para detectar si ya tenía tests

### hasExistingTests(owner, repo, filename)
- Buscar si existe archivo de test correspondiente:
  payments.ts → __tests__/payments.test.ts
- Retornar boolean + cantidad de tests si existe

### createBranch(owner, repo, branchName, fromSha)
- POST /repos/{owner}/{repo}/git/refs
- Crear branch: commitguard/{sha_short}

### commitFiles(owner, repo, branch, files, message)
- Crear o actualizar múltiples archivos en un solo commit
- Mensaje: "🤖 CommitGuard: tests generados para {sha_short}"

### openPullRequest(owner, repo, branch, sha, reporte)
- POST /repos/{owner}/{repo}/pulls
- Título: "🤖 CommitGuard — Tests para {sha_short}"
- Body: usar template de reporte (ver Módulo 5)
- Labels: ["commitguard", "automated-tests"]

### addCommitComment(owner, repo, sha, mensaje)
- POST /repos/{owner}/{repo}/commits/{sha}/comments
- Comentario corto con resumen del análisis

---

## MÓDULO 3: WATSONX CLIENT
### src/watsonx/watsonxClient.ts

### getAccessToken()
- POST https://iam.cloud.ibm.com/identity/token
- Body: grant_type=urn:ibm:params:oauth:grant-type:apikey
         &apikey={WATSONX_API_KEY}
- Cachear el token por 55 minutos (expira en 60)

### generateTests(codigo, diff, lenguaje, nombreArchivo)
- POST {WATSONX_URL}/ml/v1/text/generation?version=2023-05-29
- Headers: Authorization: Bearer {token}
- Body:
```json
{
  "model_id": "ibm/granite-3-3-8b-instruct",
  "project_id": "{WATSONX_PROJECT_ID}",
  "input": "{prompt}",
  "parameters": {
    "max_new_tokens": 2000,
    "temperature": 0.1,
    "repetition_penalty": 1.1
  }
}
```

### Prompt para generación de tests:
os un experto en testing de software.
Analizá el siguiente código y el diff aplicado.
Generá tests unitarios completos y funcionales.
ARCHIVO: {nombreArchivo}
LENGUAJE: {lenguaje}
FRAMEWORK: {jest si js/ts | pytest si python}
CÓDIGO ACTUAL:
{codigo}
CAMBIOS APLICADOS (diff):
{diff}
INSTRUCCIONES:

Generá casos happy path, edge cases y casos de error
Incluí todos los imports necesarios
Usá mocks para dependencias externas
Los tests deben poder ejecutarse sin modificaciones
Respondé ÚNICAMENTE con el código de tests
Sin explicaciones, sin markdown, sin bloques de código
El archivo debe empezar directamente con los imports


### Manejo de errores:
- Si watsonx falla, reintentar hasta 3 veces con backoff
- Si falla las 3 veces, marcar el CommitAnalysis como "error"
  y notificar via comentario en el commit

---

## MÓDULO 4: RISK SCORE ENGINE
### src/risk/riskEngine.ts

Función calculateRiskScore(filename, patch, hasTests, dependencias):

### Nivel CRITICO si:
- filename contiene: payment, auth, security, password, token,
  billing, credit, encrypt, secret, admin, permission
- tiene 0 tests previos Y más de 30 líneas modificadas
- es importado por más de 5 archivos del repo

### Nivel ALTO si:
- más de 80 líneas modificadas en el diff
- es un archivo de servicios o controllers core
- tiene menos de 3 tests existentes

### Nivel MEDIO si:
- entre 20 y 80 líneas modificadas
- tiene algunos tests existentes
- es un archivo de lógica de negocio secundaria

### Nivel BAJO si:
- menos de 20 líneas modificadas
- tiene buena cobertura existente
- es archivo de UI, estilos, constantes o tipos

Función getRazonRiesgo(filename, nivel):
Retornar string explicativo en español:
- CRITICO: "Módulo crítico de seguridad/pagos con baja cobertura"
- ALTO: "Alto volumen de cambios en lógica de negocio"
- MEDIO: "Cambios moderados con cobertura parcial"
- BAJO: "Cambios menores con buena cobertura existente"

---

## MÓDULO 5: PROCESADOR PRINCIPAL
### src/queue/processor.ts

Función processCommit(job: CommitJob):
Crear registro CommitAnalysis en DB con estado "procesando"
Para cada archivo modificado:
a. getDiff → obtener el patch
b. getFileContent → obtener código completo
c. hasExistingTests → detectar cobertura previa
d. calculateRiskScore → obtener nivel de riesgo
e. Guardar FileRiskScore en DB
Ordenar archivos por riesgo: critico → alto → medio → bajo
Para cada archivo (máximo 5 por commit para el MVP):
a. generateTests con watsonx.ai
b. Validar que el output no esté vacío
c. Guardar el contenido del archivo de test generado
Crear branch en GitHub: commitguard/{sha_short}
Commitear todos los archivos de test al nuevo branch
Abrir Pull Request con el reporte completo
Comentar en el commit original con el resumen
Actualizar CommitAnalysis en DB:

estado: "completado"
tests_generados: total de tests
cobertura_estimada: calcular basado en archivos cubiertos
pr_url y pr_numero
tiempoMs: tiempo total de procesamiento




---

## MÓDULO 6: TEMPLATE DEL REPORTE (PR Body)

```markdown
## 🤖 CommitGuard — Reporte Automático

**Commit:** `{sha_short}` — {commitMessage}
**Autor:** {autor}
**Procesado en:** {tiempo}ms

---

### 📊 Resumen

| Métrica | Valor |
|---|---|
| Archivos analizados | {n} |
| Tests generados | {n} |
| Cobertura estimada | {n}% |
| Tiempo ahorrado* | ~{n} minutos |

*Estimado a razón de 15 minutos por test escrito manualmente

---

### 🎯 Análisis de Riesgo

{por cada archivo ordenado por riesgo}
**{emoji} {filename}** — Riesgo {NIVEL}
> {razon_riesgo}
> Tests generados: {n}

---

### ✅ Cómo usar estos tests

1. Revisá los tests generados en esta PR
2. Ejecutá: `npm test` o `pytest`
3. Ajustá los mocks si tu entorno difiere
4. Aprobá la PR para mergear los tests

---

*Generado automáticamente por CommitGuard usando IBM watsonx.ai (Granite)*
*[Ver dashboard](https://tu-dashboard.vercel.app)*
```

---

## MÓDULO 7: API REST PARA EL DASHBOARD
### src/api/
GET  /api/stats
→ total commits, total tests, cobertura promedio,
tiempo ahorrado total, distribución de riesgo
GET  /api/commits?page=1&limit=10
→ listado paginado de CommitAnalysis con FileRiskScores
GET  /api/commits/:sha
→ detalle completo de un commit con todos sus archivos
POST /api/repos
→ registrar nuevo repositorio
Body: { githubUrl, lenguaje }
GET  /api/repos
→ listar repositorios conectados

---

## MÓDULO 8: DASHBOARD REACT

### Página / — Overview
Cuatro métricas grandes animadas con count-up:
- 🔬 Total commits analizados
- ✅ Tests generados
- 📈 Cobertura promedio
- ⏱️ Horas ahorradas (tests * 15min / 60)

Gráfico de línea (Recharts):
- Tests generados por día — últimos 14 días

Gráfico de dona (Recharts):
- Distribución de riesgo: crítico/alto/medio/bajo

### Tabla de commits recientes
Columnas:
- Commit (sha_short + mensaje truncado)
- Autor
- Hace cuánto (tiempo relativo)
- Tests generados
- Cobertura estimada
- Riesgo mayor (badge con color)
- PR (link externo a GitHub)
- Estado (badge: procesando/completado/error)

Click en fila → navega a detalle

### Página /commit/:sha — Detalle
- Header con info del commit
- Timeline de procesamiento (recibido → analizado → PR abierta)
- Cards por archivo con risk score y tests generados
- Botón "Ver PR en GitHub" → link externo
- Botón "Ver diff en GitHub" → link externo

### Página /setup — Conectar Repo
Formulario simple:
- Input: URL del repositorio GitHub
- Select: Lenguaje principal
- Botón: Conectar

Después de conectar mostrar:
- URL del webhook a configurar en GitHub
- Instrucciones paso a paso con screenshots
- Botón: "Verificar conexión"

---

## REPOSITORIO DE DEMO PARA LA HACKATHON

Crear repo público: github.com/tu-usuario/commitguard-demo

Incluir archivos JS/TS sin tests:
- src/payments.js (funciones de pago — riesgo CRITICO)
- src/userService.js (CRUD de usuarios — riesgo ALTO)
- src/emailService.js (envío de emails — riesgo MEDIO)
- src/formatters.js (funciones de formato — riesgo BAJO)

Durante el demo en vivo:
1. Mostrar el dashboard con historial previo
2. Hacer un commit pequeño en payments.js
3. Mostrar el webhook recibido en tiempo real
4. En 30-45 segundos mostrar la PR abierta en GitHub
5. Mostrar el reporte de riesgo en el dashboard

---

## TAREAS EN ORDEN — EJECUTAR CON BOB

1.  Inicializar monorepo Node.js + React con TypeScript
2.  Configurar ESLint, Prettier y tsconfig
3.  Crear schema de Prisma y migración inicial
4.  Implementar webhook receiver con validación HMAC
5.  Implementar queue asíncrona simple
6.  Implementar watsonxClient con getAccessToken y generateTests
7.  Implementar githubClient con todas las funciones
8.  Implementar riskEngine con algoritmo de scoring
9.  Implementar processor.ts con el flujo completo
10. Implementar template del reporte en markdown
11. Implementar todos los endpoints de la API REST
12. Crear componentes React: MetricCard, CommitTable, RiskBadge
13. Implementar página Overview con gráficos Recharts
14. Implementar página de detalle de commit
15. Implementar página de setup con instrucciones
16. Conectar dashboard con API via axios + React Query
17. Escribir tests del propio CommitGuard (meta 🎯)
18. Configurar deploy Railway + Vercel
19. Crear repo de demo con código sin tests
20. Generar README completo documentando el uso de IBM BOB

---

## NOTAS CRÍTICAS
- El webhook DEBE responder 200 antes de procesar (async)
- Nunca loguear tokens o secrets
- Procesar máximo 5 archivos por commit en el MVP
- Si watsonx tarda más de 30 segundos por archivo, hacer timeout
  y continuar con el siguiente
- El README debe tener sección específica:
  "Cómo IBM BOB y watsonx.ai construyeron CommitGuard"
  documentando cada módulo generado con BOB

El agente debe llamar QABOB , ANALIZA PRIMERO , LA IDEA ES QUE NO LO HAGA EN TODOS LOS COMMITS
</task>
<environment_details>
# VSCode Visible Files


# VSCode Open Tabs


# Current Time
Current time in ISO 8601 UTC format: 2026-05-01T15:27:23.266Z
User time zone: America/Buenos_Aires, UTC-3:00

# Current Cost
$0.00

# Review Exclusions
The following file patterns are excluded from code reviews:
- .vscode/**

# Current Mode
<slug>plan</slug>
<name>📝 Plan</name>


# Current Workspace Directory (c:/Users/User/Documents/Hackathon-Bob) Files
No files found.
You have not created a todo list yet. Create one with `update_todo_list` if your task is complicated or involves multiple steps.
</environment_details>

---

**Assistant:**

# Summary of Conversation - QABOB Project

## 1. Previous Conversation

The user requested to build "QABOB" (Quality Assurance BOB), an AI-powered automatic test generation system for GitHub commits using IBM watsonx.ai. The project evolved from an initial concept called "CommitGuard" to focus on intelligent, selective test generation rather than generating tests for every commit. Throughout the extensive development process, we successfully implemented a complete MVP backend system with webhook handling, two-phase risk assessment, AI test generation using watsonx.ai Granite 8B Code, automatic test execution with Jest, and PR creation with detailed reporting.

## 2. Current Work

**Latest Actions**: 
1. User requested to stop the server to prepare for git initialization
2. Successfully stopped all Node.js processes (3 processes terminated)
3. Initialized git repository with `git init`
4. User requested to update PLAN.md to remove dashboard references since no dashboard was implemented
5. Updated PLAN.md file to remove all frontend/dashboard sections and update project structure

**Changes Made to PLAN.md**:
- Removed entire dashboard/frontend section from project structure
- Updated technology stack to remove React, Vite, Tailwind, Recharts references
- Removed deployment section for Vercel (frontend hosting)
- Updated implementation phases section to show completed status
- Removed dashboard features section, replaced with GitHub Integration features
- Updated quick start guide to remove dashboard server startup
- Updated architecture diagram to show test execution instead of dashboard update

## 3. Key Technical Concepts

- **Two-Phase Risk Assessment**: Algorithmic scoring (Phase 1, zero cost) + AI generation (Phase 2, only for medium+ risk files)
- **IBM watsonx.ai Granite 8B Code Instruct**: Specialized code model for test generation
- **Intelligent Selection System**: Only generates tests for files with risk score ≥40 (MEDIUM+)
- **Post-Processing Pipeline**: Fixes paths, adds missing imports, corrects mock declarations
- **Jest Execution with Custom Config**: Bypasses repository-specific configurations
- **Bug Detection**: Identifies TypeScript errors, test failures, missing imports
- **Path Resolution**: Automatic adjustment of relative paths based on test directory structure
- **GitHub Integration**: Webhooks, branch creation (`qabob/{sha}`), PR automation
- **In-Memory Queue**: Simple array-based queue implementation (no Redis/Bull)

## 4. Relevant Files and Code

### Documentation Files Updated

- **`PLAN.md`** (Lines 63-142, 146-171, 173-180, 323-332, 391-399, 56-59)
  - Removed dashboard/frontend sections completely
  - Updated project structure to show only backend components
  - Changed from `commitguard/` to `qabob/` naming
  - Added `samples/` directory structure
  - Removed React, Vite, Tailwind, Recharts from tech stack
  - Updated deployment section to remove Vercel
  - Changed "Implementation Phases" to "Implementation Status" with checkmarks
  - Removed "Dashboard Features", added "GitHub Integration Features"
  - Updated quick start to remove dashboard server
  - Updated architecture diagram endpoint

### Core System Files (Previously Implemented)

- **`server/src/watsonx/watsonxClient.ts`** - Test generation with post-processing
- **`server/src/watsonx/prompts.ts`** - Comprehensive prompts for Senior QE quality
- **`server/src/queue/processor.ts`** - Two-phase commit analysis
- **`server/src/testing/testRunner.ts`** - Automatic Jest execution
- **`server/src/risk/riskEngine.ts`** - Risk scoring algorithm
- **`server/src/github/githubClient.ts`** - Complete GitHub API integration
- **`server/src/webhooks/githubWebhook.ts`** - Webhook receiver with HMAC validation

## 5. Problem Solving

### Recent Issues Resolved
All major test generation issues were previously fixed:
1. ✅ Incorrect relative paths (`./ → ../`)
2. ✅ Duplicate declarations
3. ✅ Self-mocking prevention
4. ✅ Invalid JavaScript syntax
5. ✅ Empty test files
6. ✅ watsonx.ai timeout handling

### Current Task
Preparing repository for GitHub upload by:
1. ✅ Stopping the development server
2. ✅ Initializing git repository
3. ✅ Updating PLAN.md to remove dashboard references
4. ⏳ Next: Add files to git and create initial commit

## 6. Pending Tasks and Next Steps

### Immediate Next Steps

**Task: Prepare Repository for GitHub Upload**

The user wants to upload the project to GitHub. Current progress:
1. ✅ Server stopped (3 Node.js processes terminated)
2. ✅ Git repository initialized
3. ✅ PLAN.md updated to remove dashboard references
4. ⏳ **Next**: Add all files to git staging with `git add .`
5. ⏳ **Next**: Create initial commit
6. ⏳ **Next**: Add remote repository
7. ⏳ **Next**: Push to GitHub

**Quote from most recent work**:
> User: "primero actualiza el plan ya que no hay dashboard"

The PLAN.md file has been successfully updated to reflect the actual implementation (backend-only, no dashboard/frontend).

### System Status
- All core features are implemented and working
- Documentation is complete and accurate
- System has successfully processed 44 PRs during development
- Ready for git commit and GitHub upload

---

**Assistant:**

Now I'll add all files to git and create the initial commit.

<execute_command>
<command>git add .</command>
</execute_command>

---

**User:**

[execute_command for 'git add .'] Result:
Command executed in terminal  within working directory 'c:/Users/User/Documents/Hackathon-Bob'. Exit code: 0
Output:
warning: in the working copy of 'package-lock.json', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'package.json', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'server/prisma/migrations/migration_lock.toml', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'setup.sh', LF will be replaced by CRLF the next time Git touches it

<environment_details>
# VSCode Visible Files
..\..\AppData\Local\Programs\IBM Bob\extension-output-IBM.bob-code-#1-IBM Bob,PLAN.md

# VSCode Open Tabs
.gitignore,server/src/utils/templates.ts,HACKATHON_SHOWCASE.md,server/Dockerfile,setup.sh,setup.bat,QUICKSTART.md,PLAN.md,server/src/watsonx/prompts.ts,server/src/watsonx/watsonxClient.ts,server/src/queue/processor.ts,server/src/testing/testRunner.ts,server/src/risk/riskEngine.ts,.env.example,samples/input/OrderProcessor.js,samples/output/OrderProcessor.test.js,samples/README.md,server/src/webhooks/githubWebhook.ts,server/src/index.ts,server/src/github/githubClient.ts

# Current Time
Current time in ISO 8601 UTC format: 2026-05-02T22:21:58.986Z
User time zone: America/Buenos_Aires, UTC-3:00

# Current Cost
$84.76

# Review Exclusions
The following file patterns are excluded from code reviews:
- .vscode/**

# Current Mode
<slug>code</slug>
<name>💻 Code</name>
====

REMINDERS

Below is your current list of reminders for this task. Keep them updated as you progress.

| # | Content | Status |
|---|---------|--------|
| 1 | Project initialization and setup | Completed |
| 2 | Configure development environment and tooling | Completed |
| 3 | Set up database schema and Prisma | Completed |
| 4 | Implement webhook receiver with HMAC validation | Completed |
| 5 | Create GitHub client with API integrations | Completed |
| 6 | Implement watsonx.ai client for test generation | Completed |
| 7 | Build risk assessment engine | Completed |
| 8 | Create two-phase commit analysis system | Completed |
| 9 | Implement async job processor | Completed |
| 10 | Build PR template and reporting system | Completed |
| 11 | Add automatic test execution feature | Completed |
| 12 | Create /samples showcase with Input/Output examples | Completed |
| 13 | Refine system prompt for Senior QE quality | Completed |
| 14 | Write technical README with Risk Assessment explanation | Completed |
| 15 | Design professional PR comment template | Completed |
| 16 | Create comprehensive SHOWCASE document for judges | Completed |


IMPORTANT: When task status changes, remember to call the `update_todo_list` tool to update your progress.

</environment_details>

---

**Assistant:**

Perfect! Now I'll create the initial commit.

<execute_command>
<command>git commit -m "🚀 Initial commit: QABOB - AI-Powered Selective Test Generation

- Two-phase intelligent risk assessment system
- watsonx.ai Granite 8B Code integration
- Automatic test generation and execution
- GitHub webhook integration with PR automation
- Complete documentation and samples
- Built with IBM BOB + watsonx.ai"</command>
</execute_command>

