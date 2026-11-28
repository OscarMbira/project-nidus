import { test, expect } from '../fixtures/evidence.js'
import { skipWithoutCredentials, optionalEnv, hasCredentials } from '../helpers/env.js'

test.describe('Planner smoke (D10 — every full gate)', () => {
  test('shell + schedule tasks entry + no native date on new task', async ({ page, evidence }) => {
    test.skip(
      !hasCredentials('E2E_PLANNER') && !hasCredentials('E2E_PLATFORM'),
      'E2E_PLANNER_* or E2E_PLATFORM_* required',
    )

    const home = optionalEnv('E2E_PLANNER_HOME_PATH', '/app')
    await page.goto(home)
    await expect(page.locator('body')).toBeVisible()
    await evidence.stepScreenshot('CS05-L-01')

    const tasksNew = optionalEnv('E2E_PLANNER_TASK_NEW_PATH', '/app/schedule/tasks/new')
    await page.goto(tasksNew)
    await evidence.stepScreenshot('CS05-L-02')

    const nativeDate = page.locator('input[type="date"], input[type="datetime-local"]')
    expect(await nativeDate.count(), 'Planner new task must not use native date inputs').toBe(0)
    await evidence.stepScreenshot('CS05-L-03')
    evidence.assertNoPageErrors()
  })
})
