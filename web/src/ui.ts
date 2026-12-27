/** Class names that several components share. */
const button = 'rounded-[12px] px-[1.1rem] py-2 font-bold whitespace-nowrap active:not-disabled:scale-96 disabled:opacity-60';
export const primary = `${button} min-h-[46px] bg-night text-white hover:not-disabled:bg-[#2b3778]`;
export const bright = `${button} min-h-[42px] bg-six text-ink hover:not-disabled:bg-[#ffeb85]`;
export const quiet = (on = false) =>
  `${button} min-h-[46px] ${on ? 'bg-six text-ink' : 'text-night inset-ring-2 inset-ring-night hover:not-disabled:bg-tint'}`;
export const link = 'px-[.2rem] py-[.6rem] whitespace-nowrap underline underline-offset-3';
export const pill = 'min-h-[44px] flex-none rounded-[22px] bg-cream px-[.9rem] py-[.4rem] font-semibold hover:bg-six';

export const heading = 'font-display text-[1.5rem]/[1.2] font-extrabold';
export const errorText = 'font-semibold text-ball';
export const panel = 'bg-paper p-4 wide:rounded-[20px] wide:p-5';
/** On a phone, a section of the match page is a framed card, and its title a band in the batting side's colour. From 900px both do nothing. */
export const frame = 'max-wide:mx-2 max-wide:mt-3 max-wide:overflow-clip max-wide:rounded-[28px] max-wide:border-4 max-wide:border-night';
export const band = 'max-wide:-mx-4 max-wide:-mt-4 max-wide:mb-3 max-wide:bg-team max-wide:px-4 max-wide:py-3 max-wide:text-on-team';
export const label = 'grid gap-[.2rem] font-semibold';
export const row = 'flex items-center justify-between';
export const dialog = 'm-auto rounded-[20px] bg-paper p-5 text-ink backdrop:bg-night/70';
export const dialogTitle = 'font-display text-[1.8rem]/[1.1] font-extrabold';
/** Empty and error screens. */
export const state = 'grid justify-items-center gap-3 px-5 py-12 text-center';
export const stateTitle = 'font-display text-[1.6rem]/[1.2] font-extrabold';
