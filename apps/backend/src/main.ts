import 'reflect-metadata';
import type { Request, Response, NextFunction } from 'express';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Caller } from './graph';
import { McpModule } from './mcp';
import { WebModule } from './web';

const demoCaller: Caller = {
  userId: 'demo-reader',
  grants: [
    { graphId: 'biology', permission: 'read' },
    { graphId: 'materials', permission: 'read' },
  ],
};

export async function start(mcpOnly: boolean, port = 3100, caller: Caller | null = demoCaller) {
  @Global()
  @Module({
    imports: mcpOnly ? [McpModule] : [McpModule, WebModule],
    providers: [{ provide: 'Caller', useValue: caller }],
    exports: ['Caller'],
  })
  class LocalDemoModule {}

  const app = await NestFactory.create(LocalDemoModule, { logger: ['error'] });
  app.enableCors({ origin: 'http://localhost:8080' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!caller) return res.sendStatus(401);
    if (req.headers.origin && !['http://localhost:8080', 'http://127.0.0.1:5186'].includes(req.headers.origin))
      return res.sendStatus(403);
    if (req.path === '/mcp' && req.method === 'GET')
      return res.set('Allow', 'POST, OPTIONS').sendStatus(405);
    next();
  });
  await app.listen(port, '127.0.0.1');
  return app;
}

if (require.main === module) {
  start(process.argv.includes('--mcp-only'), 3100,
    process.argv.includes('--hosted') ? null : demoCaller).then(async app => {
    console.log('Listening at', await app.getUrl());
  });
}
