import { diagnoseSecureQrSignature, parseSecureQr } from './secure-qr.parser';
import { loadUidaiCertificates } from './uidai-certificates';
import { UIDAI_SAMPLE_SECURE_QR } from './testing/uidai-sample-qr';

describe('Aadhaar QR signature diagnosis (29 Nov: say why a real card fails, with no personal data)', () => {
  const keys = loadUidaiCertificates();
  const parsed = parseSecureQr(UIDAI_SAMPLE_SECURE_QR);

  it("on UIDAI's sample: only the 2017 key made the signature, with SHA-256 over the bytes we check", () => {
    const d = diagnoseSecureQrSignature(parsed, keys);
    expect(d.version).toBeNull();
    expect(d.issuedOn).toBe('2019-03-08');
    const byName = Object.fromEntries(d.keys.map((k) => [k.name, k]));
    expect(byName['uidai_prod_cdup.pem']).toMatchObject({ keyMadeIt: true, hash: 'sha256', hashMatches: { before_signature: true } });
    for (const other of ['uidai_offline_publickey_17022026.pem', 'uidai_offline_publickey_2026.pem', 'uidai_offline_publickey_26022021.pem']) {
      expect(byName[other]).toMatchObject({ keyMadeIt: false, hash: null });
    }
  });

  it('changed bytes: the key still made the signature but the hash no longer matches (tells a format change apart)', () => {
    const changed = Buffer.from(parsed.signedData);
    changed[10] ^= 0xff;
    const d = diagnoseSecureQrSignature({ ...parsed, signedData: changed }, keys);
    expect(d.keys.find((k) => k.name === 'uidai_prod_cdup.pem')).toMatchObject({ keyMadeIt: true, hashMatches: { before_signature: false } });
  });

  it('holds nothing personal: no name, birth date, reference digits or address', () => {
    const text = JSON.stringify(diagnoseSecureQrSignature(parsed, keys));
    for (const personal of [parsed.name, parsed.dateOfBirth, parsed.referenceLast4, 'Krishna', '110051']) {
      expect(text).not.toContain(personal);
    }
  });
});
