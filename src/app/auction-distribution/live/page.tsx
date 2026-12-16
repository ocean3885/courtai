import { type TaxRule } from '@/lib/tax-review';
import { query } from '@/lib/db';
import type { HousingRule } from '@/lib/housing-priority';
import { MainLayout } from '@/components/layout';
import AuctionDistributionIntake from '../AuctionDistributionIntake';

export const dynamic = 'force-dynamic';

export default async function AuctionDistributionPage() {
  let rules: HousingRule[] = [];
  try {
    rules = (
      await query<HousingRule>(`
      SELECT effective_from::text AS date, decree_number AS decree, region_no::text AS region,
             region_description AS description, deposit_limit_krw::text AS deposit,
             priority_limit_krw::text AS "limit", (housing_value_cap_ratio * 10000)::int AS ratio
      FROM housing_lease_priority_rules
      WHERE prorate_if_over_cap AND combine_household_deposits
      ORDER BY effective_from DESC, region_no
    `)
    ).rows;
  } catch (error) {
    console.error('Housing priority rules unavailable', error);
  }
  let taxRules: TaxRule[] | undefined;
  try {
    taxRules = (
      await query<TaxRule>('SELECT kind,item,property,revision FROM auction_tax_items WHERE active ORDER BY kind,item')
    ).rows;
  } catch (error) {
    console.error('Tax item catalog unavailable', error);
  }
  return (
    <MainLayout wide>
      <AuctionDistributionIntake rules={rules} taxCatalog={taxRules} />
    </MainLayout>
  );
}
