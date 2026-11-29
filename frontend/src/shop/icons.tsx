/* Drawn food icons for category tiles and dishes without a photo (UI icons use lucide line icons). 32×32 grid, rounded ink outline, flat fills from
   the palette in shop.css (.s-ico): a = green, b = amber, c = tomato, d = cream, e = brown, k = ink, w = white.
   Every icon sizes to 1em, so a container's font-size sets its size. */
import type { ReactNode } from 'react'
import './icons.css'

const I = ({ children, className = '' }: { children: ReactNode; className?: string }) =>
  <svg className={`s-ico ${className}`} viewBox="0 0 32 32" aria-hidden="true" focusable="false">{children}</svg>

/* ------------------------------------------------------------------ food ---- */
const Pizza = () => <I>
  <path className="d" d="M5.5 9.5Q16 3 26.5 9.5L16.6 28.2a.7.7 0 0 1-1.2 0Z" />
  <path className="b" d="M5.5 9.5Q16 3 26.5 9.5l-1.6 3Q16 7.2 7.1 12.5Z" />
  <circle className="c" cx="13" cy="15.5" r="2" /><circle className="c" cx="19.3" cy="14.6" r="1.8" /><circle className="c" cx="16.2" cy="21" r="1.6" />
</I>
const Burger = () => <I>
  <path className="b" d="M5 14.2C5 8.6 9.6 6 16 6s11 2.6 11 8.2Z" />
  <path className="a" d="M4.5 14.2h23v2.3c-1.9 1.5-3.8 1.5-5.7 0-1.9 1.5-3.8 1.5-5.8 0-1.9 1.5-3.8 1.5-5.7 0-1.9 1.5-3.9 1.5-5.8 0Z" />
  <rect className="e" x="5" y="18.4" width="22" height="3.8" rx="1.9" />
  <path className="b" d="M5 23.6h22v1.2a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3Z" />
  <path d="M12 9.6l.8-.5M16 8.6v-.9M20 9.6l-.8-.5" />
</I>
const Sushi = () => <I>
  <circle className="k" cx="12" cy="18" r="8" /><circle className="d" cx="12" cy="18" r="5.6" /><circle className="c" cx="12" cy="18" r="2.4" />
  <path className="a" d="M22 9.5c3.5 0 6 2 6 4.5s-2.5 4.5-6 4.5-4.5-2-4.5-4.5 1-4.5 4.5-4.5Z" /><path d="M20 12.2c1.6.4 3 1.4 3.8 3" />
  <path d="M19 4l10 6M17.5 5.5l10 6" />
</I>
const Pasta = () => <I>
  <path d="M9 13c0-4 2-6 2-6M13 13c0-5 3-7 3-7M17 13c0-4 3-6 3-6M21 13c0-3 2-5 2-5" />
  <circle className="c" cx="13.5" cy="12" r="2.2" /><circle className="c" cx="19" cy="12.5" r="1.9" />
  <path className="a" d="M3.5 14h25a12.5 11 0 0 1-25 0Z" /><path d="M10 27.5h12" />
</I>
const Salad = () => <I>
  <path className="a" d="M8 14c-1-4 2-7 5-6 1-3 6-3 7 0 3-1 6 2 4 6Z" /><circle className="c" cx="19.5" cy="12" r="2.3" /><circle className="b" cx="12" cy="12.4" r="1.6" />
  <path className="d" d="M3.5 14h25a12.5 11 0 0 1-25 0Z" /><path d="M10 27.5h12M8 18.5c2 3 5 4.5 8 4.5" />
</I>
const Soup = () => <I>
  <path d="M11 4.5c-1.5 1.5 1.5 3 0 4.5M16 3.5c-1.5 1.5 1.5 3 0 4.5M21 4.5c-1.5 1.5 1.5 3 0 4.5" />
  <path className="a" d="M3.5 13h25a12.5 12 0 0 1-25 0Z" /><ellipse className="c" cx="16" cy="13" rx="12.5" ry="2.4" />
  <path d="M10 28h12" />
</I>
const Plov = () => <I>
  <ellipse className="d" cx="16" cy="22" rx="13" ry="5" />
  <path className="b" d="M6.5 21c0-6 4.2-10 9.5-10s9.5 4 9.5 10c-3 1.6-6.2 2.2-9.5 2.2S9.5 22.6 6.5 21Z" />
  <path className="c" d="M11 15.5l2.5 2M15 14l1 3M19.5 14.6l-1.6 2.6M21.6 17.5l-2.8 1.2" />
  <circle className="e" cx="12.5" cy="19.5" r="1.6" /><circle className="e" cx="19.5" cy="20" r="1.6" />
</I>
const Chicken = () => <I>
  <path className="b" d="M18.5 4.5c5.5 0 9 3.6 9 8.6 0 5.6-5.2 8.9-10.4 7.4l-3.8 3.8-3.2-3.2 3.8-3.8C12.4 11.8 13.5 4.5 18.5 4.5Z" />
  <path d="M17.5 9.5c1.3-1.3 3.3-1.6 5-.8" />
  <path className="d" d="M10.1 21.1l-3.5 3.5a2 2 0 1 0 .8 2.9 2 2 0 1 0 2.9.8l3.5-3.5Z" />
</I>
const Fish = () => <I>
  <path className="a" d="M3.5 16c4-6 11.5-8 17.5-3.4L27.5 8v16L21 19.4C15 24 7.5 22 3.5 16Z" />
  <circle className="k" cx="9.5" cy="14.8" r="1.1" /><path d="M14.5 12.5c1 2.2 1 4.8 0 7" />
</I>
const Meat = () => <I>
  <path className="c" d="M7.5 9.5c5-5 15-4.5 19 1.5 3 4.5.5 11-6 13-6 2-12.5 1.2-15.3-3.4C3.7 17.8 4.6 12.4 7.5 9.5Z" />
  <path className="d" d="M10 12.5c3-2.5 8-2.6 11 0" /><circle className="d" cx="21.5" cy="17.5" r="2.6" />
</I>
const Fries = () => <I>
  <path className="b" d="M9.5 15V5.5M12.5 15V4M15.5 15V3.5M18.5 15V4.5M21.5 15V6M24 15V8" strokeWidth="2.6" stroke="var(--i-b)" />
  <path d="M9.5 13V5.5M12.5 13V4M15.5 13V3.5M18.5 13V4.5M21.5 13V6" strokeWidth=".9" />
  <path className="c" d="M7 13.5h18l-2.2 14a1.5 1.5 0 0 1-1.5 1.3H10.7a1.5 1.5 0 0 1-1.5-1.3Z" /><path className="w" d="M13.2 19.5a2.8 2.8 0 0 1 5.6 0Z" />
</I>
const Wrap = () => <I>
  <path className="a" d="M17 6.5c2.2-2 5.5-1.8 7.2.5l-4 4Z" /><path className="c" d="M20.5 9.2c2.4-.8 4.8.4 5.6 2.6l-4.8 1.4Z" />
  <path className="b" d="M15.5 8.5l8 8-12.8 12.8a4 4 0 0 1-5.6 0l-2.4-2.4a4 4 0 0 1 0-5.6Z" />
  <path d="M10.5 14.5l7 7M7.5 17.5l7 7" />
</I>
const Samsa = () => <I>
  <path className="b" d="M15.1 5.5a1 1 0 0 1 1.8 0l10.7 19.3a1 1 0 0 1-.9 1.5H5.3a1 1 0 0 1-.9-1.5Z" />
  <path d="M16 10.5v11" /><circle className="w" cx="11.5" cy="20.5" r=".6" /><circle className="w" cx="20" cy="18.5" r=".6" /><circle className="w" cx="19" cy="22.6" r=".6" />
</I>
const Egg = () => <I>
  <path className="w" d="M7.5 10.5c3.6-5.3 10.5-6.3 15.2-2.6 4.6 3.6 5 10.8.7 14.7-4.3 4-12 4.5-15.5.5-2.9-3.2-3-8.8-.4-12.6Z" />
  <circle className="b" cx="15.5" cy="15.5" r="4.3" /><path d="M13.6 14.2a2 2 0 0 1 1.6-1.4" />
</I>
const Bread = () => <I>
  <path className="b" d="M5.4 22.2C2.8 19.6 4.5 13 10.7 8s13-5.8 15.6-3.2 1 9.4-5.2 14.5-13.1 5.5-15.7 2.9Z" />
  <path d="M10 13.5l2.5 2.5M14 10.5l2.5 2.5M18 8l2.4 2.4" />
</I>
const Cake = () => <I>
  <path className="d" d="M4.5 16.5L26 10v15.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5Z" />
  <path className="c" d="M4.5 21h21.5v2.3H4.5Z" /><path className="w" d="M4.5 16.5L26 10v3.2c-2 .9-3.5-.6-5.4.6-1.9 1.2-3.3-.3-5.3.9-1.9 1.1-3.4-.2-5.3.9-2 1.1-3.5-.1-5.5.6Z" />
  <circle className="c" cx="22.5" cy="8" r="2.4" /><path d="M22.5 5.6c.3-1.5 1.3-2.4 2.8-2.6" />
</I>
const IceCream = () => <I>
  <path className="b" d="M9.5 15.5h13L16.8 28.7a.9.9 0 0 1-1.6 0Z" /><path d="M11.5 17.5l7 6M20.5 17.5l-7 6" />
  <circle className="c" cx="12.5" cy="12" r="4.5" /><circle className="d" cx="19.5" cy="12" r="4.5" /><circle className="a" cx="16" cy="7" r="4.2" />
</I>
const Coffee = () => <I>
  <path d="M12 3.5c-1.4 1.4 1.4 2.8 0 4.2M17 3c-1.4 1.4 1.4 2.8 0 4.2" />
  <path className="d" d="M6.5 11h17v8a7 7 0 0 1-7 7h-3a7 7 0 0 1-7-7Z" /><ellipse className="e" cx="15" cy="11" rx="8.5" ry="1.8" />
  <path d="M23.5 13.5h1.5a3 3 0 0 1 0 6h-2" /><ellipse className="a" cx="15" cy="27.3" rx="11.5" ry="1.9" />
</I>
const Tea = () => <I>
  <path className="w" d="M5.5 10h18v9a7 7 0 0 1-7 7h-4a7 7 0 0 1-7-7Z" /><path className="b" d="M6 15h17v4a6.5 6.5 0 0 1-6.5 6.5h-4A6.5 6.5 0 0 1 6 19Z" stroke="none" />
  <path d="M5.5 10h18v9a7 7 0 0 1-7 7h-4a7 7 0 0 1-7-7Z" /><path d="M23.5 12.5h1.5a3 3 0 0 1 0 6h-1.8" />
  <path className="a" d="M17 3.5c3.6-.3 5.5 1.6 5.2 5-3.4.3-5.5-1.5-5.2-5Z" /><path d="M17.3 3.8l3.6 3.6" />
</I>
const Juice = () => <I>
  <path d="M18 3.5l-2 8" strokeWidth="2" stroke="var(--i-c)" /><path d="M18 3.5l3-1" />
  <path className="b" d="M8 10h16l-2 16.3a2 2 0 0 1-2 1.7h-8a2 2 0 0 1-2-1.7Z" /><path className="w" d="M8 10h16l-.5 4h-15Z" />
  <circle className="a" cx="23.5" cy="10" r="3.8" /><path d="M23.5 7.2v5.6M20.7 10h5.6" />
</I>
const Drink = () => <I>
  <path d="M17.5 7.5L20 2.5h3.5" strokeWidth="1.8" />
  <path className="c" d="M8.5 11h15l-1.8 15.6a2 2 0 0 1-2 1.8h-7.4a2 2 0 0 1-2-1.8Z" />
  <rect className="w" x="7.5" y="7.5" width="17" height="3.5" rx="1.5" /><path className="w" d="M10.5 17h11l-.8 5.5h-9.4Z" />
</I>
const Beer = () => <I>
  <path className="b" d="M7 10h14v15.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 7 25.5Z" /><path d="M21 13h2.5a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-2.5 2.5H21" />
  <path className="w" d="M6 9.5c0-2.6 2-4.2 4.2-3.7C11 4 13.5 3.4 15.5 4.6c2-1 5.3.2 5.6 2.8 1.4.5 1.4 3.6-1 3.6H7.5C6.7 11 6 10.4 6 9.5Z" />
  <path d="M11 15v9M15 15v9" />
</I>
const Plate = () => <I>
  <circle className="w" cx="16" cy="17" r="10" /><circle className="d" cx="16" cy="17" r="6.5" stroke="var(--i-k)" />
  <path d="M3.5 5v6a1.8 1.8 0 0 0 3.6 0V5M5.3 5v23M28.5 5c-2.5 1-3.5 4.5-3.5 8h3.5v15" />
</I>

export type Food = 'pizza' | 'burger' | 'sushi' | 'pasta' | 'salad' | 'soup' | 'plov' | 'chicken' | 'fish' | 'meat' | 'fries' | 'wrap' | 'samsa'
  | 'egg' | 'bread' | 'cake' | 'icecream' | 'coffee' | 'tea' | 'juice' | 'drink' | 'beer' | 'plate'
const FOOD: Record<Food, () => JSX.Element> = { pizza: Pizza, burger: Burger, sushi: Sushi, pasta: Pasta, salad: Salad, soup: Soup, plov: Plov,
  chicken: Chicken, fish: Fish, meat: Meat, fries: Fries, wrap: Wrap, samsa: Samsa, egg: Egg, bread: Bread, cake: Cake, icecream: IceCream,
  coffee: Coffee, tea: Tea, juice: Juice, drink: Drink, beer: Beer, plate: Plate }
export const FOOD_KINDS = Object.keys(FOOD) as Food[]
export function FoodIcon({ kind }: { kind: Food }) { const C = FOOD[kind] ?? Plate; return <C /> }
