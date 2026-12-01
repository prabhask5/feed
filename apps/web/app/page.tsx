import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>Feed</h1>
      <p>A journal of passing thoughts, kept for a lifetime.</p>
      <p className="quiet">
        The sketchbook is not bound yet. Until it is, the <Link href="/demo">demo</Link> shows a few
        pages of an invented one.
      </p>
    </main>
  );
}
