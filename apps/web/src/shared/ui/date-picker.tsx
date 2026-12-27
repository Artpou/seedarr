import { type ReactNode, useState } from "react";

import { useLingui } from "@lingui/react/macro";
import { CalendarIcon } from "@phosphor-icons/react";
import { enUS, fr } from "react-day-picker/locale";

import { cn } from "@/lib/utils";
import { Button } from "@/shared/ui/button";
import { Calendar } from "@/shared/ui/calendar";
import { LabelWrapper } from "@/shared/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/popover";

interface DatePickerProps {
  id?: string;
  label?: ReactNode;
  value?: string;
  onChange: (value: string | undefined) => void;
  disabled?: boolean;
}

function parseIsoDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function DatePicker({ id, label, value, onChange, disabled }: DatePickerProps) {
  const { i18n, t } = useLingui();
  const [open, setOpen] = useState(false);
  const selected = parseIsoDate(value);
  const locale = i18n.locale.startsWith("fr") ? fr : enUS;

  return (
    <LabelWrapper label={label} htmlFor={id}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="input"
            disabled={disabled}
            className={cn(
              "h-9 w-full justify-between rounded-full px-3 font-normal",
              !!label && "rounded-tl-none",
              !selected && "text-muted-foreground",
            )}
          >
            {selected ? selected.toLocaleDateString(i18n.locale, { dateStyle: "medium" }) : t`Pick a date`}
            <CalendarIcon className="size-4 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0 md:w-auto">
          <Calendar
            className="w-full md:w-fit"
            mode="single"
            locale={locale}
            captionLayout="dropdown"
            selected={selected}
            defaultMonth={selected}
            disabled={{ after: new Date() }}
            endMonth={new Date()}
            onSelect={(date) => {
              if (!date) return;
              onChange(toIsoDate(date));
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </LabelWrapper>
  );
}
