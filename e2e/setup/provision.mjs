#!/usr/bin/env node
/**
 * node e2e/setup/provision.mjs [--no-reset]
 * Test sign-ins and profiles, flag the test organisation, invite / accept the members, reset its project data.
 * Exit 2 when the owner has no organisation yet: the registration wizard runs in the browser
 * (Playwright project setup-provision), which then runs this again.
 */
import { provision } from './provision-lib.mjs'

provision({ reset: !process.argv.includes('--no-reset') })
  .then((state) => {
    console.log(state.needsOnboarding ? 'Needs the registration wizard (browser).' : `Ready: ${state.accountName}`)
    process.exit(state.needsOnboarding ? 2 : 0)
  })
  .catch((e) => {
    console.error(e.message || e)
    process.exit(1)
  })
