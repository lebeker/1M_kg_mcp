import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { GraphOperations } from './graph';
import { WidgetOperations } from './widgets';

@Module({
  imports: [StorageModule],
  providers: [GraphOperations, WidgetOperations],
  exports: [GraphOperations, WidgetOperations],
})
export class OperationsModule {}
