/**
 * Detects the export pattern used in the source code
 */
function detectExportPattern(codigo: string, lenguaje: string): string {
  if (lenguaje === 'python') {
    return 'python'; // Python uses standard imports
  }

  // Check for different export patterns in JS/TS
  const hasDefaultExport = /export\s+default\s+(class|function|const)/m.test(codigo);
  const hasModuleExports = /module\.exports\s*=/m.test(codigo);
  const hasNamedExports = /export\s+(class|function|const|let|var)\s+/m.test(codigo);
  const hasExportObject = /export\s*\{[^}]+\}/m.test(codigo);

  if (hasModuleExports) {
    return 'commonjs';
  } else if (hasDefaultExport) {
    return 'default';
  } else if (hasNamedExports || hasExportObject) {
    return 'named';
  }
  
  // Default to named exports if unclear
  return 'named';
}

/**
 * Extracts exported names from the source code
 */
function extractExportedNames(codigo: string, lenguaje: string): string[] {
  if (lenguaje === 'python') {
    // Extract Python class and function definitions
    const matches = codigo.match(/^(class|def)\s+(\w+)/gm) || [];
    return matches.map(m => m.split(/\s+/)[1]);
  }

  const names: string[] = [];
  
  // Extract named exports: export class/function/const Name
  const namedMatches = codigo.matchAll(/export\s+(?:class|function|const|let|var)\s+(\w+)/g);
  for (const match of namedMatches) {
    names.push(match[1]);
  }
  
  // Extract from export { name1, name2 }
  const exportObjectMatches = codigo.matchAll(/export\s*\{\s*([^}]+)\s*\}/g);
  for (const match of exportObjectMatches) {
    const exportedNames = match[1].split(',').map(n => n.trim().split(/\s+as\s+/)[0]);
    names.push(...exportedNames);
  }
  
  // Extract default export name
  const defaultMatch = codigo.match(/export\s+default\s+(?:class|function)\s+(\w+)/);
  if (defaultMatch) {
    names.push(defaultMatch[1]);
  }
  
  return names;
}

/**
 * Extract all function calls from source code to identify what needs mocking
 */
function extractFunctionCalls(codigo: string): string[] {
  const calls: string[] = [];
  
  // Match patterns like: dbClient.getUser(), paymentGateway.charge()
  const methodCallMatches = codigo.matchAll(/(\w+)\.(\w+)\s*\(/g);
  for (const match of methodCallMatches) {
    const [, object, method] = match;
    // Skip common JS methods
    if (!['console', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Date', 'Promise'].includes(object)) {
      calls.push(`${object}.${method}`);
    }
  }
  
  return [...new Set(calls)]; // Remove duplicates
}

/**
 * Extract all require() calls from source code to identify dependencies
 */
function extractDependencies(codigo: string): string[] {
  const deps: string[] = [];
  
  // Match require('module') or require("module")
  const requireMatches = codigo.matchAll(/require\s*\(\s*['"]([^'"]+)['"]\s*\)/g);
  for (const match of requireMatches) {
    const dep = match[1];
    // Only include relative paths (external dependencies)
    if (dep.startsWith('./') || dep.startsWith('../')) {
      deps.push(dep);
    }
  }
  
  // Match import from 'module'
  const importMatches = codigo.matchAll(/import\s+.*?\s+from\s+['"]([^'"]+)['"]/g);
  for (const match of importMatches) {
    const dep = match[1];
    if (dep.startsWith('./') || dep.startsWith('../')) {
      deps.push(dep);
    }
  }
  
  return [...new Set(deps)];
}

export function buildTestPrompt(
  codigo: string,
  diff: string,
  lenguaje: string,
  nombreArchivo: string
): string {
  const framework = lenguaje === 'python' ? 'pytest' : 'jest';
  const moduleName = nombreArchivo.split('/').pop()?.replace(/\.(js|ts|jsx|tsx|py)$/, '') || 'Module';
  
  let importPath = '../' + nombreArchivo.split('/').slice(-1)[0].replace(/\.(js|ts|jsx|tsx)$/, '');
  let importExample = '';
  
  if (lenguaje === 'python') {
    importExample = `from ${moduleName.toLowerCase()} import ${moduleName}`;
  } else {
    const exportPattern = detectExportPattern(codigo, lenguaje);
    const exportedNames = extractExportedNames(codigo, lenguaje);
    
    if (exportPattern === 'commonjs') {
      importExample = `const ${moduleName} = require('${importPath}');`;
    } else if (exportPattern === 'default') {
      importExample = `import ${moduleName} from '${importPath}';`;
    } else {
      // named exports
      if (exportedNames.length > 0) {
        importExample = `import { ${exportedNames.slice(0, 5).join(', ')} } from '${importPath}';`;
      } else {
        importExample = `import * as ${moduleName} from '${importPath}';`;
      }
    }
  }

  const dependencies = extractDependencies(codigo);
  const functionCalls = extractFunctionCalls(codigo);

  // Get the name of the file being tested (without extension)
  const testedModuleName = nombreArchivo.split('/').pop()?.replace(/\.(js|ts|jsx|tsx)$/, '') || '';
  
  // Filter out the module being tested from dependencies (don't mock yourself!)
  const externalDependencies = dependencies.filter(dep => {
    const depName = dep.split('/').pop()?.replace(/\.(js|ts)$/, '') || '';
    return depName !== testedModuleName;
  });

  // Build explicit mock examples based on actual function calls
  let mockExamples = '';
  if (externalDependencies.length > 0 && lenguaje !== 'python') {
    mockExamples = '\n\n⚠️ CRITICAL: YOU MUST MOCK THESE DEPENDENCIES:\n';
    
    externalDependencies.forEach(dep => {
      const depName = dep.split('/').pop()?.replace(/\.(js|ts)$/, '') || 'module';
      const relatedCalls = functionCalls.filter(call => call.startsWith(depName + '.'));
      
      mockExamples += `\njest.mock('${dep}', () => ({\n`;
      
      if (relatedCalls.length > 0) {
        relatedCalls.forEach(call => {
          const method = call.split('.')[1];
          mockExamples += `  ${method}: jest.fn(),\n`;
        });
      } else {
        mockExamples += `  // Add all methods used from ${depName}\n`;
      }
      
      mockExamples += `}));\n`;
    });
    
    // Generate individual require statements for each dependency
    mockExamples += '\n';
    externalDependencies.forEach(dep => {
      const depName = dep.split('/').pop()?.replace(/\.(js|ts)$/, '') || 'module';
      mockExamples += `const ${depName} = require('${dep}');\n`;
    });
  }

  return `You are a Senior QE Engineer with 10+ years of experience writing production-grade unit tests. Generate comprehensive, professional test suites.

⚠️⚠️⚠️ CRITICAL INSTRUCTIONS - READ CAREFULLY ⚠️⚠️⚠️

FILE: ${nombreArchivo}
LANGUAGE: ${lenguaje}
FRAMEWORK: ${framework}
DEPENDENCIES: ${dependencies.join(', ') || 'none'}
FUNCTION CALLS DETECTED: ${functionCalls.slice(0, 10).join(', ')}

SOURCE CODE:
\`\`\`${lenguaje}
${codigo.length > 3000 ? codigo.substring(0, 3000) + '\n// ... (code truncated)' : codigo}
\`\`\`

CHANGES:
\`\`\`diff
${diff}
\`\`\`

CRITICAL REQUIREMENTS (Senior QE Standards):

1. ANALYZE THE SOURCE CODE - DON'T HALLUCINATE:
   ⚠️ READ THE ACTUAL CODE ABOVE - Don't invent method names!
   ⚠️ Test ONLY methods that EXIST in the source code
   ⚠️ Use EXACT parameter names from the actual implementation
   ⚠️ Match the ACTUAL return values and data structures
   ⚠️ If the code has executePaymentWithRetry(), test that - NOT processOrder()!

2. EXAMPLE OF CORRECT VS INCORRECT MOCKING:

   ❌ WRONG - This will cause ReferenceError:
   \`\`\`javascript
   describe('test', () => {
     it('should work', () => {
       getUser(); // ❌ ReferenceError: getUser is not defined
     });
   });
   \`\`\`

   ✅ CORRECT - Always mock and import:
   \`\`\`javascript
   jest.mock('./dbClient', () => ({
     getUser: jest.fn(),
     updateUser: jest.fn()
   }));
   const dbClient = require('./dbClient');

   describe('test', () => {
     it('should work', () => {
       dbClient.getUser(); // ✅ Works!
     });
   });
   \`\`\`

3. MOCK ALL DEPENDENCIES (MANDATORY):
${mockExamples || '   jest.mock(\'./dependency\', () => ({ fn: jest.fn() }));'}
   
   ⚠️ Place ALL jest.mock() calls at the TOP of the file (before imports)
   ⚠️ Mock EVERY external module (database, APIs, services, etc.)
   ⚠️ Use jest.fn() for all mocked functions
   ⚠️ Then require/import the mocked modules
   ⚠️ Use the imported reference (e.g., dbClient.getUser(), NOT just getUser())

4. IMPORTS (CRITICAL - AFTER MOCKS):
   ${importExample}
   
   ⚠️ IMPORTANT: Mocks FIRST, then imports!
   ⚠️ Import ALL dependencies that are mocked
   ⚠️ Without correct imports, tests will fail with "ReferenceError"

5. PROFESSIONAL STRUCTURE:
   - Nested describe() blocks for logical grouping
   - beforeEach() with jest.clearAllMocks()
   - Setup mock data and default behaviors in beforeEach()
   - Test names: "should [expected behavior] when [condition]"
   - Group related tests together

6. COMPREHENSIVE COVERAGE:
   a) Happy Path:
      - Valid inputs with expected outputs
      - Verify return values match expectations
      - Check all dependencies called correctly
   
   b) Edge Cases:
      - null, undefined, empty values
      - Boundary conditions (0, -1, max values)
      - Invalid data types
      - Empty arrays/objects
   
   c) Error Handling:
      - Invalid inputs throw correct errors
      - Async errors use expect().rejects.toThrow()
      - Error messages are validated
      - Rollback/cleanup on failures
   
   d) Business Logic:
      - Test all conditional branches
      - Validate calculations and transformations
      - Check state changes
      - Verify retry logic if present

7. THOROUGH ASSERTIONS:
   - expect(result).toEqual(expected) for return values
   - expect(mockFn).toHaveBeenCalled() for function calls
   - expect(mockFn).toHaveBeenCalledWith(args) for arguments
   - expect(mockFn).toHaveBeenCalledTimes(n) for call counts
   - expect.objectContaining() for partial matches
   - await expect(fn()).rejects.toThrow() for async errors

8. MOCK CONFIGURATION:
   - mockResolvedValue() for async success
   - mockRejectedValue() for async errors
   - mockReturnValue() for sync returns
   - mockImplementation() for complex logic
   - Configure different behaviors per test

9. CLEAN CODE PRINCIPLES:
   - DRY: Don't repeat setup code
   - FIRST: Fast, Independent, Repeatable, Self-validating, Timely
   - AAA: Arrange, Act, Assert pattern
   - Descriptive variable names
   - Comments only for complex scenarios

10. MINIMUM REQUIREMENTS (MANDATORY):
    ⚠️⚠️⚠️ YOUR TEST FILE MUST CONTAIN AT LEAST:
    - 3+ describe() blocks (one per major function/method)
    - 5+ it() or test() blocks with actual assertions
    - Complete test cases with expect() assertions
    - Mock setup in beforeEach()
    
    ❌ INVALID - Will be rejected:
    - Empty file
    - Only mocks without tests
    - Only describe() without it()
    - Comments without code
    
    ✅ VALID - Minimum structure:
    \`\`\`javascript
    jest.mock('./dependency');
    const Module = require('./module');
    
    describe('Module', () => {
      beforeEach(() => {
        jest.clearAllMocks();
      });
      
      describe('method1', () => {
        it('should work with valid input', () => {
          const result = Module.method1('test');
          expect(result).toBe('expected');
        });
        
        it('should handle edge case', () => {
          const result = Module.method1(null);
          expect(result).toBeNull();
        });
      });
      
      describe('method2', () => {
        it('should call dependency', () => {
          Module.method2();
          expect(dependency.fn).toHaveBeenCalled();
        });
      });
    });
    \`\`\`

11. OUTPUT FORMAT (CRITICAL - MUST FOLLOW EXACTLY):
    - Start IMMEDIATELY with jest.mock() calls (if needed)
    - NO markdown code blocks (\`\`\` or \`\`\`typescript)
    - NO explanations, comments, or prose before code
    - NO "Here are the tests..." or similar text
    - NO incomplete code or syntax errors
    - File must be COMPLETE, VALID, and ready to execute
    - Every opening bracket/parenthesis MUST have a closing one

Generate the complete test file now:`;
}

// Made with Bob
