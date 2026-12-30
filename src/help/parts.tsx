import type {ReactNode} from 'react';

/** The pieces the help pages are written with. */

/** Upstream screenshots use Japanese and a different keymap. Keep the translated steps;
 * add screenshots only after capturing this edition's actual layouts. */
export function Shot(_props: {name: string; alt: string}) { return null; }
/** A list of points: 「name」：what it is. */
export const Points = ({items}: {items: ReactNode[]}) => <ul className="flex list-disc flex-col gap-1.5 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
/** Steps to follow, numbered. */
export const Steps = ({items}: {items: ReactNode[]}) => <ol className="flex list-decimal flex-col gap-1.5 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ol>;
/** A note in smaller, quieter text. */
export const Note = ({children}: {children: ReactNode}) => <p className="text-help leading-relaxed text-muted">{children}</p>;
/** A point with its name in bold: <Item name="…">what it is</Item>. */
export const Item = ({name, children}: {name: ReactNode; children: ReactNode}) => <><b>{name}</b>：{children}</>;
/** A link to another help page (or a section of one: "keymap#roles"). */
export const To = ({page, children}: {page: string; children: ReactNode}) => (
  <a href={`${import.meta.env.BASE_URL}help/${page}`}>{children}</a>
);
