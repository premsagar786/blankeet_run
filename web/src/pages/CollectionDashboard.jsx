import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import AppLayout from '../components/Layout';
import StatusBadge from '../components/StatusBadge';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  SectionHeading,
  Select,
} from '../components/ui';
import { useAction, useApi } from '../lib/useApi';
import { formatDateTime, itemLabel, quantityLabel, timeUntil } from '../lib/format';
import DonationPhoto from '../components/DonationPhoto';

const ITEM_TYPES = ['BLANKET', 'JACKET', 'SLEEPING_BAG', 'GLOVES', 'HAT', 'SOCKS', 'OTHER'];
const CONDITIONS = ['NEW', 'GOOD', 'FAIR'];

function AddBundleForm({ onAdded }) {
  const action = useAction();
  const [form, setForm] = useState({ itemType: 'BLANKET', quantity: 10, condition: 'NEW', label: '' });

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    const outcome = await action.run(
      () =>
        api.post('/inventory', {
          itemType: form.itemType,
          quantity: Number(form.quantity),
          condition: form.condition,
          label: form.label || undefined,
        }),
      'New bundle added to your point.',
    );
    if (outcome.ok) {
      setForm((current) => ({ ...current, label: '' }));
      onAdded();
    }
  }

  return (
    <Card className="panel-pad-lg">
      <SectionHeading
        title="Add a donation bundle"
        description="Stock is available for claims immediately. The action is audited."
      />
      {action.message ? (
        <Banner tone="success" className="mb-3" onDismiss={action.clear}>
          {action.message}
        </Banner>
      ) : null}
      {action.error ? (
        <Banner tone="error" className="mb-3" onDismiss={action.clear}>
          {action.error.message}
        </Banner>
      ) : null}
      <form onSubmit={submit} className="form-grid">
        <Field label="Item type">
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
            max="10000"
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
        <Field label="Label (optional)">
          <Input
            value={form.label}
            maxLength={120}
            onChange={(event) => update('label', event.target.value)}
            placeholder="Wool blankets, adult"
          />
        </Field>
        <div className="span-all">
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Adding' : 'Add bundle'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function AddStockForm({ bundle, onAdded }) {
  const action = useAction();
  const [quantity, setQuantity] = useState(5);

  async function submit(event) {
    event.preventDefault();
    const outcome = await action.run(
      () => api.patch(`/inventory/${bundle.bundleId}`, { addQuantity: Number(quantity) }),
      `Added ${quantity} unit(s) to ${bundle.bundleId}.`,
    );
    if (outcome.ok) onAdded();
  }

  return (
    <form onSubmit={submit} className="form-inline rule-top mt-3 pt-3">
      <Field label="Add stock" className="w-28">
        <Input
          type="number"
          min="1"
          max="10000"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
      </Field>
      <Button type="submit" size="sm" variant="secondary" disabled={action.busy}>
        {action.busy ? 'Adding' : 'Add'}
      </Button>
      {action.message ? <span className="small text-ok">{action.message}</span> : null}
      {action.error ? <span className="small text-accent">{action.error.message}</span> : null}
    </form>
  );
}

function StockCell({ label, value, tone = '' }) {
  return (
    <div className={`figure-cell ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function BundleCard({ bundle, onChanged }) {
  const [open, setOpen] = useState(false);

  return (
    <Card className="panel-pad">
      <div className="queue-head">
        <div>
          <div className="bundle-name">
            {itemLabel(bundle.itemType)}
            <StatusBadge status={bundle.condition} />
          </div>
          <p className="bundle-sub">{bundle.label || 'Unlabelled bundle'}</p>
          <p className="bundle-id">{bundle.bundleId}</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setOpen((value) => !value)}>
          {open ? 'Close' : 'Add stock'}
        </Button>
      </div>

      <div className="figure-list mt-3">
        <StockCell label="Available" value={bundle.availableQuantity} />
        <StockCell label="Reserved" value={bundle.reservedQuantity} tone="figure-cell--accent" />
        <StockCell label="Picked up" value={bundle.pickedUpQuantity} tone="figure-cell--sky" />
        <StockCell label="Delivered" value={bundle.deliveredQuantity} />
      </div>

      <p className="bundle-sub mt-2">
        Total {bundle.quantity} / damaged {bundle.damagedQuantity} / stock version {bundle.version}
      </p>

      {open ? <AddStockForm bundle={bundle} onAdded={onChanged} /> : null}
    </Card>
  );
}

function DropOffCard({ donation, onReceived }) {
  const action = useAction();

  async function receive() {
    const outcome = await action.run(() => api.post(`/donations/${donation.donationId}/receive`));
    if (outcome.ok) onReceived(donation);
  }

  return (
    <Card className="panel-pad donation-card">
      <div className="donation-card-body">
        <DonationPhoto
          src={donation.photo}
          alt={`${quantityLabel(donation.quantity, donation.itemType)} from ${donation.donorName}`}
          className="donation-photo"
        />
        <div className="donation-card-main">
          <div className="queue-head">
            <div>
              <div className="queue-title">
                <StatusBadge status={donation.status} />
                <span>
                  {quantityLabel(donation.quantity, donation.itemType)}
                </span>
                <StatusBadge status={donation.condition} />
              </div>
              <p className="donation-donor">{donation.donorName}</p>
              <p className="queue-meta">
                {donation.area} · {donation.address}
              </p>
            </div>
            <Button size="sm" onClick={receive} disabled={action.busy}>
              {action.busy ? 'Recording' : 'Record drop-off'}
            </Button>
          </div>

          <div className="donation-facts">
            <span>
              <b>Collected</b> {formatDateTime(donation.collectedAt)} by{' '}
              {donation.collectedByName || donation.collectedBy}
            </span>
            <span>
              <b>Contact</b> {donation.email || donation.phone || 'Not provided'}
            </span>
            {donation.note ? (
              <span>
                <b>Note</b> {donation.note}
              </span>
            ) : null}
          </div>

          <p className="notice">
            Recording the drop-off closes the offer. It does not change stock; add the counted bundle in the
            inventory form below so the units become claimable.
          </p>

          {action.error ? (
            <Banner tone="error" className="mt-3" onDismiss={action.clear}>
              {action.error.message}
            </Banner>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

export default function CollectionDashboard() {
  const { user } = useAuth();
  const inventory = useApi('/inventory');
  const claims = useApi('/claims');
  const donationsApi = useApi('/donations');
  const pickupAction = useAction();
  const [lastPickup, setLastPickup] = useState(null);
  const [dropOffNotice, setDropOffNotice] = useState(null);

  const bundles = inventory.data?.items || [];
  const queue = (claims.data?.items || [])
    .filter((claim) => claim.status === 'CLAIMED')
    .sort((a, b) => String(a.expiresAt).localeCompare(String(b.expiresAt)));

  const dropOffs = (donationsApi.data?.items || [])
    .filter((donation) => donation.pointId === user.pointId)
    .sort((a, b) => String(a.collectedAt).localeCompare(String(b.collectedAt)));
  const waitingDropOffs = dropOffs.filter((donation) => donation.status === 'COLLECTED');
  const receivedDropOffs = dropOffs.filter((donation) => donation.status === 'RECEIVED');

  async function reloadAll() {
    inventory.reload();
    claims.reload();
    donationsApi.reload();
  }

  function handleReceived(donation) {
    setDropOffNotice(
      `Recorded the drop-off for ${quantityLabel(donation.quantity, donation.itemType)} from ${donation.donorName}. ` +
        'Add the counted bundle below so the units become claimable.',
    );
    reloadAll();
  }

  async function confirmPickup(claim) {
    setLastPickup(null);
    const outcome = await pickupAction.run(
      () => api.post(`/claims/${claim.claimId}/pickup`),
      `Pickup confirmed for ${quantityLabel(claim.quantity, claim.itemType)}.`,
    );
    if (outcome.ok) {
      setLastPickup(claim.claimId);
      reloadAll();
    }
  }

  const loadError = (inventory.error && !inventory.data) || (claims.error && !claims.data);

  return (
    <AppLayout>
      <PageHeader
        title="Stock and pickups"
        description={`Collection point${user.affiliation ? `: ${user.affiliation.name}.` : '.'} Only bundles and drop-offs at your point are shown. Confirm a pickup after checking the volunteer claim ID.`}
        actions={
          <Button variant="secondary" onClick={reloadAll}>
            Refresh
          </Button>
        }
      />

      {pickupAction.message ? (
        <Banner tone="success" className="mb-5" onDismiss={pickupAction.clear}>
          {pickupAction.message}
        </Banner>
      ) : null}
      {pickupAction.error ? (
        <Banner tone="error" className="mb-5" title="Pickup not confirmed" onDismiss={pickupAction.clear}>
          {pickupAction.error.message}
        </Banner>
      ) : null}
      {loadError ? <ErrorBanner error={inventory.error || claims.error} onRetry={reloadAll} /> : null}

      <AddBundleForm onAdded={reloadAll} />

      <section className="mt-8" aria-labelledby="pickup-heading">
        <SectionHeading
          title="Pickup queue"
          description="Claims waiting at your point. Expired claims must go through the expiry job before stock returns."
        />
        {claims.loading && !claims.data ? (
          <LoadingBlock label="Loading pickup queue" />
        ) : queue.length === 0 ? (
          <EmptyState
            title="No pickups waiting"
            description="When a volunteer claims stock at your point, it appears here for confirmation."
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {queue.map((claim) => (
              <Card
                key={claim.claimId}
                className={`panel-pad ${claim.expired ? 'panel--alert' : ''}`}
              >
                <div className="queue-head">
                  <div>
                    <div className="queue-title">
                      <StatusBadge status={claim.expired ? 'EXPIRED' : claim.status} />
                      <span>
                        {quantityLabel(claim.quantity, claim.itemType)}
                      </span>
                    </div>
                    <p className="queue-meta">
                      {claim.volunteerName || claim.volunteerId}. Expires {timeUntil(claim.expiresAt)}.
                    </p>
                    <p className="queue-meta mono">{claim.claimId}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => confirmPickup(claim)}
                    disabled={pickupAction.busy || claim.expired}
                  >
                    {claim.expired ? 'Expired' : pickupAction.busy ? 'Confirming' : 'Confirm pickup'}
                  </Button>
                </div>
                {claim.expired ? (
                  <p className="notice notice--accent">
                    The claim window has passed. Stock is released when the expiry job runs. Do not hand items over.
                  </p>
                ) : null}
                {lastPickup === claim.claimId ? <p className="notice notice--sky">Pickup recorded.</p> : null}
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8" aria-labelledby="drop-offs-heading">
        <SectionHeading
          title="Donation drop-offs"
          description={`Offers collected by volunteers and headed to ${user.affiliation ? user.affiliation.name : 'this point'}. ${receivedDropOffs.length} already received.`}
          action={
            waitingDropOffs.length > 0 ? (
              <span className="tag tag--accent">{waitingDropOffs.length} waiting</span>
            ) : null
          }
        />

        {dropOffNotice ? (
          <Banner tone="success" className="mb-4" onDismiss={() => setDropOffNotice(null)}>
            {dropOffNotice}
          </Banner>
        ) : null}
        {donationsApi.error && !donationsApi.data ? (
          <ErrorBanner error={donationsApi.error} onRetry={donationsApi.reload} />
        ) : null}

        {donationsApi.loading && !donationsApi.data ? (
          <LoadingBlock label="Loading donation drop-offs" />
        ) : waitingDropOffs.length === 0 ? (
          <EmptyState
            title="No drop-offs waiting"
            description="When a volunteer collects an offer headed to your point, it appears here with the donor's photo and contact details."
          />
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {waitingDropOffs.map((donation) => (
              <DropOffCard
                key={donation.donationId}
                donation={donation}
                onReceived={handleReceived}
              />
            ))}
          </div>
        )}
      </section>

      <section className="mt-8" aria-labelledby="inventory-heading">
        <SectionHeading
          title="Inventory at this point"
          description="The four live buckets: available, reserved, picked up, and delivered."
        />
        {inventory.loading && !inventory.data ? (
          <LoadingBlock label="Loading inventory" />
        ) : bundles.length === 0 ? (
          <EmptyState
            title="No bundles yet"
            description="Add the first donation bundle above to start tracking stock at this point."
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {bundles.map((bundle) => (
              <BundleCard key={bundle.bundleId} bundle={bundle} onChanged={reloadAll} />
            ))}
          </div>
        )}
      </section>

      <p className="small muted mt-8">
        Claim IDs are shown so a volunteer and a collection manager can match the hand-over. Every confirmation
        writes an audit entry. Last refreshed {formatDateTime(new Date().toISOString())}.
      </p>
    </AppLayout>
  );
}
