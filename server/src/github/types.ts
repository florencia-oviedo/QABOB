export interface FileDiff {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
}

export interface TestInfo {
  exists: boolean;
  count: number;
  path?: string;
}

export interface PullRequestInfo {
  url: string;
  number: number;
  html_url: string;
}

export interface FileToCommit {
  filename: string;
  content: string;
}

// Made with Bob
