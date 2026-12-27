import { useState } from "react";

import { cn } from "@/lib/utils";

export interface ImgProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  fallback?: React.ReactNode;
}

export function Img({ fallback, className, src, onError, ...props }: ImgProps) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const error = Boolean(src) && failedSrc === src;

  if (error || !src || src === "") {
    if (!fallback) return null;
    return <div className={cn("size-full flex items-center justify-center", className)}>{fallback}</div>;
  }

  return (
    <img
      src={src}
      className={className}
      alt=""
      {...props}
      onError={(event) => {
        setFailedSrc(src);
        onError?.(event);
      }}
    />
  );
}
