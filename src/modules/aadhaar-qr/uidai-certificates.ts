import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TrustedKey, trustedKeyFromPem } from './secure-qr.parser';
import { isTestSetup } from '../../common/customer-auth/customer-otp-test-mode';
import { anyLiveVendor } from '../../common/otp/otp-test-mode';

/**
 * UIDAI's public certificates for the Aadhaar Secure QR check, committed in
 * ./certs (one .pem per key). nest-cli.json's "assets" copies them next to the
 * compiled code. A QR passes when its signature matches any of them.
 *
 * UIDAI changes its signing key every few years and cards printed with an
 * older key stay valid, so never delete an old certificate; add the new one:
 *   1. Download the newest "Offline e-KYC" / "Secure QR Code" certificate from
 *      UIDAI's developer section ("UIDAI Certificate Details").
 *   2. If it is binary (DER), make it PEM:
 *      openssl x509 -inform der -in uidai_offline_publickey_<date>.cer -out uidai_offline_publickey_<date>.pem
 *   3. Check its fingerprint against UIDAI's
 *      (openssl x509 -in <file>.pem -noout -fingerprint -sha256), put it in
 *      ./certs, add it to the table below and pin its fingerprint in secure-qr.parser.spec.ts, deploy.
 * An expired certificate still checks the signatures it made; the dates only
 * say when UIDAI stopped signing new codes with it.
 *
 * 29 Nov 2026 (owner testing): a real card and an e-Aadhaar from Sep 2022 failed because the Secure QR
 * is signed by UIDAI's "Digital Signature" (document signer) keys, and we only held the 2017–2020 one of
 * that family; the others were "Offline e-KYC" keys. The whole official set is now here. Every file was
 * checked against UIDAI's own server (backend.uidai.gov.in, linked from uidai.gov.in/en/data-and-download):
 * same SHA-256 fingerprint.
 *
 * UIDAI Digital Signature (signs the Secure QR on cards, PVC cards, e-Aadhaar, mAadhaar):
 *   uidai_prod_cdup.pem                   "DS UNIQUE IDENTIFICATION AUTHORITY OF INDIA 4", 2017-06-08 → 2020-06-07
 *     SHA-256 FC:F3:1A:3F:89:21:16:15:EB:D5:D4:49:AC:33:D8:D3:81:F6:54:D2:E2:D1:50:37:D5:CC:8D:4A:EB:72:F8:36
 *     (UIDAI also publishes the same certificate as uidai_auth_sign_prod.cer)
 *   uidai_auth_sign_prod_2023.pem         "DS UIDAI 01", 2020-05-27 → 2023-05-27
 *     SHA-256 7F:72:17:58:2A:4D:7D:71:1C:4C:A4:16:8E:B2:22:57:3B:DF:08:4A:7A:DE:D8:F8:D0:C8:5C:47:A5:45:92:3B
 *   uidai_auth_sign_Prod_2026.pem         CN "UIDAI", 2023-04-28 → 2026-04-28
 *     SHA-256 BE:77:4A:BF:3D:E0:6E:5C:FB:A6:82:D3:E0:6D:00:0D:95:FF:6C:C3:CE:72:B3:9C:18:A1:9F:E5:7D:C8:17:FD
 * UIDAI "Secure QR Code" certificate:
 *   uidai_12_06_18_cer.pem                "DS UNIQUE IDENTIFICATION AUTHORITY OF INDIA 7", → 2021-06-07
 *     SHA-256 49:E2:98:53:22:43:CE:28:E2:63:3A:7E:4F:40:3D:9C:A7:8C:BF:DA:8B:3B:BD:E7:03:24:83:72:73:BA:4D:31
 * UIDAI Offline e-KYC (the 2026–2029 one, "DS … 06", also signs e-Aadhaar made since Feb 2026):
 *   uidai_offline_publickey_26022019.pem  "… 03", → 2019-04-09
 *     SHA-256 35:57:5C:63:C7:21:06:E8:03:51:10:04:F9:4B:FD:A5:49:52:B2:CF:21:84:C3:CE:1A:AD:61:F1:96:4C:58:D0
 *   uidai_offline_publickey_29032019.pem  "… 04", → 2021-02-28
 *     SHA-256 E0:F5:59:6D:2C:48:E1:9F:9C:C1:84:BC:CD:E7:12:9E:2D:89:87:F9:05:C7:3B:87:D1:85:1C:35:C6:22:D8:52
 *   uidai_offline_publickey_26022021.pem  "… 05", 2021-02-26 → 2024-02-27
 *     SHA-256 E0:F0:F8:69:D3:2E:FC:7E:80:FA:E2:22:37:17:A5:6D:CF:8B:61:6F:82:0B:54:2A:49:E5:BD:5A:BF:1C:0F:7D
 *   uidai_offline_publickey_17022026.pem  "… 05", 2024-02-21 → 2026-02-16
 *     SHA-256 00:57:3C:69:2C:F0:4F:BE:E1:13:AE:5F:D5:2F:2A:65:4D:36:1B:F8:EE:4D:06:C4:60:08:90:6B:36:DF:81:69
 *   uidai_offline_publickey_2026.pem      "DS Unique Identification Authority of India 06", 2026-02-03 → 2029-02-03
 *     SHA-256 E0:30:4B:9E:61:EE:36:40:EC:DD:AE:2D:B4:B6:17:F2:E2:67:8F:57:DB:C2:82:6C:2F:86:AC:5C:04:F2:77:DF
 *
 * The spec pins each file's SHA-256 (secure-qr.parser.spec.ts): adding a certificate means adding its
 * fingerprint there too.
 */
export const UIDAI_CERTIFICATE_DIR = join(__dirname, 'certs');

export function loadUidaiCertificates(dir: string = UIDAI_CERTIFICATE_DIR): TrustedKey[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((file) => file.endsWith('.pem')).sort();
  } catch {
    return [];
  }
  return files.map((file) => trustedKeyFromPem(file, readFileSync(join(dir, file), 'utf8')));
}

/** The production setting with the confirmed certificate fingerprints (render.yaml, DEPLOY.md). */
export const UIDAI_CERT_FINGERPRINTS_SETTING = 'UIDAI_CERT_FINGERPRINTS';


function normaliseFingerprint(value: string): string {
  return value.replace(/[^0-9a-f]/gi, '').toUpperCase();
}

/**
 * Production boot check (go-live checklist, DEPLOY.md): at least one UIDAI
 * certificate must load, and UIDAI_CERT_FINGERPRINTS — the SHA-256
 * fingerprints the owner confirmed against UIDAI's own page, comma-separated —
 * must list exactly the certificates in ./certs. So a certificate can't be
 * added, swapped or left unconfirmed without someone writing its fingerprint
 * into the live settings. The test setup (LABOURA_SETUP=test, made-up data
 * only — render.free.yaml) doesn't need the setting, unless a real vendor is
 * configured (then it is not a test setup). Every loaded key must be a
 * certificate with a fingerprint. Does nothing outside production.
 */
export function assertUidaiCertificatesPinned(env: NodeJS.ProcessEnv = process.env, dir: string = UIDAI_CERTIFICATE_DIR): void {
  if (env.NODE_ENV !== 'production') return;
  const keys = loadUidaiCertificates(dir);
  if (!keys.length) throw new Error(`Refusing to start in production: no UIDAI certificate loaded from ${dir} (the Aadhaar QR check would call every card tampered)`);
  // Only X.509 certificates (each has a fingerprint to confirm); a bare public key can't be pinned.
  const unpinnable = keys.filter((k) => !k.fingerprint256).map((k) => k.name);
  if (unpinnable.length) throw new Error(`Refusing to start in production: ${unpinnable.join(', ')} in ${dir} is not an X.509 certificate with a fingerprint`);
  // The test setup (made-up data) doesn't pin — but never once a real vendor is configured.
  if (isTestSetup(env) && !anyLiveVendor(env)) return;
  const setting = (env[UIDAI_CERT_FINGERPRINTS_SETTING] ?? '').trim();
  const loaded = keys.map((k) => k.fingerprint256).filter((f): f is string => Boolean(f)).map(normaliseFingerprint).sort();
  const pinned = [...new Set(setting.split(',').map((f) => normaliseFingerprint(f)).filter(Boolean))].sort();
  if (!pinned.length) {
    throw new Error(
      'Refusing to start in production: UIDAI_CERT_FINGERPRINTS is not set. Do the go-live check in DEPLOY.md ' +
        "(compare each UIDAI certificate's SHA-256 with UIDAI's page) and set it to those fingerprints, comma-separated, on the web service and the worker.",
    );
  }
  if (pinned.length !== loaded.length || pinned.some((f, i) => f !== loaded[i])) {
    throw new Error(
      'Refusing to start in production: UIDAI_CERT_FINGERPRINTS does not match the UIDAI certificates in the code. ' +
        `In the code: ${keys.map((k) => `${k.name} ${k.fingerprint256}`).join('; ')}. Confirm the new one against UIDAI's page (DEPLOY.md) and update the setting.`,
    );
  }
}
