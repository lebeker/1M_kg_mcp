import { InputResolver } from './binding';
import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { EdgeOperations } from './edge';
import { GraphOperations } from './graph';
import { NodeOperations } from './node';
import { OperationRegistry } from './registry';
import { SearchOperations } from './search';
import { TemplateOperations } from './templates';
import { WidgetOperations } from './widgets';

@Module({
  imports: [StorageModule],
  providers: [TemplateOperations, InputResolver, GraphOperations, NodeOperations, EdgeOperations,
    SearchOperations, WidgetOperations, OperationRegistry],
  exports: [TemplateOperations, OperationRegistry, WidgetOperations],
})
export class OperationsModule {}
