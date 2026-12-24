/**
 * A stand-in for RegistrationStepsPolicy in specs. `registrationStepsStub(true)` is the OLD behaviour
 * (selfie and ID check asked everywhere); `false` is consent-only for every call-centre link.
 */
export function registrationStepsStub(required: boolean) {
  return {
    switchOn: async () => required,
    isCallCentreLink: (metadata: unknown) => {
      const m = (metadata && typeof metadata === 'object' ? metadata : {}) as { registrationOnly?: unknown; issuedTo?: unknown };
      return m.registrationOnly === true || m.issuedTo === 'payment_link';
    },
    requiredForLink: async () => required,
    requiredForSeeker: async () => required,
    requiredForSeekers: async (ids: string[]) => new Map(ids.map((id) => [id, required] as const)),
    requiredForAgreementLink: async () => required,
    consentOnlyMatchableIds: async () => [] as string[],
  };
}
