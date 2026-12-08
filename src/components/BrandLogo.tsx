import logoDark from "@/assets/logo-dark.png";
import logoLight from "@/assets/logo-light.png";

interface BrandLogoProps {
  className?: string;
  alt?: string;
}

/**
 * Theme-aware Eclatapp horizontal wordmark lockup:
 * - Renders `logo-light.png` (bright cyan icon + white wordmark) in dark mode
 * - Renders `logo-dark.png` (deep teal icon + bold teal-navy wordmark) in light mode
 */
export function BrandLogo({
  className = "h-9 w-auto object-contain",
  alt = "Eclatapp Logo",
}: BrandLogoProps) {
  return (
    <>
      <img src={logoLight} alt={alt} className={`hidden dark:block ${className}`} />
      <img src={logoDark} alt={alt} className={`block dark:hidden ${className}`} />
    </>
  );
}
