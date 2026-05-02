export interface CommitJob {
  repoOwner: string;
  repoName: string;
  repoId: string;
  commitSha: string;
  commitMessage: string;
  autor: string;
  branch: string;
  archivosModificados: string[];
}

export interface JobResult {
  success: boolean;
  commitAnalysisId?: string;
  error?: string;
}

// Made with Bob
