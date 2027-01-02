import type { Registry } from './types';

const code = () => import('../screens/start/Code');
const pin = () => import('../screens/start/Pin');
const welcome = () => import('../screens/start/S07');
const work = () => import('../screens/start/Work');
const area = () => import('../screens/start/Area');
const ready = () => import('../screens/start/Ready');
const legal = () => import('../screens/start/Legal');
const business = () => import('../screens/start/BizBusiness');
const place = () => import('../screens/start/BizPlace');
const opened = () => import('../screens/start/BizReady');

/** Main, S02–S08, J01–J07c, B01–B06b, B12b, L01–L03. */
export const START_SCREENS: Registry = {
  Main: () => import('../screens/start/Main'),
  'S02-Language': () => import('../screens/start/S02Language'),
  'S04-Mobile': () => import('../screens/start/S04Mobile'),
  'S04b-YourData': () => import('../screens/start/S04bYourData'),
  'S05-Code': code,
  'S05p-MakePin': pin,
  'S05q-TypePin': pin,
  'S05r-Locked': pin,
  'S06-WrongCode': code,
  'S07-WelcomeBack': welcome,
  'S07b-WelcomeBusiness': welcome,
  'S07c-PickProfile': () => import('../screens/start/S07cPickProfile'),
  'S07d-NotMe': welcome,
  'S08-WhoAreYou': () => import('../screens/start/S08WhoAreYou'),
  'J01-AboutYou': () => import('../screens/start/AboutYou'),
  'J02-Under18': () => import('../screens/start/J02Under18'),
  'J03-Work': work,
  'J03b-AddOwnWork': work,
  'J04-Area': area,
  'J04b-AreasList': area,
  'J05-PayTime': () => import('../screens/start/PayTime'),
  'J07-ProfileReady': ready,
  'J07b-YourName': ready,
  'J07c-Morning': ready,
  'B01-AboutYou': () => import('../screens/start/BizAboutYou'),
  'B02-YourBusiness': business,
  'B02b-OtherBusiness': business,
  'B03-Location': place,
  'B03b-PlaceFound': place,
  'B03c-WeakSignal': place,
  'B03d-SetPinLater': place,
  'B04-ShopPhoto': () => import('../screens/start/B04ShopPhoto'),
  'B06-Ready': opened,
  'B06b-Open': opened,
  'B12b-PinFirst': place,
  'L01-DataNotice': legal,
  'L02-JobTerms': legal,
  'L03-BusinessAgreement': legal,
};
