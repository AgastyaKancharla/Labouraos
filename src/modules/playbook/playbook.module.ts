import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module';
import { PlaybookController } from './playbook.controller';

@Module({ imports: [PricingModule], controllers: [PlaybookController] })
export class PlaybookModule {}
