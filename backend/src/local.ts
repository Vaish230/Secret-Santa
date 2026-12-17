import { createServer } from 'node:http';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { loadEnv } from './config/env';
import { handler } from './modules/health/health.handler';

try {
  process.loadEnvFile();
} catch {
  // .env is optional; defaults apply
}
const env = loadEnv();

createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', env.ALLOWED_ORIGIN);
  if (req.method !== 'GET' || req.url !== '/health') {
    res.writeHead(404).end();
    return;
  }
  const result = await handler({} as APIGatewayProxyEventV2);
  res
    .writeHead(result.statusCode ?? 200, result.headers as Record<string, string>)
    .end(result.body);
}).listen(env.PORT, () => console.log(`API on http://localhost:${env.PORT}`));
