import { Module } from '@nestjs/common';
import { BackupController } from './backup.controller';
import { BackupService } from './backup.service';
import { StoreExportService } from './store-export.service';

@Module({
  controllers: [BackupController],
  providers: [BackupService, StoreExportService],
})
export class BackupModule {}
