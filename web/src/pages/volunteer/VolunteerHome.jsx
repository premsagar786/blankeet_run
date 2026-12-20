import { Link } from 'react-router-dom';
import { useAuth } from '../../auth';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  SectionHeading,
  StatCard,
  StatRow,
} from '../../components/ui';
import { usePollingApi } from '../../lib/useApi';
import VolunteerShell from './VolunteerShell';
import { ClaimCard, DeliveryCard } from './shared';

const LIVE_REFRESH_MS = 5000;
const ACTIVE_CLAIM_STATUSES = ['CLAIMED', 'PICKED_UP', 'IN_TRANSIT'];
const ACTIVE_DELIVERY_STATUSES = ['ACTIVE', 'IN_TRANSIT', 'NEEDS_REVIEW', 'AWAITING_RECEIPT'];

export default function VolunteerHome() {
  const { user } = useAuth();
  const inventory = usePollingApi('/inventory', LIVE_REFRESH_MS);
  const requestsApi = usePollingApi('/requests', LIVE_REFRESH_MS);
  const claimsApi = usePollingApi('/claims', LIVE_REFRESH_MS);
  const deliveriesApi = usePollingApi('/deliveries', LIVE_REFRESH_MS);
  const donationsApi = usePollingApi('/donations', LIVE_REFRESH_MS);

  const bundles = inventory.data?.items || [];
  const availableBundles = bundles.filter((bundle) => Number(bundle.availableQuantity) > 0);
  const availableUnits = availableBundles.reduce(
    (sum, bundle) => sum + Number(bundle.availableQuantity || 0),
    0,
  );
  const pendingDonations = (donationsApi.data?.items || []).filter(
    (donation) => donation.status === 'PENDING',
  );
  const openNeeds = (requestsApi.data?.items || []).filter(
    (request) => request.status !== 'FULFILLED' && request.remainingQuantity > 0,
  );
  const claims = claimsApi.data?.items || [];
  const deliveries = deliveriesApi.data?.items || [];
  const activeClaims = claims.filter((claim) => ACTIVE_CLAIM_STATUSES.includes(claim.status));
  const activeDeliveries = deliveries.filter((delivery) =>
    ACTIVE_DELIVERY_STATUSES.includes(delivery.status),
  );
  const completedRuns = deliveries.filter((delivery) => delivery.status === 'COMPLETED').length;
  const claimsById = new Map(claims.map((claim) => [claim.claimId, claim]));

  function reloadAll() {
    inventory.reload();
    requestsApi.reload();
    claimsApi.reload();
    deliveriesApi.reload();
    donationsApi.reload();
  }

  const initialError =
    (inventory.error && !inventory.data) ||
    (requestsApi.error && !requestsApi.data) ||
    (claimsApi.error && !claimsApi.data) ||
    (deliveriesApi.error && !deliveriesApi.data) ||
    (donationsApi.error && !donationsApi.data);

  return (
    <VolunteerShell>
      <PageHeader
        title={`Ready to run, ${user.fullName.split(' ')[0]}.`}
        description="Choose your duty: pick up bundles from donors and collection points, or deliver stock to the NGOs and shelters that need it."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <span className="live-updated">
              <span className={`live-dot ${donationsApi.error ? 'live-dot--off' : ''}`} />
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
            inventory.error ||
            requestsApi.error ||
            claimsApi.error ||
            deliveriesApi.error ||
            donationsApi.error
          }
          onRetry={reloadAll}
        />
      ) : null}

      <StatRow>
        <StatCard
          label="Porch pickups waiting"
          value={pendingDonations.length}
          hint="Public donation offers"
          tone="accent"
        />
        <StatCard
          label="Bundles to collect"
          value={availableBundles.length}
          hint={`${availableUnits} unit${availableUnits === 1 ? '' : 's'} at collection points`}
        />
        <StatCard
          label="Shelter needs open"
          value={openNeeds.length}
          hint="NGOs waiting for stock"
          tone="sky"
        />
        <StatCard
          label="Your active runs"
          value={activeDeliveries.length}
          hint={`${activeClaims.length} claim${activeClaims.length === 1 ? '' : 's'} in hand`}
        />
      </StatRow>

      <div className="grid gap-4 lg:grid-cols-2 mt-6">
        <Card className="panel-pad-lg">
          <span className="tag tag--accent">Pickup duty</span>
          <h2 className="section-title mt-3">Collect bundles</h2>
          <p className="section-note mt-2">
            Go to donors for public porch pickups, or collect reserved stock from a collection point.
            Mark offers collected, claim available bundles, and drop what you gather at the preferred point.
          </p>
          <div className="figure-list mt-4">
            <div className="figure-cell">
              <span>Public offers waiting</span>
              <strong>{pendingDonations.length}</strong>
            </div>
            <div className="figure-cell figure-cell--accent">
              <span>Bundles available</span>
              <strong>{availableBundles.length}</strong>
            </div>
            <div className="figure-cell">
              <span>Units available</span>
              <strong>{availableUnits}</strong>
            </div>
            <div className="figure-cell">
              <span>Your claims</span>
              <strong>{activeClaims.length}</strong>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <Link className="btn btn--primary" to="/volunteer/pickup">
              Start pickup duty
            </Link>
          </div>
        </Card>

        <Card className="panel-pad-lg">
          <span className="tag tag--sky">Delivery duty</span>
          <h2 className="section-title mt-3">Shelter needs &amp; deliveries</h2>
          <p className="section-note mt-2">
            See what NGOs and shelters need right now. For each need choose your duty: pick up a matching
            bundle from a collection point, or deliver the stock you have reserved to the shelter.
          </p>
          <div className="figure-list mt-4">
            <div className="figure-cell figure-cell--sky">
              <span>Open shelter needs</span>
              <strong>{openNeeds.length}</strong>
            </div>
            <div className="figure-cell">
              <span>Shelters waiting</span>
              <strong>{new Set(openNeeds.map((request) => request.shelterId)).size}</strong>
            </div>
            <div className="figure-cell">
              <span>Active deliveries</span>
              <strong>{activeDeliveries.length}</strong>
            </div>
            <div className="figure-cell">
              <span>Completed runs</span>
              <strong>{completedRuns}</strong>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <Link className="btn btn--primary" to="/volunteer/needs">
              Choose a shelter need
            </Link>
            <Link className="btn btn--secondary" to="/volunteer/deliveries">
              My deliveries
            </Link>
          </div>
        </Card>
      </div>

      <section className="mt-8" aria-labelledby="active-runs-heading">
        <SectionHeading
          title="Your active runs"
          description="Claims you hold and deliveries on the way. Cancel an uncollected claim to release its stock immediately."
        />
        {claimsApi.loading && !claimsApi.data ? (
          <LoadingBlock label="Loading your runs" />
        ) : activeClaims.length === 0 && activeDeliveries.length === 0 ? (
          <EmptyState
            title="Nothing in hand yet"
            description="Start with pickup duty to collect a bundle or claim stock, or open Shelter needs and choose Pick up or Deliver."
            action={
              <div className="flex flex-wrap gap-2">
                <Link className="btn btn--primary btn--sm" to="/volunteer/pickup">
                  Pick up bundles
                </Link>
                <Link className="btn btn--secondary btn--sm" to="/volunteer/needs">
                  Shelter needs
                </Link>
              </div>
            }
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {activeClaims.map((claim) => (
              <ClaimCard key={claim.claimId} claim={claim} onChanged={reloadAll} />
            ))}
            {activeDeliveries.map((delivery) => (
              <DeliveryCard
                key={delivery.deliveryId}
                delivery={delivery}
                claim={claimsById.get(delivery.claimId)}
                onChanged={reloadAll}
              />
            ))}
          </div>
        )}
      </section>

      <p className="small muted mt-8">
        Stock totals move only through recorded claims, pickups, and deliveries. Claims expire after the
        configured TTL so stranded reservations cannot starve other shelters.
      </p>
    </VolunteerShell>
  );
}
