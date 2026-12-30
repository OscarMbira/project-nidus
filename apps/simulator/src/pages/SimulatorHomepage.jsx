/**
 * Simulator public homepage (v1364). Published copy comes from site_sections
 * (page_slug simulator-home). Until the owner publishes, the interim page below is shown.
 */
import { Link } from 'react-router-dom'
import { useAffiliateTracking } from '@nidus/shared/hooks/useAffiliateTracking'
import { ArrowRight } from 'lucide-react'
import Button from '@nidus/ui/Button'
import Card from '@nidus/ui/Card'
import ProductHomeSections from '@nidus/ui/site/ProductHomeSections.jsx'
import SimulatorFooter from '../components/homepage/SimulatorFooter'
import SimulatorHeader from '../components/homepage/SimulatorHeader'

const points = [
  { title: 'Same screens as live delivery', text: 'Learners practise the job they will run, without risk to live work.' },
  { title: 'Decisions have consequences', text: 'Stakeholders remember earlier choices. Difficulty adapts. The assessor explains the score.' },
  { title: 'Built for training buyers', text: 'Cohorts, seats and scoring sit on the same Simulator, not a one-day classroom game.' },
]

const steps = [
  { title: 'Choose a role', text: 'Practise as Programme Manager, Project Manager, Team Lead or Team Member.' },
  { title: 'Run a scenario', text: 'Make decisions on a simulated project from startup to closure.' },
  { title: 'Review the score', text: 'See what the decisions cost, then try a different approach.' },
]

function SimulatorHomepageFallback() {
  return (
    <>
      <section className="py-16 md:py-24">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h1 className="text-4xl sm:text-5xl font-extrabold mb-6 leading-tight">
            Practise the same project system you will run. Keep mistakes in training.
          </h1>
          <p className="text-lg text-gray-700 dark:text-gray-200 mb-8 leading-relaxed">
            Simulator is for training firms, universities and PMOs onboarding staff. People learn on the same kind of screens used for live delivery.
          </p>
          <div className="flex gap-4 flex-wrap justify-center">
            <Button size="lg" asChild className="bg-green-700 hover:bg-green-800 text-white">
              <Link to="/simulator/register">Start practising</Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link to="/simulator/tutorial">
                Watch how it works <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <section id="features" className="py-16 bg-white dark:bg-gray-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold text-center mb-10">Who the Simulator is for</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {points.map((item) => (
              <Card key={item.title} className="h-full border-gray-200 dark:border-gray-700">
                <div className="p-6">
                  <h3 className="text-xl font-bold mb-3">{item.title}</h3>
                  <p className="text-gray-700 dark:text-gray-200 leading-relaxed">{item.text}</p>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold text-center mb-10">What a run looks like</h2>
          <ol className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {steps.map((step, i) => (
              <li key={step.title}>
                <Card className="h-full border-gray-200 dark:border-gray-700">
                  <div className="p-6">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-green-700 text-sm font-bold text-white">{i + 1}</span>
                    <h3 className="mt-4 text-xl font-bold">{step.title}</h3>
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
            Prices and seat limits come from the live catalogue, not this page.
          </p>
          <Button asChild className="bg-green-700 hover:bg-green-800 text-white">
            <Link to="/simulator/pricing">Compare plans</Link>
          </Button>
        </div>
      </section>

      <section className="py-16">
        <div className="max-w-3xl mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-6">Start practising</h2>
          <Button size="lg" asChild className="bg-green-700 hover:bg-green-800 text-white">
            <Link to="/simulator/register">Start practising</Link>
          </Button>
        </div>
      </section>
    </>
  )
}

const SimulatorHomepage = () => {
  useAffiliateTracking('simulator')

  return (
    <div className="bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 min-h-screen">
      <SimulatorHeader />
      <ProductHomeSections pageSlug="simulator-home" fallback={<SimulatorHomepageFallback />} />
      <SimulatorFooter />
    </div>
  )
}

export default SimulatorHomepage
