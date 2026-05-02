import { env } from '../config/env';
import { logger } from '../utils/logger';

interface TokenCache {
  token: string;
  expiresAt: number;
}

let cache: TokenCache | null = null;

export async function getAccessToken(): Promise<string> {
  // Check cache (55min TTL, tokens expire in 60min)
  if (cache && Date.now() < cache.expiresAt) {
    logger.debug('Using cached watsonx token');
    return cache.token;
  }

  logger.info('Requesting new watsonx access token');

  try {
    const response = await fetch('https://iam.cloud.ibm.com/identity/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'urn:ibm:params:oauth:grant-type:apikey',
        apikey: env.WATSONX_API_KEY,
      }),
    });

    if (!response.ok) {
      throw new Error(`Token request failed: ${response.status}`);
    }

    const data = (await response.json()) as { access_token: string };

    cache = {
      token: data.access_token,
      expiresAt: Date.now() + 55 * 60 * 1000,
    };

    logger.info('Successfully obtained watsonx access token');
    return cache.token;
  } catch (error) {
    logger.error('Failed to get watsonx access token:', error);
    throw error;
  }
}

// Clear cache on process exit
process.on('beforeExit', () => {
  cache = null;
});

// Made with Bob
