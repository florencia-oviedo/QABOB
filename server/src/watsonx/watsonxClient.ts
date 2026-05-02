import { getAccessToken } from './tokenCache';
import { buildTestPrompt } from './prompts';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export async function generateTests(
  codigo: string,
  diff: string,
  lenguaje: string,
  nombreArchivo: string,
  testDirectory: string = '__tests__',
  retries = 3
): Promise<string> {
  const token = await getAccessToken();
  const prompt = buildTestPrompt(codigo, diff, lenguaje, nombreArchivo);

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      logger.info(`Generating tests for ${nombreArchivo} (attempt ${attempt}/${retries})`);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      const response = await fetch(
        `${env.WATSONX_URL}/ml/v1/text/generation?version=2023-05-29`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            model_id: 'ibm/granite-8b-code-instruct',
            project_id: env.WATSONX_PROJECT_ID,
            input: prompt,
            parameters: {
              max_new_tokens: 4000,
              temperature: 0.2,
              repetition_penalty: 1.05,
            },
          }),
          signal: controller.signal,
        }
      );

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`watsonx API error: ${response.status} - ${errorText}`);
      }

      const data = (await response.json()) as {
        results?: Array<{ generated_text?: string }>;
      };
      const generatedCode = data.results?.[0]?.generated_text?.trim();

      logger.debug(`Generated code length: ${generatedCode?.length || 0} characters`);
      logger.debug(`Generated code preview: ${generatedCode?.substring(0, 200)}...`);

      if (!generatedCode || generatedCode.length < 20) {
        throw new Error(`Generated test is too short or empty (length: ${generatedCode?.length || 0})`);
      }

      let cleanCode = generatedCode;
      cleanCode = cleanCode.replace(/```[\w]*\n?/g, '');
      cleanCode = cleanCode.replace(/^TESTS:\s*/i, '');

      // POST-PROCESSING: Add missing imports and mocks if not present
      cleanCode = addMissingImportsAndMocks(cleanCode, codigo, nombreArchivo, lenguaje, testDirectory);

      logger.info(`Successfully generated tests for ${nombreArchivo} (${cleanCode.length} chars)`);
      return cleanCode;
    } catch (error) {
      logger.error(`Attempt ${attempt} failed for ${nombreArchivo}:`, error);

      if (attempt === retries) {
        throw new Error(`Failed to generate tests after ${retries} attempts`);
      }

      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }

  throw new Error('Failed to generate tests');
}

/**
 * Adjust relative paths for test files in subdirectories
 * If test is in __tests__/ subdirectory, paths need ../ prefix
 */
function adjustPathForTestDirectory(originalPath: string, testDirectory: string): string {
  // If test is in a subdirectory like __tests__, we need to go up one level
  if (testDirectory === '__tests__' || testDirectory === 'test' || testDirectory === 'spec') {
    // If path already starts with ../, don't add another
    if (originalPath.startsWith('../')) {
      return originalPath;
    }
    // If path starts with ./, replace with ../
    if (originalPath.startsWith('./')) {
      return originalPath.replace('./', '../');
    }
    // Otherwise add ../
    return '../' + originalPath;
  }
  
  return originalPath;
}

/**
 * Extract all dependencies from source code
 */
function extractDependencies(sourceCode: string): Array<{ path: string; name: string }> {
  const deps: Array<{ path: string; name: string }> = [];
  
  // Match require('module')
  const requireMatches = sourceCode.matchAll(/const\s+(\w+)\s*=\s*require\s*\(\s*['"]([^'"]+)['"]\s*\)/g);
  for (const match of requireMatches) {
    const [, name, path] = match;
    if (path.startsWith('./') || path.startsWith('../')) {
      deps.push({ path, name });
    }
  }
  
  return deps;
}

/**
 * Extract all function calls that need mocking
 */
function extractFunctionCalls(testCode: string): string[] {
  const calls: string[] = [];
  
  // Match patterns like: dbClient.getUser(), paymentGateway.charge()
  const methodCallMatches = testCode.matchAll(/(\w+)\.(\w+)\s*\(/g);
  for (const match of methodCallMatches) {
    const [, object, method] = match;
    // Skip common JS methods and test framework methods
    if (!['console', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Date', 'Promise', 'expect', 'jest', 'describe', 'it', 'beforeEach', 'afterEach', 'test'].includes(object)) {
      calls.push(`${object}.${method}`);
    }
  }
  
  return [...new Set(calls)]; // Remove duplicates
}

/**
 * Fix incorrect paths in existing mocks and requires
 */
function fixExistingPaths(testCode: string, testDirectory: string): string {
  if (testDirectory !== '__tests__' && testDirectory !== 'test' && testDirectory !== 'spec') {
    return testCode; // No need to fix if not in subdirectory
  }
  
  let fixedCode = testCode;
  let pathsFixed = 0;
  
  // Fix jest.mock() paths: jest.mock('./module') → jest.mock('../module')
  fixedCode = fixedCode.replace(/jest\.mock\s*\(\s*['"]\.\/([^'"]+)['"]/g, (match, modulePath) => {
    pathsFixed++;
    return `jest.mock('../${modulePath}'`;
  });
  
  // Fix require() paths: require('./module') → require('../module')
  fixedCode = fixedCode.replace(/require\s*\(\s*['"]\.\/([^'"]+)['"]/g, (match, modulePath) => {
    pathsFixed++;
    return `require('../${modulePath}'`;
  });
  
  // Fix import paths: from './module' → from '../module'
  fixedCode = fixedCode.replace(/from\s+['"]\.\/([^'"]+)['"]/g, (match, modulePath) => {
    pathsFixed++;
    return `from '../${modulePath}'`;
  });
  
  if (pathsFixed > 0) {
    logger.info(`Post-processing: Fixed ${pathsFixed} incorrect relative paths (./ → ../)`);
  }
  
  return fixedCode;
}

/**
 * Post-processing: Add missing imports and mocks to generated test code
 */
function addMissingImportsAndMocks(
  testCode: string,
  sourceCode: string,
  filename: string,
  language: string,
  testDirectory: string = '__tests__'
): string {
  if (language === 'python') {
    return testCode; // Python imports are usually correct
  }

  // FIRST: Fix any existing incorrect paths
  let processedCode = fixExistingPaths(testCode, testDirectory);

  // Extract module name from filename
  const moduleName = filename.split('/').pop()?.replace(/\.(js|ts|jsx|tsx)$/, '') || 'Module';
  
  // Extract dependencies from source code
  const dependencies = extractDependencies(sourceCode);
  
  // Extract function calls from generated test
  const functionCalls = extractFunctionCalls(processedCode);
  
  // Check if mocks already exist
  const hasMocks = /jest\.mock\s*\(/m.test(processedCode);
  
  // Build missing mocks with adjusted paths (only if no mocks exist)
  let missingMocks = '';
  if (!hasMocks && dependencies.length > 0) {
    logger.info(`Post-processing: Adding missing mocks for ${dependencies.length} dependencies`);
    
    dependencies.forEach(dep => {
      // Find which methods from this dependency are called in the test
      const depCalls = functionCalls.filter(call => call.startsWith(dep.name + '.'));
      
      if (depCalls.length > 0) {
        // Adjust path for test directory structure
        const adjustedPath = adjustPathForTestDirectory(dep.path, testDirectory);
        
        missingMocks += `jest.mock('${adjustedPath}', () => ({\n`;
        
        // Add each method that's called
        const methods = [...new Set(depCalls.map(call => call.split('.')[1]))];
        methods.forEach(method => {
          missingMocks += `  ${method}: jest.fn(),\n`;
        });
        
        missingMocks += `}));\n`;
      }
    });
    
    if (missingMocks) {
      missingMocks += '\n';
      // Add require statements ONLY if they don't already exist
      dependencies.forEach(dep => {
        const requirePattern = new RegExp(`const\\s+${dep.name}\\s*=\\s*require\\s*\\(`);
        if (!requirePattern.test(processedCode)) {
          const adjustedPath = adjustPathForTestDirectory(dep.path, testDirectory);
          missingMocks += `const ${dep.name} = require('${adjustedPath}');\n`;
        }
      });
      missingMocks += '\n';
      
      logger.info(`Post-processing: Added ${dependencies.length} mock declarations with adjusted paths`);
    }
  }
  
  // Check if main class import exists
  const hasMainImport = new RegExp(`(const|import)\\s+.*${moduleName}`).test(processedCode);
  
  let mainImport = '';
  if (!hasMainImport) {
    // Check if the main class/function is used
    const mainClassRegex = new RegExp(`new ${moduleName}\\(|${moduleName}\\.`, 'g');
    if (mainClassRegex.test(processedCode)) {
      // Detect export pattern from source code
      const hasDefaultExport = /export\s+default\s+(class|function)/m.test(sourceCode);
      const hasModuleExports = /module\.exports\s*=/m.test(sourceCode);
      
      // Adjust path based on test directory
      const pathPrefix = testDirectory === '__tests__' || testDirectory === 'test' || testDirectory === 'spec' ? '../' : './';
      
      if (hasModuleExports) {
        mainImport = `const ${moduleName} = require('${pathPrefix}${moduleName}');\n\n`;
      } else if (hasDefaultExport) {
        mainImport = `import ${moduleName} from '${pathPrefix}${moduleName}';\n\n`;
      } else {
        mainImport = `import { ${moduleName} } from '${pathPrefix}${moduleName}';\n\n`;
      }
      
      logger.info(`Post-processing: Added main class import for ${moduleName} with path ${pathPrefix}`);
    }
  }
  
  // Combine mocks + imports + processed test code
  const finalCode = missingMocks + mainImport + processedCode;
  
  if (missingMocks || mainImport || processedCode !== testCode) {
    logger.info(`Post-processing: Enhanced test code from ${testCode.length} to ${finalCode.length} chars`);
  }
  
  return finalCode;
}

// Made with Bob
