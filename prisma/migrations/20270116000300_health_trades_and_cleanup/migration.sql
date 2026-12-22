-- Owner, 21 Dec 2026 ("Yes, add all"): healthcare trades for hospitals, nursing homes and home-care agencies.
-- Plan: health-trades-plan (healthcare business types and trades). Data only; additive and safe to run on a database that
-- lacks any of these rows. Nothing is renamed and no row is deleted.
--   1. 14 new trades (inserted only when no trade with that name exists; a trade of the same name added by an agent that has no
--      pay figures yet gets the figures filled in, anything the CEO already set is kept).
--   2. "Also called" names: each name belongs to ONE trade (a name moves off any other trade), at most 12 a trade
--      (MAX_ALSO_CALLED). anm moves from Nurse to Nursing assistant / ANM; ward boy, ward aaya, gda and nursing attendant move
--      from Patient care attendant to Ward boy / aaya (GDA).
--   3. Nurse tip gets the nursing council line; Patient care attendant's experienced range goes to 20,000-30,000
--      (only while it is still the figure this catalogue set).
--   4. Agent-added health trades ("Nurshing Home Helper", "Ward Boy", "Staff Nurse", "Lab Tech" ...) are mapped to the listed trade the way
--      TradeService.mapSuggestion does: job seekers' trades and vacancies are rewritten, an unpaid job seeker's guarantee floor is
--      worked out again, the old trade is switched off (never deleted) and one audit row says what happened. A job seeker who
--      already has both trades keeps the listed one (the old row stays, no longer primary).
DO $migration$
DECLARE
  per_month integer := COALESCE((SELECT "salaryDaysPerMonth" FROM "PricingPolicy" WHERE "effectiveFrom" <= NOW() ORDER BY "effectiveFrom" DESC, "createdAt" DESC LIMIT 1), 26);
  m record;
  s record;
  n_seekers integer;
  n_vacancies integer;
  floor_keys text[] := ARRAY[]::text[];
  rows_changed integer;
BEGIN
  -- 1. The 14 new trades
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Ward boy / aaya (GDA)', 'ward boy / aaya (gda)', 1400000, 2500000, 'semi_skilled', true, 145, NOW(), NOW(), 'Health', 'blue', 1400000, 1900000, 1800000, 2500000, 1, ARRAY[]::TEXT[], 'Hospitals and old-age homes start at ₹15,000–19,000; 6–12 months of ward work gets ₹18,000–25,000. A GDA course helps. Home-care 12/24-hour duty is Patient care attendant.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'ward boy / aaya (gda)')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Nursing assistant / ANM', 'nursing assistant / anm', 1500000, 2800000, 'skilled', true, 146, NOW(), NOW(), 'Health', 'grey', 1500000, 2000000, 2000000, 2800000, 2, ARRAY[]::TEXT[], 'Needs an ANM certificate and Karnataka Nursing Council registration: check it. Home-care companies pay ₹22,000–29,000.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'nursing assistant / anm')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Lab technician', 'lab technician', 1500000, 2800000, 'skilled', true, 147, NOW(), NOW(), 'Health', 'grey', 1500000, 2000000, 2000000, 2800000, 2, ARRAY[]::TEXT[], 'Needs DMLT or BMLT. Collection centres start at ₹15,000–18,000; hospital labs and night shifts pay more.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'lab technician')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Phlebotomist (blood collection)', 'phlebotomist (blood collection)', 1800000, 3000000, 'semi_skilled', true, 148, NOW(), NOW(), 'Health', 'grey', 1800000, 2500000, 2200000, 3000000, 1, ARRAY[]::TEXT[], 'Needs DMLT/MLT and 6 months of blood collection. Home collection needs own bike and licence and starts about 6 AM; some pay per sample.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'phlebotomist (blood collection)')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'X-ray / scan technician', 'x-ray / scan technician', 1500000, 3500000, 'skilled', true, 149, NOW(), NOW(), 'Health', 'grey', 1500000, 2200000, 2200000, 3500000, 2, ARRAY[]::TEXT[], 'Needs a diploma or B.Sc in radiology/imaging. Big hospitals pay ₹30,000+; CT and MRI experience pays the most.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'x-ray / scan technician')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'OT technician', 'ot technician', 1500000, 3000000, 'skilled', true, 150, NOW(), NOW(), 'Health', 'grey', 1500000, 2000000, 2000000, 3000000, 2, ARRAY[]::TEXT[], 'Needs a diploma or B.Sc in OT/anaesthesia technology. CSSD (sterilising) staff come under this trade.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'ot technician')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Dialysis technician', 'dialysis technician', 1600000, 3200000, 'skilled', true, 151, NOW(), NOW(), 'Health', 'grey', 1600000, 2200000, 2200000, 3200000, 2, ARRAY[]::TEXT[], 'Needs a diploma or B.Sc in dialysis technology. Hospitals usually ask for 2+ years.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'dialysis technician')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Pharmacist', 'pharmacist', 1500000, 2800000, 'skilled', true, 152, NOW(), NOW(), 'Health', 'grey', 1500000, 2000000, 2000000, 2800000, 2, ARRAY[]::TEXT[], 'Needs D.Pharm/B.Pharm AND Karnataka State Pharmacy Council registration: check the certificate. Chains pay ₹18,000–25,000.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'pharmacist')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Pharmacy helper', 'pharmacy helper', 1200000, 2200000, 'semi_skilled', true, 153, NOW(), NOW(), 'Health', 'blue', 1200000, 1600000, 1600000, 2200000, 1, ARRAY[]::TEXT[], 'Counter and stock help; cannot give medicines on a prescription alone. Chains like Apollo pay ₹15,000–22,000.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'pharmacy helper')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Physiotherapist', 'physiotherapist', 1600000, 3500000, 'skilled', true, 154, NOW(), NOW(), 'Health', 'grey', 1600000, 2500000, 2500000, 3500000, 2, ARRAY[]::TEXT[], 'Needs a BPT degree. Small hospitals start near ₹16,000, physio clinics ₹25,000; home visits are often paid per session.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'physiotherapist')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Ambulance driver', 'ambulance driver', 1800000, 2800000, 'skilled', true, 155, NOW(), NOW(), 'Driving & delivery', 'blue', 1800000, 2200000, 2200000, 2800000, 2, ARRAY[]::TEXT[], 'Needs a valid licence (ask if the employer wants a transport badge) and is ready for night duty.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'ambulance driver')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'EMT / paramedic', 'emt / paramedic', 1600000, 3000000, 'skilled', true, 156, NOW(), NOW(), 'Health', 'grey', 1600000, 2200000, 2200000, 3000000, 2, ARRAY[]::TEXT[], 'Needs an EMT course or ANM/GNM. Rides in the ambulance with the driver.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'emt / paramedic')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Hospital billing / insurance (TPA)', 'hospital billing / insurance (tpa)', 1500000, 3000000, 'semi_skilled', true, 157, NOW(), NOW(), 'Office & sales', 'grey', 1500000, 2000000, 2000000, 3000000, 1, ARRAY[]::TEXT[], 'Usually a graduate; hospitals prefer 1–3 years of billing or TPA (cashless insurance) work.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'hospital billing / insurance (tpa)')
  ON CONFLICT ("nameKey") DO NOTHING;
  INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
  SELECT gen_random_uuid()::text, 'Dental assistant', 'dental assistant', 1200000, 2500000, 'semi_skilled', true, 158, NOW(), NOW(), 'Health', 'grey', 1200000, 1700000, 1700000, 2500000, 1, ARRAY[]::TEXT[], 'Freshers with 12th pass start at ₹12,000–17,000; a nursing or dental-assistant course pays more.'
  WHERE NOT EXISTS (SELECT 1 FROM "Trade" WHERE "nameKey" = 'dental assistant')
  ON CONFLICT ("nameKey") DO NOTHING;

  -- Same-name trade that has no pay figures yet (added by an agent from a form): fill the gaps only.
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'blue', "minimumWageLevel" = 'semi_skilled',
    "fresherMinPaise" = 1400000, "fresherMaxPaise" = 1900000, "experiencedMinPaise" = 1800000, "experiencedMaxPaise" = 2500000,
    "experiencedFromYears" = 1, "payTip" = COALESCE("payTip", 'Hospitals and old-age homes start at ₹15,000–19,000; 6–12 months of ward work gets ₹18,000–25,000. A GDA course helps. Home-care 12/24-hour duty is Patient care attendant.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'ward boy / aaya (gda)' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000, "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 2800000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs an ANM certificate and Karnataka Nursing Council registration: check it. Home-care companies pay ₹22,000–29,000.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'nursing assistant / anm' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000, "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 2800000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs DMLT or BMLT. Collection centres start at ₹15,000–18,000; hospital labs and night shifts pay more.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'lab technician' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'semi_skilled',
    "fresherMinPaise" = 1800000, "fresherMaxPaise" = 2500000, "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 3000000,
    "experiencedFromYears" = 1, "payTip" = COALESCE("payTip", 'Needs DMLT/MLT and 6 months of blood collection. Home collection needs own bike and licence and starts about 6 AM; some pay per sample.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'phlebotomist (blood collection)' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2200000, "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 3500000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs a diploma or B.Sc in radiology/imaging. Big hospitals pay ₹30,000+; CT and MRI experience pays the most.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'x-ray / scan technician' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000, "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 3000000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs a diploma or B.Sc in OT/anaesthesia technology. CSSD (sterilising) staff come under this trade.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'ot technician' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1600000, "fresherMaxPaise" = 2200000, "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 3200000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs a diploma or B.Sc in dialysis technology. Hospitals usually ask for 2+ years.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'dialysis technician' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000, "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 2800000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs D.Pharm/B.Pharm AND Karnataka State Pharmacy Council registration: check the certificate. Chains pay ₹18,000–25,000.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'pharmacist' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'blue', "minimumWageLevel" = 'semi_skilled',
    "fresherMinPaise" = 1200000, "fresherMaxPaise" = 1600000, "experiencedMinPaise" = 1600000, "experiencedMaxPaise" = 2200000,
    "experiencedFromYears" = 1, "payTip" = COALESCE("payTip", 'Counter and stock help; cannot give medicines on a prescription alone. Chains like Apollo pay ₹15,000–22,000.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'pharmacy helper' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1600000, "fresherMaxPaise" = 2500000, "experiencedMinPaise" = 2500000, "experiencedMaxPaise" = 3500000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs a BPT degree. Small hospitals start near ₹16,000, physio clinics ₹25,000; home visits are often paid per session.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'physiotherapist' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Driving & delivery'), "collar" = 'blue', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1800000, "fresherMaxPaise" = 2200000, "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 2800000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs a valid licence (ask if the employer wants a transport badge) and is ready for night duty.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'ambulance driver' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'skilled',
    "fresherMinPaise" = 1600000, "fresherMaxPaise" = 2200000, "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 3000000,
    "experiencedFromYears" = 2, "payTip" = COALESCE("payTip", 'Needs an EMT course or ANM/GNM. Rides in the ambulance with the driver.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'emt / paramedic' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Office & sales'), "collar" = 'grey', "minimumWageLevel" = 'semi_skilled',
    "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000, "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 3000000,
    "experiencedFromYears" = 1, "payTip" = COALESCE("payTip", 'Usually a graduate; hospitals prefer 1–3 years of billing or TPA (cashless insurance) work.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'hospital billing / insurance (tpa)' AND "fresherMinPaise" IS NULL;
  UPDATE "Trade" SET "category" = COALESCE("category", 'Health'), "collar" = 'grey', "minimumWageLevel" = 'semi_skilled',
    "fresherMinPaise" = 1200000, "fresherMaxPaise" = 1700000, "experiencedMinPaise" = 1700000, "experiencedMaxPaise" = 2500000,
    "experiencedFromYears" = 1, "payTip" = COALESCE("payTip", 'Freshers with 12th pass start at ₹12,000–17,000; a nursing or dental-assistant course pays more.'), "updatedAt" = NOW()
    WHERE "nameKey" = 'dental assistant' AND "fresherMinPaise" IS NULL;

  -- 2. "Also called" names: one trade each, at most 12 a trade
  CREATE TEMP TABLE _alias_moves ("nameKey" text, "alias" text, "ord" integer) ON COMMIT DROP;
  INSERT INTO _alias_moves ("nameKey", "alias", "ord") VALUES
    ('ward boy / aaya (gda)', 'ward boy', 0),
    ('ward boy / aaya (gda)', 'ward aaya', 1),
    ('ward boy / aaya (gda)', 'hospital aaya', 2),
    ('ward boy / aaya (gda)', 'gda', 3),
    ('ward boy / aaya (gda)', 'general duty assistant', 4),
    ('ward boy / aaya (gda)', 'nursing orderly', 5),
    ('ward boy / aaya (gda)', 'hospital attender', 6),
    ('ward boy / aaya (gda)', 'stretcher boy', 7),
    ('ward boy / aaya (gda)', 'trolley boy', 8),
    ('ward boy / aaya (gda)', 'ot boy', 9),
    ('ward boy / aaya (gda)', 'nursing home helper', 10),
    ('ward boy / aaya (gda)', 'nursing attendant', 11),
    ('nursing assistant / anm', 'anm', 0),
    ('nursing assistant / anm', 'nursing assistant', 1),
    ('nursing assistant / anm', 'auxiliary nurse', 2),
    ('nursing assistant / anm', 'healthcare assistant', 3),
    ('nursing assistant / anm', 'nursing aide', 4),
    ('nursing assistant / anm', 'anm nurse', 5),
    ('lab technician', 'lab tech', 0),
    ('lab technician', 'dmlt', 1),
    ('lab technician', 'mlt', 2),
    ('lab technician', 'bmlt', 3),
    ('lab technician', 'medical lab technician', 4),
    ('lab technician', 'pathology lab', 5),
    ('lab technician', 'lab assistant', 6),
    ('phlebotomist (blood collection)', 'phlebotomist', 0),
    ('phlebotomist (blood collection)', 'phlebo', 1),
    ('phlebotomist (blood collection)', 'blood collection', 2),
    ('phlebotomist (blood collection)', 'sample collection', 3),
    ('phlebotomist (blood collection)', 'home collection', 4),
    ('phlebotomist (blood collection)', 'sample collector', 5),
    ('x-ray / scan technician', 'x ray technician', 0),
    ('x-ray / scan technician', 'xray', 1),
    ('x-ray / scan technician', 'radiographer', 2),
    ('x-ray / scan technician', 'radiology technician', 3),
    ('x-ray / scan technician', 'ct technician', 4),
    ('x-ray / scan technician', 'mri technician', 5),
    ('x-ray / scan technician', 'scan technician', 6),
    ('x-ray / scan technician', 'imaging technician', 7),
    ('ot technician', 'operation theatre technician', 1),
    ('ot technician', 'ot assistant', 2),
    ('ot technician', 'anaesthesia technician', 3),
    ('ot technician', 'cssd', 4),
    ('ot technician', 'cssd technician', 5),
    ('ot technician', 'sterilisation', 6),
    ('dialysis technician', 'dialysis', 0),
    ('dialysis technician', 'dialysis tech', 1),
    ('dialysis technician', 'haemodialysis technician', 2),
    ('dialysis technician', 'renal technician', 3),
    ('pharmacist', 'd pharm', 0),
    ('pharmacist', 'b pharm', 1),
    ('pharmacist', 'chemist', 2),
    ('pharmacist', 'registered pharmacist', 3),
    ('pharmacist', 'hospital pharmacist', 4),
    ('pharmacist', 'retail pharmacist', 5),
    ('pharmacy helper', 'medical shop boy', 0),
    ('pharmacy helper', 'medical store helper', 1),
    ('pharmacy helper', 'pharmacy assistant', 2),
    ('pharmacy helper', 'pharmacist assistant', 3),
    ('pharmacy helper', 'chemist shop helper', 4),
    ('pharmacy helper', 'medicine packer', 5),
    ('physiotherapist', 'physio', 0),
    ('physiotherapist', 'bpt', 1),
    ('physiotherapist', 'mpt', 2),
    ('physiotherapist', 'physical therapist', 3),
    ('physiotherapist', 'home physio', 4),
    ('physiotherapist', 'rehab therapist', 5),
    ('ambulance driver', 'ambulance', 0),
    ('ambulance driver', '108 driver', 1),
    ('ambulance driver', 'ambulance pilot', 2),
    ('ambulance driver', 'patient transport driver', 3),
    ('emt / paramedic', 'emt', 0),
    ('emt / paramedic', 'paramedic', 1),
    ('emt / paramedic', 'emergency medical technician', 2),
    ('emt / paramedic', 'ambulance staff', 3),
    ('emt / paramedic', 'ambulance nurse', 4),
    ('hospital billing / insurance (tpa)', 'tpa', 0),
    ('hospital billing / insurance (tpa)', 'tpa executive', 1),
    ('hospital billing / insurance (tpa)', 'insurance desk', 2),
    ('hospital billing / insurance (tpa)', 'hospital billing', 3),
    ('hospital billing / insurance (tpa)', 'medical billing', 4),
    ('hospital billing / insurance (tpa)', 'cashless desk', 5),
    ('hospital billing / insurance (tpa)', 'insurance coordinator', 6),
    ('dental assistant', 'chairside assistant', 0),
    ('dental assistant', 'dental nurse', 1),
    ('dental assistant', 'dental clinic assistant', 2),
    ('dental assistant', 'dental helper', 3),
    ('nurse', 'sister', 100),
    ('nurse', 'nursing staff', 101),
    ('nurse', 'icu nurse', 102),
    ('nurse', 'daadi', 103),
    ('nurse', 'shushrushaki', 104),
    ('patient care attendant', 'home attendant', 100),
    ('patient care attendant', 'bedside attendant', 101),
    ('patient care attendant', 'patient attender', 102),
    ('patient care attendant', 'home care', 103),
    ('patient care attendant', 'aaraike', 104),
    ('patient care attendant', 'old age care', 105),
    ('caretaker / nanny', 'bananthi', 100),
    ('caretaker / nanny', 'newborn care', 101),
    ('caretaker / nanny', 'baby massage', 102),
    ('caretaker / nanny', 'postnatal care', 103),
    ('housekeeping', 'hospital housekeeping', 100),
    ('housekeeping', 'hospital cleaner', 101),
    ('receptionist / front office', 'hospital reception', 100),
    ('receptionist / front office', 'opd front desk', 101),
    ('receptionist / front office', 'clinic receptionist', 102),
    ('receptionist / front office', 'patient coordinator', 103),
    ('kitchen helper', 'diet kitchen', 100),
    ('kitchen helper', 'ward supplier', 101),
    ('kitchen helper', 'patient food server', 102),
    ('cook', 'hospital cook', 100),
    ('cook', 'diet cook', 101),
    ('back office / data entry', 'medical records', 100),
    ('back office / data entry', 'mrd', 101),
    ('laundry / ironing', 'hospital laundry', 100),
    ('laundry / ironing', 'linen room', 101),
    ('security guard', 'hospital security', 100),
    ('facility maintenance technician', 'hospital maintenance', 100),
    ('delivery rider', 'medicine delivery', 100),
    ('delivery rider', 'pharmacy delivery', 101);
  DELETE FROM _alias_moves a WHERE NOT EXISTS (SELECT 1 FROM "Trade" t WHERE t."nameKey" = a."nameKey");
  UPDATE "Trade" t SET "alsoCalled" = ARRAY(
      SELECT x.v FROM unnest(t."alsoCalled") WITH ORDINALITY AS x(v, o)
      WHERE NOT EXISTS (SELECT 1 FROM _alias_moves a WHERE a."alias" = x.v AND a."nameKey" <> t."nameKey")
      ORDER BY x.o), "updatedAt" = NOW()
    WHERE EXISTS (SELECT 1 FROM unnest(t."alsoCalled") AS u(v) JOIN _alias_moves a ON a."alias" = u.v AND a."nameKey" <> t."nameKey");
  UPDATE "Trade" t SET "alsoCalled" = (t."alsoCalled" || ARRAY(
      SELECT a."alias" FROM _alias_moves a
      WHERE a."nameKey" = t."nameKey" AND NOT (a."alias" = ANY(t."alsoCalled")) ORDER BY a."ord"))[1:12], "updatedAt" = NOW()
    WHERE EXISTS (SELECT 1 FROM _alias_moves a WHERE a."nameKey" = t."nameKey" AND NOT (a."alias" = ANY(t."alsoCalled")));

  -- 3. Nurse tip; Patient care attendant experienced range
  UPDATE "Trade" SET "payTip" = CASE WHEN "payTip" IS NULL OR "payTip" = '' THEN 'Check Karnataka Nursing Council registration.'
      ELSE "payTip" || ' Check Karnataka Nursing Council registration.' END, "updatedAt" = NOW()
    WHERE "nameKey" = 'nurse' AND ("payTip" IS NULL OR ("payTip" NOT LIKE '%Nursing Council%' AND length("payTip") <= 255));
  UPDATE "Trade" SET "experiencedMaxPaise" = 3000000, "salaryMaxPaise" = 3000000, "updatedAt" = NOW()
    WHERE "nameKey" = 'patient care attendant' AND "experiencedMaxPaise" = 2800000 AND "salaryMaxPaise" = 2800000;
  GET DIAGNOSTICS rows_changed = ROW_COUNT;
  IF rows_changed > 0 THEN floor_keys := array_append(floor_keys, 'patient care attendant'); END IF;

  -- 4. Agent-added health trades -> the listed trade
  FOR m IN
    SELECT src.id AS src_id, src.name AS src_name, src."nameKey" AS src_key, tgt.id AS tgt_id, tgt.name AS tgt_name, tgt."nameKey" AS tgt_key
    FROM (VALUES
      ('nurshing home helper', 'ward boy / aaya (gda)'), ('nursing home helper', 'ward boy / aaya (gda)'), ('ward boy', 'ward boy / aaya (gda)'),
      ('ward aaya', 'ward boy / aaya (gda)'), ('gda', 'ward boy / aaya (gda)'), ('hospital aaya', 'ward boy / aaya (gda)'),
      ('staff nurse', 'nurse'), ('home nurse', 'nurse'), ('gnm nurse', 'nurse'), ('lab tech', 'lab technician'), ('lab assistant', 'lab technician')
    ) AS map(src_key, tgt_key)
    JOIN "Trade" src ON src."nameKey" = map.src_key AND src."active" = true AND src."category" IS NULL
    JOIN "Trade" tgt ON tgt."nameKey" = map.tgt_key AND tgt."active" = true
  LOOP
    -- A job seeker who already has both: the listed trade takes over primary and the longer experience; the old row stays, not primary.
    UPDATE "JobSeekerTrade" n SET "isPrimary" = (n."isPrimary" OR o."isPrimary"), "yearsExperience" = GREATEST(n."yearsExperience", o."yearsExperience"), "updatedAt" = NOW()
      FROM "JobSeekerTrade" o
      WHERE o."jobSeekerId" = n."jobSeekerId" AND lower(o."trade") = m.src_key AND lower(n."trade") = m.tgt_key;
    UPDATE "JobSeekerTrade" o SET "isPrimary" = false, "updatedAt" = NOW()
      WHERE lower(o."trade") = m.src_key AND o."isPrimary" = true
        AND EXISTS (SELECT 1 FROM "JobSeekerTrade" n WHERE n."jobSeekerId" = o."jobSeekerId" AND lower(n."trade") = m.tgt_key);
    UPDATE "JobSeekerTrade" o SET "trade" = m.tgt_name, "updatedAt" = NOW()
      WHERE lower(o."trade") = m.src_key
        AND NOT EXISTS (SELECT 1 FROM "JobSeekerTrade" n WHERE n."jobSeekerId" = o."jobSeekerId" AND lower(n."trade") = m.tgt_key);
    GET DIAGNOSTICS n_seekers = ROW_COUNT;
    UPDATE "Vacancy" SET "tradeSkill" = m.tgt_name, "updatedAt" = NOW() WHERE lower("tradeSkill") = m.src_key;
    GET DIAGNOSTICS n_vacancies = ROW_COUNT;
    UPDATE "TradeSuggestion" SET "status" = 'mapped', "mappedToTradeId" = m.tgt_id, "decidedAt" = COALESCE("decidedAt", NOW())
      WHERE "typedNameKey" = m.src_key AND "status" = 'added';
    UPDATE "Trade" SET "active" = false, "updatedAt" = NOW() WHERE id = m.src_id;
    IF NOT (m.tgt_key = ANY(floor_keys)) THEN floor_keys := array_append(floor_keys, m.tgt_key); END IF;
    INSERT INTO "AuditLog" ("id", "code", "city", "actorId", "action", "entityType", "entityCode", "before", "after", "reason", "changedFields", "createdAt", "updatedAt")
    VALUES (gen_random_uuid()::text, 'AUD-MIG-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), 'Bengaluru', 'system',
      'trade.merged_by_migration', 'trade', m.src_id,
      jsonb_build_object('name', m.src_name, 'active', true),
      jsonb_build_object('active', false, 'mappedToTradeId', m.tgt_id, 'tradeName', m.tgt_name, 'jobSeekerTradesRewritten', n_seekers, 'vacanciesRewritten', n_vacancies),
      'Mapped ''' || m.src_name || ''' to ''' || m.tgt_name || ''' (healthcare trades, 21 Dec 2026)', ARRAY['active', 'jobSeekerTrades', 'vacancies'], NOW(), NOW());
  END LOOP;

  -- Guarantee floors of unpaid job seekers whose primary trade is one that changed (as TradeService.recalculatePrimaryFloors does).
  FOR s IN
    SELECT js.id, js.code, js.city, js."guaranteeFloorPaise" AS old_floor,
      LEAST(CASE WHEN js."salaryPeriod" = 'daily' THEN js."minSalary" * per_month ELSE js."minSalary" END, t."salaryMaxPaise") AS new_floor
    FROM "JobSeeker" js
    JOIN "Trade" t ON t."nameKey" = ANY(floor_keys) AND t."active" = true
    WHERE js."paymentReceivedAt" IS NULL
      AND EXISTS (SELECT 1 FROM "JobSeekerTrade" jt WHERE jt."jobSeekerId" = js.id AND jt."isPrimary" = true AND lower(jt."trade") = t."nameKey")
      AND js."guaranteeFloorPaise" IS DISTINCT FROM LEAST(CASE WHEN js."salaryPeriod" = 'daily' THEN js."minSalary" * per_month ELSE js."minSalary" END, t."salaryMaxPaise")
  LOOP
    UPDATE "JobSeeker" SET "guaranteeFloorPaise" = s.new_floor, "updatedAt" = NOW() WHERE id = s.id;
    INSERT INTO "AuditLog" ("id", "code", "city", "actorId", "action", "entityType", "entityCode", "before", "after", "changedFields", "createdAt", "updatedAt")
    VALUES (gen_random_uuid()::text, 'AUD-MIG-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12), s.city, 'system',
      'job_seeker.guarantee_floor_recalculated', 'job_seeker', s.code,
      jsonb_build_object('guaranteeFloorPaise', s.old_floor), jsonb_build_object('guaranteeFloorPaise', s.new_floor), ARRAY['guaranteeFloorPaise'], NOW(), NOW());
  END LOOP;
END
$migration$;
