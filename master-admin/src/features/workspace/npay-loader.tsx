import Image from "next/image";

export function NpayLoader({ label = "Loading…", compact = false }: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <span className={`npay-loader${compact ? " npay-loader-compact" : ""}`} role="status">
      <Image src="/branding/npay-loader.svg" alt="" width={72} height={72} loading="eager" unoptimized />
      <span>{label}</span>
    </span>
  );
}
