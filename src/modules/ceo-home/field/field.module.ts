import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { CeoHomeFieldController } from './field.controller';

/** CEO Home section 7 "Field": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule],
  controllers: [CeoHomeFieldController],
})
export class CeoHomeFieldModule {}
