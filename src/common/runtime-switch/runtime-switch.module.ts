import { Global, Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RuntimeSwitchClock } from './runtime-switch.clock';
import { RuntimeSwitchController } from './runtime-switch.controller';
import { RuntimeSwitchService } from './runtime-switch.service';

@Global()
@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [RuntimeSwitchController],
  providers: [RuntimeSwitchService, RuntimeSwitchClock],
  exports: [RuntimeSwitchService],
})
export class RuntimeSwitchModule {}
