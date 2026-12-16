import type { Metadata } from "next";
import { Figtree, Gabarito } from "next/font/google";
import { Providers } from "./providers";
import "./globals.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });
const gabarito = Gabarito({ variable: "--font-gabarito", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Swim-App", template: "%s · Swim-App" },
  description: "Agenda de pistas y evolución de nadadores para clubs de natación.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-CL" className={`${figtree.variable} ${gabarito.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
