import { supabase } from '../lib/supabase'

export const DEFAULT_WIDGETS = ['projects','approvals','timesheets','attention','work_orders']
export const WIDGETS = {
  projects: { label:'Projects & crews', description:'Active jobs and assignments' },
  approvals: { label:'Crew approvals', description:'Review requests and exceptions' },
  timesheets: { label:'Timesheets', description:'Correct and export crew hours' },
  attention: { label:'Assets needing attention', description:'Assets flagged for review' },
  work_orders: { label:'Open work orders', description:'Outstanding maintenance work' },
}
const aliases = {
  projects: /\b(jobs?|projects?|crews?|assignments?)\b/i,
  approvals: /\b(approvals?|requests?|exceptions?)\b/i,
  timesheets: /\b(timesheets?|hours?|clock|payroll|time)\b/i,
  attention: /\b(assets?|inspections?|attention|equipment|tanks?)\b/i,
  work_orders: /\b(work orders?|maintenance|repairs?)\b/i,
}
export function parseLayoutCommand(text, previous=DEFAULT_WIDGETS) {
  const phrase = text.trim()
  if (!phrase) return null
  const chosen = Object.keys(aliases).filter(id => aliases[id].test(phrase))
  if (/\b(reset|default|restore original)\b/i.test(phrase)) return [...DEFAULT_WIDGETS]
  if (!chosen.length) return null
  if (/\b(hide|remove|exclude)\b/i.test(phrase)) {
    const remaining = previous.filter(id => !chosen.includes(id))
    return remaining.length ? remaining : null
  }
  if (/\b(add|include)\b/i.test(phrase)) return [...new Set([...previous,...chosen])]
  if (/\b(only|just|show|display|simplify|make my dashboard)\b/i.test(phrase)) return chosen
  return chosen
}
export async function loadDashboardPreferences(organizationId) {
  const { data,error } = await supabase.from('ai_dashboard_preferences')
    .select('widgets,version').eq('organization_id',organizationId).maybeSingle()
  if (error) throw error
  return { widgets: data?.widgets || [...DEFAULT_WIDGETS],version: data?.version || 1 }
}