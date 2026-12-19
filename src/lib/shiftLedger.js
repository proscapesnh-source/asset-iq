export function ledger(records, edits) {
  const latest = new Map()
  for (const edit of edits) {
    const prior = latest.get(edit.entry_id)
    if (!prior || Date.parse(edit.corrected_at) > Date.parse(prior.corrected_at))
      latest.set(edit.entry_id, edit)
  }
  return records.map(raw => {
    const c = latest.get(raw.id)
    return { ...raw, raw, ...(c && {
      clock_in_at: c.corrected_clock_in_at, clock_out_at: c.corrected_clock_out_at,
      site_id: c.corrected_site_id, work_type: c.corrected_work_type,
      correction_reason: c.reason, corrected_at: c.corrected_at
    }) }
  })
}

export function span(row, start = -Infinity, end = Infinity) {
  if (!row.clock_out_at) return null
  const a = Date.parse(row.clock_in_at), b = Date.parse(row.clock_out_at)
  if (!(b > a)) throw new Error('Check shift times before exporting.')
  return Math.max(0, Math.min(b, +end) - Math.max(a, +start)) / 3600000
}

export function weekly(rows, start, end) {
  const groups = new Map()
  for (const row of rows) {
    for (const [field, r] of [['recorded', row.raw], ['review', row]]) {
      const hours = span(r, start, end)
      if (hours === 0 || Date.parse(r.clock_in_at) >= +end) continue
      const key = JSON.stringify([r.technician_email, r.site_id, r.work_type])
      const group = groups.get(key) || {email:r.technician_email,site:r.site_id,type:r.work_type,
        recorded:0, review:0, open:0, rawOpen:0, changes:new Set()}
      if (hours == null) group[field === 'review' ? 'open' : 'rawOpen']++
      else group[field] += hours
      if (row.corrected_at) group.changes.add(row.id)
      groups.set(key, group)
    }
  }
  return [...groups.values()]
}

export function enqueue(store, key, event) {
  const pending = JSON.parse(store.getItem(key) || '[]')
  if (pending.at(-1)?.action === event.action) throw new Error('Punch already pending.')
  store.setItem(key, JSON.stringify([...pending,event]))
}

export async function flush(store, key, send) {
  for (const event of JSON.parse(store.getItem(key) || '[]')) {
    await send(event)
    const remaining = JSON.parse(store.getItem(key) || '[]').filter(e => e.id !== event.id)
    store.setItem(key, JSON.stringify(remaining))
  }
}

export function reminderStage(minutes,settings,deferred=false){
 if(minutes>=settings.limit_min)return 3
 if(deferred)return 0
 if(minutes>=settings.second_min)return 2
 return minutes>=settings.first_min?1:0
}
