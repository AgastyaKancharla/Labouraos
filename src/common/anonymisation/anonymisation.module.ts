import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { AnonymisationService } from './anonymisation.service';
import {
  CANDIDATE_PHOTO_STORAGE,
  sharedCandidatePhotoStorage,
  SupabaseCandidatePhotoStorage,
} from '../../modules/job-seeker/photo-storage';
import { BUSINESS_PHOTO_STORAGE, MemoryBusinessPhotoStorage, SupabaseBusinessPhotoStorage } from '../../modules/business/storefront-photo.storage';

@Global()
@Module({
  imports: [PrismaModule, AuditModule],
  providers: [
    AnonymisationService,
    {
      provide: CANDIDATE_PHOTO_STORAGE,
      useFactory: () =>
        process.env.CANDIDATE_PHOTO_STORAGE_MODE === 'supabase'
          ? new SupabaseCandidatePhotoStorage()
          : sharedCandidatePhotoStorage,
    },
    {
      provide: BUSINESS_PHOTO_STORAGE,
      useFactory: () => (process.env.BUSINESS_PHOTO_STORAGE_MODE === 'supabase' ? new SupabaseBusinessPhotoStorage() : new MemoryBusinessPhotoStorage()),
    },
  ],
  exports: [AnonymisationService, CANDIDATE_PHOTO_STORAGE],
})
export class AnonymisationModule {}
