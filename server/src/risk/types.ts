export type RiskLevel = 'critico' | 'alto' | 'medio' | 'bajo';

export interface RiskAssessment {
  nivel: RiskLevel;
  razon: string;
  score: number; // 0-100
}

export interface FileAnalysis {
  filename: string;
  riskLevel: RiskLevel;
  riskScore: number;
  razon: string;
  lineasModificadas: number;
  shouldGenerateTests: boolean;
}

// Made with Bob
