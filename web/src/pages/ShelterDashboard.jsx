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
  Progress,
  SectionHeading,
  Select,
} from '../components/ui';
import { useAction, useApi } from '../lib/useApi';
import { formatDateTime, itemLabel, quantityLabel, shortId } from '../lib/format';

const ITEM_TYPES = ['BLANKET', 'JACKET', 'SLEEPING_BAG', 'GLOVES', 'HAT', 'SOCKS', 'OTHER'];
const URGENCIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

function CreateRequestForm({ onCreated }) {
  const action = useAction();
  const [form, setForm] = useState({
    itemType: 'BLANKET',
    requestedQuantity: 6,
    urgency: 'HIGH',
    note: '',
  });

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    const outcome = await action.run(
      () =>
        api.post('/requests', {
          itemType: form.itemType,
          requestedQuantity: Number(form.requestedQuantity),
          urgency: form.urgency,
          note: form.note || undefined,
        }),
      'Request created at version 1.',
    );
    if (outcome.ok) {
      setForm((current) => ({ ...current, note: '' }));
      onCreated();
    }
  }

  return (
    <Card className="panel-pad-lg">
      <SectionHeading
        title="Create a request"
        description="Requests start at version 1. Every later edit increments the version."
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
        <Field label="Quantity needed">
          <Input
            type="number"
            min="1"
            max="100000"
            required
            value={form.requestedQuantity}
            onChange={(event) => update('requestedQuantity', event.target.value)}
          />
        </Field>
        <Field label="Urgency">
          <Select value={form.urgency} onChange={(event) => update('urgency', event.target.value)}>
            {URGENCIES.map((urgency) => (
              <option key={urgency} value={urgency}>
                {urgency}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Note (optional)">
          <Input
            value={form.note}
            maxLength={500}
            onChange={(event) => update('note', event.target.value)}
            placeholder="Sizes, access, timing"
          />
        </Field>
        <div className="span-all">
          <Button type="submit" disabled={action.busy}>
            {action.busy ? 'Creating' : 'Create request'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function RequestCard({ request, onChanged }) {
  const action = useAction();
  const [quantity, setQuantity] = useState(String(request.requestedQuantity));
  const [urgency, setUrgency] = useState(request.urgency);

  const changed = Number(quantity) !== request.requestedQuantity || urgency !== request.urgency;

  async function save(event) {
    event.preventDefault();
    const outcome = await action.run(
      () =>
        api.patch(`/requests/${request.requestId}`, {
          requestedQuantity: Number(quantity),
          urgency,
        }),
      (result) =>
        `Request updated to v${result.request.requestVersion}.` +
        (result.flaggedDeliveryIds.length
          ? ` ${result.flaggedDeliveryIds.length} active delivery(ies) flagged for admin review.`
          : ' No active deliveries were affected.'),
    );
    if (outcome.ok) onChanged();
  }

  return (
    <Card className="panel-pad">
      <div className="queue-head">
        <div>
          <div className="queue-title">
            {itemLabel(request.itemType)}
            <StatusBadge status={request.urgency} />
            <span className="tag tag--muted">v{request.requestVersion}</span>
            <StatusBadge status={request.status} />
          </div>
          <p className="queue-meta">
            Requested {request.requestedQuantity}. Fulfilled {request.fulfilledQuantity}. Remaining{' '}
            {request.remainingQuantity}.
          </p>
        </div>
        <p className="queue-meta mono">{shortId(request.requestId)}</p>
      </div>

      <div className="mt-3">
        <Progress
          value={request.fulfilledQuantity}
          max={request.requestedQuantity}
          label={`${request.fulfilledQuantity} of ${request.requestedQuantity} fulfilled`}
        />
      </div>

      {request.note ? <p className="notice">{request.note}</p> : null}

      {action.message ? (
        <Banner tone="success" className="mt-3" onDismiss={action.clear}>
          {action.message}
        </Banner>
      ) : null}
      {action.error ? (
        <Banner tone="error" className="mt-3" onDismiss={action.clear}>
          {action.error.message}
        </Banner>
      ) : null}

      <form onSubmit={save} className="form-inline rule-top mt-3 pt-3">
        <Field label="New quantity" className="w-28">
          <Input
            type="number"
            min="1"
            max="100000"
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </Field>
        <Field label="Urgency" className="w-36">
          <Select value={urgency} onChange={(event) => setUrgency(event.target.value)}>
            {URGENCIES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="secondary" disabled={!changed || action.busy}>
          {action.busy ? 'Saving' : 'Save update'}
        </Button>
      </form>
      <p className="small muted mt-2">
        Saving increments the version and flags active deliveries. Claim quantities and collected stock are never
        rewritten.
      </p>
    </Card>
  );
}

function DeliveryCard({ delivery, busy, onConfirm }) {
  return (
    <Card
      className={`panel-pad ${
        delivery.status === 'NEEDS_REVIEW'
          ? 'panel--alert'
          : delivery.status === 'COMPLETED'
            ? 'panel--settled'
            : ''
      }`}
    >
      <div className="queue-head">
        <div>
          <div className="queue-title">
            <StatusBadge status={delivery.status} />
            <span>
              {quantityLabel(delivery.quantity, delivery.itemType)}
            </span>
          </div>
          <p className="queue-meta">
            Volunteer {delivery.volunteerName || delivery.volunteerId}. Planned at request v
            {delivery.requestVersion}.
          </p>
          <p className="queue-meta mono">{shortId(delivery.deliveryId)}</p>
        </div>
        {delivery.status === 'AWAITING_RECEIPT' ? (
          <Button size="sm" onClick={() => onConfirm(delivery)} disabled={busy}>
            {busy ? 'Confirming' : 'Confirm receipt'}
          </Button>
        ) : null}
      </div>

      {delivery.status === 'NEEDS_REVIEW' ? (
        <p className="notice notice--accent">
          Your request changed after this delivery was planned. An admin is reviewing it. Do not confirm receipt
          yet. Collected stock is protected until the revision is approved.
        </p>
      ) : null}
      {delivery.status === 'ACTIVE' ? (
        <p className="notice">Waiting for the collection point to confirm pickup.</p>
      ) : null}
      {delivery.status === 'IN_TRANSIT' ? (
        <p className="notice">The volunteer is on the way.</p>
      ) : null}
      {delivery.status === 'AWAITING_RECEIPT' ? (
        <p className="notice notice--sky">
          Volunteer marked this delivered. Confirm receipt to move stock into the delivered bucket and increase
          request fulfilment.
        </p>
      ) : null}
      {delivery.status === 'COMPLETED' ? (
        <p className="notice notice--sky">
          Receipt confirmed{delivery.completedAt ? ` ${formatDateTime(delivery.completedAt)}` : ''}. Thank you.
        </p>
      ) : null}
    </Card>
  );
}

export default function ShelterDashboard() {
  const { user } = useAuth();
  const requests = useApi('/requests');
  const deliveries = useApi('/deliveries');
  const receiptAction = useAction();
  const [receiptId, setReceiptId] = useState(null);

  const requestItems = requests.data?.items || [];
  const deliveryItems = deliveries.data?.items || [];

  function reloadAll() {
    requests.reload();
    deliveries.reload();
  }

  async function confirmReceipt(delivery) {
    setReceiptId(delivery.deliveryId);
    const outcome = await receiptAction.run(
      () => api.post(`/deliveries/${delivery.deliveryId}/confirm-receipt`),
      `Receipt confirmed for ${quantityLabel(delivery.quantity, delivery.itemType)}.`,
    );
    setReceiptId(null);
    if (outcome.ok) reloadAll();
  }

  const loadError = (requests.error && !requests.data) || (deliveries.error && !deliveries.data);

  return (
    <AppLayout>
      <PageHeader
        title="Needs and incoming deliveries"
        description={`Shelter${user.affiliation ? `: ${user.affiliation.name}.` : '.'} State what you need, watch deliveries arrive, and confirm receipt. Changing a request never silently alters a delivery.`}
        actions={
          <Button variant="secondary" onClick={reloadAll}>
            Refresh
          </Button>
        }
      />

      {receiptAction.message ? (
        <Banner tone="success" className="mb-5" onDismiss={receiptAction.clear}>
          {receiptAction.message}
        </Banner>
      ) : null}
      {receiptAction.error ? (
        <Banner tone="error" className="mb-5" title="Could not confirm receipt" onDismiss={receiptAction.clear}>
          {receiptAction.error.message}
        </Banner>
      ) : null}
      {loadError ? <ErrorBanner error={requests.error || deliveries.error} onRetry={reloadAll} /> : null}

      <CreateRequestForm onCreated={reloadAll} />

      <section className="mt-8" aria-labelledby="requests-heading">
        <SectionHeading
          title="Your requests"
          description="Only your shelter requests are visible. Updating one increments its version."
        />
        {requests.loading && !requests.data ? (
          <LoadingBlock label="Loading requests" />
        ) : requestItems.length === 0 ? (
          <EmptyState
            title="No requests yet"
            description="Create the first request above. Volunteers will see open needs when they claim stock."
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {requestItems.map((request) => (
              <RequestCard
                key={`${request.requestId}-v${request.requestVersion}`}
                request={request}
                onChanged={reloadAll}
              />
            ))}
          </div>
        )}
      </section>

      <section className="mt-8" aria-labelledby="deliveries-heading">
        <SectionHeading
          title="Deliveries"
          description="Status uses text as well as colour. Receipt confirmation is the final inventory move."
        />
        {deliveries.loading && !deliveries.data ? (
          <LoadingBlock label="Loading deliveries" />
        ) : deliveryItems.length === 0 ? (
          <EmptyState
            title="No deliveries planned"
            description="When a volunteer claims stock against one of your requests, the delivery appears here."
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {deliveryItems.map((delivery) => (
              <DeliveryCard
                key={delivery.deliveryId}
                delivery={delivery}
                busy={receiptId === delivery.deliveryId}
                onConfirm={confirmReceipt}
              />
            ))}
          </div>
        )}
      </section>
    </AppLayout>
  );
}
