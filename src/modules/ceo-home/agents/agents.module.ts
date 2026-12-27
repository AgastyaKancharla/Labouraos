import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { CeoHomeAgentsController } from './agents.controller';

/** CEO Home section 2 "Agents": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule],
  controllers: [CeoHomeAgentsController],
})
export class CeoHomeAgentsModule {}
