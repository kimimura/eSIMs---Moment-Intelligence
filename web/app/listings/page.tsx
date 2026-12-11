import Link from 'next/link';
import { ActionForm } from '../../components/action-form';
import { api } from '../../lib/api';
import type { Channel, ListingView, PricingSettings } from '../../lib/types';
import { publish, setPrice, updatePricing } from '../actions';

const CHANNELS: Channel[] = ['SHOPEE', 'LAZADA', 'WEBSITE'];
const LIMITS: Record<Channel, string> = {
  SHOPEE: 'Shopee MY: 2 tiers, at most 50 variations and a 7× price range per listing',
  LAZADA: 'Lazada MY: 2 tiers, at most 60 variations per listing',
  WEBSITE: 'Our website: no limits, one listing per destination and type',
};

export default async function Listings({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const requested = (await searchParams).channel as Channel | undefined;
  const channel = requested && CHANNELS.includes(requested) ? requested : 'SHOPEE';
  const [listings, settings] = await Promise.all([
    api<ListingView[]>(`/admin/listings/${channel}`),
    api<PricingSettings>('/admin/pricing'),
  ]);
  const unpublished = listings.filter((l) => l.externalId === null).length;

  return (
    <>
      <h1>Listings &amp; prices</h1>
      <p className="sub">
        570 provider products grouped into listings per channel. Price = override, or cost × markup × USD→MYR.
      </p>

      <div className="card">
        <h2>Default price formula</h2>
        <ActionForm action={updatePricing}>
          <label>
            Markup
            <input name="markup" defaultValue={settings.markup} className="short" />
          </label>
          <label>
            USD → MYR
            <input name="usdToMyr" defaultValue={settings.usdToMyr} className="short" />
          </label>
          <button>Save and push to Shopee/Lazada</button>
        </ActionForm>
      </div>

      <div className="tabs">
        {CHANNELS.map((c) => (
          <Link key={c} href={`/listings?channel=${c}`} className={c === channel ? 'on' : ''}>
            {c}
          </Link>
        ))}
      </div>

      <div className="card">
        <strong>
          {listings.length} listings, {listings.reduce((n, l) => n + l.variations.length, 0)} variations.
        </strong>{' '}
        <span className="note">{LIMITS[channel]}</span>
        {channel !== 'WEBSITE' && unpublished > 0 && (
          <div style={{ marginTop: 8 }}>
            <ActionForm action={publish}>
              <input type="hidden" name="channel" value={channel} />
              <button className="secondary">Publish {unpublished} listing(s) to {channel} (stub)</button>
              <span className="note">Needed before price changes can be pushed: it gives each variation a {channel} SKU ID.</span>
            </ActionForm>
          </div>
        )}
      </div>

      {listings.map((listing) => {
        const prices = listing.variations.map((v) => Number(v.priceMyr));
        const min = Math.min(...prices);
        const max = Math.max(...prices);
        const pending = listing.variations.filter((v) => v.pendingPush).length;
        return (
          <details key={listing.id}>
            <summary>
              <span className="title">{listing.title}</span>
              <span>{listing.variations.length} variations</span>
              <span>
                {min.toFixed(2)} – {max.toFixed(2)} MYR <strong>({(max / min).toFixed(1)}×)</strong>
              </span>
              {channel !== 'WEBSITE' && (
                <span className={`badge ${listing.externalId ? 'ok' : 'muted'}`}>{listing.externalId ? 'published' : 'not published'}</span>
              )}
              {pending > 0 && <span className="badge warn">{pending} waiting to push</span>}
            </summary>
            <div>
              <table>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Days</th>
                    <th className="num">Price (MYR)</th>
                    <th>Override for {channel} (empty = default formula)</th>
                  </tr>
                </thead>
                <tbody>
                  {listing.variations.map((v) => (
                    <tr key={v.id}>
                      <td>{v.data}</td>
                      <td>{v.days}</td>
                      <td className="num">
                        {v.priceMyr} {v.priceOverrideMyr && <span className="badge">override</span>}
                      </td>
                      <td>
                        <ActionForm action={setPrice} inline>
                          <input type="hidden" name="variationId" value={v.id} />
                          <input name="priceMyr" defaultValue={v.priceOverrideMyr ?? ''} placeholder="e.g. 12.50" className="short" />
                          <button className="secondary">Save</button>
                        </ActionForm>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </>
  );
}
