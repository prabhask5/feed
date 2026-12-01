import Link from "next/link";

export default function Home() {
  return (
    <main className="plain stock stock-page">
      <h1>Feed</h1>
      <p>A journal of passing thoughts, kept for a lifetime.</p>
      <p className="quiet">
        The sketchbook is yours and it is open, and it cannot be written in yet. Until it can, the{" "}
        <Link href="/demo" prefetch={false}>
          demo
        </Link>{" "}
        is the whole of it, on ten invented years.
      </p>
    </main>
  );
}
