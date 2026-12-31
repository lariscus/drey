/** The guide `map` (ADR-0229): how the model writes places that Drey draws as a map. Prompt text. */
import { MAP_FENCE } from '../../shared/place-map';
import type { PluginGuide } from '../../shared/plugin-api';

const TEXT = `# A map of places

Drey draws a \`${MAP_FENCE}\` code block as a numbered list of places with a map, in a note and in your answer. One line per place:

\`\`\`${MAP_FENCE}
Senso-ji | 35.7148, 139.7967 | Day 1
Ueno Park | 35.7156, 139.7745 | Day 1
Meiji Jingu | 35.6764, 139.6993 | Day 2
\`\`\`

name | latitude, longitude | group

- Latitude and longitude are decimal degrees with a point; south and west are negative. Four decimals are enough.
- The group is optional. Places of one group share a colour, so a day or a kind of place makes a good group.
- The owner sees on the map what lies close together, and opens a place in Google Maps with a click. He loads the map himself; the block holds no routes.

## Where the positions come from

- Look every position up; one from memory can be streets away. With \`web_fetch\`: \`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=Senso-ji%2C+Tokyo\`. The answer has \`lat\` and \`lon\`, and \`display_name\` says whether it is the place you mean: put the town into the question.
- That service allows one request a second: fetch one place, wait for its answer, then the next. When it refuses, take the position from a page about the place, such as its Wikipedia article.
- Without web tools, or when a position is not found, write the places as an ordinary list and tell the owner which positions are missing, and that the web can be switched on for the chat.`;

export function mapGuide(): PluginGuide {
  return { id: 'map', when: 'showing places on a map: the `map` block and where positions come from', text: () => TEXT };
}
