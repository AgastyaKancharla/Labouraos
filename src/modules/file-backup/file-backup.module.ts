import { Module } from '@nestjs/common';
import { FileBackupService } from './file-backup.service';

@Module({
  providers: [FileBackupService],
  exports: [FileBackupService],
})
export class FileBackupModule {}
