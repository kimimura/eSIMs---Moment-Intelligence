import Link from 'next/link';
import { RefundTable } from '../../components/refund-table';
import { api } from '../../lib/api';
import type { RefundView } from '../../lib/types';

export default async function Refunds({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const all = (await searchParams).all === '1';
  const refunds = await api<RefundView[]>(`/admin/refunds${all ? '' : '?awaitingProviderCredit=true'}`);

  return (
    <>
      <h1>Refunds</h1>
      <p className="sub">
        Buyer refunds and provider credits.
      </p>
      <div className="tabs">
        <Link href="/refunds" className={all ? '' : 'on'}>
          Waiting for a provider credit
        </Link>
        <Link href="/refunds?all=1" className={all ? 'on' : ''}>
          All refunds
        </Link>
      </div>
      <div className="card">
        <RefundTable refunds={refunds} />
      </div>
    </>
  );
}
