import { RealWhatsAppProvider } from '../common/whatsapp/real-whatsapp.provider';
import { TEMPLATES_AWAITING_APPROVAL, WHATSAPP_TEMPLATES } from '../modules/message/whatsapp-templates';

/**
 * `npm run whatsapp:status`: where every template of ours stands at Meta. Read only: it lists templates and sends nothing.
 * Needs the WhatsApp variables of the server (WHATSAPP_BUSINESS_ACCOUNT_ID and the access token).
 */
async function main() {
  const rows = await new RealWhatsAppProvider().templateStatuses();
  const byName = new Map(rows.map((r) => [r.name, r]));
  for (const name of Object.keys(WHATSAPP_TEMPLATES)) {
    const status = byName.get(name)?.status ?? 'NOT SUBMITTED';
    const held = TEMPLATES_AWAITING_APPROVAL.has(name) ? '  (held in the code as not approved)' : '';
    console.log(`${name.padEnd(36)} ${status}${held}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
