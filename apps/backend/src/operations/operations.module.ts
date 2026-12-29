import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { EdgeOperations } from './edge';
import { GraphOperations } from './graph';
import { NodeOperations } from './node';
import { OperationRegistry } from './registry';
import { WidgetOperations } from './widgets';

@Module({
  imports: [StorageModule],
  providers: [GraphOperations, NodeOperations, EdgeOperations, WidgetOperations, OperationRegistry],
  exports: [OperationRegistry, WidgetOperations],
})
export class OperationsModule {}
