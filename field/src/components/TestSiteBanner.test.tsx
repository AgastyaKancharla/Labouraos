import { Text } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react-native';
import { ApiProvider } from '@/api/ApiProvider';
import { createApiClient } from '@/api/client';
import { I18nProvider } from '@/i18n';
import { createMemoryStore } from '@/lib/storage';
import { TestSiteBanner } from './TestSiteBanner';

/** GET /health as the server answers it: the test setup (with or without a real vendor) or live (no field at all). */
function health(body: Record<string, unknown>): typeof fetch {
  return (async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ status: 'ok', smsCodes: true, cardPayments: false, ...body }) })) as unknown as typeof fetch;
}

function renderBanner(body: Record<string, unknown>, children?: React.ReactNode) {
  const api = createApiClient({ baseUrl: 'https://api.test', getToken: () => null, onUnauthorized: jest.fn(), fetchImpl: health(body) });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <ApiProvider api={api}>
      <QueryClientProvider client={queryClient}>
        <I18nProvider storage={createMemoryStore()} initialLanguage="en">
          <TestSiteBanner>{children}</TestSiteBanner>
        </I18nProvider>
      </QueryClientProvider>
    </ApiProvider>,
  );
}

describe('"TEST SITE" banner (Laboura Field, field QA pass, 14 Dec 2026)', () => {
  it('shows nothing on the live system (GET /health has no testSite field)', async () => {
    renderBanner({});
    await waitFor(() => expect(screen.queryByTestId('test-site-banner')).toBeNull());
  });

  it('shows the words from the server when every vendor is pretend', async () => {
    renderBanner({ testSite: { level: 'pretend', text: 'TEST SITE — no real messages or calls.' } });
    await waitFor(() => expect(screen.getByTestId('test-site-banner')).toHaveTextContent('TEST SITE — no real messages or calls.'));
  });

  it('still shows the screen below it (the app never remounts when the strip appears)', async () => {
    renderBanner({ testSite: { level: 'real', text: 'TEST SITE — real WhatsApp messages ARE being sent, to anyone (no safety list is set).' } }, <Text testID="below">Today</Text>);
    await waitFor(() => expect(screen.getByTestId('test-site-banner')).toHaveTextContent(/real WhatsApp messages ARE being sent/));
    expect(screen.getByTestId('below')).toBeTruthy();
  });
});
