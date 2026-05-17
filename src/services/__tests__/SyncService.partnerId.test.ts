import { resolvePartnerIdForSync } from '../partnerId';

describe('resolvePartnerIdForSync', () => {
  it('returns false when there is no partner id', () => {
    expect(resolvePartnerIdForSync(null)).toBe(false);
  });

  it('returns the partner id when it is already a confirmed Odoo id', () => {
    expect(resolvePartnerIdForSync(12345)).toBe(12345);
  });

  it('throws for temp/offline customer ids that are not confirmed in Odoo yet', () => {
    expect(() => resolvePartnerIdForSync(1000000001)).toThrow(
      'Partner ID 1000000001 is not confirmed in Odoo yet',
    );
  });
});
