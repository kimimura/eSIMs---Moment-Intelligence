import Link from 'next/link';
import { api } from '../lib/api';
import type { ChannelReport, OrderProfit } from '../lib/types';

export default async function Dashboard() {
  const [report, orders] = await Promise.all([
    api<ChannelReport[]>('/admin/reports/profit-by-channel'),
    api<OrderProfit[]>('/admin/orders'),
  ]);

  return (
    <>
      <h1>Profit by channel</h1>
      <p className="sub">What each channel really earns after its fees, refunds and eSIM costs (all time, MYR).</p>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Channel</th>
              <th className="num">Orders</th>
              <th className="num">eSIMs</th>
              <th className="num">Refund rate</th>
              <th className="num">Received</th>
              <th className="num">eSIM cost</th>
              <th className="num">Buyer refunds</th>
              <th className="num">Provider credits</th>
              <th className="num">Profit</th>
              <th className="num">Margin</th>
            </tr>
          </thead>
          <tbody>
            {report.map((r) => (
              <tr key={r.channel}>
                <td>
                  {r.channel} {r.provisionalOrders > 0 && <span className="badge warn">{r.provisionalOrders} provisional</span>}
                </td>
                <td className="num">{r.orders}</td>
                <td className="num">{r.units}</td>
                <td className="num">{r.refundRatePct}%</td>
                <td className="num">{r.receivedMyr}</td>
                <td className="num">{r.esimCostMyr}</td>
                <td className="num">{r.buyerRefundsMyr}</td>
                <td className="num">{r.providerCreditsMyr}</td>
                <td className="num">
                  <strong>{r.profitMyr}</strong>
                </td>
                <td className="num">{r.marginPct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">
          Provisional = the channel payout is not known yet, or a refunded eSIM still waits for its provider credit.
        </p>
      </div>

      <h2>Latest orders</h2>
      <div className="card">
        {orders.length === 0 ? (
          <p className="note">
            No orders yet. <Link href="/orders">Place a website order</Link>.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Channel</th>
                <th className="num">eSIMs</th>
                <th className="num">Received</th>
                <th className="num">Profit</th>
              </tr>
            </thead>
            <tbody>
              {orders.slice(0, 10).map((o) => (
                <tr key={o.orderId}>
                  <td>
                    <Link href={`/orders/${o.orderId}`}>{o.externalOrderId}</Link>
                  </td>
                  <td>{o.channel}</td>
                  <td className="num">
                    {o.units}
                    {o.unitsRefunded > 0 && ` (${o.unitsRefunded} refunded)`}
                  </td>
                  <td className="num">{o.receivedMyr}</td>
                  <td className="num">{o.profitMyr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
