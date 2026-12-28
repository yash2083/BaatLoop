import { MicOff } from "lucide-react";
import type { ReactNode } from "react";

export function AudioPermissionHelp({ unsupported, children }: { unsupported: boolean; children?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-ochre-soft p-5 text-left" role="alert">
      <p className="flex items-center gap-2 font-bold text-ink">
        <MicOff className="size-5 shrink-0" aria-hidden="true" />
        {unsupported ? "This browser can't record audio" : "BaatLoop can't use your microphone yet"}
      </p>
      {unsupported ? (
        <p className="mt-2 text-ink">Try a recent version of Chrome, Safari or Edge, or send a written message instead.</p>
      ) : (
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink">
          <li>Tap the lock or settings icon next to the web address.</li>
          <li>
            Set <strong>Microphone</strong> to <strong>Allow</strong>.
          </li>
          <li>Come back here and try again.</li>
        </ol>
      )}
      {children ? <div className="mt-4 flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}
