import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStaleBuildError, reloadForNewVersion, withNewVersionReload } from './staleBuild';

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
