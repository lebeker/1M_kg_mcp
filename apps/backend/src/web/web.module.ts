import { Module } from '@nestjs/common';
import { OperationsModule } from '../operations/operations.module';
import { WebController } from './web.controller';

@Module({ imports: [OperationsModule], controllers: [WebController] })
export class WebModule {}
