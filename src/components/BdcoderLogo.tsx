interface BdcoderLogoProps {
  size?: number;
  className?: string;
}

export function BdcoderLogo({ size = 28, className = '' }: BdcoderLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill="#111827"
        stroke="#3B82F6"
        strokeWidth="2.5"
      />
      <rect
        x="6.5"
        y="6.5"
        width="51"
        height="51"
        rx="11"
        fill="#0B0F17"
        stroke="#1E293B"
        strokeWidth="1.2"
      />
      <path
        d="M21 16H35.2C41.8 16 46 19.3 46 24.5C46 28 44 30.6 40.7 31.7C44.9 32.7 47.4 35.8 47.4 40C47.4 45.9 42.7 49.5 35.6 49.5H21V16ZM34 29.4C37.4 29.4 39.4 27.9 39.4 25.3C39.4 22.8 37.4 21.4 34 21.4H27.3V29.4H34ZM35 44.1C38.8 44.1 40.9 42.5 40.9 39.6C40.9 36.8 38.8 35.2 35 35.2H27.3V44.1H35Z"
        fill="#F8FAFC"
      />
      <rect x="21" y="16" width="3.5" height="33.5" rx="1" fill="#3B82F6" />
    </svg>
  );
}
