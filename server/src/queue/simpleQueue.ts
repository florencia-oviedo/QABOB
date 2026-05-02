import { CommitJob } from './types';
import { logger } from '../utils/logger';
import { processCommit } from './processor';

// Simple in-memory queue without Redis dependency
class SimpleQueue {
  private queue: CommitJob[] = [];
  private processing = false;

  async add(job: CommitJob): Promise<void> {
    logger.info(`Enqueuing job for commit ${job.commitSha.substring(0, 7)}`);
    this.queue.push(job);
    
    // Start processing if not already processing
    if (!this.processing) {
      this.processNext();
    }
  }

  private async processNext(): Promise<void> {
    if (this.queue.length === 0) {
      this.processing = false;
      return;
    }

    this.processing = true;
    const job = this.queue.shift();

    if (!job) {
      this.processing = false;
      return;
    }

    try {
      logger.info(`Processing job for commit ${job.commitSha.substring(0, 7)}`);
      await processCommit(job);
      logger.info(`Job completed for commit ${job.commitSha.substring(0, 7)}`);
    } catch (error) {
      logger.error(`Job failed for commit ${job.commitSha.substring(0, 7)}`, error);
    }

    // Process next job
    setImmediate(() => this.processNext());
  }

  async close(): Promise<void> {
    logger.info('Closing queue...');
    this.queue = [];
    this.processing = false;
  }
}

export const simpleQueue = new SimpleQueue();

export async function enqueueCommitJob(job: CommitJob): Promise<void> {
  await simpleQueue.add(job);
}

// Made with Bob