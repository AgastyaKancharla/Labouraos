import { api } from '../index';
import { attendanceApi } from './attendance';
import { authApi } from './auth';
import { targetsApi } from './targets';
import { fieldWorkApi } from './fieldWork';
import { visitsApi } from './visits';
import { registrationApi } from './registration';
import { sellingApi } from './selling';
import { myAttendanceApi } from './myAttendance';
import { myQualityApi } from './myQuality';
import { searchApi } from './search';
import { staffPhotoApi } from './staffPhoto';
import { legalApi } from './legal';
import { redesignApi } from './redesign';
import { fieldOpsApi } from './fieldOps';
import { peopleApi } from './people';
import { placesApi } from './places';

/**
 * Typed endpoint groups bound to the app's API client. Add one file per
 * backend module (visits.ts, businesses.ts…) and register it here.
 */
export const endpoints = {
  auth: authApi(api),
  attendance: attendanceApi(api),
  targets: targetsApi(api),
  fieldWork: fieldWorkApi(api),
  visits: visitsApi(api),
  registration: registrationApi(api),
  selling: sellingApi(api),
  myAttendance: myAttendanceApi(api),
  myQuality: myQualityApi(api),
  search: searchApi(api),
  staffPhoto: staffPhotoApi(api),
  legal: legalApi(api),
  redesign: redesignApi(api),
  fieldOps: fieldOpsApi(api),
  people: peopleApi(api),
  places: placesApi(api),
};

export * from './attendance';
export * from './legal';
export * from './auth';
export * from './targets';
export * from './fieldWork';
export * from './visits';
export * from './registration';
export * from './selling';
export * from './myAttendance';
export * from './myQuality';
export * from './search';
export * from './staffPhoto';
export * from './redesign';
export * from './fieldOps';
export * from './people';
export * from './places';
