import { CommitJob } from './types';
import { prisma } from '../db/prisma';
import { githubClient } from '../github/githubClient';
import { analyzeCommitRisk } from '../risk/analyzer';
import { generateTests } from '../watsonx/watsonxClient';
import { executeTests } from '../testing/testRunner';
import { buildPRBody } from '../utils/templates';
import { logger } from '../utils/logger';

export async function processCommit(jobData: CommitJob): Promise<void> {
  const startTime = Date.now();
  const {
    repoOwner,
    repoName,
    repoId,
    commitSha,
    commitMessage,
    autor,
    branch,
    archivosModificados,
  } = jobData;

  logger.info(`Processing commit ${commitSha.substring(0, 7)} from ${repoOwner}/${repoName}`);

  try {
    // Ensure repository exists in DB (upsert)
    const repository = await prisma.repository.upsert({
      where: { githubRepoId: repoId },
      update: {},
      create: {
        githubRepoId: repoId,
        nombre: repoName,
        owner: repoOwner,
        lenguaje: 'javascript', // Default, can be detected later
        activo: true,
      },
    });

    // Create initial DB record
    const commitAnalysis = await prisma.commitAnalysis.create({
      data: {
        repositoryId: repository.id,
        commitSha,
        commitMessage,
        autor,
        branch,
        archivos_modificados: archivosModificados,
        estado: 'procesando',
      },
    });

    // ===== PHASE 1: RISK ASSESSMENT =====
    logger.info('Phase 1: Analyzing risk...');

    const diffData = await githubClient.getDiff(repoOwner, repoName, commitSha);
    const { files: fileAnalyses, shouldProceed } = await analyzeCommitRisk(
      diffData,
      repoOwner,
      repoName
    );

    // Save risk scores to DB
    for (const analysis of fileAnalyses) {
      await prisma.fileRiskScore.create({
        data: {
          commitAnalysisId: commitAnalysis.id,
          nombre_archivo: analysis.filename,
          riesgo: analysis.riskLevel,
          lineas_modificadas: analysis.lineasModificadas,
          razon_riesgo: analysis.razon,
        },
      });
    }

    // If all files are low risk, skip test generation
    if (!shouldProceed) {
      logger.info('All files are low risk, skipping test generation');

      await prisma.commitAnalysis.update({
        where: { id: commitAnalysis.id },
        data: {
          estado: 'skipped',
          razon_skip: 'Todos los archivos son de bajo riesgo',
          riesgo_maximo: 'bajo',
          tiempoMs: Date.now() - startTime,
        },
      });

      await githubClient.addCommitComment(
        repoOwner,
        repoName,
        commitSha,
        '🤖 **QABOB**: Analysis complete. All files are low risk, no automatic tests generated.'
      );

      return;
    }

    // ===== PHASE 2: TEST GENERATION =====
    logger.info('Phase 2: Generating tests for medium/high/critical files...');

    const testsToGenerate = fileAnalyses.filter((f) => f.shouldGenerateTests).slice(0, 5);

    const generatedTests: Array<{ filename: string; content: string }> = [];

    // Detect existing test directory structure
    const testDirStructure = await detectTestDirectory(repoOwner, repoName, commitSha);
    logger.info(`Detected test directory: ${testDirStructure || 'none, will create __tests__'}`);

    for (const fileAnalysis of testsToGenerate) {
      try {
        logger.info(`Generating tests for ${fileAnalysis.filename}...`);

        const fileContent = await githubClient.getFileContent(
          repoOwner,
          repoName,
          fileAnalysis.filename,
          commitSha
        );

        const fileDiff = diffData.find((d) => d.filename === fileAnalysis.filename);
        if (!fileDiff) continue;

        const ext = fileAnalysis.filename.split('.').pop();
        const language = ext === 'py' ? 'python' : 'typescript';

        const testCode = await generateTests(
          fileContent,
          fileDiff.patch || '',
          language,
          fileAnalysis.filename,
          testDirStructure || '__tests__'
        );

        const testFilename = getTestFilename(fileAnalysis.filename, language, testDirStructure);

        generatedTests.push({
          filename: testFilename,
          content: testCode,
        });

        await prisma.fileRiskScore.updateMany({
          where: {
            commitAnalysisId: commitAnalysis.id,
            nombre_archivo: fileAnalysis.filename,
          },
          data: {
            tests_generados: 1,
          },
        });
      } catch (error) {
        logger.error(`Failed to generate tests for ${fileAnalysis.filename}:`, error);
      }
    }

    if (generatedTests.length === 0) {
      throw new Error('No tests were generated successfully');
    }

    // ===== CREATE BRANCH AND PR =====
    logger.info('Creating branch and PR...');

    const branchName = `qabob/${commitSha.substring(0, 7)}`;
    await githubClient.createBranch(repoOwner, repoName, branchName, commitSha);

    await githubClient.commitFiles(
      repoOwner,
      repoName,
      branchName,
      generatedTests,
      `🤖 QABOB: generated tests for ${commitSha.substring(0, 7)}`
    );

    const prBody = buildPRBody({
      commitSha,
      commitMessage,
      autor,
      tiempoMs: Date.now() - startTime,
      fileAnalyses,
      testsGenerados: generatedTests.length,
    });

    const pr = await githubClient.openPullRequest(
      repoOwner,
      repoName,
      branchName,
      branch,
      `🤖 QABOB — Tests for ${commitSha.substring(0, 7)}`,
      prBody
    );

    // ===== PHASE 3: TEST EXECUTION =====
    logger.info('Phase 3: Executing generated tests...');

    const testResults = await executeTests(
      repoOwner,
      repoName,
      branchName,
      generatedTests.map((t) => t.filename)
    );

    // Update PR with test results
    await githubClient.updatePRWithTestResults(repoOwner, repoName, pr.number, testResults);

    // Update DB with final results
    await prisma.commitAnalysis.update({
      where: { id: commitAnalysis.id },
      data: {
        estado: 'completado',
        tests_generados: generatedTests.length,
        tests_ejecutados: testResults.total,
        tests_pasados: testResults.passed,
        tests_fallados: testResults.failed,
        tiempo_ejecucion_ms: testResults.duration,
        cobertura_estimada: (generatedTests.length / archivosModificados.length) * 100,
        cobertura_real: testResults.coverage,
        pr_url: pr.html_url,
        pr_numero: pr.number,
        riesgo_maximo: fileAnalyses[0].riskLevel,
        tiempoMs: Date.now() - startTime,
      },
    });

    // Add commit comment
    const statusEmoji = testResults.success ? '✅' : '⚠️';
    await githubClient.addCommitComment(
      repoOwner,
      repoName,
      commitSha,
      `🤖 **QABOB**: Generated ${generatedTests.length} tests. ${statusEmoji} ${testResults.passed}/${testResults.total} tests passed. [View PR](${pr.html_url})`
    );

    logger.info(`Commit ${commitSha.substring(0, 7)} processed successfully`);
  } catch (error) {
    logger.error(`Error processing commit ${commitSha}:`, error);

    await prisma.commitAnalysis.updateMany({
      where: { commitSha },
      data: {
        estado: 'error',
        tiempoMs: Date.now() - startTime,
      },
    });

    throw error;
  }
}

/**
 * Detect existing test directory structure in the repository
 */
async function detectTestDirectory(
  owner: string,
  repo: string,
  sha: string
): Promise<string | null> {
  try {
    // Common test directory patterns to check
    const testDirs = ['tests', 'test', '__tests__', 'spec'];
    
    for (const dir of testDirs) {
      try {
        await githubClient.getFileContent(owner, repo, dir, sha);
        logger.debug(`Found existing test directory: ${dir}`);
        return dir;
      } catch (error) {
        // Directory doesn't exist, continue checking
        continue;
      }
    }
    
    return null;
  } catch (error) {
    logger.warn('Error detecting test directory:', error);
    return null;
  }
}

/**
 * Generate test filename based on source file and detected test structure
 */
function getTestFilename(
  sourceFile: string,
  language: string,
  existingTestDir?: string | null
): string {
  const parts = sourceFile.split('/');
  const filename = parts.pop()!;
  const name = filename.replace(/\.(js|ts|jsx|tsx|py)$/, '');

  if (language === 'python') {
    // Python: use existing test dir or create test_ prefix
    if (existingTestDir) {
      return `${existingTestDir}/test_${name}.py`;
    }
    return `test_${name}.py`;
  }

  // JavaScript/TypeScript
  const testFilename = `${name}.test.ts`;
  
  // If there's an existing test directory at root level, use it
  if (existingTestDir) {
    return `${existingTestDir}/${testFilename}`;
  }
  
  // Otherwise, create __tests__ in the same directory as the source file
  const dir = parts.join('/');
  return dir ? `${dir}/__tests__/${testFilename}` : `__tests__/${testFilename}`;
}

// Made with Bob
