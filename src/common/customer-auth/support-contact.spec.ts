import { supportContact } from './customer-app.constants';
import { CustomerAuthController } from '../../modules/customer-account/customer-auth.controller';

/** "Contact Laboura" in the app (owner, 7 Dec 2026): GET /customer-api/v1/config → support. */
describe('supportContact', () => {
  it('is null for both when nothing is set', () => {
    expect(supportContact({})).toEqual({ phone: null, email: null, whatsapp: null });
  });

  it('takes a phone number with +, spaces or dashes and a plain email', () => {
    expect(supportContact({ SUPPORT_PHONE: ' +91 80 4567-8900 ', SUPPORT_EMAIL: 'help@laboura.com' })).toEqual({
      phone: '+91 80 4567-8900',
      email: 'help@laboura.com',
      whatsapp: null,
    });
    expect(supportContact({ SUPPORT_PHONE: '18001234567' }).phone).toBe('18001234567');
  });

  it('treats a value that is not a phone number or an email as unset', () => {
    expect(supportContact({ SUPPORT_PHONE: 'call us', SUPPORT_EMAIL: 'not-an-email' })).toEqual({ phone: null, email: null, whatsapp: null });
    expect(supportContact({ SUPPORT_PHONE: '12345' }).phone).toBeNull();
    expect(supportContact({ SUPPORT_PHONE: '+91 98765 43210 ext 4' }).phone).toBeNull();
    expect(supportContact({ SUPPORT_EMAIL: 'a b@laboura.com' }).email).toBeNull();
  });

  it('carries Laboura\'s WhatsApp number for "Chat on WhatsApp" (Contact us, 21 Dec 2026)', () => {
    expect(supportContact({ WHATSAPP_DISPLAY_NUMBER: '98765 43210' }).whatsapp).toBe('919876543210');
    expect(supportContact({ WHATSAPP_DISPLAY_NUMBER: '+91 98765-43210' }).whatsapp).toBe('919876543210');
    expect(supportContact({ WHATSAPP_DISPLAY_NUMBER: '12345' }).whatsapp).toBeNull();
    expect(supportContact({ WHATSAPP_DISPLAY_NUMBER: '' }).whatsapp).toBeNull();
  });

  it('is on the public config answer', async () => {
    const before = { phone: process.env.SUPPORT_PHONE, email: process.env.SUPPORT_EMAIL, whatsapp: process.env.WHATSAPP_DISPLAY_NUMBER };
    process.env.SUPPORT_PHONE = '+91 80 4567 8900';
    delete process.env.SUPPORT_EMAIL;
    delete process.env.WHATSAPP_DISPLAY_NUMBER;
    try {
      const config = await new CustomerAuthController({} as never, {} as never).config();
      expect(config.support).toEqual({ phone: '+91 80 4567 8900', email: null, whatsapp: null });
    } finally {
      if (before.phone === undefined) delete process.env.SUPPORT_PHONE;
      else process.env.SUPPORT_PHONE = before.phone;
      if (before.email !== undefined) process.env.SUPPORT_EMAIL = before.email;
      if (before.whatsapp !== undefined) process.env.WHATSAPP_DISPLAY_NUMBER = before.whatsapp;
    }
  });
});
