interface AgyStarLogoProps {
  size?: number;
  className?: string;
}

export function AgyStarLogo({ size = 18, className }: AgyStarLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 1.5C12 7.8 16.2 12 22.5 12C16.2 12 12 16.2 12 22.5C12 16.2 7.8 12 1.5 12C7.8 12 12 7.8 12 1.5Z"
        fill="#000000"
        stroke="rgba(255, 255, 255, 0.22)"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}
