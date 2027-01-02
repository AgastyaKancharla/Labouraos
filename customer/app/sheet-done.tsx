import { useEffect } from 'react';
import { Redirect, type Href } from 'expo-router';
import { closeSecureSheet } from '@/sheet/openSheet';

/**
 * laboura://sheet-done — a link page sends the person back here when its steps are finished (the `returnTo` the app adds to
 * every sheet link). Closes the sheet on iPhone and goes to the start, which opens the person's own Home.
 */
export default function SheetDone() {
  useEffect(() => {
    void closeSecureSheet();
  }, []);
  return <Redirect href={'/' as Href} />;
}
