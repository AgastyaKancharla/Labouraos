import { Body, Controller, Get, HttpCode, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CUSTOMER_API_PREFIX } from '../../common/customer-auth/customer-app.constants';
import { CurrentCustomer, CustomerRoute } from '../../common/customer-auth/customer-auth.decorators';
import { CustomerPrincipal } from '../../common/customer-auth/customer-auth.guard';
import { AppShopCheckService } from './app-shop-check.service';

/** The shop check of a business in the Laboura app (docs/customer-app-api.md §27). 404 FEATURE_OFF while app_interviews is off. */
@Controller(CUSTOMER_API_PREFIX)
export class AppShopCheckController {
  constructor(private readonly shop: AppShopCheckService) {}

  @Get('me/profiles/:profileId/shop-check')
  @CustomerRoute()
  state(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.shop.state(me.accountId, profileId);
  }

  @Post('me/profiles/:profileId/shop-check/places')
  @CustomerRoute()
  @HttpCode(200)
  places(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string, @Body() body: Record<string, unknown>) {
    return this.shop.places(me.accountId, profileId, body);
  }

  /** multipart: photo, captureSource=live_camera, latitude, longitude, accuracyMeters or locationStatus, and placeId + sessionToken + placeName, or mapsLink. */
  @Post('me/profiles/:profileId/shop-check')
  @CustomerRoute()
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 5 * 1024 * 1024 } }))
  submit(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @UploadedFile() photo: { buffer: Buffer } | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.shop.submit(me.accountId, profileId, photo?.buffer, body);
  }

  /** One proof of the business: kind + number as JSON or form fields, or multipart with photo + captureSource=live_camera. */
  @Post('me/profiles/:profileId/shop-check/proof')
  @CustomerRoute()
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 5 * 1024 * 1024 } }))
  giveProof(
    @CurrentCustomer() me: CustomerPrincipal,
    @Param('profileId') profileId: string,
    @UploadedFile() photo: { buffer: Buffer } | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.shop.giveProof(me.accountId, profileId, photo?.buffer, body);
  }

  @Post('me/profiles/:profileId/shop-check/call')
  @CustomerRoute()
  @HttpCode(200)
  askForCall(@CurrentCustomer() me: CustomerPrincipal, @Param('profileId') profileId: string) {
    return this.shop.askForCall(me.accountId, profileId);
  }
}
