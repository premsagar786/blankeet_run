import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Wordmark } from '../components/Brand';
import DonationMap, { AREA_CENTROIDS } from '../components/DonationMap';
import { Banner, Button, Card, Field, Input, Select, Textarea } from '../components/ui';
import { useApi } from '../lib/useApi';
import { fileToPhotoDataUrl } from '../lib/photo';
import { itemLabel, quantityLabel } from '../lib/format';

const ITEM_TYPES = ['BLANKET', 'JACKET', 'SLEEPING_BAG', 'GLOVES', 'HAT', 'SOCKS', 'OTHER'];
const CONDITIONS = ['NEW', 'GOOD', 'FAIR'];
const AREA_NAMES = Object.keys(AREA_CENTROIDS);

function nextSteps(pointName) {
  return [
    'Submit this form. Your offer appears on the live map by metro area.',
    'A signed-in volunteer sees your full address, contact details, note, and photo.',
    'They collect the items and take them to your preferred collection point.',
    `The point records the drop-off${pointName ? ` at ${pointName}` : ''} and the offer closes.`,
  ];
}

export default function Donate() {
  const summary = useApi('/public/donations/summary');
  const [form, setForm] = useState({
    donorName: '',
    email: '',
    phone: '',
    address: '',
    area: 'Delhi NCR',
    ...AREA_CENTROIDS['Delhi NCR'],
    itemType: 'BLANKET',
    quantity: 1,
    condition: 'GOOD',
    note: '',
    pointId: '',
    photo: null,
  });
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [receipt, setReceipt] = useState(null);

  const points = summary.data?.points || [];
  const totals = summary.data?.totals;
  const selectedPoint = points.find((point) => point.pointId === form.pointId) || null;

  const steps = useMemo(() => nextSteps(selectedPoint?.name), [selectedPoint?.name]);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function chooseArea(area) {
    const centroid = AREA_CENTROIDS[area];
    setForm((current) => ({ ...current, area, lat: centroid.lat, lng: centroid.lng }));
  }

  function placePin({ lat, lng, area }) {
    setForm((current) => ({ ...current, lat, lng, area }));
  }

  async function choosePhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      const dataUrl = await fileToPhotoDataUrl(file);
      update('photo', dataUrl);
    } catch (err) {
      setPhotoError(err.message);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError(null);

    if (!form.email.trim() && !form.phone.trim()) {
      setError('Add an email address or a phone number so a volunteer can coordinate pickup.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.post('/public/donations', {
        donorName: form.donorName,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        address: form.address,
        area: form.area,
        lat: form.lat,
        lng: form.lng,
        itemType: form.itemType,
        quantity: Number(form.quantity),
        condition: form.condition,
        note: form.note.trim() || undefined,
        pointId: form.pointId || undefined,
        photo: form.photo || undefined,
      });
      setReceipt({ donation: result.donation, lat: form.lat, lng: form.lng });
      summary.reload();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function reset() {
    const centroid = AREA_CENTROIDS['Delhi NCR'];
    setForm({
      donorName: '',
      email: '',
      phone: '',
      address: '',
      area: 'Delhi NCR',
      ...centroid,
      itemType: 'BLANKET',
      quantity: 1,
      condition: 'GOOD',
      note: '',
      pointId: '',
      photo: null,
    });
    setReceipt(null);
    setError(null);
    setPhotoError(null);
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link to="/" aria-label="Blanket Run home">
            <Wordmark />
          </Link>
          <nav className="nav ml-auto" aria-label="Page">
            <Link to="/" className="navlink">
              Home
            </Link>
            <Link to="/#live" className="navlink">
              Live map
            </Link>
            <Link to="/login" className="navlink">
              Volunteer sign in
            </Link>
          </nav>
        </div>
      </header>

      <main className="container donate-main">
        <div className="donate-grid">
          <aside className="donate-intro">
            <h1 className="donate-title">Put your blankets on the map.</h1>
            <p className="donate-lede">
              Tell us what you have and where it can be collected. A volunteer gets the address, the photo, and
              your note. The public map only ever shows the metro area.
            </p>

            <figure className="donate-photo">
              <img
                src="/images/donation-drive.jpg"
                alt="Volunteers handing folded clothes and blankets to elderly women at a community event in India"
              />
              <figcaption>A warm layer is one of the simplest ways to care for a neighbour.</figcaption>
            </figure>

            <div className="donate-live well">
              <div>
                <span>Blankets pledged</span>
                <strong>{totals ? totals.blanketCount : '—'}</strong>
              </div>
              <div>
                <span>Items pledged</span>
                <strong>{totals ? totals.itemCount : '—'}</strong>
              </div>
              <div>
                <span>Waiting for pickup</span>
                <strong>{totals ? totals.pendingCount : '—'}</strong>
              </div>
            </div>

            <h2 className="donate-subhead">What happens next</h2>
            <ol className="donate-steps">
              {steps.map((step, index) => (
                <li key={step}>
                  <span className="step-no">{String(index + 1).padStart(2, '0')}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>

            <p className="donate-privacy">
              Privacy: street addresses, email addresses, phone numbers, and photos are only visible to signed-in
              volunteers, collection staff, and admins. The public map aggregates by metro area.
            </p>
          </aside>

          <div className="donate-panel">
            {receipt ? (
              <Card className="panel-pad-lg">
                <h2 className="receipt-title">Your donation is on the live map.</h2>
                <p className="receipt-copy">
                  A volunteer can now see your address, contact details, and photo. Keep the reference below if
                  you need to follow up.
                </p>

                <div className="receipt-thanks">
                  <span className="tag tag--ok">Recorded</span>
                  <span className="mono">{receipt.donation.donationId}</span>
                </div>

                <div className="receipt-grid">
                  <div>
                    <span>Items</span>
                    <strong>
                      {quantityLabel(receipt.donation.quantity, receipt.donation.itemType)}
                    </strong>
                  </div>
                  <div>
                    <span>City</span>
                    <strong>{receipt.donation.area}</strong>
                  </div>
                  <div>
                    <span>Drop-off</span>
                    <strong>{receipt.donation.pointName || 'Closest collection point'}</strong>
                  </div>
                  <div>
                    <span>Status</span>
                    <strong>Waiting for pickup</strong>
                  </div>
                </div>

                <div className="receipt-map">
                  <DonationMap
                    points={[]}
                    picked={{ lat: receipt.lat, lng: receipt.lng }}
                    height={260}
                    caption="Your pickup pin"
                  />
                </div>

                <div className="donate-actions">
                  <Button onClick={reset}>Donate another bundle</Button>
                  <Link to="/#live" className="btn btn--secondary">
                    See the live map
                  </Link>
                </div>
              </Card>
            ) : (
              <Card className="panel-pad-lg">
                <div className="donate-form-head">
                  <div>
                    <h2 className="section-title">Donation offer</h2>
                    <p className="section-note">
                      One item type per offer. Submit another offer if you have a mixed load.
                    </p>
                  </div>
                  <span className="tag tag--muted">No account needed</span>
                </div>

                {error ? (
                  <Banner tone="error" className="mb-5" onDismiss={() => setError(null)}>
                    {error}
                  </Banner>
                ) : null}
                {summary.error ? (
                  <Banner tone="warning" className="mb-5">
                    The live summary is offline, but you can still submit an offer. Collection points will load
                    when the API is back.
                  </Banner>
                ) : null}

                <form onSubmit={submit} className="donate-form">
                  <fieldset className="donate-fieldset">
                    <legend>Your details</legend>
                    <div className="form-grid form-grid--two">
                      <Field label="Full name">
                        <Input
                          required
                          maxLength={120}
                          autoComplete="name"
                          value={form.donorName}
                          onChange={(event) => update('donorName', event.target.value)}
                          placeholder="Ritika Sharma"
                        />
                      </Field>
                      <Field label="Email" hint="Email or phone is required.">
                        <Input
                          type="email"
                          maxLength={160}
                          autoComplete="email"
                          value={form.email}
                          onChange={(event) => update('email', event.target.value)}
                          placeholder="you@example.com"
                        />
                      </Field>
                      <Field label="Phone" hint="Only shared with the pickup volunteer.">
                        <Input
                          maxLength={40}
                          autoComplete="tel"
                          value={form.phone}
                          onChange={(event) => update('phone', event.target.value)}
                          placeholder="+91 98100 12345"
                        />
                      </Field>
                      <Field label="City">
                        <Select value={form.area} onChange={(event) => chooseArea(event.target.value)}>
                          {AREA_NAMES.map((area) => (
                            <option key={area} value={area}>
                              {area}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Pickup address" className="span-all">
                        <Input
                          required
                          maxLength={240}
                          autoComplete="street-address"
                          value={form.address}
                          onChange={(event) => update('address', event.target.value)}
                          placeholder="Street number, street, apartment"
                        />
                      </Field>
                      <Field label="Preferred drop-off" className="span-all">
                        <Select value={form.pointId} onChange={(event) => update('pointId', event.target.value)}>
                          <option value="">Closest collection point (automatic)</option>
                          {points.map((point) => (
                            <option key={point.pointId} value={point.pointId}>
                              {point.name} — {point.address}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                  </fieldset>

                  <fieldset className="donate-fieldset">
                    <legend>What you are donating</legend>
                    <div className="form-grid form-grid--three">
                      <Field label="Item">
                        <Select value={form.itemType} onChange={(event) => update('itemType', event.target.value)}>
                          {ITEM_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {itemLabel(type)}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Quantity">
                        <Input
                          type="number"
                          min="1"
                          max="500"
                          required
                          value={form.quantity}
                          onChange={(event) => update('quantity', event.target.value)}
                        />
                      </Field>
                      <Field label="Condition">
                        <Select value={form.condition} onChange={(event) => update('condition', event.target.value)}>
                          {CONDITIONS.map((condition) => (
                            <option key={condition} value={condition}>
                              {condition}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Note for the volunteer" className="span-all">
                        <Textarea
                          rows={3}
                          maxLength={500}
                          value={form.note}
                          onChange={(event) => update('note', event.target.value)}
                          placeholder="Pickup window, where to find the bags, parking, buzzer, or anything fragile."
                        />
                      </Field>
                    </div>
                  </fieldset>

                  <fieldset className="donate-fieldset">
                    <legend>Pin the pickup spot</legend>
                    <p className="donate-hint">
                      Choose a city or click the map. The pin is shared with the volunteer; the public
                      map groups it by metro area.
                    </p>
                    <DonationMap
                      points={[]}
                      picked={{ lat: form.lat, lng: form.lng }}
                      onPick={placePin}
                      height={280}
                      caption="Click to move the pickup pin"
                    />
                    <p className="donate-coords">
                      <span className="mono">
                        {Number(form.lat).toFixed(4)}, {Number(form.lng).toFixed(4)}
                      </span>
                      <span>{form.area}</span>
                    </p>
                  </fieldset>

                  <fieldset className="donate-fieldset">
                    <legend>Photo of the donation</legend>
                    <div className="photo-upload">
                      <label className="photo-picker">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={choosePhoto}
                          disabled={photoBusy}
                          className="photo-input"
                        />
                        <span>{photoBusy ? 'Preparing photo…' : form.photo ? 'Replace photo' : 'Add a photo'}</span>
                        <span className="photo-picker-note">JPG, PNG, or WebP. Resized in your browser.</span>
                      </label>
                      {form.photo ? (
                        <div className="photo-preview">
                          <img src={form.photo} alt="Your donation preview" />
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => update('photo', null)}
                          >
                            Remove
                          </button>
                        </div>
                      ) : (
                        <p className="photo-empty">No photo yet. Volunteers are more likely to pick up an offer with one.</p>
                      )}
                    </div>
                    {photoError ? (
                      <p className="field-error" role="alert">
                        {photoError}
                      </p>
                    ) : null}
                  </fieldset>

                  <div className="donate-submit">
                    <Button type="submit" size="lg" disabled={submitting || photoBusy}>
                      {submitting ? 'Submitting offer' : 'Put this donation on the map'}
                    </Button>
                    <p className="small muted">
                      You can submit another offer after this one. Nothing is charged and no account is created.
                    </p>
                  </div>
                </form>
              </Card>
            )}
          </div>
        </div>
      </main>

      <footer className="landing-foot">
        <div className="container pagefoot-inner">
          <Wordmark compact />
          <p>Pickup details and photos are shared only with signed-in volunteers and staff.</p>
          <Link to="/credits" className="link">
            Photo credits
          </Link>
        </div>
      </footer>
    </div>
  );
}
