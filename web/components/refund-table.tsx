import Link from 'next/link';
import { recordCredit } from '../app/actions';
import type { RefundView } from '../lib/types';
import { ActionForm } from './action-form';

export function RefundTable({ refunds, showOrder = true }: { refunds: RefundView[]; showOrder?: boolean }) {
  if (refunds.length === 0) return <p className="note">No refunds.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Refund</th>
          {showOrder && <th>Order</th>}
          <th>Reason</th>
          <th className="num">Buyer got back (MYR)</th>
          <th>eSIM</th>
          <th>Provider credited back (USD)</th>
        </tr>
      </thead>
      <tbody>
        {refunds.flatMap((refund) =>
          refund.items.map((item, i) => (
            <tr key={item.id}>
              <td>{i === 0 && refund.externalRefundId}</td>
              {showOrder && <td>{i === 0 && <Link href={`/orders/${refund.orderId}`}>#{refund.orderId}</Link>}</td>}
              <td>{i === 0 && (refund.reason ?? '')}</td>
              <td className="num">{i === 0 && refund.buyerRefundMyr}</td>
              <td>#{item.esimId}</td>
              <td>
                {item.providerCreditUsd !== null && <span className="badge ok">{item.providerCreditUsd} recorded</span>}
                <ActionForm action={recordCredit} inline>
                  <input type="hidden" name="refundItemId" value={item.id} />
                  <input name="creditUsd" placeholder="e.g. 1.10 or 0" defaultValue={item.providerCreditUsd ?? ''} className="short" />
                  <button className="secondary">{item.providerCreditUsd === null ? 'Record' : 'Correct'}</button>
                </ActionForm>
              </td>
            </tr>
          )),
        )}
      </tbody>
    </table>
  );
}
