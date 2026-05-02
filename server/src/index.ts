import express from 'express';
import cors from 'cors';
import { webhookRouter } from './webhooks/githubWebhook';
import { commitQueue } from './queue/queue';
import { processCommit } from './queue/processor';
import { logger } from './utils/logger';
import { env } from './config/env';
import { prisma } from './db/prisma';

const app = express();

// CORS configuration
app.use(
  cors({
    origin: env.DASHBOARD_URL,
    credentials: true,
  })
);

// JSON parser for regular routes (not webhook) with increased limit
app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  });
});

// Webhook routes (uses raw body parser internally)
app.use(webhookRouter);

// Start queue processor
commitQueue.process(async (job) => {
  await processCommit(job.data);
});

logger.info('Queue processor started');

// Error handler
app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    logger.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
);

// Start server
const PORT = parseInt(env.PORT, 10);

app.listen(PORT, () => {
  logger.info(`🚀 QABOB server running on port ${PORT}`);
  logger.info(`📊 Dashboard URL: ${env.DASHBOARD_URL}`);
  logger.info(`🔗 Webhook endpoint: http://localhost:${PORT}/webhook/github`);
  logger.info(`⚙️  Queue processor active`);
  logger.info(`🤖 Powered by IBM watsonx.ai + IBM BOB`);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully...');
  await commitQueue.close();
  await prisma.$disconnect();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully...');
  await commitQueue.close();
  await prisma.$disconnect();
  process.exit(0);
});

// Made with Bob
