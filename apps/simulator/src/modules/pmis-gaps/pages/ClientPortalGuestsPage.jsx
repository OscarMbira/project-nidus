/**
 * Client Portal (GAP-07) — guests of a portal. v963 Phase 10; since v1371 the shared guests page
 * (@nidus/ui/portalEvidence/GuestsPage). Invitations, links and codes are made on the server: the browser never
 * makes or sees a guest's access token (the v963 client-side token is retired).
 */
import GuestsPage from '@nidus/ui/portalEvidence/GuestsPage.jsx'

export default function ClientPortalGuestsPage() {
  return <GuestsPage />
}
