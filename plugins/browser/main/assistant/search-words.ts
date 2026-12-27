/**
 * What a button and a field of a search call themselves (ADR-0189). A button is known by its whole words or not at all:
 * "Show sailings" searches, "Show and vote" is asked about. English and German; in any other language he is asked.
 */
import { plainWords } from '../../shared/plain-text.js';

const THINGS = /(results|prices|fares|sailings|departures|arrivals|connections|ferries|flights|trains|buses|routes|trips|hotels|rooms|offers|deals|dates|days|times|timetable|schedule|availability|products|items|articles|books|stores|shops|places|events|courses|recipes|list|filter|filters|matches)/.source;
const DINGE = /(ergebnisse|treffer|preise|tarife|abfahrten|ankünfte|verbindungen|fähren|flüge|züge|busse|routen|strecken|reisen|hotels|zimmer|angebote|termine|tage|zeiten|fahrplan|verfügbarkeit|produkte|artikel|bücher|filialen|geschäfte|orte|veranstaltungen|kurse|rezepte|liste|filter)/.source;
const SEARCHES: readonly RegExp[] = [
  /^(search|find|show|filter|go)$/,
  /^search (now|again)$/,
  new RegExp(`^(search|find|show|filter|update|refresh|see)( all| the)?( \\d{1,6})? ${THINGS}$`),
  /^apply filters?$/,
  /^(suchen?|finden|anzeigen|filtern|los)$/,
  /^((jetzt|neu|erneut) suchen|suche (starten|aktualisieren))$/,
  new RegExp(`^(alle )?(\\d{1,6} )?${DINGE} (suchen|finden|anzeigen|zeigen|filtern|aktualisieren)$`),
  /^filter anwenden$/,
];
const PAGES = /^(\d{1,4}|(next|previous) page|(show|load|see) more( results)?|more results|nächste seite|vorherige seite|(mehr|weitere)( ergebnisse| treffer)?( anzeigen| laden)?)$/;

const said = (label: string): string => plainWords(label.replace(/[^\p{L}\p{M}\p{N}\p{Cf}]+/gu, ' ')).trim();

export const isSearchButton = (label: string): boolean => SEARCHES.some((one) => one.test(said(label)));
export const isPageButton = (label: string): boolean => PAGES.test(said(label));

/** What asks who he is, or does more than ask: with one of these in a label or a choice he is asked. */
const HIS =
  /\b(first|last|full|user|your|sur)? ?names?\b|e-?mail|\bphone|mobile|address|street|post ?code|\bzip\b|birth|\bage\b|gender|message|comment|vorname|nachname|\bname\b|telefon|handy|adresse|straße|postleitzahl|\bplz\b|geburt|\balter\b|geschlecht|nachricht|kommentar/;
const DOES =
  /\b(book|buy|order|reserv|pay|purchas|donat|subscri|regist|delet|remov|cancel|accept|agree|consent|confirm|transfer)|\binsur|premium|buch(en|ung)|kauf|bestell|zahl(en|ung)|spend|abonn|anmeld|registr|lösch|storn|kündig|akzept|zustimm|einwillig|bestätig|überweis|versicher|kostenpflicht/;
/** A number that stands for something of his. */
const NUMBER_OF_HIS = /code|\bpin\b|\bnumber\b(?! of)|\bno\b|nummer|\bnr\b|card|karte|konto|account|member|mitglied|customer|kunden|\bid\b/;

/** What a link says of itself that does more than lead somewhere, in its words or in its address. */
const ACTS =
  /\b(delet|remov|cancel|unsubscri|confirm|pay|buy|purchas|submit|approv|reject|declin|accept|agree|revok|transfer|deactivat|sign ?(out|off)\b|log ?(out|off)\b)|lösch|loesch|entfern|storn|kündig|kuendig|abbestell|abmeld|auslogg|bestätig|bestaetig|zahl(en|ung)|kauf|widerruf|akzept|zustimm|überweis|ueberweis|deaktiv/;

/** Words that run together in an address, `deleteItem`, are taken apart. */
export const namesAction = (text: string): boolean => ACTS.test(said(text)) || ACTS.test(said(text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')));

export const asksForHim = (label: string): boolean => [HIS, DOES].some((one) => one.test(said(label)));
export const isNumberOfHis = (label: string): boolean => NUMBER_OF_HIS.test(said(label));
