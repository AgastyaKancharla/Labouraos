import type { MinimumWageLevel } from './minimum-wage';

/**
 * The full blue- and grey-collar trade list with Bengaluru pay for a fresher and for an experienced person
 * (owner, 20 Dec 2026: "yesterday they onboarded a cleaner for 30 to 40,000 … they don't know the market price").
 *
 * Figures are monthly rupees, fixed pay before incentives, read from Bengaluru job posts in Nov–Dec 2026
 * (WorkIndia city pages with their "salary by experience" tables, Job Hai, apna, Indeed's Bengaluru averages).
 * They are a guide for the agent, not a rule: the CEO changes any of them on Pricing & policy → Trades, and the
 * migration that adds them never overwrites a figure already set.
 *
 * `experiencedFromYears`: from this many years the person is "experienced" (the tip highlights that row).
 * `alsoCalled`: other names people use, so typing "cleaner" finds Housekeeping (one trade, one matching pool).
 * Levels follow docs/minimum-wage.md: helpers and cleaners unskilled; routine trained work semi-skilled; trades
 * learned by apprenticeship or with a licence skilled; supervisors and head cooks highly skilled.
 */
export interface CatalogueTrade {
  name: string;
  category: TradeCategory;
  collar: 'blue' | 'grey';
  level: MinimumWageLevel;
  fresher: [number, number];
  experienced: [number, number];
  experiencedFromYears: number;
  alsoCalled: string[];
  tip: string;
}

export const TRADE_CATEGORIES = [
  'Food & hotel',
  'Cleaning & facility',
  'Home help & care',
  'Driving & delivery',
  'Warehouse & factory',
  'Construction & repair',
  'Technician & mechanic',
  'Beauty & wellness',
  'Shop & retail',
  'Security',
  'Office & sales',
  'Health',
] as const;
export type TradeCategory = (typeof TRADE_CATEGORIES)[number];

const t = (
  name: string,
  category: TradeCategory,
  level: MinimumWageLevel,
  fresher: [number, number],
  experienced: [number, number],
  alsoCalled: string[],
  tip: string,
  opts: { collar?: 'blue' | 'grey'; from?: number } = {},
): CatalogueTrade => ({
  name, category, collar: opts.collar ?? 'blue', level, fresher, experienced, experiencedFromYears: opts.from ?? 2, alsoCalled, tip,
});

/** The 16 trades already on the list (names unchanged: job seekers and vacancies use them). */
export const EXISTING_TRADES: CatalogueTrade[] = [
  t('Housekeeping', 'Cleaning & facility', 'unskilled', [12000, 16000], [16000, 22000],
    ['cleaner', 'sweeper', 'office cleaner', 'room attendant', 'janitor', 'house keeping', 'hospital housekeeping', 'hospital cleaner'],
    'Most cleaners in Bengaluru earn ₹12,000–22,000. ₹25,000 and above is housekeeping supervisor pay, not cleaner pay.'),
  t('Cook', 'Food & hotel', 'skilled', [15000, 20000], [22000, 35000],
    ['chef', 'commis', 'assistant cook', 'south indian cook', 'north indian cook', 'chinese cook', 'tandoor', 'all rounder', 'hospital cook', 'diet cook'],
    'Assistant cooks start at ₹15,000. Tandoor, Chinese and South Indian all-rounders with 2+ years get ₹25,000–35,000.'),
  t('Kitchen helper', 'Food & hotel', 'unskilled', [12000, 17000], [16000, 21000],
    ['dishwasher', 'utensil cleaner', 'kitchen staff', 'kitchen assistant', 'cleaning boy hotel', 'diet kitchen', 'ward supplier', 'patient food server'],
    'Helpers who also cut vegetables and help the cook get the top of the range.'),
  t('Waiter', 'Food & hotel', 'semi_skilled', [13000, 18000], [17000, 24000],
    ['steward', 'server', 'service boy', 'table boy', 'supplier'],
    'Fine dining and hotels pay more than small darshinis. Captains get ₹18,000–30,000.'),
  t('Driver', 'Driving & delivery', 'skilled', [18000, 22000], [22000, 32000],
    ['car driver', 'cab driver', 'personal driver', 'chauffeur', 'company driver', 'taxi driver'],
    'Family and company drivers with 2+ years and good route knowledge get ₹25,000–35,000.'),
  t('Delivery rider', 'Driving & delivery', 'semi_skilled', [15000, 20000], [18000, 25000],
    ['delivery boy', 'courier', 'delivery executive', 'biker', 'swiggy', 'zomato', 'zepto', 'blinkit', 'medicine delivery', 'pharmacy delivery'],
    'Fixed-salary courier jobs pay ₹15,000–20,000. App delivery (Swiggy, Zepto, Blinkit) is paid per order and can reach ₹30,000–45,000 for full days on their own bike.'),
  t('Security guard', 'Security', 'semi_skilled', [15000, 20000], [18000, 26000],
    ['watchman', 'guard', 'security', 'gatekeeper', 'hospital security'],
    'Large agencies pay ₹24,000–26,000. Security supervisors get ₹30,000–37,000.'),
  t('Electrician', 'Construction & repair', 'skilled', [15000, 20000], [22000, 32000],
    ['wireman', 'iti electrician', 'electrical', 'maintenance electrician'],
    'An ITI certificate and own tools add ₹2,000–5,000. Electrician helpers get ₹14,000–18,000.'),
  t('Plumber', 'Construction & repair', 'skilled', [13000, 18000], [20000, 28000],
    ['plumbing', 'pipe fitter', 'plumber fitter'],
    'Site and apartment maintenance plumbers with 2+ years get ₹20,000–28,000.'),
  t('Carpenter', 'Construction & repair', 'skilled', [15000, 20000], [22000, 30000],
    ['wood worker', 'modular carpenter', 'furniture', 'joiner', 'carpentry'],
    'Modular kitchen and interior carpenters earn the most. Carpenter helpers get ₹12,000–15,000.'),
  t('Painter', 'Construction & repair', 'skilled', [14000, 18000], [20000, 28000],
    ['house painter', 'wall painter', 'texture painter', 'spray painter', 'painting'],
    'Texture and interior finish painters with 2+ years get ₹20,000–28,000.'),
  t('AC technician', 'Technician & mechanic', 'skilled', [12000, 18000], [20000, 30000],
    ['hvac', 'refrigeration', 'fridge technician', 'ac mechanic', 'ac helper'],
    'Freshers start as AC helpers. ITI (refrigeration and AC) with 2+ years gets ₹20,000–30,000.'),
  t('Helper / loader', 'Warehouse & factory', 'unskilled', [12000, 16000], [15000, 19000],
    ['loader', 'unloader', 'labour', 'general helper', 'mazdoor', 'loading unloading'],
    'Daily-wage loading work is about ₹450–600 a day.'),
  t('Warehouse packer', 'Warehouse & factory', 'semi_skilled', [16000, 20000], [18000, 23000],
    ['picker', 'packer', 'picker packer', 'warehouse associate', 'dark store'],
    'Blinkit, Zepto and Instamart pay ₹18,000–23,000, more for night shifts.'),
  t('Retail staff', 'Shop & retail', 'semi_skilled', [12000, 18000], [18000, 25000],
    ['sales boy', 'sales girl', 'counter sales', 'store staff', 'showroom', 'sales associate'],
    'Brand showrooms and malls pay more than small shops. Incentives on sales are extra.'),
  t('Caretaker / nanny', 'Home help & care', 'semi_skilled', [15000, 20000], [20000, 30000],
    ['nanny', 'babysitter', 'baby care', 'japa', 'child care', 'ayah', 'bananthi', 'newborn care', 'baby massage', 'postnatal care'],
    '24-hour live-in and newborn (japa) nannies get ₹25,000–40,000.'),
];

/** Trades added on 20 Dec 2026 (the full blue- and grey-collar list). */
export const NEW_TRADES: CatalogueTrade[] = [
  // Food & hotel
  t('Barista', 'Food & hotel', 'semi_skilled', [15000, 19000], [18000, 24000],
    ['coffee maker', 'cafe staff', 'tea master', 'tea maker'], 'Chain cafes pay ₹18,000–21,000 with food.'),
  t('Bakery / pastry chef', 'Food & hotel', 'skilled', [15000, 20000], [20000, 28000],
    ['baker', 'pastry', 'cake maker', 'bakery chef', 'confectioner'], 'Cake decorators with 2+ years get the top of the range.'),
  t('Head chef', 'Food & hotel', 'highly_skilled', [25000, 30000], [30000, 45000],
    ['chef de partie', 'kitchen supervisor', 'sous chef', 'master cook'], 'Runs the kitchen; nobody is a fresher here.', { from: 5 }),
  t('Restaurant captain', 'Food & hotel', 'semi_skilled', [17000, 23000], [20000, 30000],
    ['captain', 'head waiter', 'floor supervisor'], 'Usually a waiter with 2–3 years who now runs a section.'),
  // Cleaning & facility
  t('Housekeeping supervisor', 'Cleaning & facility', 'highly_skilled', [20000, 25000], [25000, 32000],
    ['hk supervisor', 'facility supervisor'], 'Supervises cleaners; asks for 2+ years of housekeeping.', { from: 3 }),
  t('Office boy / peon', 'Cleaning & facility', 'unskilled', [12000, 16000], [15000, 20000],
    ['office boy', 'peon', 'office helper', 'tea boy', 'pantry boy', 'office attender'], 'Driver-cum-office-boy jobs pay ₹20,000–29,000.'),
  t('Car washer', 'Cleaning & facility', 'unskilled', [12000, 15000], [14000, 18000],
    ['car wash', 'car cleaner', 'vehicle cleaner', 'detailing'], 'Detailing and ceramic-coating work pays more than washing.'),
  t('Gardener', 'Cleaning & facility', 'unskilled', [12000, 15000], [15000, 20000],
    ['mali', 'garden', 'landscaping'], 'Apartments and offices pay a fixed salary; homes often pay per visit.'),
  t('Pest control technician', 'Cleaning & facility', 'semi_skilled', [16000, 20000], [20000, 28000],
    ['pest control', 'fumigation', 'termite'], 'Company technicians get ₹16,000–27,000 plus incentives.'),
  t('Laundry / ironing', 'Cleaning & facility', 'unskilled', [10000, 13000], [13000, 18000],
    ['pressman', 'dhobi', 'ironing', 'laundry', 'dry cleaning', 'hospital laundry', 'linen room'], 'Dry cleaners pay a fixed salary; ironing stalls pay per piece.'),
  t('Facility maintenance technician', 'Cleaning & facility', 'skilled', [15000, 20000], [20000, 28000],
    ['maintenance', 'multi skill technician', 'mst', 'maintenance department', 'building maintenance', 'hospital maintenance'],
    'Knows a bit of electrical, plumbing and carpentry; apartments and offices hire them.'),
  // Home help & care
  t('House maid', 'Home help & care', 'unskilled', [10000, 15000], [15000, 22000],
    ['maid', 'domestic help', 'house help', 'bai', 'home cleaner', 'live in maid'],
    'Live-in 24-hour maids get ₹18,000–25,000 with food and stay. Part-time maids are paid per house.'),
  t('Home cook', 'Home help & care', 'semi_skilled', [12000, 18000], [18000, 25000],
    ['house cook', 'family cook', 'cook for home'], 'Part-time home cooks are paid per house and per meal.'),
  t('Patient care attendant', 'Home help & care', 'semi_skilled', [15000, 20000], [20000, 30000],
    ['caregiver', 'elder care', 'patient care', 'home attendant', 'bedside attendant', 'patient attender', 'home care', 'aaraike', 'old age care'],
    'Home-care companies pay ₹16,000–25,000; 24-hour live-in duty pays more.'),
  // Driving & delivery
  t('Heavy vehicle driver', 'Driving & delivery', 'skilled', [22000, 26000], [25000, 35000],
    ['truck driver', 'bus driver', 'lorry driver', 'hmv', 'heavy driver'], 'Needs a heavy (HMV) licence.'),
  t('Goods auto / tempo driver', 'Driving & delivery', 'skilled', [15000, 20000], [20000, 28000],
    ['tata ace driver', 'tempo driver', 'pickup driver', 'van driver', '3 wheeler driver', 'goods driver'],
    'Driver-cum-delivery jobs (Amazon, Flipkart vans) pay more than shop tempo jobs.'),
  // Warehouse & factory
  t('Machine operator', 'Warehouse & factory', 'semi_skilled', [15000, 19000], [19000, 25000],
    ['cnc operator', 'production operator', 'operator', 'fitter', 'turner', 'machinist', 'lathe'],
    'CNC operators with 2+ years in Peenya or Bommasandra get ₹20,000–30,000.'),
  t('Welder', 'Warehouse & factory', 'skilled', [15000, 20000], [22000, 30000],
    ['fabricator', 'arc welder', 'tig welder', 'gas welder', 'fabrication'], 'Most Bengaluru welders earn ₹20,000–30,000.'),
  t('Tailor', 'Warehouse & factory', 'semi_skilled', [12000, 17000], [18000, 26000],
    ['stitching', 'sewing', 'sewing operator', 'darzi', 'boutique tailor', 'cutting master'],
    'Garment factory operators start at ₹15,000–20,000. Boutique tailors and cutting masters earn the most.'),
  t('Store keeper', 'Warehouse & factory', 'semi_skilled', [15000, 20000], [20000, 28000],
    ['storekeeper', 'inventory', 'stock keeper', 'store incharge'], 'Needs basic computer and stock entry.'),
  t('Forklift operator', 'Warehouse & factory', 'skilled', [18000, 22000], [22000, 28000],
    ['forklift', 'reach truck', 'hydra'], 'Needs a forklift licence or certificate.'),
  // Construction & repair
  t('Mason', 'Construction & repair', 'skilled', [16000, 20000], [20000, 26000],
    ['mistri', 'mestri', 'brick work', 'plaster'], 'Usually paid daily: ₹700–1,000 a day in Bengaluru.'),
  t('Tile layer', 'Construction & repair', 'skilled', [16000, 20000], [20000, 28000],
    ['tiles', 'tile mason', 'granite', 'flooring'], 'Often paid per square foot on contract.'),
  t('Construction helper', 'Construction & repair', 'unskilled', [12000, 15000], [14000, 17000],
    ['site helper', 'mason helper', 'construction labour', 'coolie'], 'Usually paid daily: ₹400–600 a day.'),
  t('False ceiling / POP worker', 'Construction & repair', 'skilled', [15000, 20000], [20000, 28000],
    ['pop', 'gypsum', 'false ceiling', 'drywall'], 'Interior companies pay the top of the range.'),
  t('Aluminium / glass fitter', 'Construction & repair', 'skilled', [15000, 20000], [20000, 26000],
    ['aluminium', 'glass fitter', 'upvc', 'window fitter'], ''),
  // Technician & mechanic
  t('Two-wheeler mechanic', 'Technician & mechanic', 'skilled', [12000, 18000], [20000, 30000],
    ['bike mechanic', 'scooter mechanic', 'ev mechanic', '2 wheeler mechanic'], 'EV companies (Ather, Yulu) pay ₹20,000–25,000.'),
  t('Car mechanic', 'Technician & mechanic', 'skilled', [15000, 20000], [22000, 35000],
    ['four wheeler mechanic', 'auto mechanic', 'denter', 'car technician'], 'Brand service centres pay PF and ESI on top.'),
  t('RO / appliance technician', 'Technician & mechanic', 'semi_skilled', [12000, 18000], [20000, 30000],
    ['ro technician', 'water purifier', 'washing machine', 'appliance repair', 'mobile repair'],
    'Field service jobs add a travel allowance and per-call incentives.'),
  t('CCTV / broadband technician', 'Technician & mechanic', 'semi_skilled', [16000, 20000], [20000, 28000],
    ['cctv', 'broadband', 'fiber', 'network technician', 'dth installer', 'field technician'],
    'Needs a two-wheeler; companies like Airtel and ACT pay fuel on top.'),
  // Beauty & wellness
  t('Beautician', 'Beauty & wellness', 'semi_skilled', [12000, 18000], [20000, 30000],
    ['parlour', 'makeup', 'threading', 'facial', 'beauty therapist', 'nail artist'],
    'Senior beauticians in good salons get ₹23,000–45,000; home-service apps pay per job.'),
  t('Hair stylist / barber', 'Beauty & wellness', 'skilled', [12000, 18000], [20000, 35000],
    ['barber', 'hairdresser', 'hair cutting', 'salon', 'unisex hairdresser'], 'Chain salons (Naturals, Toni&Guy) pay ₹25,000–37,000 for 2+ years.'),
  t('Spa therapist', 'Beauty & wellness', 'semi_skilled', [18000, 25000], [25000, 40000],
    ['spa', 'massage therapist', 'therapist', 'reflexology'], 'Pay depends a lot on tips and the spa.'),
  t('Gym trainer', 'Beauty & wellness', 'skilled', [15000, 20000], [22000, 35000],
    ['fitness trainer', 'personal trainer', 'gym instructor'], 'Personal training sessions are paid extra.'),
  // Shop & retail
  t('Cashier / billing', 'Shop & retail', 'semi_skilled', [13000, 18000], [18000, 22000],
    ['cashier', 'billing', 'billing executive', 'pos'], 'Supermarket chains pay ₹18,000–21,000.'),
  t('Store helper', 'Shop & retail', 'unskilled', [10000, 15000], [15000, 19000],
    ['stock boy', 'shop helper', 'shelf boy', 'merchandiser'], 'Chain stores pay ₹17,000–19,000.'),
  t('Store manager', 'Shop & retail', 'highly_skilled', [22000, 28000], [28000, 45000],
    ['shop manager', 'outlet manager', 'restaurant manager', 'branch incharge'], 'Usually needs 2+ years in the same kind of shop.', { collar: 'grey', from: 3 }),
  // Office & sales (grey collar)
  t('Telecaller', 'Office & sales', 'semi_skilled', [14500, 18000], [18000, 25000],
    ['tele caller', 'telesales', 'tele sales', 'bpo voice', 'voice process', 'collections calling'],
    'Fixed pay; sales and collections calling add incentives.', { collar: 'grey', from: 1 }),
  t('Customer support', 'Office & sales', 'semi_skilled', [15000, 20000], [20000, 27000],
    ['customer care', 'bpo', 'chat support', 'non voice', 'call center', 'customer service'],
    'International voice process and good English pay ₹21,000–30,000.', { collar: 'grey', from: 1 }),
  t('Field sales executive', 'Office & sales', 'semi_skilled', [18000, 25000], [25000, 35000],
    ['sales executive', 'marketing executive', 'fse', 'sales', 'field executive', 'business development'],
    'Needs a two-wheeler. Incentives often add ₹5,000–15,000.', { collar: 'grey', from: 1 }),
  t('Bank / insurance sales officer', 'Office & sales', 'semi_skilled', [18000, 25000], [25000, 40000],
    ['banking sales officer', 'insurance advisor', 'loan sales', 'relationship executive', 'banking - sales officer'],
    'Usually wants a graduate; incentives on top.', { collar: 'grey', from: 1 }),
  t('Receptionist / front office', 'Office & sales', 'semi_skilled', [12000, 15000], [17000, 22500],
    ['receptionist', 'front desk', 'front office', 'guest relations', 'hospital reception', 'opd front desk', 'clinic receptionist', 'patient coordinator'], 'Clinics and hotels with good English pay more.', { collar: 'grey', from: 1 }),
  t('Back office / data entry', 'Office & sales', 'semi_skilled', [15000, 19000], [20000, 25000],
    ['data entry', 'data entry operator', 'back office', 'computer operator', 'mis', 'office assistant', 'admin', 'medical records', 'mrd'],
    'Excel and MIS skills pay above the average.', { collar: 'grey', from: 1 }),
  t('Accountant', 'Office & sales', 'skilled', [13000, 17000], [20000, 25000],
    ['accounts', 'tally', 'account assistant', 'accounts executive', 'junior accountant'],
    'Senior accountants who finalise books and GST get ₹25,000–45,000.', { collar: 'grey', from: 1 }),
  // Health
  t('Nurse', 'Health', 'skilled', [18000, 25000], [25000, 40000],
    ['staff nurse', 'gnm', 'bsc nursing', 'home nurse', 'sister', 'nursing staff', 'icu nurse', 'daadi', 'shushrushaki'],
    'Hospitals pay more than home care; night duty pays extra. Check Karnataka Nursing Council registration.', { collar: 'grey' }),
];


/**
 * Healthcare trades added on 21 Dec 2026 (owner: hospitals, nursing homes and home-care agencies call for ward boys, lab and
 * scan staff, pharmacy staff and more). Shipped by migration 20270116000100_health_trades_and_cleanup; sortOrder 145 onwards.
 */
export const HEALTH_TRADES: CatalogueTrade[] = [
  // Health (21 Dec 2026: hospitals, nursing homes, home-care agencies)
  t('Ward boy / aaya (GDA)', 'Health', 'semi_skilled', [14000, 19000], [18000, 25000],
    ['ward boy', 'ward aaya', 'hospital aaya', 'gda', 'general duty assistant', 'nursing orderly', 'hospital attender', 'stretcher boy', 'trolley boy', 'ot boy', 'nursing home helper', 'nursing attendant'],
    'Hospitals and old-age homes start at ₹15,000–19,000; 6–12 months of ward work gets ₹18,000–25,000. A GDA course helps. Home-care 12/24-hour duty is Patient care attendant.', { from: 1 }),
  t('Nursing assistant / ANM', 'Health', 'skilled', [15000, 20000], [20000, 28000],
    ['anm', 'nursing assistant', 'auxiliary nurse', 'healthcare assistant', 'nursing aide', 'anm nurse'],
    'Needs an ANM certificate and Karnataka Nursing Council registration: check it. Home-care companies pay ₹22,000–29,000.', { collar: 'grey' }),
  t('Lab technician', 'Health', 'skilled', [15000, 20000], [20000, 28000],
    ['lab tech', 'dmlt', 'mlt', 'bmlt', 'medical lab technician', 'pathology lab', 'lab assistant'],
    'Needs DMLT or BMLT. Collection centres start at ₹15,000–18,000; hospital labs and night shifts pay more.', { collar: 'grey' }),
  t('Phlebotomist (blood collection)', 'Health', 'semi_skilled', [18000, 25000], [22000, 30000],
    ['phlebotomist', 'phlebo', 'blood collection', 'sample collection', 'home collection', 'sample collector'],
    'Needs DMLT/MLT and 6 months of blood collection. Home collection needs own bike and licence and starts about 6 AM; some pay per sample.', { collar: 'grey', from: 1 }),
  t('X-ray / scan technician', 'Health', 'skilled', [15000, 22000], [22000, 35000],
    ['x ray technician', 'xray', 'radiographer', 'radiology technician', 'ct technician', 'mri technician', 'scan technician', 'imaging technician'],
    'Needs a diploma or B.Sc in radiology/imaging. Big hospitals pay ₹30,000+; CT and MRI experience pays the most.', { collar: 'grey' }),
  t('OT technician', 'Health', 'skilled', [15000, 20000], [20000, 30000],
    ['operation theatre technician', 'ot assistant', 'anaesthesia technician', 'cssd', 'cssd technician', 'sterilisation'],
    'Needs a diploma or B.Sc in OT/anaesthesia technology. CSSD (sterilising) staff come under this trade.', { collar: 'grey' }),
  t('Dialysis technician', 'Health', 'skilled', [16000, 22000], [22000, 32000],
    ['dialysis', 'dialysis tech', 'haemodialysis technician', 'renal technician'],
    'Needs a diploma or B.Sc in dialysis technology. Hospitals usually ask for 2+ years.', { collar: 'grey' }),
  t('Pharmacist', 'Health', 'skilled', [15000, 20000], [20000, 28000],
    ['d pharm', 'b pharm', 'chemist', 'registered pharmacist', 'hospital pharmacist', 'retail pharmacist'],
    'Needs D.Pharm/B.Pharm AND Karnataka State Pharmacy Council registration: check the certificate. Chains pay ₹18,000–25,000.', { collar: 'grey' }),
  t('Pharmacy helper', 'Health', 'semi_skilled', [12000, 16000], [16000, 22000],
    ['medical shop boy', 'medical store helper', 'pharmacy assistant', 'pharmacist assistant', 'chemist shop helper', 'medicine packer'],
    'Counter and stock help; cannot give medicines on a prescription alone. Chains like Apollo pay ₹15,000–22,000.', { from: 1 }),
  t('Physiotherapist', 'Health', 'skilled', [16000, 25000], [25000, 35000],
    ['physio', 'bpt', 'mpt', 'physical therapist', 'home physio', 'rehab therapist'],
    'Needs a BPT degree. Small hospitals start near ₹16,000, physio clinics ₹25,000; home visits are often paid per session.', { collar: 'grey' }),
  t('Ambulance driver', 'Driving & delivery', 'skilled', [18000, 22000], [22000, 28000],
    ['ambulance', '108 driver', 'ambulance pilot', 'patient transport driver'],
    'Needs a valid licence (ask if the employer wants a transport badge) and is ready for night duty.'),
  t('EMT / paramedic', 'Health', 'skilled', [16000, 22000], [22000, 30000],
    ['emt', 'paramedic', 'emergency medical technician', 'ambulance staff', 'ambulance nurse'],
    'Needs an EMT course or ANM/GNM. Rides in the ambulance with the driver.', { collar: 'grey' }),
  t('Hospital billing / insurance (TPA)', 'Office & sales', 'semi_skilled', [15000, 20000], [20000, 30000],
    ['tpa', 'tpa executive', 'insurance desk', 'hospital billing', 'medical billing', 'cashless desk', 'insurance coordinator'],
    'Usually a graduate; hospitals prefer 1–3 years of billing or TPA (cashless insurance) work.', { collar: 'grey', from: 1 }),
  t('Dental assistant', 'Health', 'semi_skilled', [12000, 17000], [17000, 25000],
    ['chairside assistant', 'dental nurse', 'dental clinic assistant', 'dental helper'],
    'Freshers with 12th pass start at ₹12,000–17,000; a nursing or dental-assistant course pays more.', { collar: 'grey', from: 1 }),
];

export const TRADE_CATALOGUE: CatalogueTrade[] = [...EXISTING_TRADES, ...NEW_TRADES, ...HEALTH_TRADES];

export const toPaise = (rupees: number) => rupees * 100;
