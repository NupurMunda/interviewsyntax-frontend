// Tiny SVG helper for the lesson diagrams and animations. Attributes only (never a style attribute, never innerHTML), so it
// works under the site's strict CSP. Nothing runs at import time, so the scene models can be unit-tested in Node.
const NS = 'http://www.w3.org/2000/svg';

export function s(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) if (value != null) node.setAttribute(name, String(value));
  if (text != null) node.textContent = text;
  return node;
}

export function svgRoot(width, height, label) {
  const root = s('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label, class: 'viz' });
  root.append(s('defs', {}, null));
  root.firstChild.append(s('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }));
  root.firstChild.firstChild.append(s('path', { d: 'M0 0 L10 5 L0 10 z', class: 'viz-arrowhead' }));
  return root;
}

// Boxes and arrows from plain data: { nodes: [{ id, label, sub?, x, y, w?, h?, kind? }], edges: [{ from, to, label?, dashed? }] }.
export function drawDiagram(svg, diagram) {
  const box = (n) => ({ w: n.w ?? 120, h: n.h ?? 44 });
  const byId = new Map(diagram.nodes.map((n) => [n.id, { ...n, ...box(n) }]));
  const anchor = (a, b) => {
    // Leave from the side of `a` that faces `b`.
    const dx = (b.x + b.w / 2) - (a.x + a.w / 2);
    const dy = (b.y + b.h / 2) - (a.y + a.h / 2);
    if (Math.abs(dx) * a.h >= Math.abs(dy) * a.w) return { x: a.x + (dx > 0 ? a.w : 0), y: a.y + a.h / 2 };
    return { x: a.x + a.w / 2, y: a.y + (dy > 0 ? a.h : 0) };
  };
  for (const e of diagram.edges ?? []) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    const p = anchor(a, b);
    const q = anchor(b, a);
    svg.append(s('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: e.dashed ? 'viz-edge dashed' : 'viz-edge', 'marker-end': 'url(#arrow)' }));
    if (e.label) svg.append(s('text', { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 - 5, class: 'viz-edge-label', 'text-anchor': 'middle' }, e.label));
  }
  for (const n of byId.values()) {
    svg.append(s('rect', { x: n.x, y: n.y, width: n.w, height: n.h, rx: 8, class: `viz-node ${n.kind ?? ''}`.trim() }));
    const lines = n.sub ? [[n.label, 'viz-label'], [n.sub, 'viz-sub']] : [[n.label, 'viz-label']];
    lines.forEach(([text, cls], i) => svg.append(s('text', { x: n.x + n.w / 2, y: n.y + n.h / 2 + (lines.length === 1 ? 5 : i ? 15 : -3), class: cls, 'text-anchor': 'middle' }, text)));
  }
}
