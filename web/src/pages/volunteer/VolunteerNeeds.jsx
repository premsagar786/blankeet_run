import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api';
import StatusBadge from '../../components/StatusBadge';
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
  Progress,
  SectionHeading,
} from '../../components/ui';
import { useAction, useIdempotencyKeys, usePollingApi } from '../../lib/useApi';
import { itemLabel, quantityLabel } from '../../lib/format';
import VolunteerShell from './VolunteerShell';
import { DeliveryCard } from './shared';

const LIVE_REFRESH_MS = 5000;
const URGENCY_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

function NeedPickupRow({ bundle, request, idempotency, onReserved, onSwitchToDeliver }) {
  const action = useAction();
  const max = Math.min(Number(bundle.availableQuantity), Number(request.remainingQuantity));
  const [quantity, setQuantity] = useState('1');

  async function submit(event) {
    event.preventDefault();
    const amount = Number(quantity);
    if (!Number.isInteger(amount) || amount < 1 || amount > max) {
      return;
    }
    const scope = `need:${request.requestId}:${bundle.bundleId}:${amount}`;
    const key = idempotency.get(scope);

    const outcome = await action.run(
      () =>
        api.post(
          '/claims',
          {
            bundleId: bundle.bundleId,
            quantity: amount,
            requestId: request.requestId,
          },
          key,
        ),
      (result) =>
        result.idempotentReplay
          ? 'This claim was already recorded. No extra stock was reserved.'
          : `Reserved ${quantityLabel(result.claim.quantity, result.claim.itemType)} for ` +
            `${request.shelterName || 'the shelter'}. The collection point confirms pickup, then you can deliver.`,
    );

    if (outcome.ok) {
      idempotency.clear(scope);
      setQuantity('1');
      onReserved();
    }
  }

  const isStockConflict = action.error?.code === 'INSUFFICIENT_STOCK';

  return (
    <div className="queue-item">
      <div className="queue-head">
        <div>
          <div className="bundle-name">
            {bundle.label || `${itemLabel(bundle.itemType)} bundle`}
            <StatusBadge status={bundle.condition} />
          </div>
          <p className="bundle-sub">{bundle.pointName || bundle.pointId}</p>
          <p className="bundle-id">{bundle.bundleId}</p>
        </div>
        <div className="text-right">
          <p className="mono strong" style={{ fontSize: '1.25rem' }}>
            {bundle.availableQuantity}
          </p>
          <p className="stat-label">available</p>
        </div>
      </div>

      {action.message ? (
        <Banner tone="success" className="mt-3" onDismiss={action.clear}>
          <p>{action.message}</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={onSwitchToDeliver}>
            Switch to Deliver to shelter
          </Button>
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

      <form onSubmit={submit} className="form-inline mt-3">
        <Field label="Quantity" className="w-28">
          <Input
            type="number"
            min="1"
            max={max}
            required
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </Field>
        <Button type="submit" size="sm" disabled={action.busy || max < 1}>
          {action.busy ? 'Reserving' : 'Reserve for pickup'}
        </Button>
        <span className="small muted">
          Max {max} for this stock and need. Holds for 60 minutes.
        </span>
      </form>
    </div>
  );
}

function NeedCard({ request, bundles, deliveries, claimsById, idempotency, onChanged }) {
  const [duty, setDuty] = useState(null);
  const matchingBundles = bundles.filter(
    (bundle) => bundle.itemType === request.itemType && Number(bundle.availableQuantity) > 0,
  );
  const myDeliveries = deliveries.filter(
    (delivery) => delivery.requestId === request.requestId && delivery.status !== 'CANCELLED',
  );

  function choose(next) {
    setDuty((current) => (current === next ? null : next));
  }

  return (
    <Card className="panel-pad">
      <div className="queue-head">
        <div>
          <div className="queue-title">
            <StatusBadge status={request.urgency} />
            <span>{itemLabel(request.itemType)}</span>
            <span className="tag tag--muted">v{request.requestVersion}</span>
          </div>
          <p className="donation-donor">{request.shelterName || `Shelter ${request.shelterId}`}</p>
          <p className="queue-meta">
            Requested {request.requestedQuantity}. Fulfilled {request.fulfilledQuantity}. Remaining{' '}
            {request.remainingQuantity}.
          </p>
          <p className="queue-meta mono">{request.requestId}</p>
        </div>
        <div className="text-right">
          <p className="mono" style={{ fontSize: '2rem', lineHeight: 1, color: 'var(--color-ink)' }}>
            {request.remainingQuantity}
          </p>
          <p className="stat-label">still needed</p>
        </div>
      </div>

      <div className="mt-3">
        <Progress
          value={request.fulfilledQuantity}
          max={request.requestedQuantity}
          label={`${request.fulfilledQuantity} of ${request.requestedQuantity} fulfilled`}
        />
      </div>

      {request.note ? <p className="notice">{request.note}</p> : null}

      <div className="queue-head mt-4">
        <div>
          <p className="strong">Choose your duty for this need</p>
          <p className="small muted">
            Pick up a matching bundle from a collection point, or deliver stock you have already reserved.
          </p>
        </div>
        <div className="segmented" role="group" aria-label={`Duty for ${request.shelterName || request.requestId}`}>
          <button
            type="button"
            className={`segmented-btn ${duty === 'PICKUP' ? 'is-active' : ''}`}
            aria-pressed={duty === 'PICKUP'}
            onClick={() => choose('PICKUP')}
          >
            Pick up bundle <span className="segmented-count">{matchingBundles.length}</span>
          </button>
          <button
            type="button"
            className={`segmented-btn ${duty === 'DELIVER' ? 'is-active' : ''}`}
            aria-pressed={duty === 'DELIVER'}
            onClick={() => choose('DELIVER')}
          >
            Deliver to shelter <span className="segmented-count">{myDeliveries.length}</span>
          </button>
        </div>
      </div>

      {duty === 'PICKUP' ? (
        <div className="mt-3">
          {matchingBundles.length === 0 ? (
            <EmptyState
              title={`No ${itemLabel(request.itemType).toLowerCase()} bundles available`}
              description="Nothing matching this need is in stock at a collection point right now. Check public donation offers on the pickup page."
              action={
                <Link className="btn btn--secondary btn--sm" to="/volunteer/pickup">
                  Open pickup page
                </Link>
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                <p className="small muted">Matching bundles at collection points</p>
                <Link
                  className="link small"
                  to={`/volunteer/pickup?request=${encodeURIComponent(request.requestId)}`}
                >
                  Open full pickup page for this need
                </Link>
              </div>
              {matchingBundles.map((bundle) => (
                <NeedPickupRow
                  key={bundle.bundleId}
                  bundle={bundle}
                  request={request}
                  idempotency={idempotency}
                  onReserved={onChanged}
                  onSwitchToDeliver={() => setDuty('DELIVER')}
                />
              ))}
            </>
          )}
        </div>
      ) : null}

      {duty === 'DELIVER' ? (
        <div className="mt-3">
          {myDeliveries.length === 0 ? (
            <div>
              <p className="notice">
                You have not reserved stock for this need yet. Choose <b>Pick up bundle</b> to reserve
                matching stock; once the collection point confirms pickup, your delivery run appears here.
              </p>
              <Button size="sm" variant="secondary" className="mt-3" onClick={() => setDuty('PICKUP')}>
                Switch to Pick up bundle
              </Button>
            </div>
          ) : (
            myDeliveries.map((delivery) => (
              <DeliveryCard
                key={delivery.deliveryId}
                delivery={delivery}
                claim={claimsById.get(delivery.claimId)}
                onChanged={onChanged}
                nested
              />
            ))
          )}
        </div>
      ) : null}
    </Card>
  );
}

export default function VolunteerNeeds() {
  const requestsApi = usePollingApi('/requests', LIVE_REFRESH_MS);
  const inventory = usePollingApi('/inventory', LIVE_REFRESH_MS);
  const claimsApi = usePollingApi('/claims', LIVE_REFRESH_MS);
  const deliveriesApi = usePollingApi('/deliveries', LIVE_REFRESH_MS);
  const idempotency = useIdempotencyKeys();

  const bundles = inventory.data?.items || [];
  const claims = claimsApi.data?.items || [];
  const deliveries = deliveriesApi.data?.items || [];
  const claimsById = new Map(claims.map((claim) => [claim.claimId, claim]));
  const openNeeds = (requestsApi.data?.items || [])
    .filter((request) => request.status !== 'FULFILLED' && request.remainingQuantity > 0)
    .sort(
      (a, b) =>
        (URGENCY_ORDER[a.urgency] ?? 9) - (URGENCY_ORDER[b.urgency] ?? 9) ||
        Number(a.remainingQuantity) - Number(b.remainingQuantity),
    );

  function reloadAll() {
    requestsApi.reload();
    inventory.reload();
    claimsApi.reload();
    deliveriesApi.reload();
  }

  const initialError =
    (requestsApi.error && !requestsApi.data) ||
    (inventory.error && !inventory.data) ||
    (claimsApi.error && !claimsApi.data) ||
    (deliveriesApi.error && !deliveriesApi.data);

  return (
    <VolunteerShell>
      <PageHeader
        title="Shelter needs"
        description="What NGOs and shelters need right now. Choose your duty for each need: pick up a matching bundle from a collection point, or deliver the stock you have reserved to the shelter."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <span className="live-updated">
              <span className={`live-dot ${requestsApi.error ? 'live-dot--off' : ''}`} />
              Live · updates every 5s
            </span>
            <Button variant="secondary" onClick={reloadAll}>
              Refresh
            </Button>
          </div>
        }
      />

      {initialError ? (
        <ErrorBanner
          error={
            requestsApi.error ||
            inventory.error ||
            claimsApi.error ||
            deliveriesApi.error
          }
          onRetry={reloadAll}
        />
      ) : null}

      <section aria-labelledby="needs-heading">
        <SectionHeading
          title="Open needs"
          description="Shelter requests with stock still to be fulfilled. Reserve a matching bundle for pickup, then deliver it through to shelter receipt."
          action={
            <Link className="btn btn--secondary btn--sm" to="/volunteer/pickup">
              Pick up public offers
            </Link>
          }
        />
        {requestsApi.loading && !requestsApi.data ? (
          <LoadingBlock label="Loading shelter needs" />
        ) : openNeeds.length === 0 ? (
          <EmptyState
            title="No open shelter needs"
            description="Every shelter request is fulfilled right now. Check back soon, or collect public donation offers on the pickup page so stock is ready."
            action={
              <Link className="btn btn--primary btn--sm" to="/volunteer/pickup">
                Pick up bundles
              </Link>
            }
          />
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {openNeeds.map((request) => (
              <NeedCard
                key={request.requestId}
                request={request}
                bundles={bundles}
                deliveries={deliveries}
                claimsById={claimsById}
                idempotency={idempotency}
                onChanged={reloadAll}
              />
            ))}
          </div>
        )}
      </section>

      <p className="small muted mt-8">
        Pick up duty reserves stock against the shelter request and creates the delivery plan. Deliver duty
        starts only after the collection point confirms pickup; the shelter confirms receipt at the door.
      </p>
    </VolunteerShell>
  );
}
