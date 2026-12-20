import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth';
import {
  Banner,
  Button,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  SectionHeading,
} from '../../components/ui';
import { useIdempotencyKeys, usePollingApi } from '../../lib/useApi';
import { itemLabel, quantityLabel } from '../../lib/format';
import DonationMap from '../../components/DonationMap';
import VolunteerShell from './VolunteerShell';
import { BundleCard, ClaimCard, DonationCard } from './shared';

const LIVE_REFRESH_MS = 5000;

export default function VolunteerPickup() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedNeedId = searchParams.get('request') || '';
  const inventory = usePollingApi('/inventory', LIVE_REFRESH_MS);
  const requestsApi = usePollingApi('/requests', LIVE_REFRESH_MS);
  const claimsApi = usePollingApi('/claims', LIVE_REFRESH_MS);
  const donationsApi = usePollingApi('/donations', LIVE_REFRESH_MS);
  const idempotency = useIdempotencyKeys();
  const [donationView, setDonationView] = useState('PENDING');
  const [donationNotice, setDonationNotice] = useState(null);
  const previousDonationsRef = useRef(null);

  const bundles = inventory.data?.items || [];
  const openRequests = (requestsApi.data?.items || [])
    .filter((request) => request.status !== 'FULFILLED' && request.remainingQuantity > 0)
    .sort((a, b) => Number(a.remainingQuantity) - Number(b.remainingQuantity));
  const selectedNeed = openRequests.find((request) => request.requestId === requestedNeedId) || null;
  const visibleBundles = selectedNeed
    ? bundles.filter((bundle) => bundle.itemType === selectedNeed.itemType)
    : bundles;
  const claimItems = claimsApi.data?.items || [];

  const donationItems = donationsApi.data?.items || [];
  const pendingDonations = donationItems.filter((donation) => donation.status === 'PENDING');
  const visibleDonations = donationView === 'PENDING' ? pendingDonations : donationItems;
  const donationPoints = pendingDonations
    .filter((donation) => typeof donation.lat === 'number' && typeof donation.lng === 'number')
    .map((donation) => ({
      id: donation.donationId,
      lat: donation.lat,
      lng: donation.lng,
      label: donation.donorName,
      sublabel: `${quantityLabel(donation.quantity, donation.itemType)} · ${donation.area}`,
      quantity: donation.quantity,
      status: donation.status,
    }));

  function reloadAll() {
    inventory.reload();
    requestsApi.reload();
    claimsApi.reload();
    donationsApi.reload();
  }

  useEffect(() => {
    const items = donationsApi.data?.items;
    if (!items) return;

    const previous = previousDonationsRef.current;
    previousDonationsRef.current = items;
    if (!previous) return;

    const previousPending = new Map(
      previous
        .filter((donation) => donation.status === 'PENDING')
        .map((donation) => [donation.donationId, donation]),
    );
    const takenBySomeoneElse = items.find(
      (donation) =>
        donation.status === 'COLLECTED' &&
        previousPending.has(donation.donationId) &&
        donation.collectedBy !== user.userId,
    );

    if (takenBySomeoneElse) {
      setDonationNotice({
        tone: 'info',
        message:
          `${takenBySomeoneElse.donorName}'s ` +
          `${quantityLabel(takenBySomeoneElse.quantity, takenBySomeoneElse.itemType)} was just collected by ` +
          `${takenBySomeoneElse.collectedByName || 'another volunteer'}.`,
      });
    }
  }, [donationsApi.data, user.userId]);

  function handleCollected(donation) {
    setDonationNotice({
      tone: 'success',
      message:
        `Collected ${quantityLabel(donation.quantity, donation.itemType)} from ${donation.donorName}. ` +
        `Take it to ${donation.pointName || 'the preferred collection point'}.`,
    });
    reloadAll();
  }

  const initialError =
    (inventory.error && !inventory.data) ||
    (claimsApi.error && !claimsApi.data) ||
    (requestsApi.error && !requestsApi.data);

  return (
    <VolunteerShell>
      <PageHeader
        title="Pick up bundles"
        description="Collect public donation offers from donors and claim available stock at collection points. Reserve a bundle against a shelter need so the delivery is planned automatically."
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

      {selectedNeed ? (
        <Banner tone="info" className="mb-5">
          <p className="strong">
            Picking up for {selectedNeed.shelterName || selectedNeed.shelterId}
          </p>
          <p className="small mt-1">
            {quantityLabel(selectedNeed.remainingQuantity, selectedNeed.itemType)} still needed. Matching{' '}
            {itemLabel(selectedNeed.itemType).toLowerCase()} bundles are shown below with this need
            pre-selected. <Link className="link" to="/volunteer/pickup">Show all bundles</Link>
          </p>
        </Banner>
      ) : requestedNeedId && requestsApi.data ? (
        <Banner tone="warning" className="mb-5">
          That shelter need is already fulfilled or no longer open. Showing all available bundles.{' '}
          <Link className="link" to="/volunteer/pickup">
            Clear filter
          </Link>
        </Banner>
      ) : null}

      <Banner tone="info" className="mb-6">
        <p className="strong">Why a rejected claim is a good thing</p>
        <p className="small mt-1">
          If someone else reserves the stock first, the server returns the live available quantity instead of
          double-booking it. Try claiming more than remains to see the guarantee.
        </p>
      </Banner>

      {initialError ? (
        <ErrorBanner
          error={inventory.error || claimsApi.error || requestsApi.error}
          onRetry={reloadAll}
        />
      ) : null}

      <section aria-labelledby="donations-heading">
        <SectionHeading
          title="Public donation offers"
          description="Porch pickups from the public donation form. Full address, contact details, note, and photo. Collect one, then take it to the preferred point."
          action={
            <div className="segmented" role="group" aria-label="Filter donation offers">
              <button
                type="button"
                className={`segmented-btn ${donationView === 'PENDING' ? 'is-active' : ''}`}
                aria-pressed={donationView === 'PENDING'}
                onClick={() => setDonationView('PENDING')}
              >
                Waiting <span className="segmented-count">{pendingDonations.length}</span>
              </button>
              <button
                type="button"
                className={`segmented-btn ${donationView === 'ALL' ? 'is-active' : ''}`}
                aria-pressed={donationView === 'ALL'}
                onClick={() => setDonationView('ALL')}
              >
                All <span className="segmented-count">{donationItems.length}</span>
              </button>
            </div>
          }
        />

        {donationNotice ? (
          <Banner tone={donationNotice.tone} className="mb-4" onDismiss={() => setDonationNotice(null)}>
            {donationNotice.message}
          </Banner>
        ) : null}
        {donationsApi.error && !donationsApi.data ? (
          <ErrorBanner error={donationsApi.error} onRetry={donationsApi.reload} />
        ) : null}

        {donationPoints.length > 0 ? (
          <div className="map-panel panel mb-4">
            <div className="map-panel-head">
              <div>
                <h3 className="map-panel-title">Pending porch pickups</h3>
                <p className="map-panel-note">
                  {donationPoints.length} offer{donationPoints.length === 1 ? '' : 's'} plotted by pickup pin.
                </p>
              </div>
              <span className="tag tag--accent">Waiting</span>
            </div>
            <DonationMap points={donationPoints} mode="detail" height={300} caption="Pins are pickup locations" />
          </div>
        ) : null}

        {donationsApi.loading && !donationsApi.data ? (
          <LoadingBlock label="Loading donation offers" />
        ) : visibleDonations.length === 0 ? (
          <EmptyState
            title={donationView === 'PENDING' ? 'No offers waiting for pickup' : 'No donation offers yet'}
            description={
              donationView === 'PENDING'
                ? 'Every public offer has been collected. Switch to All to see the history.'
                : 'Submit an offer from the public donation page and it will appear here for volunteers.'
            }
          />
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {visibleDonations.map((donation) => (
              <DonationCard
                key={donation.donationId}
                donation={donation}
                onCollected={handleCollected}
                onRefresh={donationsApi.reload}
              />
            ))}
          </div>
        )}
      </section>

      <section className="mt-8" aria-labelledby="available-heading">
        <SectionHeading
          title="Available stock"
          description={
            selectedNeed
              ? `Bundles matching ${selectedNeed.shelterName}'s ${itemLabel(selectedNeed.itemType).toLowerCase()} need. The request is pre-selected when you claim.`
              : 'Bundles with at least one unclaimed unit. Pick a shelter request to link the delivery.'
          }
        />
        {inventory.loading && !inventory.data ? (
          <LoadingBlock label="Loading available stock" />
        ) : visibleBundles.length === 0 ? (
          <EmptyState
            title={
              selectedNeed
                ? `No ${itemLabel(selectedNeed.itemType).toLowerCase()} bundles in stock`
                : 'Nothing available right now'
            }
            description={
              selectedNeed
                ? 'Nothing matching this need is at a collection point yet. Check public donation offers above or show all bundles.'
                : 'Every bundle is reserved or delivered. Try another collection point.'
            }
            action={
              selectedNeed ? (
                <Link className="btn btn--secondary btn--sm" to="/volunteer/pickup">
                  Show all bundles
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visibleBundles.map((bundle) => (
              <BundleCard
                key={`${bundle.bundleId}:${selectedNeed?.requestId || 'any'}`}
                bundle={bundle}
                requests={openRequests}
                preselectedRequestId={selectedNeed?.requestId || ''}
                onClaimed={reloadAll}
                idempotency={idempotency}
              />
            ))}
          </div>
        )}
      </section>

      <section className="mt-8" aria-labelledby="claims-heading">
        <SectionHeading
          title="My claims"
          description="Cancel an uncollected claim to release its stock immediately. Once the collection point confirms pickup, deliver from Shelter needs or My deliveries."
        />
        {claimsApi.loading && !claimsApi.data ? (
          <LoadingBlock label="Loading claims" />
        ) : claimItems.length === 0 ? (
          <EmptyState
            title="No claims yet"
            description="Claim a bundle above to reserve stock for pickup."
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {claimItems.map((claim) => (
              <ClaimCard key={claim.claimId} claim={claim} onChanged={reloadAll} />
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
