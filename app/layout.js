import "@fontsource-variable/manrope";
import "./style.css";
export const metadata = {
  title: "BrickShare · Shared collections",
  description:
    "Organize and share LEGO sets with friends and family.",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
