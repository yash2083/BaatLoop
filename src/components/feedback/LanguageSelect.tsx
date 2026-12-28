import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { LANGUAGES, languageLabel } from "@/lib/languages";
import { cn } from "@/lib/utils";
import type { LanguageCode } from "@/types";

/** Searchable language picker showing English name and native script. */
export function LanguageSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: LanguageCode;
  onChange: (code: LanguageCode) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          className="flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-input bg-card px-3.5 text-left text-[15px] sm:h-11"
        >
          <span className="truncate">{languageLabel(value)}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-meta" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search languages…" />
          <CommandList>
            <CommandEmpty>No language found.</CommandEmpty>
            <CommandGroup>
              {LANGUAGES.map((lang) => (
                <CommandItem
                  key={lang.code}
                  value={`${lang.english} ${lang.native}`}
                  onSelect={() => {
                    onChange(lang.code);
                    setOpen(false);
                  }}
                  className="min-h-11 text-[15px]"
                >
                  <Check
                    className={cn("size-4", value === lang.code ? "opacity-100" : "opacity-0")}
                    aria-hidden="true"
                  />
                  {languageLabel(lang.code)}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
