import { Actions } from './actions';
import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { GraphOperations } from './graph';
import { WidgetOperations } from './widgets';

@Module({
  imports: [StorageModule],
  providers: [Actions, GraphOperations, WidgetOperations],
  exports: [Actions, GraphOperations, WidgetOperations],
})
export class OperationsModule {}
