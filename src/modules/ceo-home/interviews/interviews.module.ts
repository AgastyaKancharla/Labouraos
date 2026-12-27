import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { CeoHomeInterviewsController } from './interviews.controller';

/** CEO Home section 5 "Interviews and joinings": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule],
  controllers: [CeoHomeInterviewsController],
})
export class CeoHomeInterviewsModule {}
