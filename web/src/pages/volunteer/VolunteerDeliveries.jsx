import { Link } from 'react-router-dom';
import {
  Button,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  SectionHeading,
} from '../../components/ui';
import { usePollingApi } from '../../lib/useApi';
import VolunteerShell from './VolunteerShell';
import { DeliveryCard } from './shared';

const LIVE_REFRESH_MS = 5000;
const ACTIVE_STATUSES = ['ACTIVE', 'IN_TRANSIT', 'NEEDS_REVIEW', 'AWAITING_RECEIPT'];

export default function VolunteerDeliveries() {
  const deliveriesApi = usePollingApi('/deliveries', LIVE_REFRESH_MS);
  const claimsApi = usePollingApi('/claims', LIVE_REFRESH_MS);

  const deliveries = deliveriesApi.data?.items || [];
  const claims = claimsApi.data?.items || [];
  const claimsById = new Map(claims.map((claim) => [claim.claimId, claim]));
  const activeDeliveries = deliveries.filter((delivery) => ACTIVE_STATUSES.includes(delivery.status));
  const closedDeliveries = deliveries.filter((delivery) => !ACTIVE_STATUSES.includes(delivery.status));

  function reloadAll() {
    deliveriesApi.reload();
    claimsApi.reload();
  }

  return (
    <VolunteerShell>
      <PageHeader
        title="My deliveries"
        description="Delivery runs you have reserved for a shelter. Start after the collection point confirms pickup, mark delivered at the door, and the shelter confirms receipt."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <span className="live-updated">
              <span className={`live-dot ${deliveriesApi.error ? 'live-dot--off' : ''}`} />
              Live · updates every 5s
            </span>
            <Button variant="secondary" onClick={reloadAll}>
              Refresh
            </Button>
          </div>
        }
      />

      {deliveriesApi.error && !deliveriesApi.data ? (
        <ErrorBanner error={deliveriesApi.error} onRetry={deliveriesApi.reload} />
      ) : null}

      <section aria-labelledby="active-deliveries-heading">
        <SectionHeading
          title="Active runs"
          description="Waiting for pickup confirmation, in transit, or waiting for the shelter to confirm receipt."
          action={
            <Link className="btn btn--secondary btn--sm" to="/volunteer/needs">
              Shelter needs
            </Link>
          }
        />
        {deliveriesApi.loading && !deliveriesApi.data ? (
          <LoadingBlock label="Loading deliveries" />
        ) : activeDeliveries.length === 0 ? (
          <EmptyState
            title="No active delivery runs"
            description="Open Shelter needs, choose Deliver to shelter, and reserve matching stock for pickup to create a delivery plan."
            action={
              <Link className="btn btn--primary btn--sm" to="/volunteer/needs">
                Choose a shelter need
              </Link>
            }
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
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

      {closedDeliveries.length > 0 ? (
        <section className="mt-8" aria-labelledby="closed-deliveries-heading">
          <SectionHeading
            title="Completed & closed runs"
            description="Receipt-confirmed deliveries and cancelled or superseded plans."
          />
          <div className="grid gap-3 lg:grid-cols-2">
            {closedDeliveries.map((delivery) => (
              <DeliveryCard
                key={delivery.deliveryId}
                delivery={delivery}
                claim={claimsById.get(delivery.claimId)}
                onChanged={reloadAll}
              />
            ))}
          </div>
        </section>
      ) : null}
    </VolunteerShell>
  );
}
