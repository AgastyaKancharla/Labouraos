import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { CeoHomeMoneyController } from './money.controller';

/** CEO Home section 6 "Money detail": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule],
  controllers: [CeoHomeMoneyController],
})
export class CeoHomeMoneyModule {}
