import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { CeoHomeQualityController } from './quality.controller';

/** CEO Home section 8 "Quality and system": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule],
  controllers: [CeoHomeQualityController],
})
export class CeoHomeQualityModule {}
