import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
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
  StatCard,
  StatRow,
} from '../components/ui';
import { useAction, useApi } from '../lib/useApi';
import { actionLabel, formatDateTime, quantityLabel, shortId } from '../lib/format';
import DonationMap from '../components/DonationMap';

function ActivityItem({ log }) {
  return (
    <li className="audit-item">
      <div className="audit-line">
        <span className="audit-action">{actionLabel(log.action)}</span>
        <time className="audit-time">{formatDateTime(log.timestamp)}</time>
      </div>
      <p className="audit-meta">
        {log.entityType} <span className="mono">{shortId(log.entityId)}</span> by {log.performedBy}
      </p>
      {log.oldValue || log.newValue ? (
        <details className="disclosure mt-2">
          <summary>Audit details</summary>
          <pre className="pre mt-2">
            {JSON.stringify({ oldValue: log.oldValue, newValue: log.newValue }, null, 2)}
          </pre>
        </details>
      ) : null}
    </li>
  );
}

function VolunteerOnboarding() {
  const volunteers = useApi('/users?role=VOLUNTEER');
  const action = useAction();
  const [form, setForm] = useState({ fullName: '', email: '', password: '' });

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    const outcome = await action.run(
      () =>
        api.post('/users', {
          fullName: form.fullName,
          email: form.email,
          password: form.password,
          role: 'VOLUNTEER',
        }),
      (result) =>
        `Volunteer account created for ${result.user.email}. Share the password with them directly; it is not shown again.`,
    );
    if (outcome.ok) {
      setForm({ fullName: '', email: '', password: '' });
      volunteers.reload();
    }
  }

  async function setStatus(user, status) {
    const outcome = await action.run(
      () => api.patch(`/users/${user.userId}`, { status }),
      status === 'ACTIVE'
        ? `${user.fullName} can sign in again.`
        : `${user.fullName} was deactivated and can no longer sign in.`,
    );
    if (outcome.ok) volunteers.reload();
  }

  const items = volunteers.data?.items || [];
  const activeCount = items.filter((user) => user.status === 'ACTIVE').length;

  return (
    <section className="mt-8" aria-labelledby="volunteers-heading">
      <SectionHeading
        title="Volunteer onboarding"
        description="Add volunteers who can collect donations, claim stock, and deliver to shelters. New accounts are active immediately; deactivating one blocks sign-in and existing sessions."
        action={<span className="tag tag--ok">{activeCount} active</span>}
      />

      {action.message ? (
        <Banner tone="success" className="mb-3" onDismiss={action.clear}>
          {action.message}
        </Banner>
      ) : null}
      {action.error ? (
        <Banner tone="error" className="mb-3" title="Action failed" onDismiss={action.clear}>
          {action.error.message}
        </Banner>
      ) : null}

      <Card className="panel-pad-lg">
        <form onSubmit={submit} className="form-grid">
          <Field label="Full name">
            <Input
              value={form.fullName}
              onChange={(event) => update('fullName', event.target.value)}
              required
              maxLength={120}
              placeholder="Meera Nair"
              autoComplete="off"
            />
          </Field>
          <Field label="Email">
            <Input
              type="email"
              value={form.email}
              onChange={(event) => update('email', event.target.value)}
              required
              maxLength={254}
              placeholder="meera@example.org"
              autoComplete="off"
            />
          </Field>
          <Field label="Temporary password" hint="At least 8 characters. Share it with the volunteer directly.">
            <Input
              type="text"
              value={form.password}
              onChange={(event) => update('password', event.target.value)}
              required
              minLength={8}
              maxLength={200}
              placeholder="Minimum 8 characters"
              autoComplete="off"
            />
          </Field>
          <div className="span-all">
            <Button type="submit" disabled={action.busy}>
              {action.busy ? 'Adding volunteer' : 'Add volunteer'}
            </Button>
          </div>
        </form>
      </Card>

      <div className="mt-5">
        {volunteers.loading && !volunteers.data ? (
          <LoadingBlock label="Loading volunteers" />
        ) : volunteers.error ? (
          <ErrorBanner error={volunteers.error} onRetry={volunteers.reload} />
        ) : items.length ? (
          <Card>
            <div className="table-wrap">
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th scope="col">Volunteer</th>
                    <th scope="col">Email</th>
                    <th scope="col">Status</th>
                    <th scope="col">Added</th>
                    <th scope="col">Access</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((user) => (
                    <tr key={user.userId}>
                      <td className="strong">{user.fullName}</td>
                      <td>{user.email}</td>
                      <td>
                        <span className={`tag ${user.status === 'ACTIVE' ? 'tag--ok' : 'tag--muted'}`}>
                          {user.status === 'ACTIVE' ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>{user.createdAt ? formatDateTime(user.createdAt) : '—'}</td>
                      <td>
                        <Button
                          size="sm"
                          variant={user.status === 'ACTIVE' ? 'secondary' : 'primary'}
                          disabled={action.busy}
                          onClick={() => setStatus(user, user.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')}
                        >
                          {user.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : (
          <EmptyState
            title="No volunteers yet"
            description="Add the first volunteer with the form above. They sign in at /login with the email and password you set."
          />
        )}
      </div>
    </section>
  );
}

export default function AdminDashboard() {
  const dashboard = useApi('/dashboard/admin');
  const donations = useApi('/dashboard/donations');
  const [entityId, setEntityId] = useState('');
  const [auditQuery, setAuditQuery] = useState('');
  const audit = useApi(
    auditQuery ? `/audit?entityId=${encodeURIComponent(auditQuery)}&limit=100` : '/audit?limit=20',
  );
  const action = useAction();

  const data = dashboard.data;
  const donationData = donations.data;
  const areaPoints = (donationData?.areas || []).map((area) => ({
    id: area.area,
    lat: area.lat,
    lng: area.lng,
    label: area.area,
    sublabel: `${area.itemCount} items · ${area.donationCount} pledge${area.donationCount === 1 ? '' : 's'}`,
    quantity: area.itemCount,
    status: 'PENDING',
    area: area.area,
  }));

  async function approveRevision(deliveryId) {
    const outcome = await action.run(
      () => api.post(`/deliveries/${deliveryId}/approve-revision`),
      (result) =>
        `Revision approved. Released ${result.releasedQuantity} unit(s) and planned ${result.supplementalQuantity} more at request v${result.latestRequestVersion}` +
        (result.shortfall ? `. ${result.shortfall} unit(s) short on stock.` : '.'),
    );
    if (outcome.ok) {
      dashboard.reload();
      audit.reload();
    }
  }

  function searchAudit(event) {
    event.preventDefault();
    setAuditQuery(entityId.trim());
  }

  return (
    <AppLayout>
      <PageHeader
        title="City overview"
        description="Admin view. Totals across every collection point and shelter, plus the deliveries that need a human decision."
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              dashboard.reload();
              donations.reload();
              audit.reload();
            }}
          >
            Refresh
          </Button>
        }
      />

      {action.message ? (
        <Banner tone="success" className="mb-5" onDismiss={action.clear}>
          {action.message}
        </Banner>
      ) : null}
      {action.error ? (
        <Banner tone="error" className="mb-5" title="Action failed" onDismiss={action.clear}>
          {action.error.message}
        </Banner>
      ) : null}
      <ErrorBanner error={dashboard.error && !data ? dashboard.error : null} onRetry={dashboard.reload} />

      {dashboard.loading && !data ? (
        <LoadingBlock label="Loading city overview" />
      ) : data ? (
        <>
          <section aria-label="Inventory totals">
            <StatRow>
              <StatCard
                label="Delivered units"
                value={data.totals.deliveredUnits}
                hint="Confirmed by shelters"
                tone="sky"
              />
              <StatCard label="Available now" value={data.totals.availableUnits} hint="Ready to claim" />
              <StatCard
                label="Reserved"
                value={data.totals.reservedUnits}
                hint="Claimed, not collected"
                tone="accent"
              />
              <StatCard
                label="Completion rate"
                value={`${data.completionRate}%`}
                hint="Delivered over in-motion units"
              />
            </StatRow>

            <StatRow>
              <StatCard label="Pending requests" value={data.pendingRequestCount} />
              <StatCard label="Active deliveries" value={data.activeDeliveryCount} tone="sky" />
              <StatCard
                label="Needs review"
                value={data.needsReviewCount}
                tone={data.needsReviewCount > 0 ? 'accent' : 'ink'}
              />
              <StatCard label="Completed deliveries" value={data.completedDeliveryCount} tone="sky" />
            </StatRow>
          </section>

          <section className="mt-8" aria-labelledby="donation-map-heading">
            <SectionHeading
              title="Donation map"
              description="Public offers grouped by metro area. Exact addresses stay in the signed-in detail view and the latest-offer table."
              action={
                <span className="tag tag--ok">
                  {donationData ? `${donationData.totals.areaCount} areas` : 'Live'}
                </span>
              }
            />

            {donations.error && !donationData ? (
              <ErrorBanner error={donations.error} onRetry={donations.reload} />
            ) : null}

            {donations.loading && !donationData ? (
              <LoadingBlock label="Loading donation map" />
            ) : donationData ? (
              <>
                <StatRow>
                  <StatCard
                    label="Public offers"
                    value={donationData.totals.donationCount}
                    hint={`${donationData.totals.donorCount} donors`}
                  />
                  <StatCard
                    label="Items pledged"
                    value={donationData.totals.itemCount}
                    hint={`${donationData.totals.blanketCount} blankets`}
                    tone="sky"
                  />
                  <StatCard
                    label="Waiting for pickup"
                    value={donationData.totals.pendingCount}
                    hint="Volunteer action needed"
                    tone="accent"
                  />
                  <StatCard
                    label="Received at points"
                    value={donationData.totals.receivedCount}
                    hint={`${donationData.totals.collectedCount} in transit`}
                    tone="sky"
                  />
                </StatRow>

                <div className="admin-donation-grid mt-6">
                  <div className="map-panel panel">
                    <div className="map-panel-head">
                      <div>
                        <h3 className="map-panel-title">Pledges by metro area</h3>
                        <p className="map-panel-note">
                          Bubble size = items pledged. Public totals at{' '}
                          {formatDateTime(donationData.generatedAt)}.
                        </p>
                      </div>
                      <Link to="/" className="link small">
                        Public view
                      </Link>
                    </div>
                    <DonationMap
                      points={areaPoints}
                      height={350}
                      caption="Bubble size = items pledged"
                    />
                  </div>

                  <Card>
                    <div className="table-wrap">
                      <table className="table table--compact">
                        <thead>
                          <tr>
                            <th scope="col">Metro area</th>
                            <th scope="col" className="num">
                              Pledges
                            </th>
                            <th scope="col" className="num">
                              Items
                            </th>
                            <th scope="col" className="num">
                              Waiting
                            </th>
                            <th scope="col" className="num">
                              Received
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {donationData.areas.map((area) => (
                            <tr key={area.area}>
                              <td className="strong">{area.area}</td>
                              <td className="num">{area.donationCount}</td>
                              <td className="num strong">{area.itemCount}</td>
                              <td className="num" style={{ color: 'var(--color-accent)' }}>
                                {area.pendingCount}
                              </td>
                              <td className="num" style={{ color: 'var(--color-success)' }}>
                                {area.receivedCount}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                </div>

                <div className="mt-7">
                  <SectionHeading
                    title="Latest public offers"
                    description="Where the city is donating from, who to contact, and where the offer is headed."
                  />
                  <Card>
                    <div className="table-wrap">
                      <table className="table table--compact">
                        <thead>
                          <tr>
                            <th scope="col">Donor</th>
                            <th scope="col">Area</th>
                            <th scope="col">Address</th>
                            <th scope="col">Items</th>
                            <th scope="col">Drop-off</th>
                            <th scope="col">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {donationData.recent.map((row) => (
                            <tr key={row.donationId}>
                              <td>
                                <span className="strong">{row.donorName}</span>
                                {row.hasPhoto ? (
                                  <span className="tag tag--sm tag--muted ml-2">photo</span>
                                ) : null}
                              </td>
                              <td>{row.area}</td>
                              <td className="table-address">{row.address}</td>
                              <td>
                                {quantityLabel(row.quantity, row.itemType)}
                              </td>
                              <td>{row.pointName || '—'}</td>
                              <td>
                                <StatusBadge status={row.status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                </div>
              </>
            ) : null}
          </section>

          <section className="mt-8" aria-labelledby="needs-review-heading">
            <SectionHeading
              title="Deliveries needing review"
              description="Created by a request change after the delivery was planned. Approving never edits collected stock."
            />
            {data.needsReviewDeliveries.length === 0 ? (
              <Banner tone="success">
                Nothing flagged right now. Change a shelter request in the Shelter dashboard to see the revision
                flow.
              </Banner>
            ) : (
              <Card className="panel-pad">
                {data.needsReviewDeliveries.map((delivery) => (
                  <article key={delivery.deliveryId} className="queue-item">
                    <div className="queue-head">
                      <div>
                        <div className="queue-title">
                          <StatusBadge status="NEEDS_REVIEW" />
                          <span>
                            {quantityLabel(delivery.quantity, delivery.itemType)}
                          </span>
                        </div>
                        <p className="queue-meta">
                          {delivery.shelterName || `Shelter ${delivery.shelterId}`}. Volunteer{' '}
                          {delivery.volunteerName || delivery.volunteerId}. Planned at request v
                          {delivery.requestVersion}.
                        </p>
                        <p className="queue-meta mono">
                          {shortId(delivery.deliveryId)} / {shortId(delivery.claimId)}
                        </p>
                      </div>
                      <Button
                        variant="warm"
                        onClick={() => approveRevision(delivery.deliveryId)}
                        disabled={action.busy}
                      >
                        {action.busy ? 'Approving' : 'Approve revision'}
                      </Button>
                    </div>
                  </article>
                ))}
              </Card>
            )}
          </section>

          <VolunteerOnboarding />

          <section className="mt-8" aria-labelledby="points-heading">
            <SectionHeading title="Stock by collection point" />
            <Card>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Point</th>
                      <th scope="col" className="num">
                        Total
                      </th>
                      <th scope="col" className="num">
                        Available
                      </th>
                      <th scope="col" className="num">
                        Reserved
                      </th>
                      <th scope="col" className="num">
                        Picked up
                      </th>
                      <th scope="col" className="num">
                        Delivered
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.inventoryByPoint.map((point) => (
                      <tr key={point.pointId}>
                        <td className="strong">{point.pointName}</td>
                        <td className="num">{point.total}</td>
                        <td className="num strong">{point.available}</td>
                        <td className="num" style={{ color: 'var(--color-accent)' }}>
                          {point.reserved}
                        </td>
                        <td className="num" style={{ color: 'var(--color-accent-2)' }}>
                          {point.pickedUp}
                        </td>
                        <td className="num">{point.delivered}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </section>

          <section className="mt-8" aria-labelledby="audit-heading">
            <SectionHeading
              title="Audit trail"
              description="Search by any entity ID: claim, delivery, request, or bundle."
            />

            <Card className="panel-pad mb-4">
              <form onSubmit={searchAudit} className="form-inline">
                <Field label="Entity ID" className="flex-1">
                  <Input
                    value={entityId}
                    onChange={(event) => setEntityId(event.target.value)}
                    placeholder="CLM-000 or DLV-000"
                    autoComplete="off"
                  />
                </Field>
                <Button type="submit" variant="secondary">
                  Search
                </Button>
                {auditQuery ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEntityId('');
                      setAuditQuery('');
                    }}
                  >
                    Clear
                  </Button>
                ) : null}
              </form>
            </Card>

            {auditQuery ? (
              <Banner tone="info" className="mb-3">
                Showing history for <span className="mono">{auditQuery}</span>. {audit.data?.items?.length ?? 0}{' '}
                entries.
              </Banner>
            ) : null}

            {audit.loading && !audit.data ? (
              <LoadingBlock label="Loading audit trail" />
            ) : audit.error ? (
              <ErrorBanner error={audit.error} onRetry={audit.reload} />
            ) : audit.data?.items?.length ? (
              <Card className="panel-pad">
                <ul>
                  {audit.data.items.map((log) => (
                    <ActivityItem key={log.logId} log={log} />
                  ))}
                </ul>
              </Card>
            ) : (
              <EmptyState
                title={auditQuery ? 'No entries for that entity' : 'No activity yet'}
                description={
                  auditQuery
                    ? 'Check the ID, or clear the search to see the latest city-wide activity.'
                    : 'Every state change, claim, and delivery will show up here.'
                }
              />
            )}
          </section>
        </>
      ) : null}
    </AppLayout>
  );
}
