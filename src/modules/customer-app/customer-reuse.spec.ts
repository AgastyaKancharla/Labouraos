import { CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { CustomerReuseService } from './customer-reuse.service';

/** "Shall we use the same details?" (owner, 2 Dec 2026): only my own profile, only name and place. */
describe('CustomerReuseService', () => {
  const prisma = {
    jobSeeker: { findUnique: jest.fn(async () => ({ name: 'Ravi Kumar', locality: 'JP Nagar', pincode: '560078', latitude: 12.9, longitude: 77.58 })) },
    referral: { findUnique: jest.fn(async () => null) },
    business: { findUnique: jest.fn(async () => ({ name: 'Sri Sai Foods', ownerName: 'Ravi Kumar', locality: 'JP Nagar', pincode: '560078', latitude: 12.9, longitude: 77.58 })) },
  };
  const profileRow = (over: Record<string, unknown>) => ({ id: 'p', accountId: 'acc-1', kind: 'job_seeker', role: 'self', jobSeekerId: null, businessId: null, branchId: null, referralId: null, ...over });

  it('a job seeker profile gives its name, area, pin code and map pin', async () => {
    const scope = { profile: jest.fn(async () => profileRow({ jobSeekerId: 'js-1' })) };
    const service = new CustomerReuseService(prisma as never, scope as never);
    await expect(service.details('acc-1', 'p-js')).resolves.toEqual({
      kind: 'job_seeker', name: 'Ravi Kumar', area: 'JP Nagar', pincode: '560078', latitude: 12.9, longitude: 77.58, businessName: null,
    });
    expect(scope.profile).toHaveBeenCalledWith('acc-1', 'p-js');
  });

  it('a business gives the owner name only to its owner, and its board name', async () => {
    const owner = new CustomerReuseService(prisma as never, { profile: jest.fn(async () => profileRow({ kind: 'business', role: 'owner', businessId: 'b-1' })) } as never);
    await expect(owner.details('acc-1', 'p-b')).resolves.toMatchObject({ name: 'Ravi Kumar', businessName: 'Sri Sai Foods' });
    const manager = new CustomerReuseService(prisma as never, { profile: jest.fn(async () => profileRow({ kind: 'business', role: 'manager', businessId: 'b-1' })) } as never);
    await expect(manager.details('acc-1', 'p-b')).resolves.toMatchObject({ name: null, businessName: 'Sri Sai Foods' });
  });

  it("someone else's profile is refused before anything is read", async () => {
    prisma.jobSeeker.findUnique.mockClear();
    const scope = { profile: jest.fn(async () => { throw new CustomerApiError(404, 'PROFILE_NOT_FOUND', 'Profile not found'); }) };
    const service = new CustomerReuseService(prisma as never, scope as never);
    await expect(service.details('acc-2', 'p-js')).rejects.toBeInstanceOf(CustomerApiError);
    expect(prisma.jobSeeker.findUnique).not.toHaveBeenCalled();
  });
});
