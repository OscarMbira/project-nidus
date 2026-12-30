/**
 * Brand-site wrapper around the shared section renderer (v1364). Product cards and referral
 * links stay on the brand site; Platform, Simulator and Planner import the shared renderer.
 */
import SharedSectionPage from '@nidus/ui/site/SectionPage.jsx'
import { activeProductsInOrder, withReferral } from '../lib/siteData.js'
import { ProductCard } from '../pages/BrandHomePage.jsx'

export default function SectionPage(props) {
  return (
    <SharedSectionPage
      {...props}
      ProductCard={ProductCard}
      withReferral={withReferral}
      activeProductsInOrder={activeProductsInOrder}
      enableChooser
    />
  )
}
