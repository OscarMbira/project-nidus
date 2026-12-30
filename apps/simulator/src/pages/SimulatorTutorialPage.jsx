/**
 * v1364 D4 — public “Watch how it works” page. The homepage secondary CTA lands here.
 */
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import Button from '@nidus/ui/Button'
import Card from '@nidus/ui/Card'
import SimulatorFooter from '../components/homepage/SimulatorFooter'
import SimulatorHeader from '../components/homepage/SimulatorHeader'

const steps = [
  { title: 'Choose a role', text: 'Practise as Programme Manager, Project Manager, Team Lead or Team Member.' },
  { title: 'Run a scenario', text: 'Make decisions on a simulated project from startup to closure. Stakeholders remember earlier choices.' },
  { title: 'Review the score', text: 'See what the decisions cost, then try a different approach. Training buyers can run cohorts and seats on the same Simulator.' },
]

export default function SimulatorTutorialPage() {
  const navigate = useNavigate()

  return (
    <div className="bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 min-h-screen">
      <SimulatorHeader />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-4 flex items-center gap-2"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
        <h1 className="text-3xl sm:text-4xl font-extrabold mb-4">How a Simulator run works</h1>
        <p className="text-lg text-gray-700 dark:text-gray-200 mb-8">
          People practise on the same kind of screens used for live delivery. Mistakes stay in training.
        </p>
        <ol className="space-y-4 mb-10">
          {steps.map((step, i) => (
            <li key={step.title}>
              <Card className="border-gray-200 dark:border-gray-700">
                <div className="p-6">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-green-700 text-sm font-bold text-white">{i + 1}</span>
                  <h2 className="mt-4 text-xl font-bold">{step.title}</h2>
                  <p className="mt-2 text-gray-700 dark:text-gray-200">{step.text}</p>
                </div>
              </Card>
            </li>
          ))}
        </ol>
        <Button size="lg" asChild className="bg-green-700 hover:bg-green-800 text-white">
          <Link to="/simulator/register">Start practising</Link>
        </Button>
      </main>
      <SimulatorFooter />
    </div>
  )
}
