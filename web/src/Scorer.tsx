import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { buildScorecard } from '../../shared/cricket.ts';
import { SHOT_ZONES, SHOTS, situationOf, ZONES } from '../../shared/engine.ts';
import type { Ball, ExtraType, MatchView, WicketKind } from '../../shared/types.ts';
import { api } from './api.ts';
import { errorText, heading, label as labelClass, link, primary, row } from './ui.ts';

const EXTRAS: [ExtraType, string][] = [['wide', 'Wide'], ['noball', 'No-ball'], ['bye', 'Bye'], ['legbye', 'Leg bye']];
const WICKETS: WicketKind[] = ['bowled', 'caught', 'lbw', 'stumped', 'run out'];
const fields = 'grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-[.6rem]';
const blank = { batRuns: 0, extraType: '' as ExtraType | '', extras: 1, kind: '' as WicketKind | '', playerOut: '', fielder: '', nextBatter: '', shot: '', zone: '' };

/** Lets an admin enter a real match ball by ball, and fix the last ball after a review. */
export function Scorer({ m, balls }: { m: MatchView; balls: Ball[] }) {
  const last = balls.at(-1);
  const [fixing, setFixing] = useState(false);
  const [f, setF] = useState(blank);
  const [who, setWho] = useState({ batter: '', nonStriker: '', bowler: '' });
  const [eventId, setEventId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const innings = fixing ? last!.innings : m.status === 'innings_break' ? 2 : m.innings;
  const battingName = fixing ? last!.battingTeam : m.status === 'innings_break' ? m.bowlingTeam : m.battingTeam;
  const batting = m.teams.find((t) => t.name === battingName)!;
  const bowling = m.teams.find((t) => t.name !== battingName)!;
  const out = useMemo(() => {
    const card = buildScorecard(fixing ? balls.slice(0, -1) : balls).find((c) => c.innings === innings);
    return new Set(card?.batting.filter((b) => b.out).map((b) => b.name));
  }, [balls, fixing, innings]);
  const overEnded = !fixing && !!last?.legal && last.ballInOver === 6;

  // After each ball, start again from who the score says is at the crease.
  useEffect(() => {
    setFixing(false);
    setF(blank);
    setEventId(crypto.randomUUID());
    const fresh = m.status === 'innings_break' || m.lastSeq === 0;
    setWho(fresh ? { batter: batting.players[0], nonStriker: batting.players[1], bowler: '' }
      : { batter: m.striker, nonStriker: m.nonStriker, bowler: last?.legal && last.ballInOver === 6 ? '' : m.bowler ?? '' });
  }, [m.lastSeq, m.revision, m.status]);

  // While this panel is open, fans know the scorer is still there between balls.
  useEffect(() => {
    const beat = () => { api(`/matches/${m.id}/feed`, { body: { type: 'heartbeat' } }).catch(() => {}); };
    beat();
    const t = setInterval(beat, 20_000);
    return () => clearInterval(t);
  }, [m.id]);

  const fix = () => {
    if (!last) return;
    setFixing(true);
    setError('');
    setWho({ batter: last.batter, nonStriker: last.nonStriker, bowler: last.bowler });
    setF({ ...blank, batRuns: last.batRuns, extraType: last.extraType ?? '', extras: last.extras || 1, kind: last.wicket?.kind ?? '',
      playerOut: last.wicket?.playerOut ?? '', fielder: last.wicket?.fielder ?? '', shot: last.shot, zone: last.zone });
  };
  const cancel = () => { setFixing(false); setF(blank); setError(''); setWho({ batter: m.striker, nonStriker: m.nonStriker, bowler: overEnded ? '' : m.bowler ?? '' }); };

  const wicket = f.kind ? { kind: f.kind, playerOut: f.kind === 'run out' ? f.playerOut || who.batter : who.batter, fielder: ['bowled', 'lbw'].includes(f.kind) ? null : f.fielder } : null;
  const onlyExtras = f.extraType !== '' && f.extraType !== 'noball';
  const batRuns = onlyExtras || (f.kind && f.kind !== 'run out') ? 0 : f.batRuns;
  const shots = SHOTS[situationOf({ batRuns, extraType: f.extraType || null, wicket })] ?? [];
  // A cover drive goes to cover: the drawing and the words then always point the same way.
  const shot = shots.includes(f.shot) ? f.shot : '';
  const zones = SHOT_ZONES[shot] ?? ZONES;
  const zone = zones.length === 1 ? zones[0] : zones.includes(f.zone) ? f.zone : '';
  const waiting = batting.players.filter((p) => !out.has(p) && p !== who.batter && p !== who.nonStriker);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/matches/${m.id}/feed`, { body: {
        type: fixing ? 'correction' : 'ball', id: eventId, ...(fixing ? { seq: last!.seq } : {}), ...who, batRuns,
        extraType: f.extraType || null, extras: f.extraType ? f.extras : 0, wicket, nextBatter: wicket && f.nextBatter ? f.nextBatter : null,
        shot: shot || null, zone: zone || null,
      } });
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const pick = (label: string, value: string, set: (v: string) => void, options: string[], empty?: string) => (
    <label className={labelClass}>{label}<select value={value} onChange={(e) => set(e.target.value)} required={empty === 'Choose'}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((o) => <option key={o}>{o}</option>)}
    </select></label>
  );

  if (m.status === 'completed' && !fixing) return <button className={link} onClick={fix}>Correct the last ball</button>;
  return (
    <form className="mt-3 grid gap-3 rounded-[20px] bg-paper p-4 text-left" onSubmit={submit} aria-label="Score this match">
      <h2 className={heading}>{fixing ? `Correct ball ${last!.over - 1}.${last!.ballInOver}` : 'Enter the next ball'}</h2>
      <div className={fields}>
        {pick('On strike', who.batter, (batter) => setWho((w) => ({ ...w, batter, nonStriker: batter === w.nonStriker ? w.batter : w.nonStriker })), batting.players.filter((p) => !out.has(p)))}
        {pick('Other end', who.nonStriker, (nonStriker) => setWho((w) => ({ ...w, nonStriker, batter: nonStriker === w.batter ? w.nonStriker : w.batter })), batting.players.filter((p) => !out.has(p)))}
        {pick('Bowler', who.bowler, (bowler) => setWho((w) => ({ ...w, bowler })), bowling.players.filter((p) => !overEnded || p !== last!.bowler), 'Choose')}
      </div>
      <div className="grid grid-cols-7 gap-[.35rem]" role="group" aria-label="Runs off the bat">
        {[0, 1, 2, 3, 4, 5, 6].map((n) => <button type="button" key={n} className="min-h-[56px] rounded-[14px] bg-tint font-display text-[1.6rem]/none font-extrabold inset-ring-night hover:not-disabled:inset-ring-3 disabled:opacity-45 aria-pressed:bg-night aria-pressed:text-white" aria-pressed={batRuns === n} disabled={onlyExtras || (!!f.kind && f.kind !== 'run out')} onClick={() => setF((x) => ({ ...x, batRuns: n }))}>{n}</button>)}
      </div>
      <div className={fields}>
        <label className={labelClass}>Extras<select value={f.extraType} onChange={(e) => setF((x) => ({ ...x, extraType: e.target.value as ExtraType | '' }))}><option value="">None</option>{EXTRAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {f.extraType && <label className={labelClass}>Extra runs<input type="number" min={1} max={7} value={f.extras} onChange={(e) => setF((x) => ({ ...x, extras: Number(e.target.value) }))} required /></label>}
        {pick('Wicket', f.kind, (kind) => setF((x) => ({ ...x, kind: kind as WicketKind | '' })), WICKETS, 'None')}
        {f.kind === 'run out' && pick('Who is out', f.playerOut || who.batter, (playerOut) => setF((x) => ({ ...x, playerOut })), [who.batter, who.nonStriker])}
        {['caught', 'stumped', 'run out'].includes(f.kind) && pick('Fielder', f.fielder, (fielder) => setF((x) => ({ ...x, fielder })), bowling.players, 'Choose')}
        {f.kind && waiting.length > 0 && pick('New batter', f.nextBatter, (nextBatter) => setF((x) => ({ ...x, nextBatter })), waiting, 'Next in the order')}
        {pick('How (optional)', shot, (shot) => setF((x) => ({ ...x, shot })), shots, 'Not given')}
        {pick('Where (optional)', zone, (zone) => setF((x) => ({ ...x, zone })), zones, zones.length === 1 ? undefined : 'Not given')}
      </div>
      {error && <p className={errorText} role="alert">{error}</p>}
      <div className={row}>
        <button className={primary} disabled={busy}>{busy ? 'Saving' : fixing ? 'Save correction' : 'Save ball'}</button>
        {fixing ? <button type="button" className={link} onClick={cancel}>Cancel</button> : last && <button type="button" className={link} onClick={fix}>Correct the last ball</button>}
      </div>
    </form>
  );
}
