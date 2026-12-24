/** A small draw.io picture, written as the editor would: the drawing inside the SVG, and the SVG that shows it. */

interface Box {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly fill: string;
}

const WIDTH = 150;
const HEIGHT = 56;

const BOXES: readonly Box[] = [
  { id: 'a', label: 'Order comes in', x: 10, y: 20, fill: '#dae8fc' },
  { id: 'b', label: 'Bakery packs it', x: 220, y: 20, fill: '#dae8fc' },
  { id: 'c', label: 'Rider collects', x: 430, y: 20, fill: '#fff2cc' },
  { id: 'd', label: 'At the door', x: 640, y: 20, fill: '#d5e8d4' },
];

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const arrows = BOXES.slice(1).map((to, index) => ({ from: BOXES[index], to }));

export const DIAGRAM_XML =
  '<mxfile><diagram name="Delivery"><mxGraphModel dx="800" dy="200" grid="1" gridSize="10"><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
  BOXES.map(
    (box) =>
      `<mxCell id="${box.id}" value="${box.label}" style="rounded=1;whiteSpace=wrap;html=1;fillColor=${box.fill};strokeColor=#666666;fontColor=#1a1a1a;" vertex="1" parent="1">` +
      `<mxGeometry x="${box.x}" y="${box.y}" width="${WIDTH}" height="${HEIGHT}" as="geometry"/></mxCell>`,
  ).join('') +
  arrows
    .map(
      ({ from, to }) =>
        `<mxCell id="${from.id}${to.id}" style="endArrow=classic;html=1;" edge="1" parent="1" source="${from.id}" target="${to.id}"><mxGeometry relative="1" as="geometry"/></mxCell>`,
    )
    .join('') +
  '</root></mxGraphModel></diagram></mxfile>';

export const DIAGRAM_SVG =
  `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="801px" height="97px" viewBox="-0.5 -0.5 801 97" content="${escape(DIAGRAM_XML)}">` +
  '<rect x="0" y="0" width="800" height="96" rx="6" fill="#ffffff"/>' +
  arrows
    .map(({ from, to }) => {
      const y = from.y + HEIGHT / 2;
      return `<path d="M ${from.x + WIDTH} ${y} L ${to.x - 8} ${y}" stroke="#333333" stroke-width="1.5"/><path d="M ${to.x} ${y} l -10 -5 v 10 z" fill="#333333"/>`;
    })
    .join('') +
  BOXES.map(
    (box) =>
      `<rect x="${box.x}" y="${box.y}" width="${WIDTH}" height="${HEIGHT}" rx="8" fill="${box.fill}" stroke="#666666"/>` +
      `<text x="${box.x + WIDTH / 2}" y="${box.y + HEIGHT / 2 + 5}" text-anchor="middle" font-family="Segoe UI, Helvetica, sans-serif" font-size="15" fill="#1a1a1a">${box.label}</text>`,
  ).join('') +
  '</svg>\n';
