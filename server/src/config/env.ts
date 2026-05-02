import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  // GitHub
  GITHUB_WEBHOOK_SECRET: z.string().min(1, 'GitHub webhook secret is required'),
  GITHUB_TOKEN: z.string().min(1, 'GitHub token is required'),

  // watsonx.ai
  WATSONX_API_KEY: z.string().min(1, 'watsonx API key is required'),
  WATSONX_PROJECT_ID: z.string().min(1, 'watsonx project ID is required'),
  WATSONX_URL: z.string().url().default('https://us-south.ml.cloud.ibm.com'),

  // Database
  DATABASE_URL: z.string().url('Invalid database URL'),

  // Redis (optional)
  REDIS_URL: z.string().optional(),

  // Server
  PORT: z.string().default('3000'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DASHBOARD_URL: z.string().url().default('http://localhost:5173'),
  
  // Test Execution
  ENABLE_TEST_EXECUTION: z.string().transform(val => val === 'true').default('true'),
});

export type Env = z.infer<typeof envSchema>;

let env: Env;

try {
  env = envSchema.parse(process.env);
} catch (error) {
  if (error instanceof z.ZodError) {
    console.error('❌ Invalid environment variables:');
    error.errors.forEach((err) => {
      console.error(`  - ${err.path.join('.')}: ${err.message}`);
    });
    process.exit(1);
  }
  throw error;
}

export { env };

// Made with Bob
