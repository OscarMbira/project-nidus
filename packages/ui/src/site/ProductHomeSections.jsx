/**
 * v1364 — Product homepage body. Loads published site_sections for one page slug.
 * If nothing is published yet, renders `fallback` (the honest interim page).
 * Query failure shows an error, never dummy copy (rule 26).
 * ?preview=<token> shows Admin drafts.
 */
import { useEffect, useState } from 'react'
import SectionPage from './SectionPage.jsx'
import {
  fetchPreviewProductSections,
  fetchPublishedProductSections,
} from '@nidus/shared/site/productHome.js'

const env = () => ({
  baseUrl: import.meta.env.VITE_SUPABASE_URL,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY,
})

function withoutSignupCtas(sections) {
  return (sections || []).map((section) => {
    const strip = (cta) => (cta?.href === '/signup' ? null : cta)
    return { ...section, primary_cta: strip(section.primary_cta), secondary_cta: strip(section.secondary_cta) }
  })
}

export default function ProductHomeSections({ pageSlug, fallback = null, signupOpen = true }) {
  const [status, setStatus] = useState('loading')
  const [sections, setSections] = useState([])
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(false)

  useEffect(() => {
    let cancelled = false
    const token = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('preview') : null
    const load = token
      ? fetchPreviewProductSections({ ...env(), pageSlug, token }).then((rows) => ({ rows, preview: true }))
      : fetchPublishedProductSections({ ...env(), pageSlug }).then((rows) => ({ rows, preview: false }))

    load
      .then(({ rows, preview: isPreview }) => {
        if (cancelled) return
        setSections(rows)
        setPreview(isPreview)
        setStatus('ready')
      })
      .catch((err) => {
        if (cancelled) return
        setError(err?.message || 'Could not load this page.')
        setStatus('error')
      })
    return () => { cancelled = true }
  }, [pageSlug])

  if (status === 'loading') {
    return <p className="px-4 py-16 text-center text-gray-700 dark:text-gray-200">Loading…</p>
  }
  if (status === 'error') {
    return <p className="px-4 py-16 text-center text-red-700 dark:text-red-300" role="alert">{error}</p>
  }
  if (!sections.length) return fallback
  return (
    <>
      {preview && (
        <p className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
          Previewing unpublished drafts. Visitors still see the published page.
        </p>
      )}
      <SectionPage sections={signupOpen ? sections : withoutSignupCtas(sections)} enableChooser={false} />
    </>
  )
}
