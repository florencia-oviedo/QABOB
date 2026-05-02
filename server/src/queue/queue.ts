import Bull from 'bull';
import { CommitJob } from './types';
import { logger } from '../utils/logger';

// Use in-memory queue for MVP (no Redis required)
const queueOptions = {
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential' as const,
      delay: 2000,
    },
    removeOnComplete: 100,
    removeOnFail: false,
  },
};

logger.info('Using in-memory queue (Redis not required for MVP)');

export const commitQueue = new Bull<CommitJob>('commit-analysis', queueOptions);

// Queue event handlers
commitQueue.on('completed', (job, _result) => {
  logger.info(`Job ${job.id} completed successfully`, { commitSha: job.data.commitSha });
});

commitQueue.on('failed', (job, err) => {
  logger.error(`Job ${job?.id} failed`, { error: err.message, commitSha: job?.data.commitSha });
});

commitQueue.on('stalled', (job) => {
  logger.warn(`Job ${job.id} stalled`, { commitSha: job.data.commitSha });
});

export async function enqueueCommitJob(job: CommitJob): Promise<void> {
  await commitQueue.add(job, {
    jobId: job.commitSha, // Prevent duplicate processing
  });
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  await commitQueue.close();
});

// Made with Bob
