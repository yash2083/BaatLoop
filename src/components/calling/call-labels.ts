import type { CallMode, TransferStatus, VoiceCallStatus } from "@/types";

export const CALL_PURPOSES = [
  "General conversation",
  "Family update",
  "Birthday greeting",
  "Custom message",
] as const;

export const MODE_META: Record<CallMode, { label: string; short: string }> = {
  connect_me: { label: "Connect Me", short: "Live transfer" },
  ai_checkin: { label: "AI Family Check-in", short: "AI check-in" },
};

export const STATUS_META: Record<
  VoiceCallStatus,
  { label: string; tone: "neutral" | "brand" | "positive" | "warning" | "danger" | "info"; terminal: boolean }
> = {
  preparing: { label: "Preparing call", tone: "info", terminal: false },
  submitted: { label: "Call request submitted", tone: "info", terminal: false },
  calling: { label: "Calling family member", tone: "brand", terminal: false },
  connected: { label: "Conversation connected", tone: "positive", terminal: false },
  transferring: { label: "Connecting you to your family member", tone: "brand", terminal: false },
  transferred: { label: "Successfully transferred", tone: "positive", terminal: true },
  completed: { label: "Call completed", tone: "positive", terminal: true },
  no_answer: { label: "No answer", tone: "warning", terminal: true },
  busy: { label: "Busy", tone: "warning", terminal: true },
  failed: { label: "Failed", tone: "danger", terminal: true },
  transfer_unsuccessful: { label: "Transfer unsuccessful", tone: "danger", terminal: true },
  cancelled: { label: "Cancelled", tone: "neutral", terminal: true },
};

export const TRANSFER_META: Record<
  TransferStatus,
  { label: string; tone: "neutral" | "positive" | "warning" | "danger" | "info" }
> = {
  not_applicable: { label: "No transfer (AI check-in)", tone: "neutral" },
  not_attempted: { label: "Transfer not attempted", tone: "neutral" },
  pending_verification: { label: "Transfer initiated — awaiting confirmation", tone: "info" },
  succeeded: { label: "Human transfer verified", tone: "positive" },
  declined: { label: "Recipient declined transfer", tone: "warning" },
  failed: { label: "Transfer unsuccessful", tone: "danger" },
  unverified: { label: "Transfer unverified", tone: "warning" },
};

export function formatCallDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}
