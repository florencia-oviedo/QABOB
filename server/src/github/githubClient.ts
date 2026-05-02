import { Octokit } from '@octokit/rest';
import { env } from '../config/env';
import { logger } from '../utils/logger';
import { FileDiff, TestInfo, PullRequestInfo, FileToCommit } from './types';

class GitHubClient {
  private octokit: Octokit;

  constructor() {
    this.octokit = new Octokit({
      auth: env.GITHUB_TOKEN,
    });
  }

  /**
   * Get diff for a specific commit
   */
  async getDiff(owner: string, repo: string, sha: string): Promise<FileDiff[]> {
    try {
      const { data } = await this.octokit.repos.getCommit({
        owner,
        repo,
        ref: sha,
      });

      const files = data.files || [];

      return files
        .filter((file) => {
          const isSourceFile = /\.(js|ts|jsx|tsx|py)$/.test(file.filename);
          const isNotTest = !/(test|spec|\.min\.js|vendor|node_modules)/.test(file.filename);
          return isSourceFile && isNotTest && file.patch;
        })
        .map((file) => {
          let patch = file.patch || '';

          // Truncate large patches
          const lines = patch.split('\n');
          if (lines.length > 200) {
            patch = lines.slice(0, 150).join('\n') + '\n... (truncated)';
          }

          return {
            filename: file.filename,
            status: file.status,
            additions: file.additions,
            deletions: file.deletions,
            changes: file.changes,
            patch,
          };
        });
    } catch (error) {
      logger.error(`Failed to get diff for ${sha}:`, error);
      throw error;
    }
  }

  /**
   * Get file content at specific commit
   */
  async getFileContent(owner: string, repo: string, path: string, sha: string): Promise<string> {
    try {
      const { data } = await this.octokit.repos.getContent({
        owner,
        repo,
        path,
        ref: sha,
      });

      if ('content' in data && data.content) {
        return Buffer.from(data.content, 'base64').toString('utf-8');
      }

      throw new Error('File content not found');
    } catch (error) {
      logger.error(`Failed to get file content for ${path}:`, error);
      throw error;
    }
  }

  /**
   * Check if test file exists
   */
  async hasExistingTests(owner: string, repo: string, filename: string): Promise<TestInfo> {
    try {
      const ext = filename.split('.').pop();
      const baseName = filename.replace(/\.(js|ts|jsx|tsx|py)$/, '');
      const dir = filename.includes('/') ? filename.substring(0, filename.lastIndexOf('/')) : '';

      const testPatterns = [];

      if (ext === 'py') {
        testPatterns.push(`${dir}/test_${baseName.split('/').pop()}.py`);
        testPatterns.push(`${dir}/tests/test_${baseName.split('/').pop()}.py`);
      } else {
        const name = baseName.split('/').pop();
        testPatterns.push(`${dir}/__tests__/${name}.test.${ext}`);
        testPatterns.push(`${dir}/${name}.test.${ext}`);
        testPatterns.push(`${dir}/${name}.spec.${ext}`);
      }

      for (const testPath of testPatterns) {
        try {
          const { data } = await this.octokit.repos.getContent({
            owner,
            repo,
            path: testPath,
          });

          if ('content' in data && data.content) {
            const content = Buffer.from(data.content, 'base64').toString('utf-8');
            const testCount = (content.match(/test\(|it\(|def test_/g) || []).length;

            return {
              exists: true,
              count: testCount,
              path: testPath,
            };
          }
        } catch {
          continue;
        }
      }

      return { exists: false, count: 0 };
    } catch (error) {
      logger.error(`Failed to check existing tests for ${filename}:`, error);
      return { exists: false, count: 0 };
    }
  }

  /**
   * Create a new branch
   */
  async createBranch(
    owner: string,
    repo: string,
    branchName: string,
    fromSha: string
  ): Promise<string> {
    try {
      await this.octokit.git.createRef({
        owner,
        repo,
        ref: `refs/heads/${branchName}`,
        sha: fromSha,
      });

      logger.info(`Created branch: ${branchName}`);
      return branchName;
    } catch (error) {
      logger.error(`Failed to create branch ${branchName}:`, error);
      throw error;
    }
  }

  /**
   * Commit multiple files to a branch
   */
  async commitFiles(
    owner: string,
    repo: string,
    branch: string,
    files: FileToCommit[],
    message: string
  ): Promise<void> {
    try {
      const { data: refData } = await this.octokit.git.getRef({
        owner,
        repo,
        ref: `heads/${branch}`,
      });

      const currentCommitSha = refData.object.sha;

      const { data: commitData } = await this.octokit.git.getCommit({
        owner,
        repo,
        commit_sha: currentCommitSha,
      });

      const currentTreeSha = commitData.tree.sha;

      const blobs = await Promise.all(
        files.map(async (file) => {
          const { data: blob } = await this.octokit.git.createBlob({
            owner,
            repo,
            content: Buffer.from(file.content).toString('base64'),
            encoding: 'base64',
          });
          return {
            path: file.filename,
            mode: '100644' as const,
            type: 'blob' as const,
            sha: blob.sha,
          };
        })
      );

      const { data: newTree } = await this.octokit.git.createTree({
        owner,
        repo,
        base_tree: currentTreeSha,
        tree: blobs,
      });

      const { data: newCommit } = await this.octokit.git.createCommit({
        owner,
        repo,
        message,
        tree: newTree.sha,
        parents: [currentCommitSha],
      });

      await this.octokit.git.updateRef({
        owner,
        repo,
        ref: `heads/${branch}`,
        sha: newCommit.sha,
      });

      logger.info(`Committed ${files.length} files to ${branch}`);
    } catch (error) {
      logger.error(`Failed to commit files to ${branch}:`, error);
      throw error;
    }
  }

  /**
   * Open a pull request
   */
  async openPullRequest(
    owner: string,
    repo: string,
    head: string,
    base: string,
    title: string,
    body: string
  ): Promise<PullRequestInfo> {
    try {
      const { data } = await this.octokit.pulls.create({
        owner,
        repo,
        title,
        head,
        base,
        body,
      });

      await this.octokit.issues.addLabels({
        owner,
        repo,
        issue_number: data.number,
        labels: ['commitguard', 'automated-tests'],
      });

      logger.info(`Created PR #${data.number}: ${title}`);

      return {
        url: data.url,
        number: data.number,
        html_url: data.html_url,
      };
    } catch (error) {
      logger.error(`Failed to create PR:`, error);
      throw error;
    }
  }

  /**
   * Add comment to commit
   */
  async addCommitComment(owner: string, repo: string, sha: string, message: string): Promise<void> {
    try {
      await this.octokit.repos.createCommitComment({
        owner,
        repo,
        commit_sha: sha,
        body: message,
      });

      logger.info(`Added comment to commit ${sha.substring(0, 7)}`);
    } catch (error) {
      logger.error(`Failed to add commit comment:`, error);
    }
  }

  /**
   * Update PR with test results
   */
  async updatePRWithTestResults(
    owner: string,
    repo: string,
    prNumber: number,
    results: { total: number; passed: number; failed: number; duration: number; output: string; coverage?: number; success: boolean }
  ): Promise<void> {
    try {
      const emoji = results.total === 0 ? '⚠️' : (results.success ? '✅' : '❌');
      let status = '';
      
      if (results.total === 0) {
        status = 'No tests found or executed';
      } else if (results.success) {
        status = 'All tests passing!';
      } else {
        status = 'Some tests failed';
      }
      
      const comment = `## ${emoji} Test Execution Results

**Status**: ${status}

| Metric | Value |
|--------|-------|
| Total Tests | ${results.total} |
| Passed | ✅ ${results.passed} |
| Failed | ❌ ${results.failed} |
| Duration | ${(results.duration / 1000).toFixed(2)}s |
${results.coverage ? `| Coverage | ${results.coverage.toFixed(1)}% |` : ''}

### Execution Output
\`\`\`
${results.output.substring(0, 3000)}
\`\`\`

${results.total === 0 ? `
**⚠️ No tests were found or executed**

Possible reasons:
- Jest configuration may need adjustment
- Test file paths may not match Jest patterns
- Tests may have syntax errors preventing execution
- Dependencies may be missing

Please review the output above for more details.
` : results.failed > 0 ? `
**Note**: Some tests failed. Please review and fix before merging.
` : '**All tests passed!** ✨ Ready to merge.'}

---
*Tests executed automatically by QABOB using IBM watsonx.ai*`;

      await this.octokit.issues.createComment({
        owner,
        repo,
        issue_number: prNumber,
        body: comment,
      });

      logger.info(`Added test results comment to PR #${prNumber}`);
    } catch (error) {
      logger.error('Failed to update PR with test results:', error);
    }
  }
}

export const githubClient = new GitHubClient();

// Made with Bob
