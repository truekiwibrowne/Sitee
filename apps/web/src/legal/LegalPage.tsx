import { useEffect } from 'react';
import { DELETE_ACCOUNT, PRIVACY, TERMS, type Block } from './content';

// /privacy and /terms: open to everyone, signed in or not (the app stores and Procore ask for
// both to be easy to find). Plain and readable, in the app's colours.

export const legalPathOf = (pathname: string) => {
  const path = pathname.replace(/\/+$/, '');
  return path === '/privacy' ? PRIVACY : path === '/terms' ? TERMS : path === '/delete-account' ? DELETE_ACCOUNT : null;
};

function Blocks({ blocks }: { blocks: Block[] }) {
  return blocks.map((b, i) =>
    typeof b === 'string' ? (
      <p key={i}>{b}</p>
    ) : (
      <ul key={i} className="flex list-disc flex-col gap-1.5 pl-5">
        {b.map((item, j) => (
          <li key={j}>{item}</li>
        ))}
      </ul>
    ),
  );
}

/** Links to both, for the sign-in screen and Me. */
export function LegalLinks({ className = '' }: { className?: string }) {
  return (
    <p className={`text-center text-sm text-muted ${className}`}>
      <a href="/privacy" className="underline">
        Privacy policy
      </a>
      {' · '}
      <a href="/terms" className="underline">
        Terms of use
      </a>
    </p>
  );
}

export function LegalPage({ pathname }: { pathname: string }) {
  const doc = legalPathOf(pathname)!;
  useEffect(() => {
    document.title = `${doc.title} · Site Streak`;
  }, [doc]);
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-4 px-5 pt-[max(24px,env(safe-area-inset-top))] pb-12 leading-relaxed">
      <a href="/" className="font-black text-muted">
        ← Site Streak
      </a>
      <h1 className="text-3xl font-black">{doc.title}</h1>
      <p className="text-sm text-muted">Last updated {doc.updated}</p>
      <Blocks blocks={doc.intro} />
      {doc.sections.map((s) => (
        <section key={s.heading} className="flex flex-col gap-2 pt-2">
          <h2 className="text-xl font-black">{s.heading}</h2>
          <Blocks blocks={s.blocks} />
        </section>
      ))}
      <LegalLinks className="pt-6" />
    </main>
  );
}
