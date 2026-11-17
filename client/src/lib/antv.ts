import type { InfographicContent } from '@/types.ts';

// AntV Infographic templates (npm @antv/infographic) offered on a Studio infographic. The prefix says what each draws: list- the
// main ideas, sequence- the steps (the main ideas, in order, when there are none), compare- the comparison.
const POINTS = ['list-grid-badge-card', 'list-grid-candy-card-lite', 'list-grid-ribbon-card', 'list-row-horizontal-icon-arrow', 'list-waterfall-badge-card', 'list-sector-plain-text'];
const STEPS = ['sequence-roadmap-vertical-badge-card', 'sequence-snake-steps-compact-card', 'sequence-timeline-rounded-rect-node', 'sequence-zigzag-pucks-3d-indexed-card', 'sequence-ascending-stairs-3d-underline-text', 'sequence-steps-badge-card', 'sequence-color-snake-steps-horizontal-icon-line', 'sequence-funnel-simple'];
const COMPARE = ['compare-binary-horizontal-badge-card-vs', 'compare-hierarchy-left-right-circle-node-pill-badge'];
// Left out, seen drawn: list-pyramid- (draws 3 of 4 items), list-column-vertical-icon-arrow (a wrapped heading runs into its text),
// compare-binary-...-arrow and -fold (name the sides Pros and Cons whatever the data says).

export const antvTemplates = (d: InfographicContent) => [...POINTS, ...STEPS, ...(d.compare ? COMPARE : [])];

// The data AntV draws with a template. `icon` turns an icon's name into its SVG as a data URI: inline, because for an icon it
// has not got AntV asks a server of its own, sending the item's words. A point not found in its source starts with a warning sign.
export function antvData(d: InfographicContent, template: string, icon: (name: string) => string) {
  if (template.startsWith('compare-') && d.compare) {
    const { heading, columns, rows } = d.compare;
    // the binary templates do not show the sides' names: the line under the heading does
    return { title: heading, desc: `◀ ${columns[0]} · ${columns[1]} ▶`, items: columns.map((label, i) => ({ label, children: rows.map((r) => ({ label: r.label, desc: r.cells[i] })) })) };
  }
  if (template.startsWith('sequence-') && d.steps) return { title: d.steps.heading, desc: d.title, items: d.steps.items.map((s) => ({ label: s.label, desc: s.text })) };
  return { title: d.title, desc: d.subtitle, items: d.points.map((p) => ({ icon: icon(p.icon), label: `${p.verified ? '' : '⚠ '}${p.heading}`, desc: p.text })) };
}
