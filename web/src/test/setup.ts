import { clearShownCodes } from '../screens/shared/shownCodes';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { sessionStore } from '../auth/session';

afterEach(() => {
  cleanup();
  sessionStore.clear('logout');
  sessionStorage.clear();
  localStorage.clear();
  vi.unstubAllGlobals();
});

afterEach(() => clearShownCodes());

// Owner, 20 Dec 2026: the record lists open as cards; the older screen tests read the table (still one click away),
// so they start on Table. Card tests set 'cards' themselves.
beforeEach(() => localStorage.setItem('laboura_list_view', 'table'));
