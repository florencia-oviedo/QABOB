import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import { logger } from '../utils/logger';
import { TestResult } from './types';
import { env } from '../config/env';

const execAsync = promisify(exec);

export async function executeTests(
  owner: string,
  repo: string,
  branch: string,
  testFiles: string[]
): Promise<TestResult> {
  // Check if test execution is enabled
  if (!env.ENABLE_TEST_EXECUTION) {
    logger.info('Test execution is disabled via ENABLE_TEST_EXECUTION env variable');
    return {
      total: 0,
      passed: 0,
      failed: 0,
      duration: 0,
      output: 'Test execution disabled - tests generated successfully',
      success: true,
    };
  }

  const tempDir = path.join('/tmp', `commitguard-${Date.now()}`);
  
  try {
    logger.info(`Executing tests for ${owner}/${repo}@${branch}`);
    
    // 1. Clone repository
    await execAsync(
      `git clone --depth 1 --branch ${branch} https://github.com/${owner}/${repo}.git ${tempDir}`,
      { timeout: 60000 }
    );
    
    // 2. Detect language from test file extensions
    const isJavaScript = testFiles.some(f => /\.(js|jsx|ts|tsx)$/.test(f));
    const isPython = testFiles.some(f => /\.py$/.test(f));
    
    // 3. Detect project type
    const hasPackageJson = await fileExists(path.join(tempDir, 'package.json'));
    const hasRequirements = await fileExists(path.join(tempDir, 'requirements.txt'));
    
    // 4. Install dependencies
    if (isJavaScript && hasPackageJson) {
      logger.info('Installing npm dependencies...');
      try {
        await execAsync('npm install --legacy-peer-deps', {
          cwd: tempDir,
          timeout: 120000,
        });
      } catch (error) {
        logger.warn('npm install had warnings, continuing...');
      }
    } else if (isPython && hasRequirements) {
      logger.info('Installing pip dependencies...');
      await execAsync('pip install -r requirements.txt', {
        cwd: tempDir,
        timeout: 120000,
      });
    }
    
    // 5. Run tests based on detected language
    const startTime = Date.now();
    const result = isJavaScript
      ? await runJestTests(tempDir, testFiles)
      : await runPytestTests(tempDir, testFiles);
    
    const duration = Date.now() - startTime;
    
    logger.info(`Tests completed: ${result.passed}/${result.total} passed in ${duration}ms`);
    
    return {
      ...result,
      duration,
      success: result.failed === 0,
    };
    
  } catch (error) {
    logger.error('Test execution failed:', error);
    return {
      total: 0,
      passed: 0,
      failed: 0,
      duration: 0,
      output: `Test execution failed: ${error}`,
      success: false,
    };
  } finally {
    // Cleanup
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
      logger.debug(`Cleaned up temp directory: ${tempDir}`);
    } catch (error) {
      logger.warn('Failed to cleanup temp directory:', error);
    }
  }
}

async function runJestTests(cwd: string, testFiles: string[]): Promise<Omit<TestResult, 'duration' | 'success'>> {
  try {
    // Check if jest is available
    const packageJson = JSON.parse(
      await fs.readFile(path.join(cwd, 'package.json'), 'utf-8')
    );
    
    // Check if Jest is installed
    const hasJest = packageJson.devDependencies?.jest || packageJson.dependencies?.jest;
    
    if (!hasJest) {
      logger.info('Jest not found, installing...');
      try {
        await execAsync('npm install --save-dev jest @types/jest ts-jest --legacy-peer-deps', {
          cwd,
          timeout: 120000,
        });
      } catch (error) {
        logger.warn('Failed to install Jest, trying to continue...');
      }
    }
    
    // Check if Jest config already exists (in package.json or as file)
    const hasJestInPackageJson = !!packageJson.jest;
    const jestConfigPath = path.join(cwd, 'jest.config.js');
    const hasJestConfigFile = await fileExists(jestConfigPath);
    
    // Create a flexible Jest config that overrides any restrictive patterns
    const qabobConfigPath = path.join(cwd, 'jest.config.qabob.js');
    logger.info('Creating flexible QABOB Jest configuration...');
    const qabobConfig = `module.exports = {
  testEnvironment: 'node',
  testMatch: [
    '**/tests/**/*.test.ts',
    '**/tests/**/*.test.js',
    '**/__tests__/**/*.test.ts',
    '**/__tests__/**/*.test.js',
    '**/*.test.ts',
    '**/*.test.js'
  ],
  moduleFileExtensions: ['js', 'jsx', 'ts', 'tsx', 'json'],
  transform: {
    '^.+\\\\.tsx?$': ['ts-jest', {
      tsconfig: {
        // Override any problematic tsconfig settings
        ignoreDeprecations: undefined,
        skipLibCheck: true,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        strict: false
      },
      isolatedModules: true,
      diagnostics: false
    }],
  },
  collectCoverage: false,
  passWithNoTests: false,
  globals: {
    'ts-jest': {
      isolatedModules: true,
      diagnostics: false
    }
  }
};`;
    await fs.writeFile(qabobConfigPath, qabobConfig);
    
    // Build test command with custom config
    const testFilePaths = testFiles.map(f => f.replace(/\\/g, '/')).join(' ');
    
    // Use custom config to ensure our tests are found
    const testCommand = `npx jest --config jest.config.qabob.js ${testFilePaths} --json --no-coverage`;
    
    logger.info(`Running: ${testCommand}`);
    
    let output = '';
    try {
      const { stdout, stderr } = await execAsync(testCommand, {
        cwd,
        timeout: 60000,
      });
      output = stdout + stderr;
    } catch (error: any) {
      // Jest exits with code 1 if tests fail
      output = (error.stdout || '') + (error.stderr || '');
    }
    
    logger.debug(`Jest output length: ${output.length} characters`);
    
    return parseJestOutput(output);
    
  } catch (error) {
    logger.error('Jest execution failed:', error);
    return {
      total: 0,
      passed: 0,
      failed: 0,
      output: `Jest execution failed: ${error}`,
    };
  }
}

async function runPytestTests(cwd: string, testFiles: string[]): Promise<Omit<TestResult, 'duration' | 'success'>> {
  try {
    const reportPath = path.join(cwd, 'report.json');
    const testCommand = `pytest ${testFiles.join(' ')} --json-report --json-report-file=${reportPath} -v`;
    
    logger.info(`Running: ${testCommand}`);
    
    let output = '';
    try {
      const { stdout, stderr } = await execAsync(testCommand, {
        cwd,
        timeout: 60000,
      });
      output = stdout + stderr;
    } catch (error: any) {
      output = (error.stdout || '') + (error.stderr || '');
    }
    
    // Parse JSON report
    try {
      const report = JSON.parse(await fs.readFile(reportPath, 'utf-8'));
      return {
        total: report.summary?.total || 0,
        passed: report.summary?.passed || 0,
        failed: report.summary?.failed || 0,
        output: output.substring(0, 5000),
      };
    } catch {
      return parsePytestTextOutput(output);
    }
    
  } catch (error) {
    logger.error('Pytest execution failed:', error);
    return {
      total: 0,
      passed: 0,
      failed: 0,
      output: `Pytest execution failed: ${error}`,
    };
  }
}

function parseJestOutput(output: string): Omit<TestResult, 'duration' | 'success'> {
  try {
    // Try to parse JSON output
    const jsonMatch = output.match(/\{[\s\S]*"numTotalTests"[\s\S]*\}/);
    if (jsonMatch) {
      const results = JSON.parse(jsonMatch[0]);
      
      // Detect bugs and issues
      const bugs: string[] = [];
      
      // Check for TypeScript errors
      if (results.numRuntimeErrorTestSuites > 0) {
        bugs.push('⚠️ **TypeScript Configuration Issue Detected**');
        if (output.includes('TS5103')) {
          bugs.push('  - Error TS5103: Invalid tsconfig setting (ignoreDeprecations)');
          bugs.push('  - **Fix:** QABOB created custom Jest config to bypass this issue');
        }
        if (output.includes('error TS')) {
          const tsErrors = output.match(/error TS\d+:/g);
          if (tsErrors) {
            bugs.push(`  - Found ${tsErrors.length} TypeScript compilation error(s)`);
          }
        }
      }
      
      // Check for test failures
      if (results.numFailedTests > 0) {
        bugs.push('❌ **Test Failures Detected**');
        bugs.push(`  - ${results.numFailedTests} test(s) failed`);
        
        // Check for specific error: ReferenceError (missing imports)
        if (output.includes('ReferenceError:') && output.includes('is not defined')) {
          const refErrorMatch = output.match(/ReferenceError: (\w+) is not defined/);
          if (refErrorMatch) {
            bugs.push('');
            bugs.push('🔴 **CRITICAL: Missing Import Statement**');
            bugs.push(`  - Class/Function "${refErrorMatch[1]}" is not imported in the test file`);
            bugs.push(`  - **Fix Required:** Add import statement at the top of the test file`);
            bugs.push(`  - Example: \`import ${refErrorMatch[1]} from '../${refErrorMatch[1]}';\``);
          }
        }
      }
      
      // Check for missing dependencies
      if (output.includes('Cannot find module')) {
        bugs.push('📦 **Missing Dependencies**');
        const moduleMatches = output.match(/Cannot find module '([^']+)'/g);
        if (moduleMatches) {
          moduleMatches.slice(0, 3).forEach(match => {
            bugs.push(`  - ${match}`);
          });
        }
      }
      
      return {
        total: results.numTotalTests || 0,
        passed: results.numPassedTests || 0,
        failed: results.numFailedTests || 0,
        coverage: results.coverageMap ? calculateCoverage(results.coverageMap) : undefined,
        output: bugs.length > 0
          ? `${bugs.join('\n')}\n\n---\n\n${output.substring(0, 3000)}`
          : output.substring(0, 5000),
      };
    }
  } catch (error) {
    logger.warn('Failed to parse Jest JSON output, trying text parsing');
  }
  
  // Fallback: parse text output
  const passedMatch = output.match(/(\d+) passed/);
  const failedMatch = output.match(/(\d+) failed/);
  const totalMatch = output.match(/(\d+) total/);
  
  // Detect bugs in text output
  const bugs: string[] = [];
  if (output.includes('error TS')) {
    bugs.push('⚠️ **TypeScript errors detected in test execution**');
  }
  if (output.includes('Cannot find module')) {
    bugs.push('📦 **Missing module dependencies**');
  }
  
  return {
    total: totalMatch ? parseInt(totalMatch[1]) : 0,
    passed: passedMatch ? parseInt(passedMatch[1]) : 0,
    failed: failedMatch ? parseInt(failedMatch[1]) : 0,
    output: bugs.length > 0
      ? `${bugs.join('\n')}\n\n---\n\n${output.substring(0, 3000)}`
      : output.substring(0, 5000),
  };
}

function parsePytestTextOutput(output: string): Omit<TestResult, 'duration' | 'success'> {
  const passedMatch = output.match(/(\d+) passed/);
  const failedMatch = output.match(/(\d+) failed/);
  
  const passed = passedMatch ? parseInt(passedMatch[1]) : 0;
  const failed = failedMatch ? parseInt(failedMatch[1]) : 0;
  
  return {
    total: passed + failed,
    passed,
    failed,
    output: output.substring(0, 5000),
  };
}

function calculateCoverage(coverageMap: any): number {
  let totalLines = 0;
  let coveredLines = 0;
  
  for (const file in coverageMap) {
    const fileCoverage = coverageMap[file];
    if (fileCoverage.s) {
      totalLines += Object.keys(fileCoverage.s).length;
      coveredLines += Object.values(fileCoverage.s).filter((v: any) => v > 0).length;
    }
  }
  
  return totalLines > 0 ? (coveredLines / totalLines) * 100 : 0;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

// Made with Bob
