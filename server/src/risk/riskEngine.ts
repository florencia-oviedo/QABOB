import { RiskAssessment } from './types';

const CRITICAL_KEYWORDS = [
  'payment',
  'auth',
  'security',
  'password',
  'token',
  'billing',
  'credit',
  'encrypt',
  'secret',
  'admin',
  'permission',
  'oauth',
  'jwt',
  'session',
];

export function calculateRiskScore(
  filename: string,
  linesModified: number,
  hasTests: boolean,
  testCount: number,
  dependencies: number
): RiskAssessment {
  const lowerFilename = filename.toLowerCase();

  // CRITICAL: Security/payment modules with no tests
  if (CRITICAL_KEYWORDS.some((kw) => lowerFilename.includes(kw))) {
    if (!hasTests && linesModified > 30) {
      return {
        nivel: 'critico',
        razon: 'Critical security/payment module with low coverage',
        score: 95,
      };
    }
    if (testCount < 3) {
      return {
        nivel: 'critico',
        razon: 'Critical module with insufficient coverage',
        score: 90,
      };
    }
  }

  // CRITICAL: High dependencies without tests
  if (dependencies > 5 && !hasTests && linesModified > 30) {
    return {
      nivel: 'critico',
      razon: 'Highly coupled module without tests',
      score: 85,
    };
  }

  // HIGH: Large changes in core logic
  if (linesModified > 80) {
    return {
      nivel: 'alto',
      razon: 'High volume of changes in business logic',
      score: 75,
    };
  }

  // HIGH: Core services/controllers with few tests
  if (/(service|controller|handler|manager)/.test(lowerFilename) && testCount < 3) {
    return {
      nivel: 'alto',
      razon: 'Core business logic with low coverage',
      score: 70,
    };
  }

  // MEDIUM: Moderate changes with partial coverage
  if (linesModified >= 20 && linesModified <= 80) {
    return {
      nivel: 'medio',
      razon: 'Moderate changes with partial coverage',
      score: 50,
    };
  }

  // LOW: Small changes with good coverage
  if (linesModified < 20 && testCount >= 3) {
    return {
      nivel: 'bajo',
      razon: 'Minor changes with good existing coverage',
      score: 20,
    };
  }

  // LOW: UI, styles, constants, types
  if (/(component|style|constant|type|interface|config)/.test(lowerFilename)) {
    return {
      nivel: 'bajo',
      razon: 'Changes in UI, styles or configuration',
      score: 15,
    };
  }

  // DEFAULT: Medium risk
  return {
    nivel: 'medio',
    razon: 'Standard changes require validation',
    score: 40,
  };
}

// Made with Bob
