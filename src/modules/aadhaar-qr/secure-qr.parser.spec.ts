import { sign, X509Certificate } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, gzipSync } from 'node:zlib';
import { decode as decodeJpeg } from 'jpeg-js';
import {
  areaAndPincode,
  isAdultOn,
  maskedAadhaarReference,
  MAX_QR_TEXT_LENGTH,
  newestCertificateEnd,
  parseQrDateOfBirth,
  parseSecureQr,
  phoneLinkStatus,
  qrIssuedAt,
  SecureQrError,
  verifySecureQrSignature,
} from './secure-qr.parser';
import { checkIdName } from './id-name-check';
import { jpeg2000Diagnosis, jpeg2000ToJpeg } from './qr-photo';
import { loadUidaiCertificates, UIDAI_CERTIFICATE_DIR } from './uidai-certificates';
import { buildSecureQr, bytesToDecimal, secureQrSignedBytes, secureQrText, SYNTHETIC_J2K_PHOTO, SYNTHETIC_JP2_PHOTO, testSigner } from './testing/secure-qr.fixtures';
import { UIDAI_SAMPLE_SECURE_QR } from './testing/uidai-sample-qr';

const signer = testSigner();
const other = testSigner('other');

/** A copy of a single-tile codestream with its tile-part length (Psot) set to 0. */
function withPsotZero(codestream: Buffer): Buffer {
  const copy = Buffer.from(codestream);
  const sot = copy.indexOf(Buffer.from([0xff, 0x90]));
  copy.writeUInt32BE(0, sot + 6);
  return copy;
}

/** A copy of a codestream with one more main-header marker segment just before the first tile-part (SOT). */
function withMainHeaderSegment(codestream: Buffer, segment: Buffer): Buffer {
  const sot = codestream.indexOf(Buffer.from([0xff, 0x90]));
  return Buffer.concat([codestream.subarray(0, sot), segment, codestream.subarray(sot)]);
}

function failure(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof SecureQrError) return error.code;
    throw error;
  }
  throw new Error('expected a SecureQrError');
}

describe('Aadhaar Secure QR parser (guide: an in-house check, no outside company)', () => {
  describe("UIDAI's own sample QR", () => {
    const parsed = parseSecureQr(UIDAI_SAMPLE_SECURE_QR);

    it("passes UIDAI's digital signature with the committed UIDAI certificates", () => {
      const keys = loadUidaiCertificates();
      expect(keys.map((k) => k.name)).toEqual([
        'uidai_12_06_18_cer.pem',
        'uidai_auth_sign_Prod_2026.pem',
        'uidai_auth_sign_prod_2023.pem',
        'uidai_offline_publickey_17022026.pem',
        'uidai_offline_publickey_2026.pem',
        'uidai_offline_publickey_26022019.pem',
        'uidai_offline_publickey_26022021.pem',
        'uidai_offline_publickey_29032019.pem',
        'uidai_prod_cdup.pem',
      ]);
      expect(verifySecureQrSignature(parsed, keys)?.name).toBe('uidai_prod_cdup.pem');
    });

    it('trusts exactly the pinned UIDAI certificates (a swapped or extra file fails here)', () => {
      const pinned: Record<string, { sha256: string; validTo: string }> = {
        'uidai_12_06_18_cer.pem': { sha256: '49:E2:98:53:22:43:CE:28:E2:63:3A:7E:4F:40:3D:9C:A7:8C:BF:DA:8B:3B:BD:E7:03:24:83:72:73:BA:4D:31', validTo: '2021-06-07T13:59:01.000Z' },
        'uidai_auth_sign_Prod_2026.pem': { sha256: 'BE:77:4A:BF:3D:E0:6E:5C:FB:A6:82:D3:E0:6D:00:0D:95:FF:6C:C3:CE:72:B3:9C:18:A1:9F:E5:7D:C8:17:FD', validTo: '2026-04-28T09:40:46.000Z' },
        'uidai_auth_sign_prod_2023.pem': { sha256: '7F:72:17:58:2A:4D:7D:71:1C:4C:A4:16:8E:B2:22:57:3B:DF:08:4A:7A:DE:D8:F8:D0:C8:5C:47:A5:45:92:3B', validTo: '2023-05-27T05:03:05.000Z' },
        'uidai_offline_publickey_17022026.pem': { sha256: '00:57:3C:69:2C:F0:4F:BE:E1:13:AE:5F:D5:2F:2A:65:4D:36:1B:F8:EE:4D:06:C4:60:08:90:6B:36:DF:81:69', validTo: '2026-02-16T22:27:40.000Z' },
        'uidai_offline_publickey_2026.pem': { sha256: 'E0:30:4B:9E:61:EE:36:40:EC:DD:AE:2D:B4:B6:17:F2:E2:67:8F:57:DB:C2:82:6C:2F:86:AC:5C:04:F2:77:DF', validTo: '2029-02-03T17:28:36.000Z' },
        'uidai_offline_publickey_26022019.pem': { sha256: '35:57:5C:63:C7:21:06:E8:03:51:10:04:F9:4B:FD:A5:49:52:B2:CF:21:84:C3:CE:1A:AD:61:F1:96:4C:58:D0', validTo: '2019-04-09T21:19:05.000Z' },
        'uidai_offline_publickey_26022021.pem': { sha256: 'E0:F0:F8:69:D3:2E:FC:7E:80:FA:E2:22:37:17:A5:6D:CF:8B:61:6F:82:0B:54:2A:49:E5:BD:5A:BF:1C:0F:7D', validTo: '2024-02-27T00:27:11.000Z' },
        'uidai_offline_publickey_29032019.pem': { sha256: 'E0:F5:59:6D:2C:48:E1:9F:9C:C1:84:BC:CD:E7:12:9E:2D:89:87:F9:05:C7:3B:87:D1:85:1C:35:C6:22:D8:52', validTo: '2021-02-28T17:34:36.000Z' },
        'uidai_prod_cdup.pem': { sha256: 'FC:F3:1A:3F:89:21:16:15:EB:D5:D4:49:AC:33:D8:D3:81:F6:54:D2:E2:D1:50:37:D5:CC:8D:4A:EB:72:F8:36', validTo: '2020-06-07T10:46:26.000Z' },
      };
      const files = readdirSync(UIDAI_CERTIFICATE_DIR).filter((f) => f.endsWith('.pem')).sort();
      expect(files).toEqual(Object.keys(pinned).sort());
      for (const file of files) {
        const cert = new X509Certificate(readFileSync(join(UIDAI_CERTIFICATE_DIR, file)));
        expect({ file, sha256: cert.fingerprint256, validTo: new Date(cert.validTo).toISOString() }).toEqual({ file, ...pinned[file] });
        // UIDAI's own certificates: "DS UNIQUE IDENTIFICATION AUTHORITY OF INDIA …", "DS UIDAI 01" or CN UIDAI, O UIDAI.
        expect(cert.subject).toMatch(/O=(UIDAI|UNIQUE IDENTIFICATION AUTHORITY OF INDIA)/i);
      }
      // The newest one sets when a card is "newer than our check supports" (cert_missing, not tampered).
      expect(newestCertificateEnd(loadUidaiCertificates())?.toISOString()).toBe('2029-02-03T17:28:36.000Z');
    });

    it('reads the fields in UIDAI order (older layout with the hashes before the signature)', () => {
      expect(parsed.version).toBeNull();
      expect(parsed.emailMobileIndicator).toBe(3);
      expect(parsed.referenceLast4).toBe('2697');
      expect(parsed.referenceTimestamp).toBe('20190308114407437');
      expect(parsed.name).toBe('Sumit Kumar');
      expect(parsed.dateOfBirth).toBe('01-01-1984');
      expect(parsed.gender).toBe('M');
      expect(areaAndPincode(parsed.address)).toEqual({ area: 'Krishna Nagar', pincode: '110051' });
      expect(parsed.mobileHash).toHaveLength(32);
      expect(parsed.emailHash).toHaveLength(32);
      expect(qrIssuedAt(parsed)?.toISOString()).toBe('2019-03-08T06:14:07.437Z');
    });

    it('decodes its JPEG 2000 photo into a JPEG', () => {
      expect(parsed.photo.subarray(0, 4).toString('hex')).toBe('ff4fff51');
      const jpeg = jpeg2000ToJpeg(parsed.photo);
      expect(jpeg?.subarray(0, 3).toString('hex')).toBe('ffd8ff');
    });

    // 3 Dec 2026: the diagnosis says where it stops, with no personal data (no pixels, no text).
    it('diagnoses a photo: parsed for a real codestream, no marker or decode error otherwise', () => {
      expect(jpeg2000Diagnosis(parsed.photo)).toMatchObject({ stage: 'parsed', j2kAt: 0, width: expect.any(Number), height: expect.any(Number) });
      expect(jpeg2000Diagnosis(Buffer.from('not a photo'))).toMatchObject({ stage: 'no_jpeg2000_marker', jp2At: -1, j2kAt: -1 });
      const broken = Buffer.concat([parsed.photo.subarray(0, 40)]);
      expect(['decode_failed', 'parsed']).toContain(jpeg2000Diagnosis(broken).stage);
      expect(JSON.stringify(jpeg2000Diagnosis(parsed.photo))).not.toMatch(/Sumit|Kumar/);
    });

    it('fails the signature check when one byte is changed', () => {
      const tampered = Buffer.from(parsed.signedData);
      tampered[40] ^= 1;
      expect(verifySecureQrSignature({ signedData: tampered, signature: parsed.signature }, loadUidaiCertificates())).toBeNull();
    });
  });

  describe('synthetic signed QR (test key, UIDAI byte layout)', () => {
    it('passes with the right key and fails with any other key', () => {
      const parsed = parseSecureQr(buildSecureQr(signer));
      expect(verifySecureQrSignature(parsed, [signer.trusted])?.name).toBe('test-key');
      expect(verifySecureQrSignature(parsed, [other.trusted])).toBeNull();
      // more than one key: rotation
      expect(verifySecureQrSignature(parsed, [other.trusted, signer.trusted])?.name).toBe('test-key');
    });

    it('fails when the name, the date of birth or the photo is edited after signing', () => {
      const signed = secureQrSignedBytes({ name: 'Kavya Ramesh' });
      const signature = sign('sha256', signed, signer.privateKey);
      const edited = Buffer.from(signed.toString('latin1').replace('Kavya Ramesh', 'Kavya Rameshh'), 'latin1');
      const fake = parseSecureQr(secureQrText(edited, signer, { signature }));
      expect(fake.name).toBe('Kavya Rameshh');
      expect(verifySecureQrSignature(fake, [signer.trusted])).toBeNull();

      const photoEdited = Buffer.from(signed);
      photoEdited[photoEdited.length - 10] ^= 0xff;
      expect(verifySecureQrSignature(parseSecureQr(secureQrText(photoEdited, signer, { signature })), [signer.trusted])).toBeNull();
    });

    it('reads the photo bytes exactly (older layout, mobile + email hashes after the photo)', () => {
      const parsed = parseSecureQr(buildSecureQr(signer, { indicator: 3 }));
      expect(parsed.photo.equals(SYNTHETIC_JP2_PHOTO)).toBe(true);
      expect(jpeg2000ToJpeg(parsed.photo)?.subarray(0, 2).toString('hex')).toBe('ffd8');
    });

    it('reads the newer layout: version marker, mobile last 4 digits, photo up to the signature', () => {
      const parsed = parseSecureQr(buildSecureQr(signer, { version: 'V2', mobile: '9876500001' }));
      expect(parsed.version).toBe('V2');
      expect(parsed.mobileLast4).toBe('0001');
      expect(parsed.mobileHash).toBeNull();
      expect(parsed.photo.equals(SYNTHETIC_JP2_PHOTO)).toBe(true);
      expect(parsed.name).toBe('Kavya Ramesh');
      expect(verifySecureQrSignature(parsed, [signer.trusted])).not.toBeNull();
    });

    it('4 Dec: finds the photo by its JPEG 2000 markers when field counting cuts out nothing', () => {
      // A layout with fewer text fields than expected: the photo sits inside what was counted as fields,
      // so the part after the 16th delimiter is empty (what a real e-Aadhaar gave on the test site).
      const fieldsBefore = ['0', '12342026010110153012', 'Kavya Ramesh', '15-08-1998', 'F'];
      const parts: Buffer[] = [];
      for (const f of fieldsBefore) parts.push(Buffer.from(f, 'utf8'), Buffer.from([255]));
      parts.push(SYNTHETIC_JP2_PHOTO);
      // Pad with delimiters so there are at least 16 and the last byte is one (photo part = 0 bytes).
      let signed = Buffer.concat(parts);
      let count = signed.filter((b) => b === 255).length;
      const pad: Buffer[] = [signed];
      while (count < 16) { pad.push(Buffer.from([255])); count += 1; }
      signed = Buffer.concat(pad);
      const parsed = parseSecureQr(secureQrText(signed, signer));
      expect(parsed.layout.photoFrom).toBe('markers');
      expect(parsed.photo.length).toBeGreaterThan(0);
      expect(jpeg2000ToJpeg(parsed.photo)?.subarray(0, 2).toString('hex')).toBe('ffd8');
      expect(verifySecureQrSignature(parsed, [signer.trusted])).not.toBeNull();
    });

    it('records the layout (offsets and counts only) and says when no photo is found', () => {
      const normal = parseSecureQr(buildSecureQr(signer, { indicator: 3 }));
      expect(normal.layout).toMatchObject({ photoFrom: 'fields', textFields: 16, indicator: 3, pincodeLooksRight: true, firstField: { kind: 'digits' } });
      const v2 = parseSecureQr(buildSecureQr(signer, { version: 'V2', mobile: '9876500001' }));
      expect(v2.layout).toMatchObject({ photoFrom: 'fields', textFields: 18, firstField: { kind: 'version', bytes: 2 } });
      const noPhoto = parseSecureQr(buildSecureQr(signer, { indicator: 0, photo: Buffer.from('no photo here') }));
      expect(noPhoto.layout.photoFrom).toBe('none');
      expect(JSON.stringify(normal.layout)).not.toMatch(/Kavya|Ramesh/);
    });

    it('accepts a zlib stream as well as gzip', () => {
      const signed = secureQrSignedBytes();
      const signature = sign('sha256', signed, signer.privateKey);
      const zlibText = bytesToDecimal(deflateSync(Buffer.concat([signed, signature])));
      expect(parseSecureQr(zlibText).name).toBe('Kavya Ramesh');
    });
  });

  describe('22 Nov (owner: "not getting correct details"): every format reads the right fields, and the signature is always enforced', () => {
    // Synthetic people only. The care-of field holds another person's name on purpose: it must never
    // be read as the name (a shifted field split would show the parent's name).
    const address = { careOf: 'D/O Lakshmamma Testappa', district: 'Bengaluru Urban', pincode: '560076', location: 'JP Nagar 8th Phase' };
    const formats: Array<{ label: string; input: Parameters<typeof buildSecureQr>[1] }> = [
      { label: 'older numeric QR, no email or mobile (indicator 0)', input: { indicator: 0 } },
      { label: 'older numeric QR, email hash only (indicator 1)', input: { indicator: 1 } },
      { label: 'older numeric QR, mobile hash only (indicator 2)', input: { indicator: 2, mobile: '9876500001' } },
      { label: 'older numeric QR, email and mobile hashes (indicator 3)', input: { indicator: 3, mobile: '9876500001' } },
      { label: 'V2 (2022 onwards), mobile last 4', input: { version: 'V2', indicator: 2, mobile: '9876500001' } },
      { label: 'V2 with no mobile on the Aadhaar', input: { version: 'V2', indicator: 0 } },
      { label: 'V3 (newer e-Aadhaar)', input: { version: 'V3', indicator: 3, mobile: '9876500001' } },
      { label: 'a later V-number', input: { version: 'V5', indicator: 2, mobile: '9876500001' } },
    ];
    for (const { label, input } of formats) {
      it(`${label}: name, date of birth, gender, reference and photo in the right places; any other key or an edit is refused`, () => {
        const text = buildSecureQr(signer, { ...input, name: 'Kavya Ramesh', dob: '15-08-1998', gender: 'F', last4: '4321', timestamp: '20250102030405678', address });
        const parsed = parseSecureQr(text);
        expect(parsed.name).toBe('Kavya Ramesh');
        expect(parsed.dateOfBirth).toBe('15-08-1998');
        expect(parsed.gender).toBe('F');
        expect(parsed.referenceLast4).toBe('4321');
        expect(parsed.referenceTimestamp).toBe('20250102030405678');
        expect(parsed.address.careOf).toBe('D/O Lakshmamma Testappa');
        expect(areaAndPincode(parsed.address)).toEqual({ area: 'JP Nagar 8th Phase', pincode: '560076' });
        expect(parsed.photo.equals(SYNTHETIC_JP2_PHOTO)).toBe(true);
        expect(jpeg2000ToJpeg(parsed.photo)?.subarray(0, 2).toString('hex')).toBe('ffd8');
        // Signed by the trusted key: passes. By anyone else (a QR made up or from another source): refused.
        expect(verifySecureQrSignature(parsed, [signer.trusted])).not.toBeNull();
        expect(verifySecureQrSignature(parsed, [other.trusted])).toBeNull();
        // The name changed after signing (same length, so every field still splits): refused.
        const signed = secureQrSignedBytes({ ...input, name: 'Kavya Ramesh', dob: '15-08-1998', gender: 'F', last4: '4321', timestamp: '20250102030405678', address });
        const signature = sign('sha256', signed, signer.privateKey);
        const edited = Buffer.from(signed.toString('latin1').replace('Kavya Ramesh', 'Ravya Ramesh'), 'latin1');
        const fake = parseSecureQr(secureQrText(edited, signer, { signature }));
        expect(fake.name).toBe('Ravya Ramesh');
        expect(verifySecureQrSignature(fake, [signer.trusted])).toBeNull();
        // No signature at all (the last 256 bytes zeroed, or cut off): refused or unreadable, never trusted.
        const zeroed = parseSecureQr(secureQrText(signed, signer, { signature: Buffer.alloc(256) }));
        expect(verifySecureQrSignature(zeroed, [signer.trusted])).toBeNull();
        const cut = bytesToDecimal(gzipSync(signed));
        let cutResult: 'refused' | 'unreadable' = 'refused';
        try {
          expect(verifySecureQrSignature(parseSecureQr(cut), [signer.trusted])).toBeNull();
        } catch (error) {
          expect(error).toBeInstanceOf(SecureQrError);
          cutResult = 'unreadable';
        }
        expect(['refused', 'unreadable']).toContain(cutResult);
        // No trusted key loaded: nothing passes.
        expect(verifySecureQrSignature(parsed, [])).toBeNull();
      });
    }

    it('a V2 photo followed by extra bytes before the signature still decodes (the JPEG 2000 end marker ends it)', () => {
      const photo = Buffer.concat([SYNTHETIC_JP2_PHOTO, Buffer.alloc(64, 0xab)]);
      const parsed = parseSecureQr(buildSecureQr(signer, { version: 'V2', mobile: '9876500001', photo }));
      expect(parsed.name).toBe('Kavya Ramesh');
      expect(jpeg2000ToJpeg(parsed.photo)?.subarray(0, 2).toString('hex')).toBe('ffd8');
    });

    // 3 Dec 2026 (test round: no Aadhaar QR photo ever kept). The newer layout, as pyaadhaar and
    // aadhaar-offline read it: version marker, the 16 fields, the mobile's last 4, then the photo
    // up to the signature (no hashes). Real photos are bare codestreams starting with 0xFF.
    describe('newer cards (V2 and later): the photo is read whole and becomes a JPEG', () => {
      const cases = ['V2', 'V3', 'V4', 'V5'].flatMap((version) =>
        ([0, 2, 3] as const).map((indicator) => ({ version: version as `V${number}`, indicator })),
      );
      for (const { version, indicator } of cases) {
        for (const [kind, photo] of [['bare codestream', SYNTHETIC_J2K_PHOTO], ['JP2 file', SYNTHETIC_JP2_PHOTO]] as const) {
          it(`${version}, indicator ${indicator}, ${kind}`, () => {
            const mobile = indicator === 0 ? undefined : '9876500001';
            const parsed = parseSecureQr(buildSecureQr(signer, { version, indicator, mobile, photo }));
            expect(parsed.version).toBe(version);
            expect(parsed.mobileLast4).toBe(mobile ? '0001' : null);
            expect(parsed.photo.equals(photo)).toBe(true);
            expect(verifySecureQrSignature(parsed, [signer.trusted])).not.toBeNull();
            const jpeg = jpeg2000ToJpeg(parsed.photo);
            expect(jpeg?.subarray(0, 3).toString('hex')).toBe('ffd8ff');
            expect(decodeJpeg(jpeg!)).toMatchObject({ width: 60, height: 72 });
          });
        }
      }

      it('a codestream whose last tile-part length is 0 ("runs to the end", JPEG 2000 A.4.2) converts instead of freezing the decoder', () => {
        const photo = withPsotZero(SYNTHETIC_J2K_PHOTO);
        const parsed = parseSecureQr(buildSecureQr(signer, { version: 'V2', mobile: '9876500001', photo }));
        expect(parsed.photo.equals(photo)).toBe(true);
        expect(decodeJpeg(jpeg2000ToJpeg(parsed.photo)!)).toMatchObject({ width: 60, height: 72 });
        expect(jpeg2000Diagnosis(parsed.photo)).toMatchObject({ stage: 'parsed', header: { psotZero: true, tileParts: 1 } });
        // The photo as signed is never changed (the fix works on a copy).
        expect(parsed.photo.equals(photo)).toBe(true);
      });
    });

    describe('the photo diagnosis names the cause, with no personal data', () => {
      it('a good codestream: its header (marker codes, size, coding options), no strict-mode error', () => {
        const d = jpeg2000Diagnosis(SYNTHETIC_J2K_PHOTO);
        expect(d).toMatchObject({
          stage: 'parsed', j2kAt: 0, jp2At: -1, jpegAt: -1, endsWithEoc: true,
          header: { markers: expect.arrayContaining(['ff51', 'ff52', 'ff5c']), siz: { width: 60, height: 72, components: 3, subsampled: false }, cod: { codeBlockStyle: 0 }, tileParts: 1, psotZero: false },
        });
        expect(d.strictError).toBeUndefined();
      });

      it('a marker the decoder does not know (a region of interest, RGN) is named by the strict parse', () => {
        const d = jpeg2000Diagnosis(withMainHeaderSegment(SYNTHETIC_J2K_PHOTO, Buffer.from('ff5e0005000100', 'hex')));
        expect(d.header).toMatchObject({ markers: expect.arrayContaining(['ff5e']) });
        expect(String(d.strictError)).toContain('ff5e');
        expect(jpeg2000ToJpeg(withMainHeaderSegment(SYNTHETIC_J2K_PHOTO, Buffer.from('ff5e0005000100', 'hex')))).toBeNull();
      });

      it('a plain JPEG instead of JPEG 2000 shows as jpegAt, not as a decoder fault', () => {
        const jpeg = jpeg2000ToJpeg(SYNTHETIC_J2K_PHOTO)!;
        expect(jpeg2000Diagnosis(jpeg)).toMatchObject({ stage: 'no_jpeg2000_marker', jpegAt: 0, jp2At: -1, j2kAt: -1 });
      });

      it('holds numbers and marker codes only', () => {
        const parsed = parseSecureQr(buildSecureQr(signer, { version: 'V3', mobile: '9876500001', photo: SYNTHETIC_J2K_PHOTO }));
        const text = JSON.stringify(jpeg2000Diagnosis(parsed.photo));
        for (const personal of [parsed.name, parsed.dateOfBirth, parsed.referenceLast4, '0001', '560076']) expect(text).not.toContain(personal);
      });
    });

    it("a different person's genuine-looking QR is read as that person, and the name check (not the parser) refuses it", () => {
      const parsed = parseSecureQr(buildSecureQr(signer, { version: 'V2', name: 'Test Person Two', mobile: '9876500001' }));
      expect(parsed.name).toBe('Test Person Two');
      expect(checkIdName('Kavya Ramesh', parsed.name).matches).toBe(false);
    });
  });

  describe('refusals', () => {
    it('refuses the old unsigned XML QR with its own reason', () => {
      expect(failure(() => parseSecureQr('<?xml version="1.0" encoding="UTF-8"?><PrintLetterBarcodeData uid="xxxx" name="A"/>'))).toBe('old_unsigned_qr');
      expect(failure(() => parseSecureQr('<PrintLetterBarcodeData name="A"/>'))).toBe('old_unsigned_qr');
    });

    it('refuses text that is not a Secure QR', () => {
      expect(failure(() => parseSecureQr('https://example.com'))).toBe('unreadable');
      expect(failure(() => parseSecureQr('123456789012345'))).toBe('unreadable');
      expect(failure(() => parseSecureQr(''))).toBe('unreadable');
      expect(failure(() => parseSecureQr(undefined))).toBe('unreadable');
      expect(failure(() => parseSecureQr('9'.repeat(MAX_QR_TEXT_LENGTH + 1)))).toBe('unreadable');
      // gzip of something with too few fields
      expect(failure(() => parseSecureQr(bytesToDecimal(gzipSync(Buffer.alloc(400, 65)))))).toBe('unreadable');
    });

    it('refuses a stream that inflates to more than 64 KB', () => {
      expect(failure(() => parseSecureQr(bytesToDecimal(gzipSync(Buffer.alloc(200 * 1024, 0)))))).toBe('unreadable');
    });
  });

  describe('phone linked to the Aadhaar', () => {
    it('older cards: the repeated SHA-256 hash of his OTP-verified number', () => {
      // last digit 4 → four rounds
      const parsed = parseSecureQr(buildSecureQr(signer, { last4: '5674', mobile: '9876500001' }));
      expect(phoneLinkStatus(parsed, '+919876500001')).toBe('linked');
      expect(phoneLinkStatus(parsed, '9876500002')).toBe('not_linked');
    });

    it('older cards: last digit 0 or 1 hashes once', () => {
      for (const last4 of ['1230', '1231']) {
        const parsed = parseSecureQr(buildSecureQr(signer, { last4, mobile: '9876500001' }));
        expect(phoneLinkStatus(parsed, '9876500001')).toBe('linked');
      }
    });

    it('newer cards: the last 4 digits', () => {
      const parsed = parseSecureQr(buildSecureQr(signer, { version: 'V2', mobile: '9876500001' }));
      expect(phoneLinkStatus(parsed, '9123400001')).toBe('linked');
      expect(phoneLinkStatus(parsed, '9876500009')).toBe('not_linked');
    });

    it('no mobile on the Aadhaar is "not linked"; no usable phone is "unknown"', () => {
      expect(phoneLinkStatus(parseSecureQr(buildSecureQr(signer, { indicator: 0 })), '9876500001')).toBe('not_linked');
      expect(phoneLinkStatus(parseSecureQr(buildSecureQr(signer, { indicator: 1 })), '9876500001')).toBe('not_linked');
      expect(phoneLinkStatus(parseSecureQr(buildSecureQr(signer)), null)).toBe('unknown');
    });
  });

  describe('18+, name, reference', () => {
    const now = new Date('2026-11-14T06:00:00Z');

    it('works out 18+ from the date of birth on the IST calendar day', () => {
      expect(isAdultOn(parseQrDateOfBirth('14-11-2008'), now)).toBe(true);
      expect(isAdultOn(parseQrDateOfBirth('15-11-2008'), now)).toBe(false);
      expect(isAdultOn(parseQrDateOfBirth('2008-11-14'), now)).toBe(true);
      // only a year: counted as 31 December, so nobody under 18 slips through
      expect(isAdultOn(parseQrDateOfBirth('2007'), now)).toBe(true);
      expect(isAdultOn(parseQrDateOfBirth('2008'), now)).toBe(false);
      expect(isAdultOn(parseQrDateOfBirth('31-02-2000'), now)).toBe(false);
      expect(isAdultOn(parseQrDateOfBirth('not a date'), now)).toBe(false);
    });

    it('ID name matcher: whole words, at least two words of 3+ letters in common', () => {
      expect(checkIdName('Kavya Ramesh', 'KAVYA  RAMESH')).toEqual({ matches: true, reason: 'matched', likelySpelling: false });
      expect(checkIdName('Ravi Kumar', 'Ravi Kumar S')).toMatchObject({ matches: true });
      expect(checkIdName('Kavya.Ramesh', 'Ramesh, Kavya')).toMatchObject({ matches: true });
      expect(checkIdName('Suresh Kumar', 'Sureesh Kumar')).toEqual({ matches: false, reason: 'too_few_words', likelySpelling: true });
      expect(checkIdName('Suresh Kumar', 'Anil Sharma')).toEqual({ matches: false, reason: 'different', likelySpelling: false });
    });

    it('ID name matcher (adversarial): initials, one shared word or parts of words never pass', () => {
      // A one-letter name against anything.
      expect(checkIdName('a', 'Anything At All').matches).toBe(false);
      expect(checkIdName('Anything At All', 'a').matches).toBe(false);
      // Initials and short pieces of the real name.
      expect(checkIdName('R K', 'Ravi Kumar').matches).toBe(false);
      expect(checkIdName('Ra Ku', 'Ravi Kumar').matches).toBe(false);
      expect(checkIdName('Ravi Kumar', 'R K').matches).toBe(false);
      // Only one word in common (a common surname).
      expect(checkIdName('Kumar', 'Suresh Kumar').matches).toBe(false);
      expect(checkIdName('Suresh Kumar', 'Kumar').matches).toBe(false);
      expect(checkIdName('Ramesh Kumar', 'Suresh Kumar').matches).toBe(false);
      // The same word twice is still one word.
      expect(checkIdName('Kumar Kumar', 'Kumar Kumar').matches).toBe(false);
      // Parts of words don't count: "Ravi" is not in "Ravindra".
      expect(checkIdName('Ravi Kumar', 'Ravindra Kumaran').matches).toBe(false);
      // Empty or punctuation only.
      expect(checkIdName('', 'Ravi Kumar').matches).toBe(false);
      expect(checkIdName('Ravi Kumar', '...').matches).toBe(false);
      expect(checkIdName('R K', 'Ravi Kumar').reason).toBe('too_few_words');
    });

    it('masks the reference as XXXX-XXXX-1234', () => {
      expect(maskedAadhaarReference('1234')).toBe('XXXX-XXXX-1234');
      expect(maskedAadhaarReference('12345')).toBeNull();
    });
  });
});
