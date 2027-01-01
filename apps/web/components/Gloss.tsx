// Glossy game lettering (gradient letters, white rim, dark outline). Only for
// ranks and page titles. Styles: globals.css, "gloss".
export function Gloss({ children, tone = "gold" }: { children: string; tone?: "gold" | "blue" }) {
  return <span className={`gloss is-${tone}`} data-t={children}><span>{children}</span></span>;
}
