import { AUTOMATIC_HITS_SWITCH } from '../common/runtime-switch/automatic-hits';
import { RuntimeSwitchService } from '../common/runtime-switch/runtime-switch.service';

/**
 * Since 26 Dec 2026 the automatic hit rule is paused (switch `automatic_hits`, no row = off). A spec that tests the rule itself
 * (a no-pickup hit, a no-show hit, the third hit switching a profile off) turns the switch on here, for the whole spec file,
 * and every other switch keeps its real value. Call it in beforeAll; call the returned function in afterAll.
 */
export function turnAutomaticHitsOn(): () => void {
  const original = RuntimeSwitchService.prototype.isOn;
  const spy = jest.spyOn(RuntimeSwitchService.prototype, 'isOn').mockImplementation(function (this: RuntimeSwitchService, key: string) {
    return key === AUTOMATIC_HITS_SWITCH ? Promise.resolve(true) : original.call(this, key);
  });
  return () => spy.mockRestore();
}
