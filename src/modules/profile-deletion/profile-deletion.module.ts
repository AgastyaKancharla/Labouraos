import { Module } from '@nestjs/common';
import { AuditModule } from '../../common/audit/audit.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { ProfileDeletionController } from './profile-deletion.controller';
import { ProfileDeletionService } from './profile-deletion.service';

/** "Delete profile" and "Ask to delete" (owner, 26 Dec 2026). AnonymisationService comes from the global AnonymisationModule. */
@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [ProfileDeletionController],
  providers: [ProfileDeletionService],
  exports: [ProfileDeletionService],
})
export class ProfileDeletionModule {}
