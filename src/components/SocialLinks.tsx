import { PROFILES } from '@/lib/organization';

/** "Follow Shakewise: Instagram · X · LinkedIn", for footers. rel="me" ties each profile to this site. */
export default function SocialLinks() {
  return (
    <span data-testid="social-links">
      Follow Shakewise:{' '}
      {PROFILES.map((p, i) => (
        <span key={p.href}>
          {i > 0 && ' · '}
          <a
            href={p.href}
            target="_blank"
            rel="me noopener noreferrer"
            className="inline-flex min-h-6 min-w-6 items-center justify-center underline hover:text-cream"
            data-testid={`social-${p.label.toLowerCase()}`}
          >
            {p.label}
          </a>
        </span>
      ))}
    </span>
  );
}
