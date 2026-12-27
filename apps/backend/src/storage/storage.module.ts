import { Module } from '@nestjs/common';
import { MemoryStorage } from './memory.storage';
import { Storage } from './storage';

@Module({
  providers: [{ provide: Storage, useClass: MemoryStorage }],
  exports: [Storage],
})
export class StorageModule {}
