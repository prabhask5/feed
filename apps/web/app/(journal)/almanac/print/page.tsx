import { PrintYear } from "@/components/journal/print-year";

/**
 * A year as a book to print (spec 15). This is the shell kept for when there is no network:
 * the year is read from the address, on the device, and so are its thoughts.
 */
export default function Page() {
  return <PrintYear />;
}
