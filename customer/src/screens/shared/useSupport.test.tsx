import { renderHook, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiProvider } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { fakeApi } from '@/test/render';
import { PUBLIC_SUPPORT, useSupport } from './useSupport';

const config = (support: { phone: string | null; email: string | null }) => async () => ({
  googleSignIn: false,
  googleWebClientId: null,
  googleIosClientId: null,
  appleSignIn: false,
  otpTestMode: false,
  support,
});

/** Asks with this answer from the server, and waits until the hook shows what is expected. */
async function expectSupport(support: { phone: string | null; email: string | null }, expected: { phone: string | null; email: string | null }) {
  const api = fakeApi({ config: config(support) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ApiProvider api={api}>{children}</ApiProvider>
    </QueryClientProvider>
  );
  const { result } = await renderHook(() => useSupport(), { wrapper });
  await waitFor(() => expect(client.getQueryState(queryKeys.config)?.status).toBe('success'));
  await waitFor(() => expect(result.current).toEqual(expected));
}

describe('useSupport', () => {
  const saved = process.env.EXPO_PUBLIC_V2;
  afterEach(() => {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_V2;
    else process.env.EXPO_PUBLIC_V2 = saved;
  });

  it('the connected build always has a way to reach Laboura', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await expectSupport({ phone: null, email: null }, PUBLIC_SUPPORT);
    await expectSupport({ phone: '+91 80000 00000', email: null }, { phone: '+91 80000 00000', email: PUBLIC_SUPPORT.email });
  });

  it('the present app hides what the server does not give', async () => {
    delete process.env.EXPO_PUBLIC_V2;
    await expectSupport({ phone: null, email: null }, { phone: null, email: null });
  });
});
