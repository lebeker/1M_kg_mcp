import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { DummySearch } from '../testing/dummy-search';
import { SearchProvider } from './search';
import { GraphOperations } from './graph';
import { WidgetOperations } from './widgets';

@Module({
  imports: [StorageModule],
  providers: [
    GraphOperations, WidgetOperations,
    // TEMPORARY: exercise the demo API until a real search backend is connected.
    // DummySearch cannot establish semantic relevance or pass the M3 quality check.
    { provide: SearchProvider, useClass: DummySearch },
  ],
  exports: [GraphOperations, WidgetOperations],
})
export class OperationsModule {}
