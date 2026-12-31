/**
 * Customer-facing copy when Help or public documentation cannot be opened.
 * Technical file names and folder paths stay in the console, not on the page.
 */

export const HELP_CENTRE_UNAVAILABLE =
  'Help is not available right now. Try again in a few minutes, or contact support if you still need an answer.'

export const HELP_ARTICLE_UNAVAILABLE =
  'This help article is not available right now. Go back to Help and try again.'

export const HELP_SEARCH_UNAVAILABLE =
  'Help search is not available right now. Open the Help centre, or try again in a few minutes.'

export const DOCUMENTATION_GUIDE_MISSING =
  'This guide is not in the list. Choose another guide from the left.'

export const DOCUMENTATION_SET_MISSING =
  'This documentation set is not available. Return home and open Documentation again.'

export function documentationGuideUnavailable(guideTitle) {
  const name = String(guideTitle || '').trim()
  return {
    title: name ? `${name} is not available right now` : 'This guide is not available right now',
    detail: 'Choose another guide from the list, or try again in a few minutes.',
  }
}
