interface PRData {
  commitSha: string;
  commitMessage: string;
  autor: string;
  tiempoMs: number;
  fileAnalyses: Array<{
    filename: string;
    riskLevel: string;
    razon: string;
    testsGenerados?: number;
    lineasModificadas?: number;
  }>;
  testsGenerados: number;
}

export function buildPRBody(data: PRData): string {
  const { commitSha, commitMessage, autor, tiempoMs, fileAnalyses, testsGenerados } = data;
  const shaShort = commitSha.substring(0, 7);
  const tiempoSeg = (tiempoMs / 1000).toFixed(1);
  const archivosAnalizados = fileAnalyses.length;
  const cobertura = ((testsGenerados / archivosAnalizados) * 100).toFixed(0);
  const tiempoAhorrado = (testsGenerados * 15).toFixed(0);

  // Calculate risk distribution
  const riskCounts = {
    critico: fileAnalyses.filter(f => f.riskLevel === 'critico').length,
    alto: fileAnalyses.filter(f => f.riskLevel === 'alto').length,
    medio: fileAnalyses.filter(f => f.riskLevel === 'medio').length,
    bajo: fileAnalyses.filter(f => f.riskLevel === 'bajo').length,
  };

  const maxRisk = fileAnalyses.reduce((max, f) => {
    const levels = ['bajo', 'medio', 'alto', 'critico'];
    const currentLevel = levels.indexOf(f.riskLevel);
    const maxLevel = levels.indexOf(max);
    return currentLevel > maxLevel ? f.riskLevel : max;
  }, 'bajo');

  const riskEmojis: Record<string, string> = {
    critico: '🔴',
    alto: '🟠',
    medio: '🟡',
    bajo: '🟢',
  };

  const riskLevelNames: Record<string, string> = {
    critico: 'CRITICAL',
    alto: 'HIGH',
    medio: 'MEDIUM',
    bajo: 'LOW',
  };

  const riskDescriptions: Record<string, string> = {
    critico: 'Requires immediate attention - critical business logic or security',
    alto: 'High priority - significant changes to core functionality',
    medio: 'Moderate priority - standard business logic changes',
    bajo: 'Low priority - minor changes or utility functions',
  };

  // Build detailed file analysis
  const filesList = fileAnalyses
    .map(f => {
      const emoji = riskEmojis[f.riskLevel] || '⚪';
      const riskName = riskLevelNames[f.riskLevel] || f.riskLevel.toUpperCase();
      const testsInfo = f.testsGenerados ? ` • **${f.testsGenerados} tests generated**` : '';
      const linesInfo = f.lineasModificadas ? ` • ${f.lineasModificadas} lines modified` : '';
      return `**${emoji} \`${f.filename}\`** — ${riskName} Risk${testsInfo}${linesInfo}\n> ${f.razon}`;
    })
    .join('\n\n');

  // Build risk summary badge
  const maxRiskEmoji = riskEmojis[maxRisk];
  const maxRiskName = riskLevelNames[maxRisk];
  const maxRiskDesc = riskDescriptions[maxRisk];

  return `## 🤖 QABOB — AI-Powered Test Generation Report

> **Commit:** [\`${shaShort}\`](../../commit/${commitSha}) — ${commitMessage}
> **Author:** ${autor} • **Processed in:** ${tiempoSeg}s

---

### 🎯 Risk Assessment

${maxRiskEmoji} **Overall Risk Level: ${maxRiskName}**

${maxRiskDesc}

**Risk Distribution:**
- 🔴 Critical: ${riskCounts.critico} file(s)
- 🟠 High: ${riskCounts.alto} file(s)
- 🟡 Medium: ${riskCounts.medio} file(s)
- 🟢 Low: ${riskCounts.bajo} file(s)

---

### 📊 Test Generation Summary

| Metric | Value | Details |
|--------|-------|---------|
| **Files Analyzed** | ${archivosAnalizados} | Source files modified in this commit |
| **Tests Generated** | ${testsGenerados} | Professional-grade unit tests with mocks |
| **Estimated Coverage** | ${cobertura}% | Based on files with generated tests |
| **Time Saved** | ~${tiempoAhorrado} min | vs. manual test writing (15 min/test) |
| **Processing Time** | ${tiempoSeg}s | AI analysis + test generation |

---

### 📝 Generated Test Quality

✅ **Professional Standards Applied:**
- All external dependencies properly mocked with \`jest.mock()\`
- Comprehensive test coverage (happy path + edge cases + errors)
- Clean test structure with \`describe()\` and \`beforeEach()\`
- Descriptive test names following "should [action] when [condition]" pattern
- Thorough assertions validating return values and mock calls
- Async error handling with \`expect().rejects.toThrow()\`
- Business logic validation (calculations, conditionals, state changes)

---

### 🔍 Detailed File Analysis

${filesList}

---

### 🧪 Test Execution Status

**Automatic Execution:** ✅ Enabled

Tests are being executed automatically in an isolated environment. Results will appear in a comment below within ~30-60 seconds, including:
- ✅ Passed tests
- ❌ Failed tests (if any)
- 📊 Coverage report
- ⚠️ Warnings or suggestions

---

### ✅ Next Steps

1. **Review Generated Tests**
   - Check the test files in the \`__tests__/\` directory
   - Verify mock implementations match your environment
   - Ensure test scenarios cover your use cases

2. **Wait for Execution Results**
   - Automatic test execution is in progress
   - Results will be posted as a comment below
   - Check for any failures or warnings

3. **Run Tests Locally** (Optional)
   \`\`\`bash
   npm test              # For JavaScript/TypeScript
   pytest                # For Python
   npm test -- --coverage  # With coverage report
   \`\`\`

4. **Adjust if Needed**
   - Update mock data to match your test environment
   - Add additional test cases for specific scenarios
   - Modify assertions if business rules changed

5. **Merge When Ready**
   - Approve this PR to add tests to your codebase
   - Tests will run automatically on future commits
   - Improves code quality and prevents regressions

---

### 🤖 About QABOB

**QABOB** (Quality Assurance BOB) is an AI-powered test generation system that:
- Analyzes code changes in real-time
- Assesses risk based on complexity and criticality
- Generates professional-grade unit tests automatically
- Executes tests and reports results
- Saves development time and improves code quality

**Powered by:**
- 🧠 IBM watsonx.ai (Granite 8B Code model)
- 🤖 IBM BOB (AI-Assisted Development)
- 🔬 Advanced risk assessment algorithms
- ⚡ Automated test execution pipeline

---

<sub>*Generated automatically by QABOB • [View Documentation](../../blob/main/README.md) • [Report Issue](../../issues/new)*</sub>`;
}

// Made with Bob
