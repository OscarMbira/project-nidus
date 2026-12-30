/**
 * Help centre reads and writes (v1366). Articles and categories are public.help_* reference
 * content (SQL v58). Search ranking is client-side so synonyms and body text both match.
 */
import { platformDb } from '@nidus/supabase'
import { searchHelpCatalogue, DEFAULT_HELP_SYNONYMS } from '../utils/helpSearch.js'

const ARTICLE_LIST_SELECT = 'id, title, excerpt, content, slug, tags, role, featured, sort_order, category_id, helpful_count, not_helpful_count, updated_at, help_categories:category_id(id, category_name, slug)'

export async function listPublishedHelpArticles({ db = platformDb } = {}) {
  try {
    const { data, error } = await db
      .from('help_articles')
      .select(ARTICLE_LIST_SELECT)
      .eq('is_deleted', false)
      .eq('is_published', true)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
    if (error) throw error
    return { success: true, data: data || [] }
  } catch (e) {
    return { success: false, error: e?.message || 'Could not load help articles', data: [] }
  }
}

export async function listHelpCategories({ db = platformDb } = {}) {
  try {
    const { data, error } = await db
      .from('help_categories')
      .select('id, category_name, slug, description, sort_order')
      .eq('is_deleted', false)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
    if (error) throw error
    return { success: true, data: data || [] }
  } catch (e) {
    return { success: false, error: e?.message || 'Could not load help categories', data: [] }
  }
}

export async function listHelpSynonyms({ db = platformDb } = {}) {
  try {
    const { data, error } = await db
      .from('help_search_synonyms')
      .select('term, expands_to')
      .eq('is_active', true)
    if (error) throw error
    return { success: true, data: data?.length ? data : DEFAULT_HELP_SYNONYMS }
  } catch {
    return { success: true, data: DEFAULT_HELP_SYNONYMS }
  }
}

export async function searchPublishedHelpArticles(query, { app = 'platform', limit = 20, kind, db = platformDb } = {}) {
  const [articles, synonyms] = await Promise.all([
    listPublishedHelpArticles({ db }),
    listHelpSynonyms({ db }),
  ])
  if (!articles.success) return articles
  const hits = searchHelpCatalogue(articles.data, query, {
    app,
    synonyms: synonyms.data,
    limit,
    kind,
  })
  return { success: true, data: hits }
}

export async function recordHelpSearchMiss(query, app, { db = platformDb } = {}) {
  const text = String(query || '').trim().slice(0, 200)
  if (!text) return { success: true }
  try {
    const { error } = await db.from('help_search_misses').insert({
      query_text: text,
      app: ['platform', 'simulator', 'planner'].includes(app) ? app : 'platform',
    })
    if (error) throw error
    return { success: true }
  } catch (e) {
    return { success: false, error: e?.message || 'Could not record the search' }
  }
}

export async function submitHelpArticleVote(articleId, helpful, { db = platformDb } = {}) {
  if (!articleId) return { success: false, error: 'No article given' }
  try {
    const { error } = await db.from('help_feedback').insert({
      article_id: articleId,
      user_id: null,
      feedback_type: helpful ? 'helpful' : 'not_helpful',
    })
    if (error) throw error
    return { success: true }
  } catch (e) {
    return { success: false, error: e?.message || 'Could not save the vote' }
  }
}

export async function getHelpPageGuide(screenKey, { db = platformDb } = {}) {
  const key = String(screenKey || '').trim()
  if (!key) return { success: false, error: 'No screen given', data: null }
  try {
    const { data, error } = await db
      .from('help_page_guides')
      .select('screen_key, article_slug, label')
      .eq('screen_key', key)
      .eq('is_active', true)
      .maybeSingle()
    if (error) throw error
    return { success: true, data: data || null }
  } catch (e) {
    return { success: false, error: e?.message || 'Could not load page help', data: null }
  }
}
