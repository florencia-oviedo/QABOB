export interface TestResult {
  total: number;
  passed: number;
  failed: number;
  duration: number;
  output: string;
  coverage?: number;
  success: boolean;
}

export interface TestFile {
  filename: string;
  content: string;
}

// Made with Bob
