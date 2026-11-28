import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FormFill — auto-fill Google Forms from your profile",
  description: "Paste a Google Form link, auto-fill it from your saved profile, review, and submit.",
};

// Apply the saved/system theme before paint to avoid a flash.
const themeScript = `(function(){try{var t=localStorage.getItem('formfill.theme');var d=t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches;if(d)document.documentElement.classList.add('dark')}catch(e){}})()`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
