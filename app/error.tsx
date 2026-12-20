"use client";
export default function ErrorView({ reset }: { reset: () => void }) {
  return (
    <main className="wrap page">
      <h1>Service unavailable</h1>
      <button onClick={reset}>Retry</button>
    </main>
  );
}
