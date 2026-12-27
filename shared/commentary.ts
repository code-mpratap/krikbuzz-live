import type { Ball } from './types.ts';

export type Lang = 'en' | 'hi';
type Told = Pick<Ball, 'batter' | 'bowler' | 'nonStriker' | 'batRuns' | 'extras' | 'extraType' | 'runs' | 'wicket' | 'shot' | 'zone'>;

/** Field positions as Hindi commentary says them. Player names stay as they are written on the scorecard. */
export const ZONES_HI: Record<string, string> = {
  cover: 'कवर', point: 'पॉइंट', 'third man': 'थर्ड मैन', 'mid-off': 'मिड ऑफ', 'mid-on': 'मिड ऑन', midwicket: 'मिडविकेट',
  'square leg': 'स्क्वायर लेग', 'fine leg': 'फाइन लेग', 'long-on': 'लॉन्ग ऑन', 'long-off': 'लॉन्ग ऑफ',
};
const place = (zone: string, lang: Lang) => (lang === 'hi' ? ZONES_HI[zone] ?? zone : zone);

export const fill = (line: string, b: Told, lang: Lang = 'en') =>
  line.replace(/\{(\w+)\}/g, (_, k) => (({
    batter: b.batter, bowler: b.bowler, nonStriker: b.nonStriker, zone: place(b.zone, lang),
    fielder: b.wicket?.fielder ?? (lang === 'hi' ? 'फील्डर' : 'the fielder'), out: b.wicket?.playerOut ?? '', n: String(b.extras), runs: String(b.batRuns),
  }) as Record<string, string>)[k] ?? '');

const PLAIN: Record<Lang, Record<string, string>> = {
  en: {
    bowled: 'Bowled! {bowler} hits the stumps and {batter} has to go.', caught: 'Caught! {fielder} holds on and {bowler} has {batter}.',
    lbw: 'LBW! {bowler} traps {batter} in front.', stumped: 'Stumped! {fielder} is quick and {batter} is out of the crease.',
    'run out': 'Run out! {fielder} finds {out} short of the crease.',
    wide: '{bowler} strays and the umpire signals wide.', wides: '{bowler} strays wide and it costs {n}.',
    noball: '{bowler} oversteps. No-ball.', noballBat: ' {batter} adds {runs} off the bat.', noballs: ' {n} extras in all.',
    bye: 'Past {batter} and the keeper, and they run a bye.', byes: 'Past {batter} and the keeper for {n} byes.',
    legbye: 'Off the pads of {batter} for a leg bye.', legbyes: 'Off the pads of {batter} for {n} leg byes.',
    '0': '{bowler} to {batter}, no run.', '1': '{bowler} to {batter}, a single.', more: '{bowler} to {batter}, {runs} runs.',
    '4': 'Four! {batter} finds the rope off {bowler}.', '6': 'Six! {batter} clears the rope off {bowler}.',
    '1at': '{batter} takes a single towards {zone}.', '2at': '{batter} finds the gap at {zone} and comes back for two.', '3at': '{batter} places it past {zone} and they run three.',
    '4at': 'Four! {batter} beats the field at {zone}.', '6at': 'Six! {batter} clears the rope over {zone}.',
    over: 'Over {zone}.', taken: 'Taken at {zone}.', towards: 'Towards {zone}.',
  },
  // Written so that no verb depends on whether the player is a man or a woman.
  hi: {
    bowled: 'बोल्ड! {bowler} ने {batter} के स्टंप बिखेर दिए।', caught: 'कैच आउट! {fielder} ने {batter} का कैच पकड़ा, विकेट {bowler} के नाम।',
    lbw: 'LBW! {bowler} की गेंद सीधे {batter} के पैड पर, अंपायर की उंगली उठी।', stumped: 'स्टंप आउट! {fielder} ने {batter} की गिल्लियां उड़ा दीं।',
    'run out': 'रन आउट! {fielder} ने {out} को क्रीज़ से बाहर पकड़ा।',
    wide: '{bowler} की गेंद वाइड, अंपायर का इशारा।', wides: '{bowler} की गेंद वाइड, कुल {n} रन मिले।',
    noball: '{bowler} का पैर लाइन से आगे, नो-बॉल।', noballBat: ' {batter} के बल्ले से {runs} रन भी।', noballs: ' कुल {n} अतिरिक्त रन।',
    bye: 'गेंद {batter} और कीपर दोनों को छकाकर निकली, एक बाई।', byes: 'गेंद {batter} और कीपर दोनों को छकाकर निकली, {n} बाई।',
    legbye: 'गेंद {batter} के पैड से लगी, एक लेग बाई।', legbyes: 'गेंद {batter} के पैड से लगी, {n} लेग बाई।',
    '0': '{bowler} की गेंद, {batter} को कोई रन नहीं।', '1': '{bowler} की गेंद पर {batter} ने एक रन लिया।', more: '{bowler} की गेंद पर {batter} ने {runs} रन लिए।',
    '4': 'चौका! {bowler} की गेंद पर {batter} ने गेंद सीमा रेखा के पार भेजी।', '6': 'छक्का! {bowler} की गेंद पर {batter} ने गेंद हवा में सीमा रेखा के पार भेजी।',
    '1at': '{batter} ने {zone} की तरफ खेलकर एक रन लिया।', '2at': '{batter} ने {zone} की तरफ गैप में खेलकर दो रन लिए।', '3at': '{batter} ने {zone} की तरफ खेलकर तीन रन लिए।',
    '4at': 'चौका! {batter} ने गेंद {zone} की तरफ सीमा रेखा के पार भेजी।', '6at': 'छक्का! {batter} ने गेंद {zone} के ऊपर से पार भेजी।',
    over: 'गेंद {zone} के ऊपर से।', taken: 'कैच {zone} पर।', towards: 'गेंद {zone} की तरफ।',
  },
};

/** Did the bat or pads send the ball somewhere, so that saying where makes sense? */
const wentSomewhere = (b: Told) => !!b.zone && b.extraType !== 'wide' && b.extraType !== 'bye' && (
  b.wicket ? b.wicket.kind === 'run out' || (b.wicket.kind === 'caught' && b.shot !== 'edged behind')
  : b.batRuns > 0 || b.extraType === 'legbye' || (!b.extraType && ['', 'hit straight to the fielder'].includes(b.shot)));

/** Commentary must send the ball the same way as the drawing of the ground, so a line that leaves the place out gets it added. */
export function withPlace(text: string, b: Told, lang: Lang): string {
  if (!wentSomewhere(b) || text.toLowerCase().includes(place(b.zone, lang).toLowerCase())) return text;
  const t = PLAIN[lang];
  const end = /[.!?।]$/.test(text) ? '' : lang === 'hi' ? '।' : '.';
  return `${text}${end} ${fill(b.wicket?.kind === 'caught' ? t.taken : b.batRuns === 6 ? t.over : t.towards, b, lang)}`;
}

/** Correct for any ball, without an AI. */
export function plainLine(b: Told, lang: Lang = 'en'): string {
  const t = PLAIN[lang];
  const many = b.extras > 1;
  const line = b.wicket ? t[b.wicket.kind]
    : b.extraType === 'wide' ? (many ? t.wides : t.wide)
    : b.extraType === 'noball' ? t.noball + (b.batRuns ? t.noballBat : '') + (many ? t.noballs : '')
    : b.extraType === 'bye' ? (many ? t.byes : t.bye)
    : b.extraType === 'legbye' ? (many ? t.legbyes : t.legbye)
    : (b.zone && t[`${b.batRuns}at`]) || t[b.batRuns] || t.more;
  const added = b.wicket && b.runs ? (lang === 'hi' ? ` इस गेंद पर ${b.runs} रन भी।` : ` ${b.runs} added on that ball.`) : '';
  return withPlace(fill(line, b, lang) + added, b, lang);
}
