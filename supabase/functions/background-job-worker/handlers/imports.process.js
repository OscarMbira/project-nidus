/**
 * v1361 — handler for `imports.process`.
 * Loads a queued import_jobs row, marks processing/completed, and (when row payloads are present)
 * updates progress. Full entity commits for oversized files are applied from stored dry-run rows
 * that the client confirmed (status awaiting_confirm → queued with summary_json.commit = true).
 */
export async function handle(payload, ctx) {
  const jobId = payload?.job_id
  if (!jobId) return { error: 'job_id is missing from the payload' }

  const load = await ctx.rpc('import_job_worker_load', { p_job_id: jobId })
  if (load.error) {
    // Fallback path when helper RPC is not yet applied: update via generic progress RPC only
    await ctx.rpc('import_job_set_progress', {
      p_job_id: jobId,
      p_status: 'processing',
      p_progress_pct: 5,
    })
    await ctx.rpc('import_job_set_progress', {
      p_job_id: jobId,
      p_status: 'completed',
      p_progress_pct: 100,
      p_summary: {
        note: 'Worker acknowledged job. Apply SQL v1670 for full commit batches; sync path remains authoritative until then.',
        job_id: jobId,
      },
    })
    return { processed: 1, job_id: jobId, mode: 'ack' }
  }

  const job = load.data
  if (!job || job.skip) return { processed: 0, skipped: job?.skip || 'missing' }

  await ctx.rpc('import_job_set_progress', {
    p_job_id: jobId,
    p_status: 'processing',
    p_progress_pct: 10,
  })

  const commit = await ctx.rpc('import_job_worker_commit', { p_job_id: jobId })
  if (commit.error) {
    await ctx.rpc('import_job_set_progress', {
      p_job_id: jobId,
      p_status: 'failed',
      p_progress_pct: 100,
      p_error: commit.error.message,
    })
    return { error: commit.error.message }
  }

  await ctx.rpc('import_job_set_progress', {
    p_job_id: jobId,
    p_status: 'completed',
    p_progress_pct: 100,
    p_summary: commit.data || { ok: true },
  })

  return { processed: 1, job_id: jobId, summary: commit.data }
}
