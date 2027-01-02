/*
 * Linkumori — scripts/lib/diagrams.js
 * Copyright (c) 2026–2027 Subham Mahesh
 * License-Identifier: Logical-Short-License
 *
 * Licensed under the Logical Short License (the "License");
 * you may not use this file except in compliance with the License.
 * The License is in the file LICENSE at the root of this project.
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
 * implied. See the License for the specific language governing
 * permissions and limitations under the License.
 *
 * Draws the Mermaid flowcharts in the documentation as inline SVG, so the
 * website shows them without loading Mermaid. It reads the part of the
 * flowchart syntax the documents use:
 *
 *   flowchart LR | TD | TB
 *   subgraph Name … end
 *   ID[box]  ID{question}  ID[(store)]  ID(rounded)
 *   A --> B   A <--> B   A -->|label| B   A -- label --> B   A -. label .-> B   A -.-> B
 *
 * Colours come from the page's stylesheet (the dg-* classes), so a diagram
 * follows the light and dark themes. drawFlowchart() throws on anything
 * else, and the website then shows the diagram's source instead.
 */

const NODE = /^([A-Za-z][\w-]*)(?:\[\((.+?)\)\]|\[(.+?)\]|\{(.+?)\}|\((.+?)\))?/;
const EDGE = /^\s*(<-->|-->|-\.->|--\s+(.+?)\s+-->|-\.\s+(.+?)\s+\.->)\s*(?:\|([^|]+)\|)?\s*/;

const escape = text =>
  String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Reads the flowchart source into nodes, edges and subgraphs. */
export function parseFlowchart(source) {
  const lines = source
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('%%'));
  const head = /^flowchart\s+(LR|TD|TB)$/.exec(lines.shift() || '');
  if (!head) throw new Error('only "flowchart LR" and "flowchart TD" diagrams can be drawn');
  const nodes = new Map();
  const edges = [];
  const groups = [];
  let group = null;
  const node = text => {
    const m = NODE.exec(text);
    if (!m) throw new Error(`cannot read "${text}"`);
    const [whole, id, store, box, question, rounded] = m;
    const known = nodes.get(id);
    const label = store ?? box ?? question ?? rounded;
    const shape = store ? 'store' : question ? 'question' : rounded ? 'rounded' : 'box';
    if (!known) nodes.set(id, { id, label: label ?? id, shape, order: nodes.size, group: group?.name ?? null });
    else if (label !== undefined) Object.assign(known, { label, shape });
    if (group && !group.members.includes(id)) group.members.push(id);
    return { id, rest: text.slice(whole.length) };
  };
  for (const line of lines) {
    if (line.startsWith('subgraph ')) {
      if (group) throw new Error('nested subgraphs are not supported');
      group = { name: line.slice(9).trim(), members: [] };
      groups.push(group);
      continue;
    }
    if (line === 'end') {
      group = null;
      continue;
    }
    if (/^(classDef|class|style|linkStyle|click|direction)\b/.test(line))
      throw new Error(`"${line.split(' ')[0]}" is not supported`);
    let { id: from, rest } = node(line);
    if (!rest.trim()) continue;
    while (rest.trim()) {
      const e = EDGE.exec(rest);
      if (!e) throw new Error(`cannot read the link in "${line}"`);
      const [whole, op, dashLabel, dotLabel, pipeLabel] = e;
      const next = node(rest.slice(whole.length));
      edges.push({
        from,
        to: next.id,
        label: pipeLabel ?? dashLabel ?? dotLabel ?? '',
        dotted: op.startsWith('-.'),
        both: op === '<-->'
      });
      from = next.id;
      rest = next.rest;
    }
  }
  return { direction: head[1] === 'LR' ? 'LR' : 'TD', nodes, edges, groups };
}

/** Splits a label into lines of about `width` characters. */
function wrap(label, width) {
  const words = String(label).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && (line + ' ' + word).length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

// Text is measured roughly: the site's serif averages about 0.5em a character.
const CHAR = 7.6;
const LINE = 19;

/** Places the nodes in layers, then draws the diagram. */
export function drawFlowchart(source, { id = 'dg', title = 'Diagram' } = {}) {
  const chart = parseFlowchart(source);
  const { nodes, edges, groups, direction } = chart;
  const across = direction === 'LR';
  const list = [...nodes.values()];

  // Layers: the longest path from a node with no incoming links. Links that
  // would close a loop are left out of the layering.
  const outgoing = new Map(list.map(n => [n.id, []]));
  const back = new Set();
  const state = new Map();
  for (const edge of edges) outgoing.get(edge.from).push(edge);
  const visit = n => {
    state.set(n, 1);
    for (const edge of outgoing.get(n)) {
      if (state.get(edge.to) === 1) back.add(edge);
      else if (!state.has(edge.to)) visit(edge.to);
    }
    state.set(n, 2);
  };
  for (const n of list) if (!state.has(n.id)) visit(n.id);
  const layer = new Map(list.map(n => [n.id, 0]));
  for (let pass = 0; pass < list.length; pass++) {
    let moved = false;
    for (const edge of edges) {
      if (back.has(edge)) continue;
      if (layer.get(edge.to) < layer.get(edge.from) + 1) {
        layer.set(edge.to, layer.get(edge.from) + 1);
        moved = true;
      }
    }
    if (!moved) break;
  }

  // Sizes. Labels wrap at 22 characters.
  for (const n of list) {
    n.lines = wrap(n.label, n.shape === 'question' ? 18 : 22);
    const text = Math.max(...n.lines.map(l => l.length)) * CHAR;
    n.w = Math.max(n.shape === 'question' ? 150 : 120, Math.round(text + (n.shape === 'question' ? 64 : 32)));
    n.h = n.lines.length * LINE + (n.shape === 'question' ? 34 : n.shape === 'store' ? 30 : 20);
  }

  // A link that skips layers gets a waypoint in each layer it passes, so it
  // runs through a slot of its own instead of across the boxes in between.
  const all = [...list];
  const segments = [];
  edges.forEach((edge, e) => {
    edge.points = [edge.from];
    if (!back.has(edge)) {
      const a = nodes.get(edge.from),
        b = nodes.get(edge.to);
      const shared = a.group && a.group === b.group ? a.group : null;
      for (let l = layer.get(edge.from) + 1; l < layer.get(edge.to); l++) {
        const id = `~${e}-${l}`;
        const way = { id, dummy: true, w: across ? 8 : 14, h: across ? 4 : 8, group: shared, order: a.order + 0.5 };
        nodes.set(id, way);
        layer.set(id, l);
        all.push(way);
        edge.points.push(id);
      }
    }
    edge.points.push(edge.to);
    for (let i = 1; i < edge.points.length; i++) segments.push([edge.points[i - 1], edge.points[i]]);
  });

  // Order inside each layer: subgraph members first (so their frame holds only
  // them), then by where the node's neighbours in the layer before sit.
  const layers = [];
  for (const n of all) (layers[layer.get(n.id)] ||= []).push(n);
  const slot = new Map();
  layers.forEach((inLayer, index) => {
    const weight = n => {
      const p = segments
        .filter(([from, to]) => to === n.id && layer.get(from) < index)
        .map(([from]) => slot.get(from))
        .filter(v => v !== undefined);
      return p.length ? p.reduce((x, y) => x + y, 0) / p.length : n.order;
    };
    const weights = new Map(inLayer.map(n => [n.id, weight(n)]));
    inLayer.sort(
      (a, b) =>
        (a.group ? 0 : 1) - (b.group ? 0 : 1) ||
        weights.get(a.id) - weights.get(b.id) ||
        (a.dummy ? 1 : 0) - (b.dummy ? 1 : 0) ||
        a.order - b.order
    );
    inLayer.forEach((n, i) => slot.set(n.id, i));
  });
  // Members of a subgraph take the first rows of every layer; other nodes start
  // below the fullest layer's members, so the frame never covers them.
  const memberRows = Math.max(0, ...layers.map(l => l.filter(n => n.group).length));
  for (const inLayer of layers) {
    let row = 0,
      outside = memberRows;
    for (const n of inLayer) n.row = n.group ? row++ : outside++;
  }

  // Positions.
  const pad = 24;
  const gapLayer = across ? 90 : 46;
  const gapRow = across ? 22 : 34;
  const layerSize = layers.map(l => Math.max(...l.map(n => (across ? n.w : n.h))));
  const rowCount = Math.max(...all.map(n => n.row)) + 1;
  const rowSize = Array.from({ length: rowCount }, (_, r) =>
    Math.max(0, ...all.filter(n => n.row === r).map(n => (across ? n.h : n.w)))
  );
  const start = (sizes, gap, i) => sizes.slice(0, i).reduce((x, y) => x + y + gap, 0);
  const frame = groups.length ? 30 : 0;
  for (const n of all) {
    const l = layer.get(n.id);
    const along = pad + start(layerSize, gapLayer, l) + layerSize[l] / 2;
    const cross = pad + frame + start(rowSize, gapRow, n.row) + rowSize[n.row] / 2;
    if (across) [n.x, n.y] = [along, cross];
    else [n.x, n.y] = [cross, along];
  }
  const box = n => ({ left: n.x - n.w / 2, right: n.x + n.w / 2, top: n.y - n.h / 2, bottom: n.y + n.h / 2 });
  const width = Math.max(...all.map(n => box(n).right)) + pad;
  const height = Math.max(...all.map(n => box(n).bottom)) + pad;

  // Links: smooth curves from waypoint to waypoint.
  const paths = [];
  const labels = [];
  for (const edge of edges) {
    const points = edge.points.map(p => nodes.get(p));
    const a = points[0],
      b = points[points.length - 1];
    const forward = across ? b.x >= a.x : b.y >= a.y;
    const port = (n, leaving) => {
      if (n.dummy) return [n.x, n.y];
      const r = box(n);
      if (across) return [leaving === forward ? r.right : r.left, n.y];
      return [n.x, leaving === forward ? r.bottom : r.top];
    };
    const coords = points.map((n, i) =>
      i === 0 ? port(n, true) : i === points.length - 1 ? port(n, false) : [n.x, n.y]
    );
    let d = `M${coords[0][0]},${coords[0][1]}`;
    for (let i = 1; i < coords.length; i++) {
      const [x1, y1] = coords[i - 1],
        [x2, y2] = coords[i];
      if (across) {
        const mid = (x1 + x2) / 2;
        d += ` C${mid},${y1} ${mid},${y2} ${x2},${y2}`;
      } else {
        const mid = (y1 + y2) / 2;
        d += ` C${x1},${mid} ${x2},${mid} ${x2},${y2}`;
      }
    }
    paths.push(
      `<path class="dg-link${edge.dotted ? ' dg-dotted' : ''}" d="${d}" marker-end="url(#${id}-arrow)"${
        edge.both ? ` marker-start="url(#${id}-arrow-back)"` : ''
      }/>`
    );
    if (edge.label) {
      // On the first stretch of the link, where it is easiest to tell which link it names.
      const [x1, y1] = coords[0],
        [x2, y2] = coords[1];
      const [lx, ly] = [(x1 + x2) / 2, (y1 + y2) / 2];
      const w = edge.label.length * 6.6 + 12;
      labels.push(
        `<g class="dg-label"><rect x="${lx - w / 2}" y="${ly - 10}" width="${w}" height="20" rx="4"/><text x="${lx}" y="${ly + 4}">${escape(edge.label)}</text></g>`
      );
    }
  }

  const frames = groups.map(g => {
    const members = g.members.map(m => box(nodes.get(m)));
    const left = Math.min(...members.map(r => r.left)) - 14;
    const top = Math.min(...members.map(r => r.top)) - 30;
    const right = Math.max(...members.map(r => r.right)) + 14;
    const bottom = Math.max(...members.map(r => r.bottom)) + 14;
    return `<g class="dg-group"><rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" rx="10"/><text x="${left + 12}" y="${top + 20}">${escape(g.name)}</text></g>`;
  });

  const shapes = list.map(n => {
    const r = box(n);
    let outline;
    if (n.shape === 'question')
      outline = `<polygon points="${n.x},${r.top} ${r.right},${n.y} ${n.x},${r.bottom} ${r.left},${n.y}"/>`;
    else if (n.shape === 'store')
      outline = `<path d="M${r.left},${r.top + 8} A${n.w / 2},8 0 0 1 ${r.right},${r.top + 8} L${r.right},${r.bottom - 8} A${n.w / 2},8 0 0 1 ${r.left},${r.bottom - 8} Z M${r.left},${r.top + 8} A${n.w / 2},8 0 0 0 ${r.right},${r.top + 8}"/>`;
    else
      outline = `<rect x="${r.left}" y="${r.top}" width="${n.w}" height="${n.h}" rx="${n.shape === 'rounded' ? n.h / 2 : 8}"/>`;
    const first = n.y - ((n.lines.length - 1) * LINE) / 2 + 5 + (n.shape === 'store' ? 4 : 0);
    const text = n.lines.map((l, i) => `<tspan x="${n.x}" y="${first + i * LINE}">${escape(l)}</tspan>`).join('');
    return `<g class="dg-node dg-${n.shape}">${outline}<text>${text}</text></g>`;
  });

  const described = edges
    .map(e => {
      const from = nodes.get(e.from).label,
        to = nodes.get(e.to).label;
      return `${from} ${e.both ? '↔' : '→'} ${to}${e.label ? ` (${e.label})` : ''}`;
    })
    .join('; ');
  const w = Math.ceil(width),
    h = Math.ceil(height);
  return `<svg class="diagram" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-labelledby="${id}-title ${id}-desc" xmlns="http://www.w3.org/2000/svg">
<title id="${id}-title">${escape(title)}</title>
<desc id="${id}-desc">${escape(described)}.</desc>
<defs><marker id="${id}-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="dg-head" d="M0,0 L10,5 L0,10 z"/></marker><marker id="${id}-arrow-back" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path class="dg-head" d="M10,0 L0,5 L10,10 z"/></marker></defs>
${frames.join('\n')}
${paths.join('\n')}
${shapes.join('\n')}
${labels.join('\n')}
</svg>`;
}
