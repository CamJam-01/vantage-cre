import { LAND_SALES_PATH } from '@/lib/land-sales/sales-path';
import { SalesSearchSheet } from '../sales-search-sheet';

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function LandSalesSearchPage({ searchParams }: PageProps) {
  return <SalesSearchSheet path={LAND_SALES_PATH} searchParams={searchParams} />;
}
