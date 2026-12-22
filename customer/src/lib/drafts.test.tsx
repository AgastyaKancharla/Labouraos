import { act, renderHook } from '@testing-library/react-native';
import { createMemoryStore } from '@/lib/storage';
import { draftKey, useDraft } from './drafts';

describe('drafts (owner, 22 Dec 2026: going back must not lose the half-filled form)', () => {
  it('saves the last typing at once when the screen closes', async () => {
    const storage = createMemoryStore();
    const { result, unmount } = await renderHook(() => useDraft('job_seeker', { name: '' }, storage));
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      result.current[1]({ name: 'Ravi' });
    });
    await unmount();
    expect(await storage.getItem(draftKey('job_seeker'))).toBe(JSON.stringify({ name: 'Ravi' }));
  });

  it('brings the saved form back when the screen opens again', async () => {
    const storage = createMemoryStore();
    await storage.setItem(draftKey('business'), JSON.stringify({ name: 'Shop' }));
    const { result } = await renderHook(() => useDraft('business', { name: '' }, storage));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current[0]).toEqual({ name: 'Shop' });
  });
});
