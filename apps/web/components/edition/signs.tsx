// The signs that the blank page has no use for: they are not on the way to the cursor (see parts.tsx).
const SIGNS = {
  passkey:
    "M5 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M2.500 20c0-4 3-6 6.500-6 1.300 0 2.500.3 3.500.8M14.700 13a2.800 2.800 0 1 0 5.600 0a2.800 2.800 0 1 0-5.600 0M17.500 15.800V21l1.600-1.300M17.500 18l1.600-1",
  copy: "M10.500 8h7a2.500 2.500 0 0 1 2.500 2.500v7a2.500 2.500 0 0 1-2.500 2.500h-7a2.500 2.500 0 0 1-2.500-2.500v-7a2.500 2.500 0 0 1 2.500-2.500M16 5.500A2 2 0 0 0 14 4H6a2 2 0 0 0-2 2v8a2 2 0 0 0 1.500 2",
  done: "M5 13l4.500 4.500L19 7",
  plus: "M12 5v14M5 12h14",
} as const;

export const Sign = ({ name }: { name: keyof typeof SIGNS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={SIGNS[name]} />
  </svg>
);
