import { Module } from '@nestjs/common';
import { NotificationModule } from '../notification/notification.module';
import { RegisterForAgentController } from './register-for-agent.controller';
import { RegisterForAgentService } from './register-for-agent.service';

@Module({
  imports: [NotificationModule],
  controllers: [RegisterForAgentController],
  providers: [RegisterForAgentService],
  exports: [RegisterForAgentService],
})
export class RegisterForAgentModule {}
