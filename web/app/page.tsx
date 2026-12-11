import Link from 'next/link';
import { api } from '../lib/api';
import type { ChannelReport, OrderProfit } from '../lib/types';

export default async function Dashboard() {
  const [report, orders] = await Promise.all([
    api<ChannelReport[]>('/admin/reports/profit-by-channel'),
    api<OrderProfit[]>('/admin/orders'),
  ]);
  const cents = (key: 'receivedMyr' | 'profitMyr') => report.reduce((n, r) => n + Math.round(Number(r[key]) * 100), 0);
  const received = cents('receivedMyr');
  const profit = cents('profitMyr');
  const totals = [
    { label: 'Orders', value: report.reduce((n, r) => n + r.orders, 0) },
    { label: 'eSIMs', value: report.reduce((n, r) => n + r.units, 0) },
    { label: 'Received (MYR)', value: (received / 100).toFixed(2) },
    { label: 'Profit (MYR)', value: (profit / 100).toFixed(2) },
    { label: 'Margin', value: `${received === 0 ? '0.0' : ((profit / received) * 100).toFixed(1)}%` },
  ];

  return (
    <>
      <h1>Dashboard</h1>
      <p className="sub">After fees, refunds and eSIM costs. All time, MYR.</p>

      <div className="grid">
        {totals.map((t) => (
          <div key={t.label} className="stat">
            <div className="label">{t.label}</div>
            <div className="value">{t.value}</div>
          </div>
        ))}
      </div>

      <h2>Profit by channel</h2>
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
          Provisional: payout not known yet, or a provider credit still pending.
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
