import "@fontsource-variable/manrope";
import "./style.css";
export const metadata = {
  title: "BrickShare · Shared collections",
  description:
    "Organize and share LEGO sets, puzzles and more with friends and family.",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
