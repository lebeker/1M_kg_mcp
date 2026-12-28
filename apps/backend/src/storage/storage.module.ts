import { Postgres } from './postgres/client';
import { Module } from '@nestjs/common';
import { PersistentStorage } from './persistent.storage';
import { Storage } from './storage';

@Module({
  providers: [Postgres, { provide: Storage, useClass: PersistentStorage }],
  exports: [Storage],
})
export class StorageModule {}
