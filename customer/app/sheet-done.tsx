import { useEffect } from 'react';
import { Redirect } from 'expo-router';
import { routes } from '@/navigation/routes';
import { closeSecureSheet } from '@/sheet/openSheet';
import { isV2Connected } from '@/v2/connected';

/**
 * laboura://sheet-done — a link page sends the person back here when its
 * steps are finished (the `returnTo` the app adds to every sheet link).
 * Closes the sheet on iPhone and shows Home, which refreshes itself.
 */
export default function SheetDone() {
  useEffect(() => {
    void closeSecureSheet();
  }, []);
  // The remade app's start opens the person's own home.
  return <Redirect href={isV2Connected() ? routes.start : routes.home} />;
}
