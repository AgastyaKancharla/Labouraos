import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isNewVersionWaiting,
  isStaleBuildError,
  reloadForNewVersion,
  resetStaleBuildForTests,
  setCallInProgress,
  withNewVersionReload,
} from './staleBuild';

const stale = new TypeError('Failed to fetch dynamically imported module: https://app.laboura.com/assets/T-Home-DVKqttqm.js');

describe('reload after a new version went live', () => {
  afterEach(() => window.sessionStorage.clear());

  it('recognises the stale screen-file error and nothing else', () => {
    expect(isStaleBuildError(stale)).toBe(true);
    expect(isStaleBuildError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isStaleBuildError(new Error('Cannot read properties of undefined'))).toBe(false);
  });

  it('reloads once, then not again within a minute (a real outage still shows the error)', () => {
    const reload = vi.fn();
    expect(reloadForNewVersion(stale, 1_000_000, reload)).toBe(true);
    expect(reloadForNewVersion(stale, 1_030_000, reload)).toBe(false);
    expect(reloadForNewVersion(stale, 1_061_000, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
    expect(reloadForNewVersion(new Error('other'), 2_000_000, reload)).toBe(false);
  });

  it('does not reload when the reload cannot be remembered (storage blocked)', () => {
    const reload = vi.fn();
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(reloadForNewVersion(stale, 5_000_000, reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('a screen loader passes other errors through', async () => {
    const boom = new Error('render bug');
    await expect(withNewVersionReload(() => Promise.reject(boom))()).rejects.toBe(boom);
    await expect(withNewVersionReload(() => Promise.resolve('ok'))()).resolves.toBe('ok');
  });
});

describe('a new version never reloads a live call (9 Dec 2026)', () => {
  afterEach(() => {
    window.sessionStorage.clear();
    resetStaleBuildForTests();
  });

  it('waits while the phone is ringing or live, and reloads once when the call ends', () => {
    const reload = vi.fn();
    setCallInProgress(true);
    expect(reloadForNewVersion(stale, 1_000_000, reload)).toBe(true); // handled, but not now
    expect(reload).not.toHaveBeenCalled();
    expect(isNewVersionWaiting()).toBe(true);
    setCallInProgress(true); // still the same call
    expect(reload).not.toHaveBeenCalled();
    setCallInProgress(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(isNewVersionWaiting()).toBe(false);
    setCallInProgress(true);
    setCallInProgress(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a call that ends with no stale screen never reloads the page', () => {
    const reload = vi.fn();
    setCallInProgress(true);
    setCallInProgress(false);
    expect(reload).not.toHaveBeenCalled();
    expect(isNewVersionWaiting()).toBe(false);
  });

  it('other errors during a call are still not handled here', () => {
    setCallInProgress(true);
    expect(reloadForNewVersion(new Error('render bug'), 1, vi.fn())).toBe(false);
    expect(isNewVersionWaiting()).toBe(false);
  });

  it('outside a call it reloads as before', () => {
    const reload = vi.fn();
    expect(reloadForNewVersion(stale, 1_000_000, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
