import { IMPROVED_SALES_PATH } from '@/lib/land-sales/sales-path';
import { SalesSearchSheet } from '../sales-search-sheet';

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default function ImprovedSalesSearchPage({ searchParams }: PageProps) {
  return <SalesSearchSheet path={IMPROVED_SALES_PATH} searchParams={searchParams} />;
}
