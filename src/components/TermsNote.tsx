import Link from 'next/link';

/** Said under every button that opens checkout, so starting Pro means agreeing to the terms. */
export default function TermsNote({ className }: { className?: string }) {
  return (
    <p className={className} data-testid="terms-note">
      By starting Pro you agree to the{' '}
      <Link href="/terms" className="underline">
        Terms
      </Link>
      .
    </p>
  );
}
