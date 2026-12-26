import 'reflect-metadata';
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

export async function start(mcpOnly: boolean, port = 3100, caller = demoCaller) {
  @Global()
  @Module({
    imports: mcpOnly ? [McpModule] : [McpModule, WebModule],
    providers: [{ provide: 'Caller', useValue: caller }],
    exports: ['Caller'],
  })
  class LocalDemoModule {}

  const app = await NestFactory.create(LocalDemoModule, { logger: ['error'] });
  await app.listen(port, '127.0.0.1');
  return app;
}

if (require.main === module) {
  start(process.argv.includes('--mcp-only')).then(async app => {
    console.log('Local demo listening at', await app.getUrl());
  });
}
