import { Module } from '@nestjs/common';
import { MemoryStorage } from '../testing/memory.storage';
import { loadKgGraph } from '../testing/load-kg-graph';
import biology from '../testing/fixtures/biology.json';
import materials from '../testing/fixtures/materials.json';
import { Storage } from './storage';

@Module({
  providers: [{
    provide: Storage,
    // TEMPORARY: seed the local M1–M5 demo from test fixtures so it runs without a DB.
    // Remove this factory and the testing imports when M6 wires persistent storage.
    useFactory: () => new MemoryStorage(new Map([
      ['biology', loadKgGraph('biology', biology)],
      ['materials', loadKgGraph('materials', materials)],
    ])),
  }],
  exports: [Storage],
})
export class StorageModule {}
