import { calculateRiskScore } from './riskEngine';
import { FileAnalysis } from './types';
import { githubClient } from '../github/githubClient';
import { FileDiff } from '../github/types';
import { logger } from '../utils/logger';

export async function analyzeCommitRisk(
  files: FileDiff[],
  owner: string,
  repo: string
): Promise<{ files: FileAnalysis[]; shouldProceed: boolean }> {
  logger.info(`Analyzing risk for ${files.length} files`);

  const analyses: FileAnalysis[] = [];

  for (const file of files) {
    try {
      const linesModified = file.additions;
      const testInfo = await githubClient.hasExistingTests(owner, repo, file.filename);
      const dependencies = (file.patch?.match(/import|require|from/g) || []).length;

      const assessment = calculateRiskScore(
        file.filename,
        linesModified,
        testInfo.exists,
        testInfo.count,
        dependencies
      );

      analyses.push({
        filename: file.filename,
        riskLevel: assessment.nivel,
        riskScore: assessment.score,
        razon: assessment.razon,
        lineasModificadas: linesModified,
        shouldGenerateTests: assessment.nivel !== 'bajo',
      });

      logger.debug(`File ${file.filename}: ${assessment.nivel} risk (score: ${assessment.score})`);
    } catch (error) {
      logger.error(`Failed to analyze ${file.filename}:`, error);
    }
  }

  analyses.sort((a, b) => b.riskScore - a.riskScore);
  const shouldProceed = analyses.some((a) => a.shouldGenerateTests);

  logger.info(`Risk analysis complete: shouldProceed: ${shouldProceed}`);

  return { files: analyses, shouldProceed };
}

// Made with Bob
