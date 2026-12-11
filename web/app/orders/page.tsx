import Link from 'next/link';
import { ActionForm } from '../../components/action-form';
import { api } from '../../lib/api';
import type { ListingView, OrderProfit } from '../../lib/types';
import { placeOrder, retryStuck } from '../actions';

export default async function Orders() {
  const [listings, orders] = await Promise.all([api<ListingView[]>('/admin/listings/WEBSITE'), api<OrderProfit[]>('/admin/orders')]);

  return (
    <>
      <h1>Orders</h1>
      <p className="sub">Every order from every channel, with its profit. New orders here go through the same endpoint our website calls.</p>

      <div className="card">
        <h2>Place a website order</h2>
        <ActionForm action={placeOrder}>
          <label>
            Product
            <select name="variationId" required defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              {listings.map((l) => (
                <optgroup key={l.id} label={l.title}>
                  {l.variations.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.data}, {v.days} · {v.priceMyr} MYR
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            Quantity
            <input name="quantity" type="number" min={1} max={10} defaultValue={1} className="short" />
          </label>
          <label>
            Buyer email
            <input name="buyerEmail" type="email" defaultValue="buyer@example.com" />
          </label>
          <label>
            Gateway fee (MYR)
            <input name="gatewayFeeMyr" defaultValue="0.50" className="short" />
          </label>
          <button>Pay and place order</button>
        </ActionForm>
        <p className="note">
          Shopee and Lazada orders arrive through their push callbacks, which need their real APIs; those flows are covered by the API tests.
        </p>
      </div>

      <div className="card">
        <h2>All orders</h2>
        <ActionForm action={retryStuck}>
          <button className="secondary">Retry stuck purchases and deliveries</button>
          <span className="note">Re-sends pending provider purchases with their original idempotency keys.</span>
        </ActionForm>
        <table style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Order</th>
              <th>Channel</th>
              <th>Placed</th>
              <th className="num">eSIMs</th>
              <th className="num">Paid</th>
              <th className="num">Received</th>
              <th className="num">Cost</th>
              <th className="num">Refunds</th>
              <th className="num">Credits</th>
              <th className="num">Profit</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.orderId}>
                <td>
                  <Link href={`/orders/${o.orderId}`}>{o.externalOrderId}</Link>
                </td>
                <td>{o.channel}</td>
                <td>{new Date(o.createdAt).toLocaleString()}</td>
                <td className="num">
                  {o.units}
                  {o.unitsRefunded > 0 && ` (${o.unitsRefunded} refunded)`}
                </td>
                <td className="num">{o.paidMyr}</td>
                <td className="num">{o.receivedMyr}</td>
                <td className="num">{o.esimCostMyr}</td>
                <td className="num">{o.buyerRefundsMyr}</td>
                <td className="num">{o.providerCreditsMyr}</td>
                <td className="num">
                  <strong>{o.profitMyr}</strong> {!o.final && <span className="badge warn">provisional</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {orders.length === 0 && <p className="note">No orders yet.</p>}
      </div>
    </>
  );
}
