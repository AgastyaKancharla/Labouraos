-- Owner, 20 Dec 2026: the full blue- and grey-collar trade list, with Bengaluru pay for a fresher and for an
-- experienced person and a short tip, shown beside the expected salary on every form.
-- Additive only. Figures come from src/modules/trade/trade-catalogue.ts (sources there).
-- A figure the CEO already set is never overwritten (only NULL columns are filled), and an existing
-- trade keeps its name, market range (salaryMin/Max, used by the guarantee floor) and level.

ALTER TABLE "Trade" ADD COLUMN "category" TEXT;
ALTER TABLE "Trade" ADD COLUMN "collar" TEXT NOT NULL DEFAULT 'blue';
ALTER TABLE "Trade" ADD COLUMN "fresherMinPaise" INTEGER;
ALTER TABLE "Trade" ADD COLUMN "fresherMaxPaise" INTEGER;
ALTER TABLE "Trade" ADD COLUMN "experiencedMinPaise" INTEGER;
ALTER TABLE "Trade" ADD COLUMN "experiencedMaxPaise" INTEGER;
ALTER TABLE "Trade" ADD COLUMN "experiencedFromYears" INTEGER NOT NULL DEFAULT 2;
ALTER TABLE "Trade" ADD COLUMN "alsoCalled" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Trade" ADD COLUMN "payTip" TEXT;

-- The trades already on the list: fill the new columns only where nobody set them.
UPDATE "Trade" SET "category" = COALESCE("category", 'Cleaning & facility'), "collar" = 'blue',
  "fresherMinPaise" = 1200000, "fresherMaxPaise" = 1600000,
  "experiencedMinPaise" = 1600000, "experiencedMaxPaise" = 2200000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['cleaner', 'sweeper', 'office cleaner', 'room attendant', 'janitor', 'house keeping']::TEXT[], "payTip" = COALESCE("payTip", 'Most cleaners in Bengaluru earn ₹12,000–22,000. ₹25,000 and above is housekeeping supervisor pay, not cleaner pay.')
  WHERE "nameKey" = 'housekeeping' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Food & hotel'), "collar" = 'blue',
  "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000,
  "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 3500000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['chef', 'commis', 'assistant cook', 'south indian cook', 'north indian cook', 'chinese cook', 'tandoor', 'all rounder']::TEXT[], "payTip" = COALESCE("payTip", 'Assistant cooks start at ₹15,000. Tandoor, Chinese and South Indian all-rounders with 2+ years get ₹25,000–35,000.')
  WHERE "nameKey" = 'cook' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Food & hotel'), "collar" = 'blue',
  "fresherMinPaise" = 1200000, "fresherMaxPaise" = 1700000,
  "experiencedMinPaise" = 1600000, "experiencedMaxPaise" = 2100000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['dishwasher', 'utensil cleaner', 'kitchen staff', 'kitchen assistant', 'cleaning boy hotel']::TEXT[], "payTip" = COALESCE("payTip", 'Helpers who also cut vegetables and help the cook get the top of the range.')
  WHERE "nameKey" = 'kitchen helper' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Food & hotel'), "collar" = 'blue',
  "fresherMinPaise" = 1300000, "fresherMaxPaise" = 1800000,
  "experiencedMinPaise" = 1700000, "experiencedMaxPaise" = 2400000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['steward', 'server', 'service boy', 'table boy', 'supplier']::TEXT[], "payTip" = COALESCE("payTip", 'Fine dining and hotels pay more than small darshinis. Captains get ₹18,000–30,000.')
  WHERE "nameKey" = 'waiter' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Driving & delivery'), "collar" = 'blue',
  "fresherMinPaise" = 1800000, "fresherMaxPaise" = 2200000,
  "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 3200000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['car driver', 'cab driver', 'personal driver', 'chauffeur', 'company driver', 'taxi driver']::TEXT[], "payTip" = COALESCE("payTip", 'Family and company drivers with 2+ years and good route knowledge get ₹25,000–35,000.')
  WHERE "nameKey" = 'driver' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Driving & delivery'), "collar" = 'blue',
  "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000,
  "experiencedMinPaise" = 1800000, "experiencedMaxPaise" = 2500000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['delivery boy', 'courier', 'delivery executive', 'biker', 'swiggy', 'zomato', 'zepto', 'blinkit']::TEXT[], "payTip" = COALESCE("payTip", 'Fixed-salary courier jobs pay ₹15,000–20,000. App delivery (Swiggy, Zepto, Blinkit) is paid per order and can reach ₹30,000–45,000 for full days on their own bike.')
  WHERE "nameKey" = 'delivery rider' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Security'), "collar" = 'blue',
  "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000,
  "experiencedMinPaise" = 1800000, "experiencedMaxPaise" = 2600000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['watchman', 'guard', 'security', 'gatekeeper']::TEXT[], "payTip" = COALESCE("payTip", 'Large agencies pay ₹24,000–26,000. Security supervisors get ₹30,000–37,000.')
  WHERE "nameKey" = 'security guard' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Construction & repair'), "collar" = 'blue',
  "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000,
  "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 3200000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['wireman', 'iti electrician', 'electrical', 'maintenance electrician']::TEXT[], "payTip" = COALESCE("payTip", 'An ITI certificate and own tools add ₹2,000–5,000. Electrician helpers get ₹14,000–18,000.')
  WHERE "nameKey" = 'electrician' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Construction & repair'), "collar" = 'blue',
  "fresherMinPaise" = 1300000, "fresherMaxPaise" = 1800000,
  "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 2800000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['plumbing', 'pipe fitter', 'plumber fitter']::TEXT[], "payTip" = COALESCE("payTip", 'Site and apartment maintenance plumbers with 2+ years get ₹20,000–28,000.')
  WHERE "nameKey" = 'plumber' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Construction & repair'), "collar" = 'blue',
  "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000,
  "experiencedMinPaise" = 2200000, "experiencedMaxPaise" = 3000000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['wood worker', 'modular carpenter', 'furniture', 'joiner', 'carpentry']::TEXT[], "payTip" = COALESCE("payTip", 'Modular kitchen and interior carpenters earn the most. Carpenter helpers get ₹12,000–15,000.')
  WHERE "nameKey" = 'carpenter' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Construction & repair'), "collar" = 'blue',
  "fresherMinPaise" = 1400000, "fresherMaxPaise" = 1800000,
  "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 2800000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['house painter', 'wall painter', 'texture painter', 'spray painter', 'painting']::TEXT[], "payTip" = COALESCE("payTip", 'Texture and interior finish painters with 2+ years get ₹20,000–28,000.')
  WHERE "nameKey" = 'painter' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Technician & mechanic'), "collar" = 'blue',
  "fresherMinPaise" = 1200000, "fresherMaxPaise" = 1800000,
  "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 3000000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['hvac', 'refrigeration', 'fridge technician', 'ac mechanic', 'ac helper']::TEXT[], "payTip" = COALESCE("payTip", 'Freshers start as AC helpers. ITI (refrigeration and AC) with 2+ years gets ₹20,000–30,000.')
  WHERE "nameKey" = 'ac technician' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Warehouse & factory'), "collar" = 'blue',
  "fresherMinPaise" = 1200000, "fresherMaxPaise" = 1600000,
  "experiencedMinPaise" = 1500000, "experiencedMaxPaise" = 1900000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['loader', 'unloader', 'labour', 'general helper', 'mazdoor', 'loading unloading']::TEXT[], "payTip" = COALESCE("payTip", 'Daily-wage loading work is about ₹450–600 a day.')
  WHERE "nameKey" = 'helper / loader' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Warehouse & factory'), "collar" = 'blue',
  "fresherMinPaise" = 1600000, "fresherMaxPaise" = 2000000,
  "experiencedMinPaise" = 1800000, "experiencedMaxPaise" = 2300000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['picker', 'packer', 'picker packer', 'warehouse associate', 'dark store']::TEXT[], "payTip" = COALESCE("payTip", 'Blinkit, Zepto and Instamart pay ₹18,000–23,000, more for night shifts.')
  WHERE "nameKey" = 'warehouse packer' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Shop & retail'), "collar" = 'blue',
  "fresherMinPaise" = 1200000, "fresherMaxPaise" = 1800000,
  "experiencedMinPaise" = 1800000, "experiencedMaxPaise" = 2500000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['sales boy', 'sales girl', 'counter sales', 'store staff', 'showroom', 'sales associate']::TEXT[], "payTip" = COALESCE("payTip", 'Brand showrooms and malls pay more than small shops. Incentives on sales are extra.')
  WHERE "nameKey" = 'retail staff' AND "fresherMinPaise" IS NULL;
UPDATE "Trade" SET "category" = COALESCE("category", 'Home help & care'), "collar" = 'blue',
  "fresherMinPaise" = 1500000, "fresherMaxPaise" = 2000000,
  "experiencedMinPaise" = 2000000, "experiencedMaxPaise" = 3000000,
  "experiencedFromYears" = 2, "alsoCalled" = ARRAY['nanny', 'babysitter', 'baby care', 'japa', 'child care', 'ayah']::TEXT[], "payTip" = COALESCE("payTip", '24-hour live-in and newborn (japa) nannies get ₹25,000–40,000.')
  WHERE "nameKey" = 'caretaker / nanny' AND "fresherMinPaise" IS NULL;

-- New trades (skipped when a trade of that name already exists, e.g. added by the CEO).
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Barista', 'barista', 1500000, 2400000, 'semi_skilled', true, 100, NOW(), NOW(), 'Food & hotel', 'blue', 1500000, 1900000, 1800000, 2400000, 2, ARRAY['coffee maker', 'cafe staff', 'tea master', 'tea maker']::TEXT[], 'Chain cafes pay ₹18,000–21,000 with food.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Bakery / pastry chef', 'bakery / pastry chef', 1500000, 2800000, 'skilled', true, 101, NOW(), NOW(), 'Food & hotel', 'blue', 1500000, 2000000, 2000000, 2800000, 2, ARRAY['baker', 'pastry', 'cake maker', 'bakery chef', 'confectioner']::TEXT[], 'Cake decorators with 2+ years get the top of the range.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Head chef', 'head chef', 2500000, 4500000, 'highly_skilled', true, 102, NOW(), NOW(), 'Food & hotel', 'blue', 2500000, 3000000, 3000000, 4500000, 5, ARRAY['chef de partie', 'kitchen supervisor', 'sous chef', 'master cook']::TEXT[], 'Runs the kitchen; nobody is a fresher here.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Restaurant captain', 'restaurant captain', 1700000, 3000000, 'semi_skilled', true, 103, NOW(), NOW(), 'Food & hotel', 'blue', 1700000, 2300000, 2000000, 3000000, 2, ARRAY['captain', 'head waiter', 'floor supervisor']::TEXT[], 'Usually a waiter with 2–3 years who now runs a section.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Housekeeping supervisor', 'housekeeping supervisor', 2000000, 3200000, 'highly_skilled', true, 104, NOW(), NOW(), 'Cleaning & facility', 'blue', 2000000, 2500000, 2500000, 3200000, 3, ARRAY['hk supervisor', 'facility supervisor']::TEXT[], 'Supervises cleaners; asks for 2+ years of housekeeping.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Office boy / peon', 'office boy / peon', 1200000, 2000000, 'unskilled', true, 105, NOW(), NOW(), 'Cleaning & facility', 'blue', 1200000, 1600000, 1500000, 2000000, 2, ARRAY['office boy', 'peon', 'office helper', 'tea boy', 'pantry boy', 'office attender']::TEXT[], 'Driver-cum-office-boy jobs pay ₹20,000–29,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Car washer', 'car washer', 1200000, 1800000, 'unskilled', true, 106, NOW(), NOW(), 'Cleaning & facility', 'blue', 1200000, 1500000, 1400000, 1800000, 2, ARRAY['car wash', 'car cleaner', 'vehicle cleaner', 'detailing']::TEXT[], 'Detailing and ceramic-coating work pays more than washing.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Gardener', 'gardener', 1200000, 2000000, 'unskilled', true, 107, NOW(), NOW(), 'Cleaning & facility', 'blue', 1200000, 1500000, 1500000, 2000000, 2, ARRAY['mali', 'garden', 'landscaping']::TEXT[], 'Apartments and offices pay a fixed salary; homes often pay per visit.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Pest control technician', 'pest control technician', 1600000, 2800000, 'semi_skilled', true, 108, NOW(), NOW(), 'Cleaning & facility', 'blue', 1600000, 2000000, 2000000, 2800000, 2, ARRAY['pest control', 'fumigation', 'termite']::TEXT[], 'Company technicians get ₹16,000–27,000 plus incentives.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Laundry / ironing', 'laundry / ironing', 1000000, 1800000, 'unskilled', true, 109, NOW(), NOW(), 'Cleaning & facility', 'blue', 1000000, 1300000, 1300000, 1800000, 2, ARRAY['pressman', 'dhobi', 'ironing', 'laundry', 'dry cleaning']::TEXT[], 'Dry cleaners pay a fixed salary; ironing stalls pay per piece.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Facility maintenance technician', 'facility maintenance technician', 1500000, 2800000, 'skilled', true, 110, NOW(), NOW(), 'Cleaning & facility', 'blue', 1500000, 2000000, 2000000, 2800000, 2, ARRAY['maintenance', 'multi skill technician', 'mst', 'maintenance department', 'building maintenance']::TEXT[], 'Knows a bit of electrical, plumbing and carpentry; apartments and offices hire them.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'House maid', 'house maid', 1000000, 2200000, 'unskilled', true, 111, NOW(), NOW(), 'Home help & care', 'blue', 1000000, 1500000, 1500000, 2200000, 2, ARRAY['maid', 'domestic help', 'house help', 'bai', 'home cleaner', 'live in maid']::TEXT[], 'Live-in 24-hour maids get ₹18,000–25,000 with food and stay. Part-time maids are paid per house.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Home cook', 'home cook', 1200000, 2500000, 'semi_skilled', true, 112, NOW(), NOW(), 'Home help & care', 'blue', 1200000, 1800000, 1800000, 2500000, 2, ARRAY['house cook', 'family cook', 'cook for home']::TEXT[], 'Part-time home cooks are paid per house and per meal.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Patient care attendant', 'patient care attendant', 1500000, 2800000, 'semi_skilled', true, 113, NOW(), NOW(), 'Home help & care', 'blue', 1500000, 2000000, 2000000, 2800000, 2, ARRAY['gda', 'nursing attendant', 'caregiver', 'elder care', 'ward boy', 'ward aaya', 'patient care']::TEXT[], 'Home-care companies pay ₹16,000–25,000; 24-hour live-in duty pays more.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Heavy vehicle driver', 'heavy vehicle driver', 2200000, 3500000, 'skilled', true, 114, NOW(), NOW(), 'Driving & delivery', 'blue', 2200000, 2600000, 2500000, 3500000, 2, ARRAY['truck driver', 'bus driver', 'lorry driver', 'hmv', 'heavy driver']::TEXT[], 'Needs a heavy (HMV) licence.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Goods auto / tempo driver', 'goods auto / tempo driver', 1500000, 2800000, 'skilled', true, 115, NOW(), NOW(), 'Driving & delivery', 'blue', 1500000, 2000000, 2000000, 2800000, 2, ARRAY['tata ace driver', 'tempo driver', 'pickup driver', 'van driver', '3 wheeler driver', 'goods driver']::TEXT[], 'Driver-cum-delivery jobs (Amazon, Flipkart vans) pay more than shop tempo jobs.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Machine operator', 'machine operator', 1500000, 2500000, 'semi_skilled', true, 116, NOW(), NOW(), 'Warehouse & factory', 'blue', 1500000, 1900000, 1900000, 2500000, 2, ARRAY['cnc operator', 'production operator', 'operator', 'fitter', 'turner', 'machinist', 'lathe']::TEXT[], 'CNC operators with 2+ years in Peenya or Bommasandra get ₹20,000–30,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Welder', 'welder', 1500000, 3000000, 'skilled', true, 117, NOW(), NOW(), 'Warehouse & factory', 'blue', 1500000, 2000000, 2200000, 3000000, 2, ARRAY['fabricator', 'arc welder', 'tig welder', 'gas welder', 'fabrication']::TEXT[], 'Most Bengaluru welders earn ₹20,000–30,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Tailor', 'tailor', 1200000, 2600000, 'semi_skilled', true, 118, NOW(), NOW(), 'Warehouse & factory', 'blue', 1200000, 1700000, 1800000, 2600000, 2, ARRAY['stitching', 'sewing', 'sewing operator', 'darzi', 'boutique tailor', 'cutting master']::TEXT[], 'Garment factory operators start at ₹15,000–20,000. Boutique tailors and cutting masters earn the most.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Store keeper', 'store keeper', 1500000, 2800000, 'semi_skilled', true, 119, NOW(), NOW(), 'Warehouse & factory', 'blue', 1500000, 2000000, 2000000, 2800000, 2, ARRAY['storekeeper', 'inventory', 'stock keeper', 'store incharge']::TEXT[], 'Needs basic computer and stock entry.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Forklift operator', 'forklift operator', 1800000, 2800000, 'skilled', true, 120, NOW(), NOW(), 'Warehouse & factory', 'blue', 1800000, 2200000, 2200000, 2800000, 2, ARRAY['forklift', 'reach truck', 'hydra']::TEXT[], 'Needs a forklift licence or certificate.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Mason', 'mason', 1600000, 2600000, 'skilled', true, 121, NOW(), NOW(), 'Construction & repair', 'blue', 1600000, 2000000, 2000000, 2600000, 2, ARRAY['mistri', 'mestri', 'brick work', 'plaster']::TEXT[], 'Usually paid daily: ₹700–1,000 a day in Bengaluru.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Tile layer', 'tile layer', 1600000, 2800000, 'skilled', true, 122, NOW(), NOW(), 'Construction & repair', 'blue', 1600000, 2000000, 2000000, 2800000, 2, ARRAY['tiles', 'tile mason', 'granite', 'flooring']::TEXT[], 'Often paid per square foot on contract.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Construction helper', 'construction helper', 1200000, 1700000, 'unskilled', true, 123, NOW(), NOW(), 'Construction & repair', 'blue', 1200000, 1500000, 1400000, 1700000, 2, ARRAY['site helper', 'mason helper', 'construction labour', 'coolie']::TEXT[], 'Usually paid daily: ₹400–600 a day.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'False ceiling / POP worker', 'false ceiling / pop worker', 1500000, 2800000, 'skilled', true, 124, NOW(), NOW(), 'Construction & repair', 'blue', 1500000, 2000000, 2000000, 2800000, 2, ARRAY['pop', 'gypsum', 'false ceiling', 'drywall']::TEXT[], 'Interior companies pay the top of the range.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Aluminium / glass fitter', 'aluminium / glass fitter', 1500000, 2600000, 'skilled', true, 125, NOW(), NOW(), 'Construction & repair', 'blue', 1500000, 2000000, 2000000, 2600000, 2, ARRAY['aluminium', 'glass fitter', 'upvc', 'window fitter']::TEXT[], NULL)
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Two-wheeler mechanic', 'two-wheeler mechanic', 1200000, 3000000, 'skilled', true, 126, NOW(), NOW(), 'Technician & mechanic', 'blue', 1200000, 1800000, 2000000, 3000000, 2, ARRAY['bike mechanic', 'scooter mechanic', 'ev mechanic', '2 wheeler mechanic']::TEXT[], 'EV companies (Ather, Yulu) pay ₹20,000–25,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Car mechanic', 'car mechanic', 1500000, 3500000, 'skilled', true, 127, NOW(), NOW(), 'Technician & mechanic', 'blue', 1500000, 2000000, 2200000, 3500000, 2, ARRAY['four wheeler mechanic', 'auto mechanic', 'denter', 'car technician']::TEXT[], 'Brand service centres pay PF and ESI on top.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'RO / appliance technician', 'ro / appliance technician', 1200000, 3000000, 'semi_skilled', true, 128, NOW(), NOW(), 'Technician & mechanic', 'blue', 1200000, 1800000, 2000000, 3000000, 2, ARRAY['ro technician', 'water purifier', 'washing machine', 'appliance repair', 'mobile repair']::TEXT[], 'Field service jobs add a travel allowance and per-call incentives.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'CCTV / broadband technician', 'cctv / broadband technician', 1600000, 2800000, 'semi_skilled', true, 129, NOW(), NOW(), 'Technician & mechanic', 'blue', 1600000, 2000000, 2000000, 2800000, 2, ARRAY['cctv', 'broadband', 'fiber', 'network technician', 'dth installer', 'field technician']::TEXT[], 'Needs a two-wheeler; companies like Airtel and ACT pay fuel on top.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Beautician', 'beautician', 1200000, 3000000, 'semi_skilled', true, 130, NOW(), NOW(), 'Beauty & wellness', 'blue', 1200000, 1800000, 2000000, 3000000, 2, ARRAY['parlour', 'makeup', 'threading', 'facial', 'beauty therapist', 'nail artist']::TEXT[], 'Senior beauticians in good salons get ₹23,000–45,000; home-service apps pay per job.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Hair stylist / barber', 'hair stylist / barber', 1200000, 3500000, 'skilled', true, 131, NOW(), NOW(), 'Beauty & wellness', 'blue', 1200000, 1800000, 2000000, 3500000, 2, ARRAY['barber', 'hairdresser', 'hair cutting', 'salon', 'unisex hairdresser']::TEXT[], 'Chain salons (Naturals, Toni&Guy) pay ₹25,000–37,000 for 2+ years.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Spa therapist', 'spa therapist', 1800000, 4000000, 'semi_skilled', true, 132, NOW(), NOW(), 'Beauty & wellness', 'blue', 1800000, 2500000, 2500000, 4000000, 2, ARRAY['spa', 'massage therapist', 'therapist', 'reflexology']::TEXT[], 'Pay depends a lot on tips and the spa.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Gym trainer', 'gym trainer', 1500000, 3500000, 'skilled', true, 133, NOW(), NOW(), 'Beauty & wellness', 'blue', 1500000, 2000000, 2200000, 3500000, 2, ARRAY['fitness trainer', 'personal trainer', 'gym instructor']::TEXT[], 'Personal training sessions are paid extra.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Cashier / billing', 'cashier / billing', 1300000, 2200000, 'semi_skilled', true, 134, NOW(), NOW(), 'Shop & retail', 'blue', 1300000, 1800000, 1800000, 2200000, 2, ARRAY['cashier', 'billing', 'billing executive', 'pos']::TEXT[], 'Supermarket chains pay ₹18,000–21,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Store helper', 'store helper', 1000000, 1900000, 'unskilled', true, 135, NOW(), NOW(), 'Shop & retail', 'blue', 1000000, 1500000, 1500000, 1900000, 2, ARRAY['stock boy', 'shop helper', 'shelf boy', 'merchandiser']::TEXT[], 'Chain stores pay ₹17,000–19,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Store manager', 'store manager', 2200000, 4500000, 'highly_skilled', true, 136, NOW(), NOW(), 'Shop & retail', 'grey', 2200000, 2800000, 2800000, 4500000, 3, ARRAY['shop manager', 'outlet manager', 'restaurant manager', 'branch incharge']::TEXT[], 'Usually needs 2+ years in the same kind of shop.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Telecaller', 'telecaller', 1450000, 2500000, 'semi_skilled', true, 137, NOW(), NOW(), 'Office & sales', 'grey', 1450000, 1800000, 1800000, 2500000, 1, ARRAY['tele caller', 'telesales', 'tele sales', 'bpo voice', 'voice process', 'collections calling']::TEXT[], 'Fixed pay; sales and collections calling add incentives.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Customer support', 'customer support', 1500000, 2700000, 'semi_skilled', true, 138, NOW(), NOW(), 'Office & sales', 'grey', 1500000, 2000000, 2000000, 2700000, 1, ARRAY['customer care', 'bpo', 'chat support', 'non voice', 'call center', 'customer service']::TEXT[], 'International voice process and good English pay ₹21,000–30,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Field sales executive', 'field sales executive', 1800000, 3500000, 'semi_skilled', true, 139, NOW(), NOW(), 'Office & sales', 'grey', 1800000, 2500000, 2500000, 3500000, 1, ARRAY['sales executive', 'marketing executive', 'fse', 'sales', 'field executive', 'business development']::TEXT[], 'Needs a two-wheeler. Incentives often add ₹5,000–15,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Bank / insurance sales officer', 'bank / insurance sales officer', 1800000, 4000000, 'semi_skilled', true, 140, NOW(), NOW(), 'Office & sales', 'grey', 1800000, 2500000, 2500000, 4000000, 1, ARRAY['banking sales officer', 'insurance advisor', 'loan sales', 'relationship executive', 'banking - sales officer']::TEXT[], 'Usually wants a graduate; incentives on top.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Receptionist / front office', 'receptionist / front office', 1200000, 2250000, 'semi_skilled', true, 141, NOW(), NOW(), 'Office & sales', 'grey', 1200000, 1500000, 1700000, 2250000, 1, ARRAY['receptionist', 'front desk', 'front office', 'guest relations']::TEXT[], 'Clinics and hotels with good English pay more.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Back office / data entry', 'back office / data entry', 1500000, 2500000, 'semi_skilled', true, 142, NOW(), NOW(), 'Office & sales', 'grey', 1500000, 1900000, 2000000, 2500000, 1, ARRAY['data entry', 'data entry operator', 'back office', 'computer operator', 'mis', 'office assistant', 'admin']::TEXT[], 'Excel and MIS skills pay above the average.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Accountant', 'accountant', 1300000, 2500000, 'skilled', true, 143, NOW(), NOW(), 'Office & sales', 'grey', 1300000, 1700000, 2000000, 2500000, 1, ARRAY['accounts', 'tally', 'account assistant', 'accounts executive', 'junior accountant']::TEXT[], 'Senior accountants who finalise books and GST get ₹25,000–45,000.')
ON CONFLICT ("nameKey") DO NOTHING;
INSERT INTO "Trade" ("id", "name", "nameKey", "salaryMinPaise", "salaryMaxPaise", "minimumWageLevel", "active", "sortOrder", "createdAt", "updatedAt", "category", "collar", "fresherMinPaise", "fresherMaxPaise", "experiencedMinPaise", "experiencedMaxPaise", "experiencedFromYears", "alsoCalled", "payTip")
VALUES (gen_random_uuid()::text, 'Nurse', 'nurse', 1800000, 4000000, 'skilled', true, 144, NOW(), NOW(), 'Health', 'grey', 1800000, 2500000, 2500000, 4000000, 2, ARRAY['staff nurse', 'gnm', 'anm', 'bsc nursing', 'home nurse']::TEXT[], 'Hospitals pay more than home care; night duty pays extra.')
ON CONFLICT ("nameKey") DO NOTHING;
