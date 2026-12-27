import { Module } from '@nestjs/common';
import { OperationsModule } from '../operations/operations.module';
import { McpController } from './mcp.controller';

@Module({ imports: [OperationsModule], controllers: [McpController] })
export class McpModule {}
