import chrome from '../../assets/brand/hyle-chrome.webp';
import silhouette from '../../assets/brand/hyle-silhouette.png';

/** The HYLE mark. Small sizes use its silhouette in the text colour, so it stays legible on light and dark. */
export function Mark({ height = 18 }: { height?: number }) {
  const mask = `url("${silhouette}") center / contain no-repeat`;
  return <span className="mark" role="img" aria-label="HYLE" style={{ height, width: height * 2.16, mask, WebkitMask: mask }} />;
}

export function ChromeMark() {
  return <img className="chrome-mark" src={chrome} alt="HYLE" width={960} height={444} />;
}
