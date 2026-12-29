import 'reflect-metadata';
import type { Request, Response, NextFunction } from 'express';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CALLER, Caller } from './models/caller';
import { ALLOWED_ORIGINS, localCaller, HOST, MCP_PATH, PORT } from './config';
import { McpModule } from './mcp/mcp.module';
import { Storage } from './storage/storage';
import { WebModule } from './web/web.module';

export async function start(mcpOnly: boolean, port = PORT, caller: Caller | null = localCaller) {
  @Global()
  @Module({
    imports: mcpOnly ? [McpModule] : [McpModule, WebModule],
    providers: [{ provide: CALLER, useValue: caller }],
    exports: [CALLER],
  })
  class LocalModule {}

  const app = await NestFactory.create(LocalModule, { logger: ['error'] });
  app.enableCors({ origin: ALLOWED_ORIGINS });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!caller) return res.sendStatus(401);
    if (req.headers.origin && !ALLOWED_ORIGINS.includes(req.headers.origin))
      return res.sendStatus(403);
    if (req.path === MCP_PATH && req.method === 'GET')
      return res.set('Allow', 'POST, OPTIONS').sendStatus(405);
    next();
  });
  try {
    await app.init();
    if (caller) await app.get(Storage).registerUser(caller.userId);
    await app.listen(port, HOST);
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}

if (require.main === module) {
  start(process.argv.includes('--mcp-only'), PORT,
    process.argv.includes('--hosted') ? null : localCaller).then(async app => {
    console.log('Listening at', await app.getUrl());
  });
}
