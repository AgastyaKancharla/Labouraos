import { Controller, Get, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CUSTOMER_API_PREFIX, GOOGLE_TILE_PATH } from '../../common/customer-auth/customer-app.constants';
import { Public } from '../../common/rbac/public.decorator';
import { GoogleTilesService } from '../maps-link/google-tiles.service';

const whole = (text: string) => (/^\d{1,7}$/.test(text) ? Number(text) : Number.NaN);

/** One picture of Google's map for the Laboura app. Nothing about the person is read, kept or sent to Google. */
@Controller(CUSTOMER_API_PREFIX)
export class CustomerMapController {
  constructor(private readonly tiles: GoogleTilesService) {}

  @Get(`${GOOGLE_TILE_PATH}/:z/:x/:y`)
  @Public('A picture of a public map; no personal data; limited per address and by a daily cap')
  async tile(@Param('z') z: string, @Param('x') x: string, @Param('y') y: string, @Res() res: Response): Promise<void> {
    const picture = await this.tiles.tile(whole(z), whole(x), whole(y));
    if (!picture) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', picture.type);
    res.setHeader('Cache-Control', picture.cache);
    res.end(picture.body);
  }
}
