import { Suspense } from "react";

import { Console } from "@/console/console";

export default function BotPage() {
  return (
    <Suspense fallback={<div className="h-dvh bg-background" aria-busy="true" />}>
      <Console />
    </Suspense>
  );
}
