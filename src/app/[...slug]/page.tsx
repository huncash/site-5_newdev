import type { Metadata } from "next";

import { PausedNotice } from "@/components/listing/PausedNotice";

export const metadata: Metadata = {
  title: { absolute: "Az oldal szünetel" },
  description: "Az oldal szünetel.",
  robots: { index: false, follow: false },
};

export default function PausedSubpage() {
  return <PausedNotice />;
}
