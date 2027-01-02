import 'reflect-metadata';
import { OperationsModule } from './operations/operations.module';
import { LaunchController } from './web/launch.controller';
import type { Request, Response, NextFunction } from 'express';
import { Global, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import { User } from './models/user';
import { ALLOWED_ORIGINS, localCaller, HOST, MCP_PATH, PORT } from './config';
import { McpModule } from './mcp/mcp.module';
import { Users } from './storage/postgres/users';
import { WebModule } from './web/web.module';

export async function start(mcpOnly: boolean, port = PORT, caller: User | null = localCaller) {
  @Global()
  @Module({
    imports: [OperationsModule, McpModule, ...(mcpOnly ? [] : [WebModule])],
    controllers: [LaunchController],
    providers: [{ provide: User, useValue: caller }],
    exports: [User],
  })
  class LocalModule {}

  const app = await NestFactory.create<NestExpressApplication>(LocalModule, { logger: ['error'] });
  app.enableCors({ origin: ALLOWED_ORIGINS });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!caller) return res.sendStatus(401);
    if (req.headers.origin && !ALLOWED_ORIGINS.includes(req.headers.origin))
      return res.sendStatus(403);
    if (req.path === MCP_PATH && req.method === 'GET')
      return res.set('Allow', 'POST, OPTIONS').sendStatus(405);
    next();
  });
  app.useBodyParser('json', { limit: '5mb' });
  try {
    await app.init();
    if (caller) await app.get(Users).register(caller.userId);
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
