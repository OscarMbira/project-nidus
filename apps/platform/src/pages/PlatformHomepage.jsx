/**
 * Platform public homepage (v1364). Published copy comes from site_sections
 * (page_slug platform-home). Until the owner publishes, the interim page below is shown.
 */
import { lazy, Suspense, memo } from 'react'
import { Link } from 'react-router-dom'
import { useAffiliateTracking } from '@nidus/shared/hooks/useAffiliateTracking'
import { ArrowRight } from 'lucide-react'
import Button from '@nidus/ui/Button'
import Card from '@nidus/ui/Card'
import ProductHomeSections from '@nidus/ui/site/ProductHomeSections.jsx'
import PlatformHeader from '../components/homepage/PlatformHeader'

const PlatformFooter = lazy(() => import('../components/homepage/PlatformFooter'))

const problems = [
  { title: 'Nobody has one trusted status', text: 'Excel, email and chat disagree. Sponsors get a slide, not the registers.' },
  { title: 'The finish date is a hope', text: 'A Gantt exists, but float, holidays and baselines stay informal.' },
  { title: 'Change happens in the corridor', text: 'Scope moves. The baseline does not. Impact is argued after the fact.' },
]

const steps = [
  { title: 'Start a project', text: 'Set the brief, roles and controls on one record.' },
  { title: 'Bring current files', text: 'Use Migration Centre: template with legend, dry-run, then commit.' },
  { title: 'Govern delivery', text: 'RAID, change, cost and approvals stay on the same project.' },
]

function PlatformHomepageFallback() {
  return (
    <>
      <section className="relative py-16 md:py-24">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h1 className="text-4xl sm:text-5xl font-bold leading-tight mb-6">
            Stop reconstructing the project. Run live delivery in one system.
          </h1>
          <p className="text-xl mb-10 max-w-2xl mx-auto text-gray-700 dark:text-gray-200">
            Platform is for PMOs, sponsors and programme leads who cannot trust a picture assembled from spreadsheets, email and chat.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button size="lg" asChild className="bg-blue-600 hover:bg-blue-700 text-white">
              <Link to="/platform/register">
                Start a free project <ArrowRight className="ml-2 h-5 w-5" />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link to="/platform/request-demo">Request a demo</Link>
            </Button>
          </div>
        </div>
      </section>

      <section id="features" className="py-16 bg-white dark:bg-gray-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold text-center mb-10">The problems Platform is built to solve</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {problems.map((item) => (
              <Card key={item.title} className="h-full border-gray-200 dark:border-gray-700">
                <div className="p-6">
                  <h3 className="text-xl font-semibold mb-2">{item.title}</h3>
                  <p className="text-gray-700 dark:text-gray-200 leading-relaxed">{item.text}</p>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold text-center mb-10">How it works</h2>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {steps.map((step, i) => (
              <li key={step.title}>
                <Card className="h-full border-gray-200 dark:border-gray-700">
                  <div className="p-6">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">{i + 1}</span>
                    <h3 className="mt-4 text-xl font-semibold">{step.title}</h3>
                    <p className="mt-2 text-gray-700 dark:text-gray-200">{step.text}</p>
                  </div>
                </Card>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="pricing" className="py-16 bg-white dark:bg-gray-800">
        <div className="max-w-3xl mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-4">Compare plans</h2>
          <p className="text-gray-700 dark:text-gray-200 mb-8">
            Prices and limits come from the live catalogue, not this page.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild className="bg-blue-600 hover:bg-blue-700 text-white">
              <Link to="/platform/pricing">Compare plans</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/platform/request-demo">Contact Sales</Link>
            </Button>
          </div>
        </div>
      </section>

      <section className="py-16">
        <div className="max-w-3xl mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-6">Start a free project</h2>
          <Button size="lg" asChild className="bg-blue-600 hover:bg-blue-700 text-white">
            <Link to="/platform/register">Start a free project</Link>
          </Button>
        </div>
      </section>
    </>
  )
}

const PlatformHomepage = memo(() => {
  useAffiliateTracking('platform')

  return (
    <div className="bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 min-h-screen">
      <PlatformHeader />
      <ProductHomeSections pageSlug="platform-home" fallback={<PlatformHomepageFallback />} />
      <Suspense fallback={<div className="h-64 bg-gray-50 dark:bg-gray-900" />}>
        <PlatformFooter />
      </Suspense>
    </div>
  )
})

PlatformHomepage.displayName = 'PlatformHomepage'

export default PlatformHomepage
