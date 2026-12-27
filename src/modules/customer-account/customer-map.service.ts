import { Injectable, Optional } from '@nestjs/common';
import { CUSTOMER_API_PREFIX, GOOGLE_TILE_PATH, mapTiles, ownMapTiles } from '../../common/customer-auth/customer-app.constants';
import { GoogleTilesService } from '../maps-link/google-tiles.service';

export interface AppMap {
  tiles: string;
  credit: string;
  /** Google's own map: only on it may a shop found with Google's search be shown. */
  google: boolean;
}

/** Which map the Laboura app draws now (GET /config `map`): Google's while it can be used, else OpenStreetMap. */
@Injectable()
export class CustomerMapService {
  constructor(@Optional() private readonly google?: GoogleTilesService) {}

  async map(): Promise<AppMap> {
    const base = (process.env.PUBLIC_APP_URL?.trim() ?? '').replace(/\/+$/, '');
    // The app draws pictures from https only.
    if (!ownMapTiles() && this.google && base.startsWith('https://')) {
      const open = await this.google.current().catch(() => null);
      if (open) return { tiles: `${base}/${CUSTOMER_API_PREFIX}/${GOOGLE_TILE_PATH}/{z}/{x}/{y}`, credit: open.credit, google: true };
    }
    return { ...mapTiles(), google: false };
  }
}
