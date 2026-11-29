/**
 * Sim Leaderboard federated module home (placeholder until domain pages migrate).
 */
export default function ModuleHome() {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-8 max-w-lg">
      <h1 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">Sim Leaderboard</h1>
      <p className="text-gray-600 dark:text-gray-400 text-sm">
        Federated module <code className="text-blue-700 dark:text-blue-400">sim_leaderboard_module</code> is active.
        Domain pages load via the platform shell or expand routes in this package.
      </p>
    </div>
  )
}
