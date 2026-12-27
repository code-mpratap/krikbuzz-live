import { useState, type FormEvent } from 'react';
import { SQUADS } from '../../shared/teams.ts';
import type { MatchView, Team } from '../../shared/types.ts';
import { api } from './api.ts';
import { dialog, dialogTitle, errorText, label, link, primary, row } from './ui.ts';

interface Side { pick: string; xi: string[]; name: string; short: string; typed: string }
const columns = 'grid grid-cols-[repeat(auto-fit,minmax(250px,1fr))] gap-4';
const tick = 'flex min-h-[40px] items-center gap-[.6rem]';
const CUSTOM = 'new';
const sideFor = (short: string): Side => ({ pick: short, xi: SQUADS.find((s) => s.short === short)?.players ?? [], name: '', short: '', typed: '' });
const listed = (s: Side) => s.typed.split('\n').map((x) => x.trim()).filter(Boolean);
const toTeam = (s: Side): Team => {
  const squad = SQUADS.find((x) => x.short === s.pick);
  return squad ? { name: squad.name, short: squad.short, players: squad.squad.filter((p) => s.xi.includes(p)) } : { name: s.name, short: s.short, players: listed(s) };
};

export function NewMatch({ onCreated, onClose }: { onCreated: (m: MatchView) => void; onClose: () => void }) {
  const [sides, setSides] = useState<[Side, Side]>([sideFor('MUM'), sideFor('BLR')]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const teams = sides.map(toTeam);
  const ready = teams.every((t) => t.players.length === 11);
  const change = (i: number, next: Partial<Side>) => setSides((s) => s.map((x, k) => (k === i ? { ...x, ...next } : x)) as [Side, Side]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const r = await api<{ match: MatchView }>('/matches', { body: { teams, venue: f.get('venue'), oversLimit: Number(f.get('overs')), start: f.get('start') === 'on', feed: f.get('source') === 'feed' } });
      onCreated(r.match);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <dialog className={`${dialog} w-[min(760px,calc(100vw-1.5rem))]`} ref={(d) => { if (d && !d.open) d.showModal(); }} onClose={onClose} aria-labelledby="new-title">
      <form className="grid gap-3" onSubmit={submit}>
        <h2 id="new-title" className={dialogTitle}>New match</h2>
        <div className={columns}>
          {sides.map((s, i) => {
            const squad = SQUADS.find((x) => x.short === s.pick);
            const count = teams[i].players.length;
            return (
              <fieldset key={i} className="grid min-w-0 content-start gap-[.6rem] rounded-[16px] border-2 border-line p-3">
                <legend className="px-[.4rem] font-display text-[1.1rem]/none font-bold">{i ? 'Bats second' : 'Bats first'}</legend>
                <label className={label}>Team
                  <select value={s.pick} onChange={(e) => change(i, sideFor(e.target.value))}>
                    {SQUADS.map((x) => <option key={x.short} value={x.short} disabled={sides[1 - i].pick === x.short}>{x.name}</option>)}
                    <option value={CUSTOM}>Create a new team</option>
                  </select>
                </label>
                {squad ? (
                  <div className="grid max-h-[250px] gap-1 overflow-y-auto" role="group" aria-label={`${squad.name} playing eleven`}>
                    {squad.squad.map((p) => {
                      const on = s.xi.includes(p);
                      return <label key={p} className={`${tick} rounded-[10px] px-[.6rem] ${on ? 'bg-tint font-semibold' : ''}`}><input type="checkbox" checked={on} disabled={!on && count === 11} onChange={() => change(i, { xi: on ? s.xi.filter((x) => x !== p) : [...s.xi, p] })} />{p}</label>;
                    })}
                  </div>
                ) : (
                  <>
                    <label className={label}>Team name<input value={s.name} onChange={(e) => change(i, { name: e.target.value })} maxLength={40} required /></label>
                    <label className={label}>Short name<input value={s.short} onChange={(e) => change(i, { short: e.target.value.toUpperCase() })} minLength={2} maxLength={4} placeholder="PUN" required /></label>
                    <label className={label}>Players, one per line<textarea rows={11} value={s.typed} onChange={(e) => change(i, { typed: e.target.value })} required /></label>
                  </>
                )}
                <p className={count === 11 ? 'text-muted' : errorText} role="status">{count} of 11 picked</p>
              </fieldset>
            );
          })}
        </div>
        <p className="text-muted">Players bat in the order shown. The first keeps wicket and the last six bowl.</p>
        <div className={columns}>
          <label className={label}>Venue<input name="venue" maxLength={80} defaultValue="Marine Drive Oval" required /></label>
          <label className={label}>Overs a side<select name="overs" defaultValue="20"><option>5</option><option>10</option><option>20</option></select></label>
          <label className={label}>Balls come from<select name="source"><option value="simulator">The simulator</option><option value="feed">A real match, entered live</option></select></label>
        </div>
        <label className={`${tick} font-semibold`}><input type="checkbox" name="start" defaultChecked />Start the match now</label>
        {error && <p className={errorText} role="alert">{error}</p>}
        <div className={row}><button className={primary} disabled={busy || !ready}>{busy ? 'Creating' : 'Create match'}</button><button type="button" className={link} onClick={onClose}>Cancel</button></div>
      </form>
    </dialog>
  );
}
