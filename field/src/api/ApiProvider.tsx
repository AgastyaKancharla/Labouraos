import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { ApiClient } from './client';
import { attendanceApi } from './endpoints/attendance';
import { authApi } from './endpoints/auth';
import { targetsApi } from './endpoints/targets';
import { fieldWorkApi } from './endpoints/fieldWork';
import { visitsApi } from './endpoints/visits';
import { registrationApi } from './endpoints/registration';
import { sellingApi } from './endpoints/selling';
import { myAttendanceApi } from './endpoints/myAttendance';
import { myQualityApi } from './endpoints/myQuality';
import { searchApi } from './endpoints/search';
import { staffPhotoApi } from './endpoints/staffPhoto';
import { legalApi } from './endpoints/legal';
import { redesignApi } from './endpoints/redesign';
import { peopleApi } from './endpoints/people';
import { placesApi } from './endpoints/places';
import { fieldOpsApi } from './endpoints/fieldOps';
import { api as appApi } from './index';

const ApiContext = createContext<ApiClient>(appApi);

/** Tests pass a client wired to a fake fetch; the app uses the default one. */
export function ApiProvider({ api, children }: { api: ApiClient; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiClient {
  return useContext(ApiContext);
}

/**
 * Typed endpoint groups for screens: `const { attendance } = useEndpoints()`.
 * Add a group here when you add a file in src/api/endpoints/.
 */
export function useEndpoints() {
  const api = useApi();
  return useMemo(
    () => ({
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
    }),
    [api],
  );
}
