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
  const groups = Map.groupBy(listings, (l) => l.countryCodes.join(' + '));

  return (
    <>
      <h1>Listings &amp; prices</h1>
      <p className="sub">
        570 products, grouped per channel.
      </p>

      <div className="tabs">
        {CHANNELS.map((c) => (
          <Link key={c} href={`/listings?channel=${c}`} className={c === channel ? 'on' : ''}>
            {c}
          </Link>
        ))}
      </div>

      <div className="split">
        <div className="card">
          <h2>{channel}</h2>
          <div className="grid">
            <div className="stat">
              <div className="label">Listings</div>
              <div className="value">{listings.length}</div>
            </div>
            <div className="stat">
              <div className="label">Variations</div>
              <div className="value">{listings.reduce((n, l) => n + l.variations.length, 0)}</div>
            </div>
          </div>
          <p className="note">{LIMITS[channel]}</p>
          {channel !== 'WEBSITE' && unpublished > 0 && (
            <ActionForm action={publish}>
              <input type="hidden" name="channel" value={channel} />
              <button className="secondary">Publish {unpublished} listing(s) (stub)</button>
            </ActionForm>
          )}
        </div>

        <div className="card">
          <h2>Default price formula</h2>
          <p className="note">Price = cost × markup × USD→MYR, unless overridden.</p>
          <ActionForm action={updatePricing}>
            <label>
              Markup
              <input name="markup" defaultValue={settings.markup} className="short" />
            </label>
            <label>
              USD → MYR
              <input name="usdToMyr" defaultValue={settings.usdToMyr} className="short" />
            </label>
            <button>Save and push</button>
          </ActionForm>
        </div>
      </div>

      {[...groups].map(([codes, group]) => (
        <section key={codes} className="group">
          <h2>
            {group[0].title.split(/ (?:Day Pass|Data Plan)/)[0]} <span className="note">{codes}</span>
          </h2>
          <div className="rows">
            <div className="row head">
              <span>Listing</span>
              <span className="num">Variations</span>
              <span className="num">Price range (MYR)</span>
              <span className="num">Range</span>
              <span>Status</span>
            </div>
            {group.map((listing) => {
                const prices = listing.variations.map((v) => Number(v.priceMyr));
                const min = Math.min(...prices);
                const max = Math.max(...prices);
                const pending = listing.variations.filter((v) => v.pendingPush).length;
                return (
                  <details key={listing.id}>
                    <summary className="row">
                      <span className="title">{listing.title.replace(/^.*? (?=Day Pass|Data Plan)/, '')}</span>
                      <span className="num">{listing.variations.length}</span>
                      <span className="num">
                        {min.toFixed(2)} – {max.toFixed(2)}
                      </span>
                      <span className="num">
                        <strong>{(max / min).toFixed(1)}×</strong>
                      </span>
                      <span>
                        {channel === 'WEBSITE' ? (
                          <span className="badge ok">live</span>
                        ) : (
                          <span className={`badge ${listing.externalId ? 'ok' : 'muted'}`}>{listing.externalId ? 'published' : 'not published'}</span>
                        )}{' '}
                        {pending > 0 && <span className="badge warn">{pending} to push</span>}
                      </span>
                    </summary>
                    <div>
                      <table>
                        <thead>
                          <tr>
                            <th>Data</th>
                            <th>Days</th>
                            <th className="num">Price (MYR)</th>
                            <th>Override (empty = formula)</th>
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
          </div>
        </section>
      ))}
    </>
  );
}
