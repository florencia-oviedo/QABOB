export interface GitHubWebhookPayload {
  ref: string;
  repository: {
    id: number;
    name: string;
    full_name: string;
    owner: {
      login: string;
      name: string;
    };
  };
  pusher: {
    name: string;
    email: string;
  };
  commits: Array<{
    id: string;
    message: string;
    timestamp: string;
    author: {
      name: string;
      email: string;
      username?: string;
    };
    added: string[];
    removed: string[];
    modified: string[];
  }>;
}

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

// Made with Bob
