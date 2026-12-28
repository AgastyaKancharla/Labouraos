/**
 * Every price the first payment has had. PricingPolicy is versioned, so a payment made before the CEO changed the price
 * is still known as a first payment (receipts, the ₹400 balance, the pay gates, reports).
 */
export async function firstPaymentPrices(db: {
  pricingPolicy: { findMany: (args: { select: { firstPaymentPaise: true }; distinct: ['firstPaymentPaise'] }) => PromiseLike<Array<{ firstPaymentPaise: number }>> };
}): Promise<number[]> {
  const rows = await db.pricingPolicy.findMany({ select: { firstPaymentPaise: true }, distinct: ['firstPaymentPaise'] });
  return rows.map((row) => row.firstPaymentPaise);
}
