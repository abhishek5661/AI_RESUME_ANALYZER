import logo from "@/assets/c2cedge-logo.png";

const LOGO_ASPECT_RATIO = 5744 / 1416;

// The full logo is a wide wordmark. Show its emblem in compact spaces.
const AILogo = ({ size = 48, wordmark = false }) => (
  <span
    className="inline-flex shrink-0 items-center overflow-hidden rounded-xl bg-white"
    style={{ width: wordmark ? size * LOGO_ASPECT_RATIO : size, height: size }}
  >
    <img
      src={logo}
      alt="c2cedge"
      className="h-full max-w-none shrink-0 object-contain"
      style={{ width: size * LOGO_ASPECT_RATIO }}
    />
  </span>
);

export default AILogo;
