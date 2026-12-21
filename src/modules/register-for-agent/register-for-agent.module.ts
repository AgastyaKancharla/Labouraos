import { Module } from '@nestjs/common';
import { NotificationModule } from '../notification/notification.module';
import { RegisterForAgentService } from './register-for-agent.service';

@Module({
  imports: [NotificationModule],
  providers: [RegisterForAgentService],
  exports: [RegisterForAgentService],
})
export class RegisterForAgentModule {}
