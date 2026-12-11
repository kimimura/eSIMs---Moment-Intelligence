import Link from 'next/link';
import QRCode from 'qrcode';
import { ActionForm } from '../../../components/action-form';
import { RefundTable } from '../../../components/refund-table';
import { api } from '../../../lib/api';
import type { OrderDetail, RefundView } from '../../../lib/types';
import { markInUse, providerFailed, providerIssued, rebuy, refundEsim } from '../../actions';

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [order, refunds] = await Promise.all([api<OrderDetail>(`/admin/orders/${id}`), api<RefundView[]>('/admin/refunds')]);
  const qrImages = new Map(
    await Promise.all(
      order.items
        .flatMap((item) => item.esims)
        .filter((e) => e.qrCode)
        .map(async (e) => [e.id, await QRCode.toDataURL(e.qrCode!, { margin: 1 })] as const),
    ),
  );
  const p = order.profit;

  return (
    <>
      <p>
        <Link href="/orders">← Orders</Link>
      </p>
      <h1>
        {order.channel} order {order.externalOrderId}
      </h1>
      <p className="sub">
        Placed {new Date(order.createdAt).toLocaleString()} · {order.buyerEmail ?? 'no buyer email'}
      </p>

      <div className="card">
        <h2>Profit</h2>
        <div className="grid">
          <div className="stat">
            <div className="label">Received from {order.channel}</div>
            <div className="value">{p.receivedMyr}</div>
            <div className="note">{p.receivedSource}</div>
          </div>
          <div className="stat">
            <div className="label">− Refunded to buyer</div>
            <div className="value">{p.buyerRefundsMyr}</div>
          </div>
          <div className="stat">
            <div className="label">− eSIM cost</div>
            <div className="value">{p.esimCostMyr}</div>
            <div className="note">USD cost × rate saved at purchase</div>
          </div>
          <div className="stat">
            <div className="label">+ Provider credits</div>
            <div className="value">{p.providerCreditsMyr}</div>
          </div>
          <div className="stat">
            <div className="label">= Profit (MYR)</div>
            <div className="value">{p.profitMyr}</div>
            {!p.final && <span className="badge warn">provisional</span>}
          </div>
        </div>
      </div>

      {order.items.map((item) => (
        <div className="card" key={item.id}>
          <h2>
            {item.productCode} × {item.quantity} at {item.unitPriceMyr} MYR
          </h2>
          <table>
            <thead>
              <tr>
                <th>Unit</th>
                <th>Status</th>
                <th>Provider</th>
                <th>QR code (shown only while issued)</th>
                <th>Play the provider</th>
                <th>Refund</th>
              </tr>
            </thead>
            <tbody>
              {item.esims.map((esim) => (
                <tr key={esim.id}>
                  <td>
                    #{esim.id}
                    <div className="note">unit {esim.unitIndex}</div>
                  </td>
                  <td>
                    <span className={`badge ${esim.status}`}>{esim.status}</span>
                    {esim.failureCode && <div className="note">code {esim.failureCode}</div>}
                  </td>
                  <td>
                    <div className="note">order {esim.providerOrderNo ?? '—'}</div>
                    <div className="note">status {esim.providerStatus ?? '—'}</div>
                    <div className="note">ICCID {esim.iccid ?? '—'}</div>
                  </td>
                  <td>
                    {esim.qrCode ? (
                      <>
                        <img className="qr" src={qrImages.get(esim.id)} alt="eSIM install QR code" />
                        <div>
                          <code>{esim.qrCode}</code>
                        </div>
                      </>
                    ) : (
                      <span className="note">—</span>
                    )}
                  </td>
                  <td className="actions">
                    {esim.status === 'ORDERED' && (
                      <>
                        <ActionForm action={providerIssued}>
                          <input type="hidden" name="idempotencyKey" value={esim.idempotencyKey} />
                          <input type="hidden" name="providerOrderNo" value={esim.providerOrderNo ?? ''} />
                          <button>Webhook: issued</button>
                        </ActionForm>
                        <ActionForm action={providerFailed}>
                          <input type="hidden" name="idempotencyKey" value={esim.idempotencyKey} />
                          <input type="hidden" name="providerOrderNo" value={esim.providerOrderNo ?? ''} />
                          <button className="danger">Webhook: failed</button>
                        </ActionForm>
                      </>
                    )}
                    {(esim.status === 'ISSUED' || esim.status === 'DELIVERED') && esim.providerStatus !== 'INUSE' && (
                      <ActionForm action={markInUse}>
                        <input type="hidden" name="providerOrderNo" value={esim.providerOrderNo ?? ''} />
                        <button className="secondary">Webhook: buyer started using it</button>
                      </ActionForm>
                    )}
                    {esim.status === 'FAILED' && (
                      <ActionForm action={rebuy}>
                        <input type="hidden" name="esimId" value={esim.id} />
                        <button className="secondary">Buy again (new key)</button>
                      </ActionForm>
                    )}
                    {esim.status === 'PENDING' && <span className="note">Waiting for the provider: use “Retry” on Orders</span>}
                  </td>
                  <td>
                    {esim.status === 'REFUNDED' ? (
                      <span className="note">Refunded</span>
                    ) : order.channel === 'WEBSITE' ? (
                      <ActionForm action={refundEsim}>
                        <input type="hidden" name="externalOrderId" value={order.externalOrderId} />
                        <input type="hidden" name="esimId" value={esim.id} />
                        <label>
                          Buyer gets (MYR)
                          <input name="amountMyr" defaultValue={item.unitPriceMyr} className="short" />
                        </label>
                        <button className="danger">Refund</button>
                      </ActionForm>
                    ) : (
                      <span className="note">Comes from {order.channel}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      <div className="card">
        <h2>Refunds on this order</h2>
        <p className="note">The provider has no refund API: ask them by hand, then record what they credited back (can be 0).</p>
        <RefundTable refunds={refunds.filter((r) => r.orderId === order.id)} showOrder={false} />
      </div>
    </>
  );
}
