import { useEffect, useState } from 'react';
import { api } from '../../api';
import StatusBadge from '../../components/StatusBadge';
import { Banner, Button, Card, Field, Input, Select } from '../../components/ui';
import { useAction } from '../../lib/useApi';
import { formatDateTime, itemLabel, quantityLabel, shortId, timeUntil } from '../../lib/format';
import DonationPhoto from '../../components/DonationPhoto';

export function BundleCard({ bundle, requests, onClaimed, idempotency, preselectedRequestId = '' }) {
  const action = useAction();
  const matching = requests.filter(
    (request) =>
      request.itemType === bundle.itemType &&
      request.status !== 'FULFILLED' &&
      request.remainingQuantity > 0,
  );
  const [quantity, setQuantity] = useState('1');
  const [requestId, setRequestId] = useState(
    preselectedRequestId && matching.some((request) => request.requestId === preselectedRequestId)
      ? preselectedRequestId
      : '',
  );

  useEffect(() => {
    if (preselectedRequestId && requests.some((request) => request.requestId === preselectedRequestId)) {
      setRequestId(preselectedRequestId);
    }
    // Only re-run when the requested need or the loaded request list changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselectedRequestId, requests.length, bundle.itemType]);

  const selectedRequest = matching.find((request) => request.requestId === requestId) || null;
  const maxForRequest = selectedRequest ? selectedRequest.remainingQuantity : bundle.availableQuantity;
  const max = Math.min(bundle.availableQuantity, maxForRequest);

  async function submit(event) {
    event.preventDefault();
    const amount = Number(quantity);
    if (!Number.isInteger(amount) || amount < 1 || amount > max) {
      return;
    }
    const scope = `claim:${bundle.bundleId}:${amount}:${requestId}`;
    const key = idempotency.get(scope);

    const outcome = await action.run(
      () =>
        api.post(
          '/claims',
          {
            bundleId: bundle.bundleId,
            quantity: amount,
            requestId: requestId || undefined,
          },
          key,
        ),
      (result) =>
        result.idempotentReplay
          ? 'This claim was already recorded. No extra stock was reserved.'
          : `Reserved ${quantityLabel(result.claim.quantity, result.claim.itemType)}. ` +
            (result.delivery
              ? 'The collection point will confirm your pickup, then start the delivery from Shelter needs or My deliveries.'
              : 'The collection point will confirm your pickup.'),
    );

    if (outcome.ok) {
      idempotency.clear(scope);
      setQuantity('1');
      onClaimed();
    }
  }

  const isStockConflict = action.error?.code === 'INSUFFICIENT_STOCK';

  return (
    <Card className="panel-pad">
      <div className="queue-head">
        <div>
          <div className="bundle-name">
            {itemLabel(bundle.itemType)}
            <StatusBadge status={bundle.condition} />
          </div>
          <p className="bundle-sub">{bundle.label || 'Unlabelled bundle'}</p>
          <p className="bundle-sub">{bundle.pointName || bundle.pointId}</p>
          <p className="bundle-id">{bundle.bundleId}</p>
        </div>
        <div className="text-right">
          <p className="mono" style={{ fontSize: '2rem', lineHeight: 1, color: 'var(--color-ink)' }}>
            {bundle.availableQuantity}
          </p>
          <p className="stat-label">available</p>
        </div>
      </div>

      {action.message ? (
        <Banner tone="success" className="mt-3" onDismiss={action.clear}>
          {action.message}
        </Banner>
      ) : null}
      {action.error ? (
        <Banner
          tone="error"
          className="mt-3"
          title={isStockConflict ? 'Claim rejected: stock changed' : 'Claim failed'}
          onDismiss={action.clear}
        >
          <p>{action.error.message}</p>
          {typeof action.error.details?.availableQuantity === 'number' ? (
            <p className="mt-1 strong">
              Current availability: {action.error.details.availableQuantity}{' '}
              {itemLabel(bundle.itemType).toLowerCase()}(s).
            </p>
          ) : null}
        </Banner>
      ) : null}

      <form onSubmit={submit} className="claim-form">
        <Field label="Quantity">
          <Input
            type="number"
            min="1"
            max={max}
            required
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            aria-describedby={`${bundle.bundleId}-max`}
          />
        </Field>
        <Field label="For shelter request (optional)">
          <Select value={requestId} onChange={(event) => setRequestId(event.target.value)}>
            <option value="">No specific request</option>
            {matching.map((request) => (
              <option key={request.requestId} value={request.requestId}>
                {request.shelterName || request.shelterId}: {request.remainingQuantity} needed, {request.urgency}
              </option>
            ))}
          </Select>
        </Field>
        <div className="claim-submit">
          <Button type="submit" disabled={action.busy || max < 1}>
            {action.busy ? 'Reserving' : 'Claim stock'}
          </Button>
          <span id={`${bundle.bundleId}-max`} className="small muted">
            Max {max} for this stock{selectedRequest ? ' and request' : ''}. Holds for 60 minutes.
          </span>
        </div>
      </form>
    </Card>
  );
}

export function ClaimCard({ claim, onChanged }) {
  const action = useAction();
  const canCancel = claim.status === 'CLAIMED';

  async function cancel() {
    const outcome = await action.run(
      () => api.post(`/claims/${claim.claimId}/cancel`),
      'Claim cancelled. The reserved stock returned to available immediately.',
    );
    if (outcome.ok) onChanged();
  }

  return (
    <Card className="panel-pad">
      <div className="queue-head">
        <div>
          <div className="queue-title">
            <StatusBadge status={claim.expired ? 'EXPIRED' : claim.status} />
            <span>
              {quantityLabel(claim.quantity, claim.itemType)}
            </span>
          </div>
          <p className="queue-meta">
            {claim.status === 'CLAIMED'
              ? `Hold expires ${timeUntil(claim.expiresAt)}`
              : `Created ${formatDateTime(claim.createdAt)}`}
          </p>
          <p className="queue-meta mono">{shortId(claim.claimId)}</p>
        </div>
        {canCancel ? (
          <Button size="sm" variant="secondary" onClick={cancel} disabled={action.busy}>
            {action.busy ? 'Cancelling' : 'Cancel claim'}
          </Button>
        ) : null}
      </div>

      {action.error ? (
        <Banner tone="error" className="mt-3" onDismiss={action.clear}>
          {action.error.message}
        </Banner>
      ) : null}
      {action.message ? (
        <Banner tone="success" className="mt-3" onDismiss={action.clear}>
          {action.message}
        </Banner>
      ) : null}
    </Card>
  );
}

export function DeliveryCard({ delivery, claim, onChanged, nested = false }) {
  const action = useAction();

  async function start() {
    const outcome = await action.run(
      () => api.post(`/deliveries/${delivery.deliveryId}/start`),
      'Delivery started. The shelter can see it is on the way.',
    );
    if (outcome.ok) onChanged();
  }

  async function complete() {
    const outcome = await action.run(
      () => api.post(`/deliveries/${delivery.deliveryId}/complete`),
      'Drop-off recorded. The shelter confirms receipt next.',
    );
    if (outcome.ok) onChanged();
  }

  const canStart = delivery.status === 'ACTIVE' && claim?.status === 'PICKED_UP';
  const canComplete = delivery.status === 'IN_TRANSIT';
  const waitingPickup = delivery.status === 'ACTIVE' && claim?.status === 'CLAIMED';

  const toneClass =
    delivery.status === 'NEEDS_REVIEW'
      ? 'panel--alert'
      : delivery.status === 'COMPLETED'
        ? 'panel--settled'
        : '';

  const content = (
    <>
      <div className="queue-head">
        <div>
          <div className="queue-title">
            <StatusBadge status={delivery.status} />
            <span>
              {quantityLabel(delivery.quantity, delivery.itemType)}
            </span>
          </div>
          <p className="queue-meta">
            To {delivery.shelterName || `Shelter ${delivery.shelterId}`}. Request v{delivery.requestVersion}.
          </p>
          <p className="queue-meta mono">{shortId(delivery.deliveryId)}</p>
        </div>
        {canStart ? (
          <Button size="sm" onClick={start} disabled={action.busy}>
            {action.busy ? 'Starting' : 'Start delivery'}
          </Button>
        ) : null}
        {canComplete ? (
          <Button size="sm" variant="warm" onClick={complete} disabled={action.busy}>
            {action.busy ? 'Saving' : 'Mark delivered'}
          </Button>
        ) : null}
      </div>

      {delivery.status === 'NEEDS_REVIEW' ? (
        <p className="notice notice--accent">
          The shelter changed its request. An admin is reviewing the plan before this delivery continues. Your
          collected items are still yours to deliver. Nothing has been altered.
        </p>
      ) : null}
      {waitingPickup ? (
        <p className="notice">
          Waiting for the collection point to confirm pickup. Bring your claim ID: {shortId(claim.claimId)}.
        </p>
      ) : null}
      {delivery.status === 'AWAITING_RECEIPT' ? (
        <p className="notice notice--sky">Delivered. Waiting for the shelter to confirm receipt.</p>
      ) : null}
      {delivery.status === 'COMPLETED' ? (
        <p className="notice notice--sky">Receipt confirmed. This run is complete.</p>
      ) : null}

      {action.error ? (
        <Banner tone="error" className="mt-3" onDismiss={action.clear}>
          {action.error.message}
        </Banner>
      ) : null}
      {action.message ? (
        <Banner tone="success" className="mt-3" onDismiss={action.clear}>
          {action.message}
        </Banner>
      ) : null}
    </>
  );

  if (nested) {
    return <div className={`queue-item ${toneClass}`}>{content}</div>;
  }

  return <Card className={`panel-pad ${toneClass}`}>{content}</Card>;
}

export function DonationCard({ donation, onCollected, onRefresh }) {
  const action = useAction();
  const canCollect = donation.status === 'PENDING';

  async function collect() {
    const outcome = await action.run(() => api.post(`/donations/${donation.donationId}/collect`));
    if (outcome.ok) {
      onCollected(donation);
    } else if (outcome.error?.code === 'DONATION_ALREADY_HANDLED') {
      onRefresh();
    }
  }

  const contact = donation.email || donation.phone;
  const item = quantityLabel(donation.quantity, donation.itemType);

  return (
    <Card className="panel-pad donation-card">
      <div className="donation-card-body">
        <DonationPhoto
          src={donation.photo}
          alt={`${item} offered by ${donation.donorName}`}
          className="donation-photo"
        />

        <div className="donation-card-main">
          <div className="queue-head">
            <div>
              <div className="queue-title">
                <StatusBadge status={donation.status} />
                <span>{item}</span>
                <StatusBadge status={donation.condition} />
              </div>
              <p className="donation-donor">{donation.donorName}</p>
              <p className="queue-meta">
                {donation.area} · {donation.address}
              </p>
            </div>
            {canCollect ? (
              <Button size="sm" onClick={collect} disabled={action.busy}>
                {action.busy ? 'Saving' : 'Mark collected'}
              </Button>
            ) : null}
          </div>

          {donation.note ? <p className="donation-note">{donation.note}</p> : null}

          <div className="donation-facts">
            <span>
              <b>Contact</b>{' '}
              {donation.email ? (
                <a className="link" href={`mailto:${donation.email}`}>
                  {donation.email}
                </a>
              ) : null}
              {donation.email && donation.phone ? ' · ' : null}
              {donation.phone ? (
                <a className="link" href={`tel:${donation.phone}`}>
                  {donation.phone}
                </a>
              ) : null}
              {!contact ? 'Not provided' : null}
            </span>
            <span>
              <b>Drop-off</b> {donation.pointName || 'No preference'}
            </span>
            <span>
              <b>Offered</b> {formatDateTime(donation.createdAt)}
            </span>
            {donation.collectedAt ? (
              <span>
                <b>Collected</b> {formatDateTime(donation.collectedAt)} by{' '}
                {donation.collectedByName || donation.collectedBy}
              </span>
            ) : null}
            {donation.receivedAt ? (
              <span>
                <b>Received</b> {formatDateTime(donation.receivedAt)} at {donation.pointName || 'the point'}
              </span>
            ) : null}
          </div>

          {donation.status === 'COLLECTED' ? (
            <p className="notice notice--sky">
              Collected. Take it to {donation.pointName || 'the preferred collection point'} and ask staff to
              record the drop-off.
            </p>
          ) : null}
          {donation.status === 'RECEIVED' ? (
            <p className="notice notice--sky">Received at the collection point. This offer is closed.</p>
          ) : null}

          {action.error ? (
            <Banner tone="error" className="mt-3" onDismiss={action.clear}>
              {action.error.message}
              {action.error.code === 'DONATION_ALREADY_HANDLED'
                ? ' The list is refreshing to show who collected it.'
                : null}
            </Banner>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
