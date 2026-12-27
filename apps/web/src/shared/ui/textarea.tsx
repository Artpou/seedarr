import type * as React from "react";

import { cn } from "@/lib/utils";
import { controlFillClass, controlSurfaceFocusClass, controlSurfaceHoverClass } from "@/shared/ui/control-surface";
import { LabelWrapper } from "@/shared/ui/label";

interface TextareaProps extends React.ComponentProps<"textarea"> {
  label?: React.ReactNode;
  classNameWrapper?: string;
}

function Textarea({ className, classNameWrapper, label, ...props }: TextareaProps) {
  const textarea = (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-24 w-full min-w-0 rounded-2xl px-3 py-2 text-base transition-[color,box-shadow] outline-none placeholder:text-muted-foreground/80 selection:bg-primary selection:text-primary-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        controlFillClass,
        controlSurfaceHoverClass,
        controlSurfaceFocusClass,
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        !!label && "rounded-tl-none",
        className,
      )}
      {...props}
    />
  );

  return (
    <LabelWrapper label={label} htmlFor={props.id} className={cn(classNameWrapper, label && "gap-1")}>
      {textarea}
    </LabelWrapper>
  );
}

export { Textarea };
